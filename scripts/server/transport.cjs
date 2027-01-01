const { createAdministration } = require("./administration.cjs");
const { createPublisher } = require("./publication.cjs");
const { listen } = require("./ingress.cjs");
const { createStepClock } = require("./step-clock.cjs");
const {
  createCredential,
  verifyCredential,
  createPersistence,
  createWriter,
} = require("./persistence.cjs");

exports.createGameServer = async ({
  engine,
  file,
  host = "127.0.0.1",
  port = 0,
  maxPlayers = 125,
  manual = false,
  adminIds = [],
  onPlayer,
  transient = false,
  clock: suppliedClock,
  observe,
  onMetrics,
}) => {
  const clock = suppliedClock ?? (() => performance.now());
  if (transient && (host !== "127.0.0.1" || adminIds.length))
    throw new Error("Transient servers require IPv4 loopback and no admins");
  const persistence = transient ? undefined : createPersistence(file);
  const saved = await persistence?.load();
  if (saved && (!Array.isArray(saved.accounts) || !saved.world))
    throw new Error("Invalid server save");
  let simulation = engine.createHost(saved?.world);
  let checkpoint = saved && simulation.progress;
  const dedicated = !manual || !!persistence;
  if (dedicated) simulation.prepare();
  simulation.preparePublication();
  const accounts = new Map(
    (saved?.accounts || []).map((account) => [account.id, account])
  );
  const clients = new Map();
  const joins = new Map();
  const detaches = new Set();
  const unclaimed = new Set();
  const administrativeWrites = [];
  const ledgers = new Map();
  const claimRetentionMs = 10 * 60 * 1000;
  let closing = false,
    restarting = false,
    connectionNumber = 0;
  let ready = false, rebaseClock = false;
  const writer = persistence && createWriter(file);
  const diagnostics = { failures: 0, coalesced: 0 };
  let pending, active, parent = null, lastSuccess, retryAt = 0;
  const save = (clean = false) => {
    if (!writer) return Promise.resolve();
    if (!pending) pending = { ...Promise.withResolvers(), since: performance.now(), clean };
    else {
      pending.clean ||= clean;
      diagnostics.coalesced++;
    }
    return pending.promise;
  };
  const flushSave = async () => {
    if (!pending || active) return;
    const request = active = pending;
    pending = undefined;
    const started = performance.now();
    try {
      const capture = simulation.captureSave(request.clean || parent === null);
      const { progress, realms, cuts } = capture;
      const data = { progress, realms, accounts: [...accounts.values()] };
      const sealed = performance.now();
      const result = await writer.write({ data, cuts }, request.clean ? null : parent);
      lastSuccess = performance.now();
      parent = result.commit;
      diagnostics.last = { ...result, sealMs: sealed - started, queueMs: started - request.since,
        totalMs: lastSuccess - started, clean: request.clean };
      diagnostics.failures = 0;
      retryAt = 0;
      checkpoint = progress;
      request.resolve();
    } catch (error) {
      // The worker may have failed on either side of rename. Re-read the
      // authority on retry, independent of its previous graph identifiers.
      parent = null;
      diagnostics.failures++;
      retryAt = performance.now() + Math.min(60000, 5000 * 2 ** (diagnostics.failures - 1));
      request.reject(error);
    } finally {
      active = undefined;
      if (pending) void flushSave();
    }
  };
  const drain = async reason => {
    const boundary = simulation.progress.commit;
    const saved = save();
    void flushSave();
    let timeout;
    try {
      await Promise.race([saved, new Promise((_, reject) => {
        timeout = setTimeout(() => reject(new Error(reason + " save timed out at " + boundary)), 30000);
      })]);
    } finally { clearTimeout(timeout); }
  };
  // Bootstrap while loading. A failed initial write leaves the previous
  // generation intact. The next request still requires a complete base.
  if (writer) {
    const initial = save(true);
    void flushSave();
    await initial.catch(error => console.error("Initial checkpoint failed:", error));
  }
  let stepClock, origin, deadline;
  const dispatch = (at, run, changes = true) => {
    if (!stepClock) return run();
    stepClock.enqueue(suppliedClock ? clock() : at, run, changes);
  };
  const timeInfo = now => ({
    time: Math.max(0, now - origin), next: deadline - origin,
    backlog: Math.max(0, clock() - Math.max(now, deadline)),
  });
  const administration = createAdministration({
    accounts,
    clients,
    adminIds,
    simulation: () => simulation,
    save,
    onPlayer,
    atBoundary: (write) => {
      if (administrativeWrites.length < 16) dispatch(clock(), () => administrativeWrites.push(write));
    },
    restart: async () => {
      if (!persistence) return;
      restarting = true;
      try {
        for (const [socket, client] of clients) {
          if (client.account) {
            simulation.disconnect(client.account.id, clock());
          }
          client.account = undefined;
          socket.close(1012, "Server restarting");
        }
        await drain("Restart");
        const data = await persistence.load();
        const restored = engine.createHost(data.world);
        restored.prepare();
        restored.preparePublication();
        await publisher.restart();
        await publisher.prepare(restored);
        simulation = restored;
        parent = null;
        configure();
        administration.reset();
        rebaseClock = true;
      } finally {
        restarting = false;
        dispatch(clock(), () => {});
      }
    },
  });
  const configure = () =>
    simulation.configure(administration.command, administration.choose);
  configure();
  administration.sync();
  const detachSeats = (now) => {
    let changed = detaches.size > 0 || unclaimed.size > 0;
    for (const id of detaches) simulation.disconnect(id, now);
    detaches.clear();
    for (const id of unclaimed) {
      if (accounts.get(id)?.banned) continue;
      simulation.forget(id);
      accounts.delete(id);
      ledgers.delete(id);
    }
    if (unclaimed.size && persistence)
      void save().catch((error) => console.error("Server account cleanup failed:", error));
    unclaimed.clear();
    for (const [id, account] of accounts)
      if (transient && account.detachedAt !== undefined && now - account.detachedAt >= claimRetentionMs) {
        simulation.forget(id);
        accounts.delete(id);
        ledgers.delete(id);
        changed = true;
      }
    if (changed) administration.sync();
  };
  const step = (now = clock()) => {
    if (closing) return;
    if (rebaseClock) {
      rebaseClock = false;
      origin = now - simulation.serverTime;
    }
    if (restarting) return flushSave();
    const lateMs = Math.max(0, clock() - now);
    detachSeats(now);
    for (const write of administrativeWrites.splice(0)) write();
    const joining = joins.size > 0;
    for (const [socket, join] of joins)
      if (socket.readyState === 1) join();
    joins.clear();
    if (joining) administration.sync();
    const start = performance.now();
    simulation.step(now, manual ? undefined : Math.max(simulation.serverTime, now - origin));
    deadline = simulation.nextEvent(now);
    onMetrics?.({ lateMs, simulationMs: performance.now() - start });
    const at = performance.now();
    server.update(simulation.tick, origin, deadline - origin, simulation.signals(), at);
    onMetrics?.({ signalMs: performance.now() - at });
    void administration.flush();
    flushSave();
  };
  const worldTick = simulation.world.metadata.gameEntity.REFERENCE.tick;
  const publish = (interval = 0) => {
    if (closing || restarting || !clients.size) return;
    publisher.request(interval);
  };
  const reject = (socket) =>
    socket.close(1008, "Invalid or unavailable session");
  let lastOrder = 0;
  const server = await listen({
    host, port, maxPlayers, manual, engine: engine.serverBundle, customClock: !!suppliedClock,
    metrics: !!onMetrics,
  }, socket => {
    if (!ready || restarting || clients.size >= maxPlayers + 6) {
      socket.close(1013, "Server full");
      return;
    }
    const client = {
      account: undefined,
    };
    clients.set(socket, client);
    socket.on("close", () => {
      client.wire?.close();
      clients.delete(socket);
      joins.delete(socket);
      if (client.claimingId) unclaimed.add(client.claimingId);
      if (client.account) {
        if (transient) client.account.detachedAt = clock();
        detaches.add(client.account.id);
        client.account = undefined;
      }
    });
    const join = ({ claim, username }) => {
      try {
        let account, token;
        if (claim) {
          account = accounts.get(claim.id);
          if (!account || account.banned || !verifyCredential(account.hash, claim.token))
            return reject(socket);
          if (simulation.actorId(account.id) === undefined && !account.reset)
            throw new Error("Saved player actor is unavailable");
          for (const [previousSocket, previous] of clients) {
            if (previous !== client && previous.account?.id === account.id) {
              previous.account = undefined;
              previousSocket.close(1008, "Session resumed in another connection");
            }
          }
        }
        if ([...clients.values()].filter((other) => other !== client && other.account).length >= maxPlayers)
          return socket.close(1008, "Server full");
        if (!account) {
          if (accounts.size >= 256) return reject(socket);
          const credential = createCredential();
          token = credential.token;
          account = { id: credential.id, hash: credential.hash };
          accounts.set(account.id, account);
          client.claimingId = account.id;
        }
        simulation.join(account.id);
        account.reset = false;
        if (transient) delete account.detachedAt;
        client.account = account;
        if (account.username) onPlayer?.(account);
        const nameError = !account.username && username !== undefined
          ? administration.choose(account.id, username) : undefined;
        if (!account.username) simulation.requestUsername(account.id, nameError);

        let received;
        const activate = () => {
          if (socket.readyState !== 1 || client.account !== account || account.banned) return;
          let ledger = ledgers.get(account.id);
          if (!ledger) {
            ledger = engine.createCommandLedger();
            ledgers.set(account.id, ledger);
          }
          const id = account.id, conn = ++connectionNumber;
          const statusBudget = engine.createBudget(2, 2);
          const commands = simulation.openCommands(id, conn, ledger, message => {
            if (client.account !== account || socket.readyState !== 1) return;
            if (message.type === "outcome" && message.commitTick !== null &&
                message.seq !== simulation.motion(id)?.axisSeq) views.forward({ type: "wake" }, clock());
            socket.control(message.type === "receipt" && message.assignedTick === simulation.tick + 1
              ? { ...message, ...timeInfo(received) } : message);
          }, socket.fence);
          socket.on("reset", scope => {
            if (scope === commands.scope) commands.setReady(false);
          });
          socket.fence(commands.scope);
          socket.control({ type: "welcome", id, conn, token, resumed: !token });
          const views = publisher.bind(socket, { conn, id, scope: commands.scope, reason: token ? "join" : "resume" });
          client.wire = {
            close: views.close,
            receive(message, arrival, readyScope) {
              if (message.type === "cmd") {
                received = arrival;
                if (!commands.receive(message, arrival)) {
                  socket.control({ type: "error", code: "sequence" });
                  socket.close(1013, "sequence");
                }
              } else if (message.type === "status") {
                if (statusBudget(arrival)) for (const key of message.keys) socket.control(ledger.lookup(key, arrival));
              } else if (message.type === "ping") {
                socket.control({ type: "pong", id: message.id, tick: simulation.tick, ...timeInfo(arrival) });
              } else {
                if (readyScope === commands.scope) commands.setReady(true);
                views.forward(message, arrival);
              }
            },
          };
          client.claimingId = undefined;
        };
        if (persistence && token) {
          void save().then(() => dispatch(clock(), () => {
            if (!closing && !restarting && socket.readyState === 1) joins.set(socket, activate);
          }), () => socket.close(1011, "Unable to save player"));
        } else activate();
      } catch {
        socket.control({ type: "error", code: "join" });
        socket.close(1011, "Server request failed");
      }
    };
    socket.on("message", (parsed, received, order, readyScope) => {
      if (socket.readyState !== 1) return;
      const arrival = Math.round((suppliedClock ? clock() : received) * 1000) / 1000;
      if (order <= lastOrder) throw Error("Out of order socket message");
      lastOrder = order;
      if (parsed.type === "cmd") onMetrics?.({ admissionMs: performance.now() - received });
      if (parsed.type !== "join") {
        if (!client.account || !client.wire) return reject(socket);
        client.wire.receive(parsed, arrival, readyScope);
        return;
      }
      if (client.account || joins.has(socket)) return reject(socket);
      joins.set(socket, () => join(parsed));
    });
  }, dispatch, at => stepClock?.cutoff(suppliedClock ? clock() : at)).catch(async error => {
    await writer?.close();
    throw error;
  });
  if (onMetrics) server.thread.on("message", packet => { if (packet.metrics) onMetrics(packet.metrics); });
  const publisher = createPublisher({
    engine, ingress: server.thread, simulation: () => simulation, manual, clock, observe,
  });
  if (dedicated) {
    try {
      await publisher.prepare();
    } catch (error) {
      await publisher.close();
      await server.close();
      await writer?.close();
      throw error;
    }
  }
  ready = true;
  const timers = [];
  const last = clock();
  origin = last - simulation.serverTime;
  deadline = simulation.nextEvent(last);
  if (!manual) {
    stepClock = createStepClock({
      createTimeline: engine.createTimeline, clock, seal: server.seal,
      next: () => restarting ? Infinity : deadline,
      step(now) {
        step(now);
        publish(worldTick);
      },
    });
    if (writer) {
      const schedule = clean => {
        if (closing || restarting || (!clean && (active?.clean || pending?.clean ||
            performance.now() < retryAt))) return;
        if (!pending) void save(clean).catch(error => console.error("Server saving failed:", error));
        else {
          pending.clean ||= clean;
          diagnostics.coalesced++;
        }
        // Timer callbacks run between complete synchronous updates. A minute
        // checkpoint does not need a gameplay event to release it.
        void flushSave();
      };
      timers.push(setInterval(() => schedule(false), 5000));
      timers.push(setInterval(() => schedule(true), 60000));
    }
  }
  return {
    get publicationStats() { return publisher.diagnostics; },
    ...(manual && { pausePublication: publisher.pause, restartPublication: publisher.restart }),
    get persistenceStats() {
      const now = performance.now();
      return { ...diagnostics, ageMs: lastSuccess && now - lastSuccess,
        oldestMs: active || pending ? now - (active || pending).since : 0,
        backlog: Number(!!active) + Number(!!pending) };
    },
    get checkpoint() {
      return checkpoint;
    },
    get simulation() {
      return simulation;
    },
    address: server.address,
    save,
    publish,
    step() {
      step();
      publish();
    },
    async close() {
      if (closing) return;
      closing = true;
      stepClock?.stop();
      timers.forEach(clearInterval);
      await publisher.close();
      await server.close();
      detachSeats(clock());
      try { await drain("Shutdown"); }
      finally {
        // A timed out drain can still have a successor waiting behind it.
        pending?.reject(new Error("Server closed before checkpoint"));
        pending = undefined;
        await writer?.close();
      }
    },
  };
};
