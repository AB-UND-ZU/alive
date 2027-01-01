const { EventEmitter, once } = require("node:events");
const { Worker } = require("node:worker_threads");

// WebSocket parsing, ping replies, JSON output and zlib stay on the socket
// loop, even while a large view is being built on another thread.
exports.listen = async (options, connect, dispatch, cutoff) => {
  const thread = new Worker(require.resolve("./sockets.cjs"), { workerData: options });
  const sockets = new Map();
  const post = packet => thread.postMessage(packet);
  const [ready] = await once(thread, "message");
  let stopping = false, updates = 0, pending;
  // Hints are disposable. Keep a single successor and carry forward every
  // changed visibility mask before replacing its list of committed actions.
  const update = packet => {
    if (updates < 4) {
      updates++;
      post(packet);
      return;
    }
    if (pending) {
      const masks = new Map(pending.signals.masks.map(mask => [mask.scope, mask]));
      for (const mask of packet.signals.masks) masks.set(mask.scope, mask);
      packet.signals.masks = [...sockets.values()].flatMap(socket =>
        masks.has(socket.scope) ? [masks.get(socket.scope)] : []);
    }
    pending = packet;
  };
  thread.on("message", ({ key, event, message, arrival, order, scope, bytes }) => {
    if (event === "cutoff") return cutoff(arrival);
    if (event === "updated") {
      updates--;
      if (pending) update(pending);
      pending = undefined;
      return;
    }
    if (event === "open") {
      const socket = new EventEmitter();
      Object.assign(socket, {
        key, readyState: 1, bufferedAmount: 0,
        control: message => post({ key, message }),
        fence(scope) {
          socket.scope = scope;
          post({ key, scope });
        },
        close(code, reason) {
          socket.readyState = 2;
          post({ key, close: [code, reason] });
        },
        terminate: () => socket.close(1011, "Write failed"),
      });
      sockets.set(key, socket);
      connect(socket);
      return;
    }
    const socket = sockets.get(key);
    if (!socket) return;
    if (event === "reset") return dispatch(arrival, () => socket.emit("reset", scope), false);
    if (event === "barrier") return post({ key, pong: bytes });
    if (event === "close") {
      sockets.delete(key);
      dispatch(arrival, () => { socket.readyState = 3; socket.emit("close"); }, true);
    } else if (event === "message") {
      dispatch(arrival, () => {
        post({ key, credit: 1 });
        socket.emit("message", message, arrival, order, scope);
      }, message.type === "cmd" || message.type === "join");
    }
  });
  thread.on("error", error => console.error("Socket worker failed", error));
  thread.on("exit", () => {
    for (const socket of sockets.values()) socket.emit("close");
    sockets.clear();
    if (!stopping) console.error("Socket worker stopped");
  });
  return {
    thread, address: ready.address,
    seal() { post({ seal: true }); },
    update(tick, origin, next, signals, at) { update({ tick, origin, next, signals, at }); },
    async close() {
      stopping = true;
      if (thread.threadId === -1) return;
      const closed = once(thread, "exit");
      post({ stop: true });
      await closed;
    },
  };
};
