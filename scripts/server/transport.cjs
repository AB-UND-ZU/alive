const { WebSocketServer } = require("ws");
const { createAdministration } = require("./administration.cjs");
const { createCredential, verifyCredential, createPersistence, createWriter } = require("./persistence.cjs");

exports.createGameServer = async ({
  engine, file, host = "127.0.0.1", port = 0, maxPlayers = 125, adminIds = [],
  transient = false, onPlayer, onLeave,
}) => {
  if (transient && (host !== "127.0.0.1" || adminIds.length))
    throw Error("Transient servers require IPv4 loopback and no admins");
  const store = transient ? undefined : createPersistence(file);
  const saved = await store?.load();
  if (saved && (!Array.isArray(saved.accounts) || !saved.world)) throw Error("Invalid server save");
  const accounts = new Map((saved?.accounts || []).map(account => [account.id, account]));
  const clients = new Map();
  let simulation = engine.createHost(saved?.world);
  simulation.prepare();
  const writer = store && createWriter(file);
  let closing = false, restarting = false, connection = 0;
  let timer, timeline, origin;
  const clock = () => performance.now() - origin;
  const report = error => console.error("Server save failed", error);
  const diagnostics = { failures: 0, coalesced: 0 };
  let active, pending, retry, parent = null;
  function save(clean = false) {
    if (!writer) return Promise.resolve();
    if (!pending) pending = { ...Promise.withResolvers(), clean };
    else {
      pending.clean ||= clean;
      diagnostics.coalesced++;
    }
    // Seal after the current ECS and administrative operations finish.
    if (!active) queueMicrotask(flush);
    return pending.promise;
  }
  async function flush() {
    if (active || !pending) return;
    active = pending;
    pending = undefined;
    const start = performance.now();
    try {
      const clean = active.clean || parent === null || diagnostics.last?.segments >= 256;
      const { progress, realms, cuts } = simulation.captureSave(clean);
      const data = { progress, realms, accounts: [...accounts.values()] };
      const sealMs = performance.now() - start;
      const result = await writer.write({ data, cuts }, clean ? null : parent);
      parent = result.commit;
      diagnostics.last = { ...result, sealMs, totalMs: performance.now() - start };
      diagnostics.failures = 0;
      active.resolve();
    } catch (error) {
      parent = null;
      diagnostics.failures++;
      active.reject(error);
      clearTimeout(retry);
      if (!closing) retry = setTimeout(() => save(true).catch(report), 1000);
    } finally {
      active = undefined;
      if (pending) void flush();
    }
  }
  const administration = createAdministration({
    accounts, clients, adminIds, simulation: () => simulation, save, onPlayer,
    atBoundary: operation => dispatch(operation),
    async restart() {
      if (!store || restarting || closing) return;
      restarting = true;
      clearTimeout(timer);
      clearImmediate(incoming);
      incoming = undefined;
      inbox.length = 0;
      try {
        for (const [socket, client] of clients) {
          if (client.account) simulation.disconnect(client.account.id);
          client.account = undefined;
          socket.close(1012, "Restarting");
        }
        await save();
        const data = await store.load();
        const next = engine.createHost(data.world);
        next.prepare();
        simulation = next;
        parent = null;
        configure();
        administration.reset();
      } finally {
        restarting = false;
        startClock();
      }
    },
  });
  function configure() {
    simulation.configure(administration.command, administration.choose);
  }
  configure();
  administration.sync();
  if (writer) {
    try { await save(true); }
    catch (error) { await writer.close(); throw error; }
  }

  function publish() {
    const release = simulation.beginPublication();
    try {
      for (const [socket, client] of clients) {
        const { account, commands, frame } = client;
        if (!account || !commands || socket.readyState !== 1) continue;
        if (socket.bufferedAmount > engine.maxPacketBytes) {
          socket.close(1013, "Slow connection");
          continue;
        }
        if (socket.bufferedAmount > 256 * 1024 && frame) continue;
        try {
          const prior = frame?.reset.view === commands.scope ? frame : undefined;
          const state = simulation.frame(account.id, prior?.tick, prior);
          const current = engine.project(state, commands.scope);
          const update = engine.difference(current, prior);
          if (client.ok.length) update.ok = client.ok;
          if (client.reject.length) update.reject = client.reject;
          if (prior && state.sounds.length) update.sounds = state.sounds;
          const map = simulation.mapProjection(account.id);
          if (map && (!prior || map !== client.map)) update.map = map;
          client.frame = current;
          if (prior && !update.set && !update.patch && !update.remove && !update.leave &&
              !update.cells && !update.sight && !update.ok && !update.reject && !update.sounds && !update.map)
            continue;
          const payload = engine.serialize(update);
          // Don't hold small updates behind a queue of zlib jobs.
          socket.send(payload, { compress: !prior || payload.length > 65536 });
          client.map = map;
          client.ok = [];
          client.reject = [];
          commands.setReady(true);
        } catch (error) {
          console.error("Sending region failed", error);
          socket.close(1011, "Unable to send view");
        }
      }
    } finally { release(); }
  }

  function startClock() {
    const start = simulation.serverTime;
    origin = performance.now() - start;
    timeline = engine.createTimeline(start, () => simulation.nextEvent(), at => {
      simulation.step(at, at);
      void administration.flush();
    });
    wake();
  }
  let draining = false;
  let lastPublication = 0;
  let incoming;
  const inbox = [];

  function wake() {
    if (closing || restarting || draining) return;
    clearTimeout(timer);
    if (incoming) {
      clearImmediate(incoming);
      incoming = undefined;
      const at = clock();
      for (const operation of inbox) timeline.enqueue(at, operation);
      inbox.length = 0;
    }
    draining = true;
    try {
      const started = performance.now();
      const caughtUp = timeline.drain(clock(), () => performance.now() - started > 6);
      // Catch up gameplay before spending another pass on every socket.
      if (!restarting && (caughtUp || started - lastPublication >= 100)) {
        publish();
        lastPublication = performance.now();
        if (writer) void save().catch(report);
      }
    } finally {
      draining = false;
    }
    const delay = timeline.next - clock();
    if (delay <= 0) incoming ??= setImmediate(wake);
    else if (Number.isFinite(delay)) timer = setTimeout(wake, Math.ceil(delay));
  }
  function dispatch(operation) {
    if (closing || restarting) return;
    // Preserve receipt order and deadlines, but send one update for all
    // the socket events already waiting in this turn of the event loop.
    inbox.push(operation);
    incoming ??= setImmediate(wake);
  }
  startClock();
  const server = new WebSocketServer({
    host, port, maxPayload: 8192,
    perMessageDeflate: { threshold: 512, serverNoContextTakeover: true, clientNoContextTakeover: true },
  });
  server.on("connection", socket => {
    socket.on("error", () => socket.terminate());
    if (closing || restarting || clients.size >= maxPlayers + 8) {
      socket.close(1013, "Unavailable");
      return;
    }
    const client = { ok: [], reject: [], seen: performance.now() };
    clients.set(socket, client);
    socket.on("close", () => {
      clients.delete(socket);
      const { account } = client;
      if (!account) return;
      dispatch(() => {
        if ([...clients.values()].some(c => c.account === account)) return;
        simulation.disconnect(account.id);
        if (client.claimingId) {
          simulation.forget(account.id);
          accounts.delete(account.id);
        } else onLeave?.(account);
        administration.sync();
      });
    });
    const reject = () => socket.close(1008, "Connection rejected");
    const join = ({ claim, username, version }) => {
      if (socket.readyState !== 1 || version !== engine.buildVersion) return reject();
      let account, token;
      if (claim) {
        account = accounts.get(claim.id);
        if (!account || account.banned || !verifyCredential(account.hash, claim.token)) return reject();
        for (const [previous, other] of clients) if (other.account === account) {
          other.account = undefined;
          previous.close(1008, "Replaced by reconnect");
        }
      }
      if ([...clients.values()].filter(c => c.account).length >= maxPlayers) return reject();
      if (!account) {
        if (accounts.size >= 256) return reject();
        const credential = createCredential();
        token = credential.token;
        account = { id: credential.id, hash: credential.hash };
        accounts.set(account.id, account);
        client.claimingId = account.id;
      }
      const id = account.id;
      simulation.join(id);
      account.reset = false;
      client.account = account;
      if (account.username) onPlayer?.(account);
      const error = !account.username && username ? administration.choose(id, username) : undefined;
      if (!account.username) simulation.requestUsername(id, error);
      administration.sync();
      const activate = () => {
        if (socket.readyState !== 1 || client.account !== account) return;
        client.commands = simulation.openCommands(id, ++connection, engine.createCommandLedger(), result => {
          if (result.type === "outcome")
            (result.reason === "ok" ? client.ok : client.reject).push(result.seq);
        });
        socket.send(JSON.stringify({ welcome: id, token }));
        client.claimingId = undefined;
      };
      if (token && store)
        void save().then(() => dispatch(activate), () => socket.close(1011, "Registration failed"));
      else activate();
    };
    const budget = engine.createBudget(60, 20);
    socket.on("message", (bytes, binary) => {
      const now = clock();
      if (binary || !budget(now)) return reject();
      let message;
      try { message = engine.parseClientMessage(JSON.parse(bytes.toString())); }
      catch { return reject(); }
      if (!message) return reject();
      client.seen = performance.now();
      if (!client.joining && message.type === "join") {
        client.joining = true;
        dispatch(() => join(message));
      } else if (message.type === "ping") {
        const world = client.account && simulation.worldFor(client.account.id);
        // Level time excludes time spent dormant. Extrapolate only the gap
        // since the last event, without scheduling a simulation tick.
        const t = world && world.metadata.elapsed + Math.max(0, now - simulation.serverTime);
        socket.send(JSON.stringify({ pong: message.id, t, view: client.frame?.reset.view }));
      } else if (client.commands && message.type === "cmd") {
        dispatch(() => {
          if (client.account && !client.commands.receive(message, now)) reject();
        });
      } else reject();
    });
  });
  await new Promise((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  }).catch(async error => { clearTimeout(timer); await writer?.close(); throw error; });
  const heartbeat = setInterval(() => {
    for (const [socket, client] of clients)
      if (performance.now() - client.seen > 5000) socket.terminate();
  }, 500);
  return {
    address: server.address(),
    get simulation() { return simulation; },
    save,
    diagnostics,
    async close() {
      closing = true;
      clearTimeout(timer);
      clearTimeout(retry);
      clearImmediate(incoming);
      clearInterval(heartbeat);
      for (const [socket, client] of clients) {
        if (client.account) simulation.disconnect(client.account.id);
        socket.terminate();
      }
      await new Promise(resolve => server.close(resolve));
      try { await save(); } finally { await writer?.close(); }
    },
  };
};
