const { isDeepStrictEqual } = require("node:util");
const { createAdministration } = require("./administration.cjs");
const { WebSocketServer, WebSocket } = require("ws");
const { createWirePeer, stateCompressionBytes } = require("./wire.cjs");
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
  wireVersion = 2,
  clock = () => performance.now(),
  observe,
  profile,
}) => {
  const commandWire = wireVersion === 2;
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
  const pauses = new Map();
  const detaches = new Set();
  const unclaimed = new Set();
  const administrativeWrites = [];
  const ledgers = new Map();
  const claimRetentionMs = 10 * 60 * 1000;
  const server = new WebSocketServer({
    host,
    port,
    maxPayload: 4096,
    perMessageDeflate: { threshold: stateCompressionBytes, serverNoContextTakeover: !commandWire,
      clientNoContextTakeover: true, concurrencyLimit: 2,
      zlibDeflateOptions: commandWire ? { level: 6 } : undefined },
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
      world: simulation.save(!commandWire),
  });
  const save = async () => {
    if (!persistence) return;
    if (!commandWire) return persist();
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
    atBoundary: commandWire ? (write) => {
      if (administrativeWrites.length < 16) administrativeWrites.push(write);
    } : undefined,
    beforeDisconnect: commandWire ? (id) => simulation.closeCommands(id, clock()) : undefined,
    restart: async () => {
      if (!persistence) return;
      restarting = true;
      try {
        for (const [socket, client] of clients) {
          if (client.account) {
            if (commandWire) simulation.closeCommands(client.account.id, clock());
            simulation.disconnect(client.account.id);
          }
          client.account = undefined;
          socket.close(1012, "Server restarting");
        }
        await save();
        const data = await persistence.load();
        const install = () => {
          simulation = engine.createHost(data.world);
          configure();
          administration.reset();
        };
        if (commandWire) installRestart = install;
        else install();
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
      if (commandWire) simulation.closeCommands(id, now);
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
    if (transient || commandWire) {
      detachSeats(clock());
      for (const write of administrativeWrites.splice(0)) write();
      for (const [socket, join] of joins)
        if (socket.readyState === WebSocket.OPEN) join();
      joins.clear();
      for (const [socket, pause] of pauses)
        if (socket.readyState === WebSocket.OPEN) pause.apply();
      pauses.clear();
    }
    simulation.step(clock());
    if (commandWire) for (const client of clients.values())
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
  const publishGroups = 4;
  let nextPublishSlot = 0;
  let publishGroup = 0;
  const publish = (group) => {
    if (closing || restarting || !clients.size) return;
    if (commandWire) {
      const done = simulation.beginPublication(group !== undefined);
      const compared = new WeakMap();
      try {
        for (const client of clients.values())
          if (client.account && (group === undefined || client.publishSlot === group)) client.wire?.publish(compared);
      } finally { done(); }
      return;
    }
    for (const [socket, client] of clients) {
      if (
        client.account &&
        client.pendingState === undefined &&
        socket.readyState === WebSocket.OPEN &&
        socket.bufferedAmount < 2 * 1024 * 1024 &&
        !client.paused &&
        Date.now() - client.applicationTime < 3000
      ) {
        const frame = simulation.frame(client.account.id, true);
        let transmitted = frame;
        if (client.previous?.realm === frame.realm) {
          const previous = new Map(client.previous.snapshot.entities);
          const removedComponents = [];
          const entities = frame.snapshot.entities.flatMap(([id, data]) => {
            const before = previous.get(id);
            previous.delete(id);
            if (!before) return [[id, data]];
            const changed = {};
            for (const [key, value] of Object.entries(data)) {
              if (key === "LEVEL" && before.LEVEL) {
                const fields = {};
                for (const name of new Set([
                  ...Object.keys(before.LEVEL),
                  ...Object.keys(value),
                ]))
                  if (!isDeepStrictEqual(before.LEVEL[name], value[name]))
                    fields[name] = value[name];
                if (Object.keys(fields).length) changed.LEVEL = fields;
              } else if (!isDeepStrictEqual(before[key], value))
                changed[key] = value;
            }
            const removed = Object.keys(before).filter((key) => !(key in data));
            if (removed.length) removedComponents.push([id, removed]);
            return Object.keys(changed).length || removed.length
              ? [[id, changed]]
              : [];
          });
          transmitted = {
            ...frame,
            visibleCells: isDeepStrictEqual(
              frame.visibleCells,
              client.previous.visibleCells
            )
              ? undefined
              : frame.visibleCells,
            cells: isDeepStrictEqual(frame.cells, client.previous.cells)
              ? undefined
              : frame.cells,
            snapshot: { ...frame.snapshot, entities },
            removed: [...previous.keys()],
            removedComponents,
          };
        }
        client.previous = frame;
        client.pendingState = frame.sequence;
        send(socket, {
          type: "state",
          actorId: simulation.actorId(client.account.id),
          state: engine.encodeState(transmitted),
        });
      }
    }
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
      joining: false,
      pendingState: undefined,
      paused: false,
      received: -1,
      messages: 0,
      window: Date.now(),
      alive: Date.now(),
      applicationTime: Date.now(),
      budget: commandWire ? engine.createBudget(120, 40) : undefined,
    };
    clients.set(socket, client);
    socket.on("error", () => socket.terminate());
    socket.on("pong", () => {
      client.alive = Date.now();
    });
    socket.on("close", () => {
      clients.delete(socket);
      joins.delete(socket);
      pauses.delete(socket);
      if (transient || commandWire) {
        if (commandWire && client.claimingId) unclaimed.add(client.claimingId);
        if (client.account) {
          if (transient) client.account.detachedAt = clock();
          detaches.add(client.account.id);
          client.account = undefined;
        }
      } else {
        if (client.account) simulation.disconnect(client.account.id);
        administration.sync();
      }
    });
    const handle = async (message, ordinal) => {
      let createdAccount;
      const discardUnclaimed = async () => {
        if (
          !createdAccount ||
          client.account ||
          accounts.get(createdAccount)?.banned
        )
          return;
        accounts.delete(createdAccount);
        simulation.forget(createdAccount);
        createdAccount = undefined;
        await save();
      };
      try {
        if (message.type === "join") {
          if (
            client.account ||
            client.joining ||
            Object.keys(message).some(
              (key) => !["type", "id", "token", "username"].includes(key)
            )
          ) {
            reject(socket);
            return;
          }
          client.joining = true;
          let account, token;
          if (message.id !== undefined || message.token !== undefined) {
            if (typeof message.id !== "string" || message.id.length > 64) {
              reject(socket);
              return;
            }
            account = accounts.get(message.id);
            if (
              !account ||
              account.banned ||
              !verifyCredential(account.hash, message.token)
            ) {
              reject(socket);
              return;
            }
            if (simulation.actorId(account.id) === undefined && !account.reset)
              throw new Error("Saved player actor is unavailable");
            for (const [previousSocket, previous] of clients) {
              if (previous !== client && previous.account?.id === account.id) {
                previous.account = undefined;
                if (commandWire) simulation.closeCommands(account.id, clock());
                previousSocket.close(
                  1008,
                  "Session resumed in another connection"
                );
              }
            }
          }
          if (
            [...clients.values()].filter(
              (other) => other !== client && (other.account || other.joining)
            ).length >= 8
          ) {
            socket.close(1013, "Server full");
            return;
          }
          if (!account) {
            if (accounts.size >= 64) {
              reject(socket);
              return;
            }
            const credential = createCredential();
            token = credential.token;
            account = { id: credential.id, hash: credential.hash };
            if (persistence && !commandWire) simulation.join(account.id);
            accounts.set(account.id, account);
            createdAccount = account.id;
            client.claimingId = account.id;
            if (persistence && !commandWire) await save();
          }
          if (
            socket.readyState !== WebSocket.OPEN ||
            account.banned ||
            restarting
          ) {
            await discardUnclaimed();
            return;
          }
          simulation.join(account.id);
          account.reset = false;
          if (transient) delete account.detachedAt;
          client.account = account;
          if (!commandWire) client.claimingId = undefined;
          let nameError;
          if (account.username) onPlayer?.(account);
          if (!account.username && message.username !== undefined)
            nameError = administration.choose(account.id, message.username);
          administration.sync();
          if (!account.username)
            simulation.requestUsername(account.id, nameError);
          client.joining = false;
          if (commandWire) {
            const activate = () => {
              if (socket.readyState !== WebSocket.OPEN || client.account !== account || account.banned) return;
              let ledger = ledgers.get(account.id);
              if (!ledger) {
                ledger = engine.createCommandLedger();
                ledgers.set(account.id, ledger);
              }
              client.wire = createWirePeer({ socket, simulation, id: account.id,
                conn: ++connectionNumber, ledger, engine, clock, observe, profile,
                nextView: () => ++viewNumber, nextScope: () => ++scopeNumber, reason: token ? "join" : "resume" });
              client.claimingId = undefined;
              client.wire.welcome(token);
            };
            if (persistence && token) {
              void save().then(() => {
                if (!closing && !restarting && socket.readyState === WebSocket.OPEN) joins.set(socket, activate);
              }, () => socket.close(1011, "Unable to save player"));
            } else activate();
          } else send(socket, {
            type: "welcome",
            id: account.id,
            token,
            username: account.username,
            actorId: simulation.actorId(account.id),
          });
          if (!transient && !commandWire) publish();
        } else if (message.type === "input") {
          if (
            !client.account ||
            client.paused ||
            Object.keys(message).some((key) => !["type", "input"].includes(key))
          )
            return;
          if (message.input?.sequence <= client.received) return;
          if (simulation.receive(client.account.id, message.input, ordinal)) {
            client.received = message.input.sequence;
            send(socket, { type: "ack", sequence: client.received });
          }
        } else if (message.type === "stateAck") {
          if (
            !client.account ||
            !Number.isSafeInteger(message.sequence) ||
            Object.keys(message).some(
              (key) => !["type", "sequence"].includes(key)
            )
          ) {
            reject(socket);
            return;
          }
          if (message.sequence === client.pendingState)
            client.pendingState = undefined;
        } else if (message.type === "heartbeat") {
          if (
            !client.account ||
            !Number.isSafeInteger(message.sequence) ||
            message.sequence < -1 ||
            Object.keys(message).some(
              (key) => !["type", "sequence"].includes(key)
            )
          ) {
            reject(socket);
            return;
          }
          if (message.sequence === client.pendingState)
            client.pendingState = undefined;
          send(socket, {
            type: "pong",
            serverTime: simulation.serverTime,
          });
        } else if (message.type === "pause") {
          if (
            !client.account ||
            typeof message.paused !== "boolean" ||
            Object.keys(message).some(
              (key) => !["type", "paused"].includes(key)
            )
          ) {
            reject(socket);
            return;
          }
          client.paused = message.paused;
          if (client.paused) simulation.release(client.account.id);
          send(socket, { type: "paused", paused: client.paused });
          if (!client.paused) publish();
        } else reject(socket);
      } catch (error) {
        try {
          await discardUnclaimed();
        } catch (saveError) {
          console.error("Server account cleanup failed:", saveError);
        }
        send(socket, {
          type: "error",
          message: "Unable to process server request",
        });
        socket.close(1011, "Server request failed");
      }
    };
    socket.on("message", (bytes, binary) => {
      if (socket.readyState !== WebSocket.OPEN) return;
      if (receiveOrdinal === Number.MAX_SAFE_INTEGER) return reject(socket);
      const ordinal = ++receiveOrdinal;
      const now = Date.now();
      const arrival = clock();
      client.applicationTime = now;
      if (now - client.window >= 1000) {
        client.window = now;
        client.messages = 0;
      }
      if (binary || (commandWire ? !client.budget(arrival) : ++client.messages > 120)) return reject(socket);
      let message;
      try {
        message = JSON.parse(bytes.toString());
      } catch {
        return reject(socket);
      }
      if (!message || typeof message !== "object" || Array.isArray(message))
        return reject(socket);
      if (commandWire) {
        const parsed = engine.parseClientMessage(message);
        if (!parsed) {
          send(socket, { v: 2, type: "error", code: message.v !== 2 ? "version" : "protocol" });
          return reject(socket);
        }
        if (parsed.type !== "join") {
          if (!client.account || !client.wire) return reject(socket);
          client.wire.receive(parsed, ordinal, arrival);
          return;
        }
        if (client.account || joins.has(socket)) return reject(socket);
        joins.set(socket, () => void handle({ type: "join", ...parsed.claim, username: parsed.username }, ordinal));
        return;
      }
      if (transient && message.type === "join") {
        if (client.account || joins.has(socket)) return reject(socket);
        // One queued attach per socket; the socket cap also bounds this queue.
        joins.set(socket, () => void handle(message, ordinal));
      } else if (transient && message.type === "pause") {
        if (
          !client.account || typeof message.paused !== "boolean" ||
          Object.keys(message).some((key) => !["type", "paused"].includes(key))
        ) return reject(socket);
        const release = message.paused || pauses.get(socket)?.release;
        client.paused = message.paused;
        pauses.set(socket, {
          release,
          apply: () => {
            if (!client.account) return;
            if (release) simulation.release(client.account.id);
            send(socket, { type: "paused", paused: message.paused });
          },
        });
      } else void handle(message, ordinal);
    });
  });
  const timers = [];
  let stepClock;
  if (!manual) {
    const timed = (kind, run) => {
      if (!profile) return run();
      const start = performance.now();
      try { return run(); }
      finally { profile({ kind, start, ms: performance.now() - start, tick: simulation.tick }); }
    };
    stepClock = createStepClock({ now: clock(), interval: 1000 / 30, step: () => timed("step", step) });
    timers.push(setInterval(() => stepClock.observe(clock()), 10));
    timers.push(setInterval(() => timed("publish", () => {
      if (commandWire) {
        publish(publishGroup);
        publishGroup = (publishGroup + 1) % publishGroups;
      } else publish();
    }), commandWire ? 100 / publishGroups : 100));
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
    get timing() { return stepClock?.stats; },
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
      if (commandWire) detachSeats(clock());
      const finalSave = save();
      flushSave();
      await finalSave;
    },
  };
};
