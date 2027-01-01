const { EventEmitter, once } = require("node:events");
const { Worker } = require("node:worker_threads");

// WebSocket parsing, ping replies, JSON output and zlib stay on the socket
// loop, even while a large view is being built on another thread.
exports.listen = async (options, connect) => {
  const thread = new Worker(require.resolve("./sockets.cjs"), { workerData: options });
  const sockets = new Map();
  const post = packet => thread.postMessage(packet);
  const [ready] = await once(thread, "message");
  let stopping = false;
  thread.on("message", ({ key, event, message, arrival, order, write, bytes }) => {
    if (event === "open") {
      const socket = new EventEmitter();
      let next = 0;
      const pending = new Map();
      Object.assign(socket, {
        key, readyState: 1, bufferedAmount: 0,
        control: message => post({ key, message }),
        send(data, { compress }, done) {
          const write = ++next, size = Buffer.byteLength(data);
          socket.bufferedAmount += size;
          const delta = data.startsWith('{"type":"delta"');
          if (delta) queueMicrotask(done);
          pending.set(write, () => {
            socket.bufferedAmount -= size;
            if (!delta) done();
          });
          post({ key, write, data, compress });
        },
        complete(write) {
          pending.get(write)?.();
          pending.delete(write);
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
    if (event === "barrier") return post({ key, pong: bytes });
    if (write) return socket.complete(write);
    if (event === "close") {
      sockets.delete(key);
      socket.readyState = 3;
      socket.emit("close");
    } else if (event === "message") {
      post({ key, credit: 1 });
      socket.emit("message", message, arrival, order);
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
    update(tick, phase) { post({ tick, phaseAt: phase === undefined ? undefined : performance.now() - phase }); },
    async close() {
      stopping = true;
      if (thread.threadId === -1) return;
      const closed = once(thread, "exit");
      post({ stop: true });
      await closed;
    },
  };
};
