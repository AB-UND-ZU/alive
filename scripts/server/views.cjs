const { workerData, parentPort: parent } = require("node:worker_threads");
const { sockets, manual } = workerData;
const { createPublication, createPeer, traverse } = require(workerData.engine);
const model = createPublication();
const counter = new Uint32Array(workerData.counter);
const clients = new Map();
let request, graph, waiting = false, paused = false, now = 0;
const clock = () => manual ? now : performance.now();

function bind({ key, id, conn, reason, scope }) {
  const pending = new Map();
  let write = 0;
  const state = { id, pending, scope };
  clients.set(key, state);
  const channel = {
    open: true, bufferedAmount: 0,
    send(data, compress, done) {
      const size = Buffer.byteLength(data);
      channel.bufferedAmount += size;
      const number = ++write;
      pending.set(number, () => {
        channel.bufferedAmount -= size;
        done();
      });
      sockets.postMessage({ key, scope: state.scope, data, compress, write: number });
    },
    close(code, reason) {
      channel.open = false;
      sockets.postMessage({ key, scope: state.scope, close: [code, reason] });
    },
  };
  // This half of the peer can only publish, acknowledge or repair. The
  // command session, rate limits and outcome ledger live on the authority.
  state.peer = createPeer({
    channel, id, conn, clock, reason,
    simulation: model,
    binding: { get scope() { return state.scope; } },
    observe: event => parent.postMessage({ event }),
    nextView: () => Atomics.add(counter, 0, 1) + 1,
  });
}

sockets.on("message", ({ key, write }) => {
  const state = clients.get(key);
  const done = state?.pending.get(write);
  state?.pending.delete(write);
  done?.();
});

function pull() {
  if (paused || !graph || waiting) return;
  const next = graph.pull();
  if (next) {
    waiting = true;
    return parent.postMessage({ pull: next });
  }
  parent.postMessage({ loaded: true });
  const started = performance.now();
  model.apply(request.data, graph.pages);
  graph = undefined;
  const applyMs = performance.now() - started;
  const seats = new Map(request.data.seats.map(seat => [seat.id, seat]));
  const finish = model.beginPublication();
  const compared = new WeakMap();
  const jobs = clients.values();
  let progress = started;
  function pump() {
    const start = performance.now();
    if (start - progress > 1000) {
      parent.postMessage({ progress: true });
      progress = start;
    }
    for (;;) {
      const { value, done } = jobs.next();
      if (done) {
        finish();
        parent.postMessage({ done: {
          applyMs, viewMs: performance.now() - started - applyMs,
          heap: process.memoryUsage().heapUsed,
        } });
        return;
      }
      const seat = seats.get(value.id);
      if (seat && seat.scope >= value.scope) {
        value.scope = seat.scope;
        value.peer.publish(compared, request.interval);
      }
      if (performance.now() - start >= 2) return setImmediate(pump);
    }
  }
  pump();
}
parent.on("message", packet => {
  const { bind: connection, detach, key, message, data, page } = packet;
  if (connection) return bind(connection);
  if (detach) return clients.delete(key);
  if (message) {
    const state = clients.get(key);
    if (message.type === "wake") state?.peer.wake();
    else state?.peer.receive(message, packet.now);
    parent.postMessage({ key, credit: true });
    return;
  }
  if (packet.pause !== undefined) {
    paused = packet.pause;
    if (!paused) pull();
    return;
  }
  if (data) {
    if (packet.parent !== model.tick) throw Error("Missing publication parent");
    request = packet;
    now = packet.at;
    graph = traverse(data.realms.map(r => r.header));
  } else if (page) {
    waiting = false;
    graph.receive(page);
  }
  pull();
});
