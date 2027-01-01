const { createAdministration } = require("./administration.cjs");
const { WebSocketServer, WebSocket } = require("ws");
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
  clock = () => performance.now(),
  observe,
}) => {
  if (transient && (host !== "127.0.0.1" || adminIds.length))
    throw new Error("Transient servers require IPv4 loopback and no admins");
  const persistence = transient ? undefined : createPersistence(file);
  const saved = await persistence?.load();
  if (saved && (!Array.isArray(saved.accounts) || !saved.world))
    throw new Error("Invalid server save");
  let simulation = engine.createHost(saved?.world);
  let checkpoint = saved && simulation.progress;
  if (persistence) simulation.prepare();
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
    connectionNumber = 0,
    viewNumber = 0;
  let installRestart;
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
      const { progress, realms, cuts, pages } = capture;
      const data = { progress, realms, accounts: [...accounts.values()] };
      const sealed = performance.now();
      const result = await writer.write({ data, cuts, pages }, request.clean ? null : parent);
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
  const server = new WebSocketServer({
    host,
    port,
    maxPayload: engine.commandBytes,
    perMessageDeflate: { threshold: engine.stateCompressionBytes, clientNoContextTakeover: true, concurrencyLimit: maxPlayers,
      zlibDeflateOptions: { level: 1 } },
  });
  await new Promise((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  }).catch(async error => {
    await writer?.close();
    throw error;
  });
  const administration = createAdministration({
    accounts,
    clients,
    adminIds,
    simulation: () => simulation,
    save,
    onPlayer,
    atBoundary: (write) => {
      if (administrativeWrites.length < 16) administrativeWrites.push(write);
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
        installRestart = () => {
          simulation = engine.createHost(data.world);
          simulation.prepare();
          parent = null;
          configure();
          administration.reset();
        };
      } finally {
        restarting = false;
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
  const step = () => {
    if (closing) return;
    if (installRestart) {
      const install = installRestart;
      installRestart = undefined;
      install();
    }
    if (restarting) return flushSave();
    detachSeats(clock());
    for (const write of administrativeWrites.splice(0)) write();
    const joining = joins.size > 0;
    for (const [socket, join] of joins)
      if (socket.readyState === WebSocket.OPEN) join();
    joins.clear();
    if (joining) administration.sync();
    simulation.step(clock());
    void administration.flush();
    flushSave();
  };
  const send = (socket, message) => {
    if (
      socket.readyState === WebSocket.OPEN &&
      socket.bufferedAmount < 2 * 1024 * 1024
    )
      socket.send(JSON.stringify(message));
  };
  const worldTick = simulation.world.metadata.gameEntity.REFERENCE.tick;
  const publish = (interval = 0) => {
    if (closing || restarting || !clients.size) return;
    const done = simulation.beginPublication();
    const compared = new WeakMap();
    try {
      for (const client of clients.values())
        if (client.account) client.wire?.publish(compared, interval);
    } finally { done(); }
  };
  const reject = (socket) =>
    socket.close(1008, "Invalid or unavailable session");
  server.on("connection", (socket) => {
    if (restarting || clients.size >= maxPlayers + 6) {
      socket.close(1013, "Server full");
      return;
    }
    const client = {
      connectedAt: Date.now(),
      account: undefined,
      alive: Date.now(),
      read: engine.createMessageReader(),
    };
    clients.set(socket, client);
    socket.on("error", () => socket.terminate());
    socket.on("pong", () => {
      client.alive = Date.now();
    });
    socket.on("close", () => {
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

        const activate = () => {
          if (socket.readyState !== WebSocket.OPEN || client.account !== account || account.banned) return;
          let ledger = ledgers.get(account.id);
          if (!ledger) {
            ledger = engine.createCommandLedger();
            ledgers.set(account.id, ledger);
          }
          client.wire = engine.createPeer({ channel: engine.webSocketReplies(socket), simulation, id: account.id,
            conn: ++connectionNumber, ledger, clock, observe, phase: () => stepClock?.phase(clock()),
            nextView: () => ++viewNumber, reason: token ? "join" : "resume" });
          client.claimingId = undefined;
          client.wire.welcome(token);
        };
        if (persistence && token) {
          void save().then(() => {
            if (!closing && !restarting && socket.readyState === WebSocket.OPEN) joins.set(socket, activate);
          }, () => socket.close(1011, "Unable to save player"));
        } else activate();
      } catch {
        send(socket, { type: "error", code: "join" });
        socket.close(1011, "Server request failed");
      }
    };
    socket.on("message", (bytes, binary) => {
      if (socket.readyState !== WebSocket.OPEN) return;
      const arrival = clock();
      if (binary) return reject(socket);
      const parsed = client.read(bytes.toString(), arrival);
      if (parsed === "busy") return socket.close(1013, "Input burst");
      if (typeof parsed === "string") {
        send(socket, { type: "error", code: parsed });
        return reject(socket);
      }
      if (parsed.type !== "join") {
        if (!client.account || !client.wire) return reject(socket);
        client.wire.receive(parsed, arrival);
        return;
      }
      if (client.account || joins.has(socket)) return reject(socket);
      joins.set(socket, () => join(parsed));
    });
  });
  const timers = [];
  let stepClock;
  if (!manual) {
    const interval = 1000 / 30;
    let nextPublish = 0, budgetUntil = 0;
    stepClock = createStepClock({
      now: clock(),
      interval,
      step(behind) {
        const start = clock();
        step();
        const ready = clock();
        // Confirm movement and hits on players as soon as the budget allows.
        if (ready < budgetUntil || (ready < nextPublish && !simulation.urgentThisTick)) return;
        // Let simulation catch up after a save, but keep publishing during a sustained stall.
        if ((behind || ready - start >= interval) && ready < nextPublish + worldTick / 2) return;
        publish(worldTick);
        // Even urgent updates share the same snapshot budget.
        budgetUntil = ready + Math.min(worldTick / 2, (clock() - ready) * 3);
        nextPublish = Math.max(ready + 50, budgetUntil);
      },
    });
    timers.push(setInterval(() => stepClock.observe(clock()), 10));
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
  timers.push(
    setInterval(() => {
      for (const [socket, client] of clients) {
        if (
          (!client.account && Date.now() - client.connectedAt > 5000) ||
          Date.now() - client.alive > 15000
        )
          socket.terminate();
        else if (socket.readyState === WebSocket.OPEN) socket.ping();
      }
    }, 5000)
  );
  return {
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
    address: server.address(),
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
      for (const socket of clients.keys()) socket.terminate();
      await new Promise((resolve) => server.close(resolve));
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
