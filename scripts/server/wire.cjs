const { WebSocket } = require("ws");
const { isDeepStrictEqual } = require("node:util");

const hardBytes = 256 * 1024;
const beforeStateBytes = 128 * 1024;
const envelopeBytes = 64 * 1024;
const fullBytes = 2 * 1024 * 1024;
const fullParts = 64;
const controlBytesMax = 64 * 1024;
const windowSize = 4;
const partHeaderBytes = Buffer.byteLength(JSON.stringify({ v: 2, type: "fullPart",
  view: Number.MAX_SAFE_INTEGER, rev: 0, tick: Number.MAX_SAFE_INTEGER,
  part: fullParts - 1, parts: fullParts, bytes: fullBytes, data: "" }));

const splitFull = (graph) => {
  const body = Buffer.from(JSON.stringify(graph));
  if (body.length > fullBytes) return;
  const chunks = [];
  for (let start = 0; start < body.length;) {
    let end = start;
    let size = partHeaderBytes;
    // The body is already JSON, so only its quotes and backslashes add
    // another byte when embedded in the envelope's data string.
    while (end < body.length) {
      const byte = body[end];
      size += byte === 0x22 || byte === 0x5C ? 2 : 1;
      if (size > envelopeBytes) break;
      end++;
    }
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
    .slice(-256).map(({ id, tick, time, ...event }) => ({ kind: "sound", id, tick, event })),
});

const deltaFrame = (before, frame) => {
  const previous = new Map(before.snapshot.entities);
  const removedComponents = [];
  const entities = frame.snapshot.entities.flatMap(([id, components]) => {
    const saved = previous.get(id);
    previous.delete(id);
    if (!saved) return [[id, components]];
    const changed = Object.fromEntries(Object.entries(components).filter(
      ([key, value]) => !isDeepStrictEqual(value, saved[key])
    ));
    const removed = Object.keys(saved).filter((key) => !Object.hasOwn(components, key));
    if (removed.length) removedComponents.push([id, removed]);
    return Object.keys(changed).length ? [[id, changed]] : [];
  });
  return {
    ...frame,
    snapshot: { ...frame.snapshot, entities },
    removed: [...previous.keys()],
    removedComponents,
    cells: isDeepStrictEqual(before.cells, frame.cells) ? undefined : frame.cells,
    visibleCells: isDeepStrictEqual(before.visibleCells, frame.visibleCells) ? undefined : frame.visibleCells,
    sounds: frame.sounds.filter(({ tick }) => tick > before.sequence),
  };
};

/** An attached socket owns one command binding and one replication lineage. */
exports.createWirePeer = ({ socket, simulation, id, conn, ledger, engine, nextView, nextScope, clock, reason, observe }) => {
  let view, axesEpoch;
  let pendingReset = reason;
  let writing = 0;
  let controlBytes = 0;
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
    if (state && size > envelopeBytes) {
      observe?.({ kind: "state-limit", type: message.type, bytes: size, tick: message.tick });
      return false;
    }
    if (socket.bufferedAmount + size > hardBytes || (!state && controlBytes + size > controlBytesMax)) {
      fail("slow");
      return false;
    }
    if (!state) controlBytes += size;
    socket.send(json, { compress: state }, (error) => {
      if (!state) controlBytes -= size;
      if (error) socket.terminate();
      callback?.(error);
    });
    return true;
  };
  const commands = simulation.openCommands(id, conn, ledger, send, nextScope);
  const reset = (why) => {
    commands.setReady(false);
    pendingReset = why;
    if (view) view.full = undefined;
  };
  const pump = () => {
    if (!view?.full || socket.readyState !== WebSocket.OPEN) return;
    const { full, number: current, tick } = view;
    // Keep a small pipeline instead of paying a write callback for each part.
    while (writing < windowSize && full.next < full.chunks.length && socket.bufferedAmount < beforeStateBytes) {
      const part = full.next++;
      writing++;
      if (!send({ type: "fullPart", view: current, rev: 0, tick, part,
        parts: full.chunks.length, bytes: full.bytes, data: full.chunks[part],
      }, true, (error) => {
        writing--;
        if (!error) pump();
      })) {
        writing--;
        return fail("full");
      }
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
        if (!view || pendingReset || message.view !== view.number || message.rev <= view.applied) return;
        if (message.rev > view.sent || view.full && view.full.next !== view.full.chunks.length) return fail("protocol");
        view.full = undefined;
        view.applied = message.rev;
        view.unapplied = view.unapplied.filter(({ rev }) => rev > message.rev);
        commands.setReady(true);
      } else if (message.type === "resync") {
        if (!view || pendingReset || message.view !== view.number || !repairBudget(now)) return;
        if (message.rev !== null && message.rev > view.sent) return fail("protocol");
        reset("repair");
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
      if (view && view.scope !== commands.scope) reset("transfer");
      const now = clock();
      if (view?.unapplied.length && now - view.unapplied[0].at >= 3000) return fail("slow");
      if (pendingReset) {
        // An obsolete full may still have queued parts. Let those writes
        // drain within the same deadline; don't queue another full over them.
        if (socket.bufferedAmount >= beforeStateBytes) return;
        const frame = simulation.frame(id, true, true);
        const full = splitFull(engine.encodeWireState(stateBody(frame, actor, true)));
        if (!full) return fail("full");
        const number = nextView();
        axesEpoch = commands.axesEpoch;
        view = { number, scope: commands.scope, tick: frame.sequence,
          full: { ...full, next: 0 }, previous: frame, applied: -1, sent: 0,
          unapplied: [{ rev: 0, at: now }] };
        send({ type: "reset", view: number, scope: view.scope, axesEpoch, actor,
          realm: frame.realm, tick: frame.sequence, reason: pendingReset });
        pendingReset = undefined;
      }
      if (view.full) return pump();
      if (view.sent - view.applied >= windowSize ||
          socket.bufferedAmount >= beforeStateBytes || view.previous.sequence >= simulation.tick) return;
      const frame = simulation.frame(id, true, true);
      const body = stateBody(deltaFrame(view.previous, frame), actor, false);
      const data = engine.encodeWireState(body);
      const base = view.sent, rev = base + 1;
      if (send({ type: "delta", view: view.number, base, rev, tick: frame.sequence, data }, true)) {
        view.sent = rev;
        view.previous = frame;
        view.unapplied.push({ rev, at: now });
      } else if (socket.readyState === WebSocket.OPEN) {
        reset("repair");
      }
    },
  };
};
