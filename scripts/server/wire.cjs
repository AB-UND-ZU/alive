const { WebSocket } = require("ws");

const hardBytes = 256 * 1024;
const beforeStateBytes = 128 * 1024;
const envelopeBytes = 64 * 1024;
const fullBytes = 2 * 1024 * 1024;
const fullParts = 64;

const splitFull = (graph) => {
  const body = Buffer.from(JSON.stringify(graph));
  if (body.length > fullBytes) return;
  const chunks = [];
  for (let start = 0; start < body.length;) {
    let end = Math.min(start + 32 * 1024 - 128, body.length);
    while (end < body.length && (body[end] & 0xC0) === 0x80) end--;
    chunks.push(body.toString("utf8", start, end));
    start = end;
  }
  if (chunks.length > fullParts) return;
  return { bytes: body.length, chunks };
};

const stateBody = (frame, actor, full) => ({
  snapshot: frame.snapshot,
  removed: frame.removed ?? [],
  removedComponents: frame.removedComponents ?? [],
  cells: frame.cells ?? (full ? [] : null),
  visibleCells: frame.visibleCells ?? (full ? [] : null),
  motion: frame.motion,
  events: frame.sounds.filter((event) => event.source?.owner === undefined || event.source.owner === actor)
    .slice(-256).map(({ id, tick, time, ...event }) => ({ kind: "sound", id, tick: tick ?? frame.sequence, event })),
});

/** An attached socket owns one command binding and one replication lineage. */
exports.createWirePeer = ({ socket, simulation, id, conn, ledger, engine, nextView, clock, reason }) => {
  let view, axesEpoch;
  let pendingReset = reason;
  let writing = false;
  const statusBudget = engine.createBudget(2, 2);
  const repairBudget = engine.createBudget(1, 2);
  const fail = (code) => {
    if (socket.readyState !== WebSocket.OPEN) return;
    if (socket.bufferedAmount < beforeStateBytes)
      socket.send(JSON.stringify({ v: 2, type: "error", code }), { compress: false });
    socket.close(code === "slow" || code === "full" ? 1013 : 1008, code);
  };
  const send = (message, state = false, callback) => {
    if (socket.readyState !== WebSocket.OPEN) return false;
    const json = JSON.stringify({ v: 2, ...message });
    const size = Buffer.byteLength(json);
    if (state && size > envelopeBytes) return false;
    if (socket.bufferedAmount + size > hardBytes) {
      fail("slow");
      return false;
    }
    socket.send(json, { compress: state }, callback);
    return true;
  };
  const commands = simulation.openCommands(id, conn, ledger, send);
  const pump = () => {
    if (!view?.full || writing || socket.readyState !== WebSocket.OPEN) return;
    if (socket.bufferedAmount >= beforeStateBytes) return;
    const { full, number: current, tick } = view;
    if (full.next >= full.chunks.length) return;
    const part = full.next++;
    writing = true;
    if (!send({ type: "fullPart", view: current, rev: 0, tick, part,
      parts: full.chunks.length, bytes: full.bytes, data: full.chunks[part],
    }, true, (error) => {
      writing = false;
      if (error) socket.terminate();
      else pump();
    })) {
      writing = false;
      fail("full");
    }
  };
  return {
    welcome(token) {
      send({ type: "welcome", id, conn, ...(token ? { token } : {}), resumed: !token });
    },
    receive(message, ordinal, now) {
      if (message.type === "cmd") {
        if (!commands.receive(message, ordinal, now)) fail("protocol");
      } else if (message.type === "ping") send({ type: "pong", tick: simulation.tick });
      else if (message.type === "status") {
        if (!statusBudget(now)) return;
        for (const key of message.keys) send(ledger.lookup(key, now));
      } else if (message.type === "applied") {
        if (!view || message.view !== view.number) return;
        if (message.rev !== 0 || view.full && view.full.next !== view.full.chunks.length) return fail("protocol");
        view.full = undefined;
        commands.setReady(true);
      } else if (message.type === "resync") {
        if (!view || message.view !== view.number || !repairBudget(now)) return;
        commands.setReady(false);
        pendingReset = "repair";
        view.full = undefined;
      } else fail("protocol");
    },
    afterStep() {
      if (!view || view.scope !== commands.scope) return;
      if (commands.axesEpoch !== axesEpoch) {
        axesEpoch = commands.axesEpoch;
        send({ type: "axesReset", scope: commands.scope, axesEpoch, tick: simulation.tick });
      }
    },
    publish() {
      if (socket.readyState !== WebSocket.OPEN) return;
      const actor = simulation.actorId(id);
      if (actor === undefined) return fail("unavailable");
      if (view && view.scope !== commands.scope) pendingReset = "transfer";
      if (pendingReset) {
        const frame = simulation.frame(id, true);
        const full = splitFull(engine.encodeState(stateBody(frame, actor, true)));
        if (!full) return fail("full");
        const number = nextView();
        axesEpoch = commands.axesEpoch;
        view = { number, scope: commands.scope, tick: frame.sequence, full: { ...full, next: 0 }, started: clock() };
        send({ type: "reset", view: number, scope: view.scope, axesEpoch, actor,
          realm: frame.realm, tick: frame.sequence, reason: pendingReset });
        pendingReset = undefined;
      }
      if (view?.full && clock() - view.started >= 3000) return fail("slow");
      pump();
    },
  };
};
