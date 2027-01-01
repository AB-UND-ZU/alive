const { parentPort: parent, workerData } = require("node:worker_threads");
const { WebSocketServer, WebSocket } = require("ws");
const { host, port, maxPlayers, engine, customClock } = workerData;
const { createMessageReader, commandBytes, stateCompressionBytes } = require(engine);

const server = new WebSocketServer({
  host, port, autoPong: !workerData.manual, maxPayload: commandBytes,
  perMessageDeflate: {
    threshold: stateCompressionBytes, clientNoContextTakeover: true,
    concurrencyLimit: 4, zlibDeflateOptions: { level: 1 },
  },
});
const connections = new Map();
let serial = 0, ordinal = 0, tick = 0, phaseAt;
const control = (client, body) => {
  const data = JSON.stringify(body);
  const size = Buffer.byteLength(data);
  if (client.controls + size > 65536 || client.socket.bufferedAmount + size > 262144)
    return client.socket.close(1013, "slow");
  client.controls += size;
  client.socket.send(data, { compress: false }, () => { client.controls -= size; });
};
server.on("listening", () => parent.postMessage({ address: server.address() }));
server.on("connection", socket => {
  if (connections.size >= maxPlayers + 6) return socket.close(1013, "Server full");
  const key = ++serial;
  const client = { socket, controls: 0, queued: 0, alive: Date.now(), joined: false };
  connections.set(key, client);
  const read = createMessageReader();
  parent.postMessage({ key, event: "open" });
  socket.on("error", () => socket.terminate());
  // A manual driver uses a WebSocket ping as a delivery barrier before
  // advancing its virtual clock. Production heartbeat handling is local.
  if (workerData.manual) socket.on("ping", bytes => parent.postMessage({ key, event: "barrier", bytes }));
  socket.on("pong", () => { client.alive = Date.now(); });
  socket.on("close", () => {
    connections.delete(key);
    parent.postMessage({ key, event: "close" });
  });
  socket.on("message", (data, binary) => {
    const arrival = performance.now();
    const order = ++ordinal;
    if (socket.readyState !== WebSocket.OPEN) return;
    const message = binary ? "protocol" : read(data.toString(), arrival);
    if (message === "busy" || client.queued >= 64) return socket.close(1013, "Input burst");
    if (typeof message === "string") {
      control(client, { type: "error", code: message });
      return socket.close(1008, "Invalid or unavailable session");
    }
    if (!customClock && client.joined && message.type === "ping") {
      const phase = arrival - phaseAt;
      return control(client, { type: "pong", id: message.id, tick,
        phase: phase >= 0 && phase < 1000 / 30 ? phase : undefined });
    }
    client.queued++;
    parent.postMessage({ key, event: "message", message, arrival, order });
  });
});
const heartbeat = setInterval(() => {
  for (const client of connections.values()) {
    if (Date.now() - client.alive > (client.joined ? 15000 : 5000)) client.socket.terminate();
    else client.socket.ping();
  }
}, 5000);

parent.on("message", packet => {
  if (packet.stop) {
    clearInterval(heartbeat);
    for (const { socket } of connections.values()) socket.terminate();
    server.close(() => parent.close());
    return;
  }
  if (packet.tick !== undefined) {
    tick = packet.tick;
    phaseAt = packet.phaseAt;
    return;
  }
  const { key, credit, message, close, data, compress, write } = packet;
  const client = connections.get(key);
  if (!client) return;
  const { socket } = client;
  if (credit) client.queued -= credit;
  if (close) return socket.close(...close);
  if (socket.readyState !== WebSocket.OPEN) return;
  if (packet.pong) return socket.pong(packet.pong);
  if (message) {
    if (message.type === "welcome") client.joined = true;
    control(client, message);
  }
  if (data) {
    if (socket.bufferedAmount + Buffer.byteLength(data) > 262144) return socket.close(1013, "slow");
    if (data.startsWith('{"type":"welcome"')) client.joined = true;
    socket.send(data, { compress }, error => {
      if (error) return socket.terminate();
      parent.postMessage({ key, write });
    });
  }
});
