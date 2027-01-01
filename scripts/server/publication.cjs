const { Worker, MessageChannel } = require("node:worker_threads");

// One credit for a complete cut, one for a bounded page. While busy, the
// authority keeps only a request for the latest state. Its journal still
// owns all changes since the active cut, including removals.
exports.createPublisher = ({ engine, ingress, simulation, clock, manual, observe }) => {
  const connections = new Map();
  const stats = { restarts: 0, coalesced: 0, completed: 0 };
  const counter = new SharedArrayBuffer(4);
  let warming;
  let worker, active, queued, stopped = false, since = -1;
  const send = packet => worker.postMessage(packet);
  const release = () => {
    if (active?.cuts) {
      active.cuts.forEach(cut => cut.finish());
      active.cuts = undefined;
    }
  };
  const flush = () => {
    if (!queued || active || stopped || (!warming && !connections.size)) return;
    const started = performance.now();
    const { data, cuts } = (warming?.source ?? simulation()).capturePublication(since < 0, since);
    active = { ...queued, started, cuts, tick: data.sequence, pages: 0, peak: 0, total: 0 };
    queued = undefined;
    send({ data, parent: since, at: clock(), interval: active.interval });
    active.seal = performance.now() - started;
    // A worker can get stuck without raising an error. Rebuild only if
    // neither page traversal nor a completed publication makes progress.
    if (!manual) active.timeout = setTimeout(() => worker.terminate(), 15000);
  };
  const request = interval => {
    if (stopped || !connections.size) return;
    if (queued) stats.coalesced++;
    queued = { interval, since: queued?.since ?? performance.now() };
    flush();
  };
  const start = () => {
    const { port1, port2 } = new MessageChannel();
    ingress.postMessage({ publication: port1 }, [port1]);
    const thread = worker = new Worker(require.resolve("./views.cjs"), {
      workerData: { engine: engine.serverBundle, sockets: port2, counter, manual },
      transferList: [port2],
    });
    thread.on("message", packet => {
      if (worker !== thread || stopped) return;
      if (packet.event) return observe?.(packet.event);
      if (packet.credit) {
        const conn = connections.get(packet.key);
        if (conn) conn.pending--;
        return;
      }
      if (!active) return;
      active.timeout?.refresh();
      if (packet.pull) {
        const start = performance.now();
        const page = active.cuts[packet.pull.realm].read(packet.pull);
        send({ page });
        const ms = performance.now() - start;
        active.peak = Math.max(active.peak, ms);
        active.total += ms;
        active.pages++;
        return;
      }
      if (packet.loaded) {
        release();
        return;
      }
      if (packet.done) {
        clearTimeout(active.timeout);
        release();
        since = active.tick;
        stats.completed++;
        stats.last = {
          ...packet.done, tick: since, sealMs: active.seal, pages: active.pages,
          handoffMs: active.total, maxPageMs: active.peak,
          queueMs: active.started - active.since, totalMs: performance.now() - active.started,
        };
        active = undefined;
        warming?.resolve();
        warming = undefined;
        flush();
      }
    });
    thread.on("error", error => console.error("Publication worker failed", error));
    thread.on("exit", () => {
      if (worker !== thread || stopped) return;
      clearTimeout(active?.timeout);
      release();
      active = undefined;
      since = -1;
      warming?.reject(Error("Unable to install world baselines"));
      warming = undefined;
      stats.restarts++;
      start();
      for (const entry of connections.values()) {
        entry.pending = 0;
        send({ bind: { ...entry.bind, reason: "repair" } });
      }
      request(0);
    });
  };
  start();
  return {
    request,
    prepare(source) {
      warming = { ...Promise.withResolvers(), source };
      queued = { interval: 0, since: performance.now() };
      flush();
      return warming.promise;
    },
    get diagnostics() {
      return { ...stats, backlog: Number(!!active) + Number(!!queued),
        ageMs: active ? performance.now() - active.started : 0 };
    },
    bind(socket, bind) {
      const { key } = socket;
      const entry = { bind: { key, ...bind }, pending: 0 };
      connections.set(key, entry);
      send({ bind: entry.bind });
      return {
        forward(message, now) {
          if (entry.pending >= 64) return socket.close(1013, "Input burst");
          entry.pending++;
          send({ key, message, now });
        },
        close() {
          connections.delete(key);
          if (!stopped) send({ key, detach: true });
        },
      };
    },
    // Test drivers can stop delivery independently of the game clock.
    pause(value) { send({ pause: value }); },
    restart() { return worker.terminate(); },
    async close() {
      stopped = true;
      clearTimeout(active?.timeout);
      release();
      await worker.terminate();
    },
  };
};
