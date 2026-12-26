const { createAdministration } = require("./administration.cjs");
const { WebSocketServer, WebSocket } = require("ws");
const { createStepClock } = require("./step-clock.cjs");
const {
  createCredential,
  verifyCredential,
  createPersistence,
} = require("./persistence.cjs");

exports.createGameServer = async ({
  engine,
  file,
  host = "127.0.0.1",
  port = 0,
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
  const server = new WebSocketServer({
    host,
    port,
    maxPayload: 4096,
    perMessageDeflate: { threshold: engine.stateCompressionBytes, clientNoContextTakeover: true, concurrencyLimit: 2,
      zlibDeflateOptions: { level: 6 } },
  });
  await new Promise((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });
  let closing = false,
    restarting = false,
    receiveOrdinal = 0,
    connectionNumber = 0,
    viewNumber = 0,
    scopeNumber = 0;
  let saveRequest;
  let installRestart;
  const persist = () => persistence.save({
      accounts: [...accounts.values()],
      world: simulation.save(false),
  });
  const save = async () => {
    if (!persistence) return;
    if (!saveRequest) {
      const request = {};
      request.promise = new Promise((resolve, reject) => Object.assign(request, { resolve, reject }));
      saveRequest = request;
    }
    return saveRequest.promise;
  };
  const flushSave = () => {
    if (!saveRequest) return;
    const request = saveRequest;
    saveRequest = undefined;
    try {
      simulation.prepareSave();
      persist().then(request.resolve, request.reject);
    } catch (error) { request.reject(error); }
  };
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
    beforeDisconnect: (id) => simulation.closeCommands(id, clock()),
    restart: async () => {
      if (!persistence) return;
      restarting = true;
      try {
        for (const [socket, client] of clients) {
          if (client.account) {
            simulation.closeCommands(client.account.id, clock());
            simulation.disconnect(client.account.id);
          }
          client.account = undefined;
          socket.close(1012, "Server restarting");
        }
        await save();
        const data = await persistence.load();
        installRestart = () => {
          simulation = engine.createHost(data.world);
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
    for (const id of detaches) {
      simulation.closeCommands(id, now);
      simulation.disconnect(id);
    }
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
    for (const [socket, join] of joins)
      if (socket.readyState === WebSocket.OPEN) join();
    joins.clear();
    simulation.step(clock());
    for (const client of clients.values())
      if (client.account) client.wire?.afterStep();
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
  const publishGroups = 5;
  const worldTick = simulation.world.metadata.gameEntity.REFERENCE.tick;
  let nextPublishSlot = 0;
  let publishGroup = 0;
  const publish = (group) => {
    if (closing || restarting || !clients.size) return;
    const done = simulation.beginPublication(group !== undefined);
    const compared = new WeakMap();
    try {
      for (const client of clients.values())
        if (client.account && (group === undefined || client.publishSlot === group))
          client.wire?.publish(compared, group === undefined ? 0 : worldTick);
    } finally { done(); }
  };
  const reject = (socket) =>
    socket.close(1008, "Invalid or unavailable session");
  server.on("connection", (socket) => {
    if (restarting || clients.size >= 16) {
      socket.close(1013, "Server full");
      return;
    }
    const client = {
      publishSlot: nextPublishSlot++ % publishGroups,
      connectedAt: Date.now(),
      account: undefined,
      alive: Date.now(),
      budget: engine.createBudget(120, 40),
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
              simulation.closeCommands(account.id, clock());
              previousSocket.close(1008, "Session resumed in another connection");
            }
          }
        }
        if ([...clients.values()].filter((other) => other !== client && other.account).length >= 8)
          return socket.close(1013, "Server full");
        if (!account) {
          if (accounts.size >= 64) return reject(socket);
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
        administration.sync();
        if (!account.username) simulation.requestUsername(account.id, nameError);

        const activate = () => {
          if (socket.readyState !== WebSocket.OPEN || client.account !== account || account.banned) return;
          let ledger = ledgers.get(account.id);
          if (!ledger) {
            ledger = engine.createCommandLedger();
            ledgers.set(account.id, ledger);
          }
          client.wire = engine.createPeer({ channel: engine.webSocketReplies(socket), simulation, id: account.id,
            conn: ++connectionNumber, ledger, clock, observe,
            nextView: () => ++viewNumber, nextScope: () => ++scopeNumber, reason: token ? "join" : "resume" });
          client.claimingId = undefined;
          client.wire.welcome(token);
        };
        if (persistence && token) {
          void save().then(() => {
            if (!closing && !restarting && socket.readyState === WebSocket.OPEN) joins.set(socket, activate);
          }, () => socket.close(1011, "Unable to save player"));
        } else activate();
      } catch {
        send(socket, { v: engine.protocolVersion, type: "error", code: "join" });
        socket.close(1011, "Server request failed");
      }
    };
    socket.on("message", (bytes, binary) => {
      if (socket.readyState !== WebSocket.OPEN) return;
      if (receiveOrdinal === Number.MAX_SAFE_INTEGER) return reject(socket);
      const ordinal = ++receiveOrdinal;
      const arrival = clock();
      if (binary) return reject(socket);
      if (!client.budget(arrival)) return socket.close(1013, "Input burst");
      let message;
      try {
        message = JSON.parse(bytes.toString());
      } catch {
        return reject(socket);
      }
      if (!message || typeof message !== "object" || Array.isArray(message))
        return reject(socket);
      const parsed = engine.parseClientMessage(message);
      if (!parsed) {
        send(socket, { v: engine.protocolVersion, type: "error", code: message.v !== engine.protocolVersion ? "version" : "protocol" });
        return reject(socket);
      }
      if (parsed.type !== "join") {
        if (!client.account || !client.wire) return reject(socket);
        client.wire.receive(parsed, ordinal, arrival);
        return;
      }
      if (client.account || joins.has(socket)) return reject(socket);
      joins.set(socket, () => join(parsed));
    });
  });
  const timers = [];
  let stepClock;
  if (!manual) {
    stepClock = createStepClock({ now: clock(), interval: 1000 / 30, step });
    timers.push(setInterval(() => stepClock.observe(clock()), 10));
    timers.push(setInterval(() => {
      publish(publishGroup);
      publishGroup = (publishGroup + 1) % publishGroups;
    }, 50 / publishGroups));
    let saving = false;
    if (persistence)
      timers.push(
        setInterval(async () => {
          if (saving) return;
          saving = true;
          try {
            await save();
          } catch (error) {
            console.error("Server saving failed:", error);
          } finally {
            saving = false;
          }
        }, 5000)
      );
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
      const finalSave = save();
      flushSave();
      await finalSave;
    },
  };
};
