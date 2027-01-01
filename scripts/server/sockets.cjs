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
let publication;
let serial = 0, ordinal = 0, tick = 0, origin, next;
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
    parent.postMessage({ key, event: "close", arrival: performance.now() });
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
    if (!customClock && client.joined && message.type === "ping" && origin !== undefined) {
      const time = arrival - origin;
      return control(client, { type: "pong", id: message.id, tick,
        time, next, backlog: Math.max(0, time - next) });
    }
    client.queued++;
    const scope = message.type === "applied" && message.view === client.view &&
      message.rev === 0 && client.complete ? client.scope : undefined;
    parent.postMessage({ key, event: "message", message, arrival, order, scope });
  });
});
const heartbeat = setInterval(() => {
  for (const client of connections.values()) {
    if (Date.now() - client.alive > (client.joined ? 15000 : 5000)) client.socket.terminate();
    else client.socket.ping();
  }
}, 5000);

parent.on("message", packet => {
  if (packet.seal) return parent.postMessage({ event: "cutoff", arrival: performance.now() });
  if (packet.publication) {
    publication?.close();
    const source = publication = packet.publication;
    source.on("message", ({ key, scope, close, data, compress, write }) => {
      const client = connections.get(key);
      const ack = () => source.postMessage({ key, write });
      if (source !== publication || !client || scope !== client.scope) return ack();
      const { socket } = client;
      if (close) return socket.close(...close);
      if (socket.readyState !== WebSocket.OPEN) return;
      if (socket.bufferedAmount + Buffer.byteLength(data) > 262144) return socket.close(1013, "slow");
      if (data.startsWith('{"type":"reset"')) {
        const reset = JSON.parse(data);
        client.view = reset.view;
        client.actor = reset.actor;
        client.realm = reset.realm;
        client.from = reset.tick;
        // Order the reset with subsequent input and the complete scene ACK.
        parent.postMessage({ key, event: "reset", scope, arrival: performance.now() });
        client.complete = false;
      } else if (data.startsWith('{"type":"fullPart"') && !client.complete) {
        const part = JSON.parse(data);
        if (part.view === client.view && part.part === part.parts - 1) client.complete = true;
      }
      socket.send(data, { compress }, error => error ? socket.terminate() : ack());
    });
    return;
  }
  if (packet.stop) {
    publication?.close();
    clearInterval(heartbeat);
    for (const { socket } of connections.values()) socket.terminate();
    server.close(() => parent.close());
    return;
  }
  if (packet.tick !== undefined) {
    tick = packet.tick;
    origin = packet.origin;
    next = packet.next;
    const { masks, scenes, commit, epoch, time } = packet.signals;
    const updates = new Map(masks.map(mask => [mask.scope, mask]));
    for (const client of connections.values()) {
      const mask = updates.get(client.scope);
      if (mask) client.mask = { ...mask, cells: new Set(mask.cells) };
      const current = client.mask;
      if (!current || !client.complete || client.realm !== current.realm ||
          client.actor !== current.actor || tick <= client.from ||
          client.socket.readyState !== WebSocket.OPEN || client.socket.bufferedAmount > 131072) continue;
      const scene = scenes.find(group => group.realm === current.realm);
      if (!scene?.rows.length) continue;
      const visible = current.cells;
      const rows = scene.rows.filter(row =>
        (row.actor === client.actor || visible.has(row.origin)) &&
        (visible.has(row.cell) || (row.actor === client.actor && row.kind === "move"))).slice(0, 64);
      if (!rows.length || client.controls > 32768) continue;
      control(client, { type: "hint", view: client.view, scope: client.scope, tick, commit, epoch, time, rows });
      if (workerData.metrics) parent.postMessage({ metrics: { enqueueMs: performance.now() - packet.at } });
    }
    parent.postMessage({ event: "updated" });
    return;
  }
  const { key, credit, message, close, scope } = packet;
  const client = connections.get(key);
  if (!client) return;
  const { socket } = client;
  if (credit) client.queued -= credit;
  if (scope !== undefined) {
    client.scope = scope;
    client.mask = undefined;
    client.complete = false;
  }
  if (close) return socket.close(...close);
  if (socket.readyState !== WebSocket.OPEN) return;
  if (packet.pong) return socket.pong(packet.pong);
  if (message) {
    if (message.type === "welcome") client.joined = true;
    control(client, message);
  }

});
