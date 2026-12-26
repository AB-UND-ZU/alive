const { WebSocket } = require("ws");
const { isDeepStrictEqual } = require("node:util");

const hardBytes = 256 * 1024;
const beforeStateBytes = 128 * 1024;
const envelopeBytes = 64 * 1024;
const fullBytes = 2 * 1024 * 1024;
const fullParts = 64;
const mapBytes = 384 * 1024;
const mapParts = 16;
const controlBytesMax = 64 * 1024;
const windowSize = 4;
const stateCompressionBytes = exports.stateCompressionBytes = 1024;
const partHeaderBytes = Buffer.byteLength(JSON.stringify({ v: 2, type: "fullPart",
  view: Number.MAX_SAFE_INTEGER, rev: 0, tick: Number.MAX_SAFE_INTEGER,
  part: fullParts - 1, parts: fullParts, bytes: fullBytes, data: "" }));

const mapHeaderBytes = Buffer.byteLength(JSON.stringify({ v: 2, type: "mapPart",
  view: Number.MAX_SAFE_INTEGER, atRev: Number.MAX_SAFE_INTEGER,
  mapRev: Number.MAX_SAFE_INTEGER, part: mapParts - 1, parts: mapParts, bytes: mapBytes, data: "" }));

const splitBody = (graph, bytesMax = fullBytes, partsMax = fullParts, header = partHeaderBytes) => {
  const body = Buffer.from(JSON.stringify(graph));
  if (body.length > bytesMax) return;
  const chunks = [];
  for (let start = 0; start < body.length;) {
    let end = start;
    let size = header;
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
  if (chunks.length > partsMax) return;
  return { bytes: body.length, chunks };
};

const stateBody = (frame, actor, full) => ({
  snapshot: frame.snapshot,
  removed: frame.removed ?? [],
  removedComponents: frame.removedComponents ?? [],
  cells: frame.cells ?? (full ? [] : null),
  visibleCells: frame.visibleCells ?? (full ? [] : null),
  ...(frame.sight ? { sight: frame.sight } : {}),
  ...(frame.clocks?.length ? { clocks: frame.clocks } : {}),
  motion: frame.motion,
  events: [
    ...frame.sounds.filter((event) => event.source?.owner === undefined || event.source.owner === actor)
      .map(({ id, tick, time, ...event }) => ({ kind: "sound", id, tick, event })),
    ...(frame.effects ?? []),
  ].sort((a, b) => a.id - b.id).slice(-256),
});

const dialogTiming = (before, after) => {
  if (!before || !after) return;
  const keys = Object.keys(after);
  if (keys.length !== Object.keys(before).length) return;
  const patch = {};
  for (const key of keys) {
    if (!Object.hasOwn(before, key)) return;
    if (Object.is(before[key], after[key])) continue;
    if (key !== "timestamp" && key !== "active" && key !== "lengthOffset" && key !== "orientation") return;
    patch[key] = after[key];
  }
  return patch;
};

// Reuse the exact children of the last sent sequence. A retained dialog can
// update scalar timing without resending the glyphs it shares with initialArgs.
const sequenceClocks = (saved, next) => {
  if (!saved?.states || !next?.states || Object.keys(saved).length !== 1 || Object.keys(next).length !== 1)
    return;
  const keys = Object.keys(next.states);
  if (keys.length !== Object.keys(saved.states).length) return;
  const clocks = [];
  for (const key of keys) {
    if (!Object.hasOwn(saved.states, key)) return;
    const before = saved.states[key], after = next.states[key];
    if (before === after) continue;
    if (!before || !after || !Number.isFinite(before.elapsed) || !Number.isFinite(after.elapsed)) return;
    const fields = Object.keys(after);
    if (fields.length !== Object.keys(before).length) return;
    let timing;
    for (const name of fields) {
      if (!Object.hasOwn(before, name)) return;
      if (name === "elapsed" || Object.is(before[name], after[name])) continue;
      if (name !== "args" || key !== "dialog" || before.name !== "dialogText" || after.name !== "dialogText" ||
          !(timing = dialogTiming(before.args, after.args))) return;
    }
    if (timing && Object.keys(timing).length) clocks.push([key, after.elapsed, timing]);
    else if (!Object.is(before.elapsed, after.elapsed)) clocks.push([key, after.elapsed]);
  }
  return clocks;
};

const diffRecord = (saved, components, compared) => {
  let matches = compared.get(saved);
  if (!matches) compared.set(saved, matches = new WeakMap());
  let diff = matches.get(components);
  if (diff) return diff;
  const changed = {};
  const removed = [];
  let clocks;
  for (const key of Object.keys(components)) {
    if (Object.is(components[key], saved[key])) continue;
    if (key === "SEQUENCABLE" && (clocks = sequenceClocks(saved[key], components[key]))) continue;
    if (!isDeepStrictEqual(components[key], saved[key])) changed[key] = components[key];
  }
  for (const key of Object.keys(saved))
    if (!Object.hasOwn(components, key)) removed.push(key);
  diff = { changed, removed, clocks };
  matches.set(components, diff);
  return diff;
};

const deltaFrame = (before, frame, compared) => {
  const previous = new Map(before.snapshot.entities);
  const removedComponents = [];
  const clocks = [];
  const entities = frame.snapshot.entities.flatMap(([id, components]) => {
    const saved = previous.get(id);
    previous.delete(id);
    if (!saved) return [[id, components]];
    if (components === saved) return [];
    const { changed, removed, clocks: ticks } = diffRecord(saved, components, compared);
    if (removed.length) removedComponents.push([id, removed]);
    if (ticks) for (const tick of ticks) clocks.push([id, ...tick]);
    return Object.keys(changed).length ? [[id, changed]] : [];
  });
  let visibleCells, sight;
  if (!isDeepStrictEqual(before.visibleCells, frame.visibleCells)) {
    const previousSight = new Set(before.visibleCells);
    const currentSight = new Set(frame.visibleCells);
    const hidden = before.visibleCells.filter(cell => !currentSight.has(cell));
    const revealed = frame.visibleCells.filter(cell => !previousSight.has(cell));
    // Keep using a complete mask for large changes and dense ranges.
    if (hidden.length + revealed.length < frame.visibleCells.length / 4) {
      if (hidden.length || revealed.length) sight = [hidden, revealed];
    } else visibleCells = frame.visibleCells;
  }
  return {
    ...frame,
    snapshot: { ...frame.snapshot, entities },
    removed: [...previous.keys()],
    removedComponents,
    clocks,
    cells: isDeepStrictEqual(before.cells, frame.cells) ? undefined : frame.cells,
    visibleCells,
    sight,
    sounds: frame.sounds.filter(({ tick }) => tick > before.sequence),
    effects: frame.effects?.filter(({ tick }) => tick > before.sequence),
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
  const fail = (code, phase) => {
    if (socket.readyState !== WebSocket.OPEN) return;
    if (code === "slow") {
      const oldest = view?.unapplied[0];
      observe?.({ kind: "state-stall", conn, view: view?.number, phase, tick: simulation.tick,
        buffered: socket.bufferedAmount, pending: view?.unapplied.length, writing,
        oldest: oldest?.rev, age: oldest && clock() - oldest.at });
    }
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
      fail("slow", "buffer");
      return false;
    }
    if (!state) controlBytes += size;
    // ws skips small messages by threshold only in no-context mode. Keep the
    // same floor when a peer negotiated context reuse, and never compress control.
    const compress = state && size >= stateCompressionBytes;
    socket.send(json, { compress }, (error) => {
      if (!state) controlBytes -= size;
      if (error) socket.terminate();
      callback?.(error);
    });
    return true;
  };
  let ownerChanged = false;
  const commands = simulation.openCommands(id, conn, ledger, (message) => {
    if (message.type === "outcome" && message.commitTick !== null) ownerChanged = true;
    send(message);
  }, nextScope);
  const reset = (why) => {
    commands.setReady(false);
    pendingReset = why;
    if (view) view.full = view.map = undefined;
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
  const pumpMap = () => {
    if (!view?.map || socket.readyState !== WebSocket.OPEN) return;
    const { map, number } = view;
    while (writing < windowSize && map.next < map.chunks.length && socket.bufferedAmount < beforeStateBytes) {
      const part = map.next++;
      writing++;
      if (!send({ type: "mapPart", view: number, atRev: map.atRev, mapRev: map.rev,
        parts: map.chunks.length, bytes: map.bytes, data: map.chunks[part], part,
      }, true, (error) => {
        writing--;
        if (!error) pumpMap();
      })) { writing--; break; }
    }
    if (map.next === map.chunks.length) view.map = undefined;
  };
  const publishMap = (now) => {
    const map = simulation.mapProjection(id);
    if (map !== view.mapSource) {
      view.mapSource = map;
      const parts = map && splitBody(map, mapBytes, mapParts, mapHeaderBytes);
      view.map = parts && { ...parts, atRev: view.sent, rev: ++view.mapRev, next: 0, at: now };
    }
    if (view.map && now - view.map.at >= 3000) view.map = undefined;
    pumpMap();
  };
  return {
    welcome(token) {
      send({ type: "welcome", id, conn, ...(token ? { token } : {}), resumed: !token });
    },
    receive(message, ordinal, now) {
      if (message.type === "cmd") {
        if (!commands.receive(message, ordinal, now)) fail("protocol");
      } else if (message.type === "hold") commands.renew(message, now);
      else if (message.type === "ping") send({ type: "pong", tick: simulation.tick });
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
    publish(compared = new WeakMap(), interval = 0) {
      if (socket.readyState !== WebSocket.OPEN) return;
      const actor = simulation.actorId(id);
      if (actor === undefined) return fail("unavailable");
      if (view && view.scope !== commands.scope) reset("transfer");
      const now = clock();
      if (view?.unapplied.length && now - view.unapplied[0].at >= 4500) return fail("slow", "apply");
      if (pendingReset) {
        // An obsolete full may still have queued parts. Let those writes
        // drain within the same deadline; don't queue another full over them.
        if (socket.bufferedAmount >= beforeStateBytes) return;
        const frame = simulation.frame(id, true, true);
        const full = splitBody(engine.encodeWireState(stateBody(frame, actor, true)));
        if (!full) return fail("full");
        const number = nextView();
        axesEpoch = commands.axesEpoch;
        view = { number, scope: commands.scope, tick: frame.sequence, publishedAt: now,
          full: { ...full, next: 0 }, previous: frame, applied: -1, sent: 0,
          unapplied: [{ rev: 0, at: now }], mapRev: 0 };
        send({ type: "reset", view: number, scope: view.scope, axesEpoch, actor,
          realm: frame.realm, tick: frame.sequence, reason: pendingReset });
        pendingReset = undefined;
      }
      if (view.full) return pump();
      // A socket can have spare ACK slots but a stalled write/compressor.
      // Keep only the newest dirty state until the in-progress write drains.
      if (view.writingDelta || view.sent - view.applied >= windowSize ||
          socket.bufferedAmount >= beforeStateBytes) return;
      if (view.previous.sequence >= simulation.tick) return publishMap(now);
      // Quiet state follows the world tick. New owner movement feedback can
      // settle prediction early; repeating a known block need not rebuild the view.
      // New Map rows must wait for the state that contains their popup or zoom.
      const age = now - view.publishedAt;
      if (!ownerChanged && age < interval &&
          !(age >= 100 && simulation.nearbyActivity(id, view.previous.sequence, view.previous.cells))) {
        const motion = simulation.motion(id), previous = view.previous.motion;
        if (motion?.tick === previous?.tick) return;
        if (motion?.result === "blocked" && previous?.result === "blocked" &&
            motion.axisSeq === previous.axisSeq) {
          const before = view.previous.snapshot.entities.find(([entity]) => entity === actor)?.[1].POSITION;
          const position = simulation.worldFor(id)?.getEntityById(actor)?.POSITION;
          if (before && position && before.x === position.x && before.y === position.y) return;
        }
      }
      const frame = simulation.frame(id, true, true);
      const body = stateBody(deltaFrame(view.previous, frame, compared), actor, false);
      const data = engine.encodeWireState(body);
      const base = view.sent, rev = base + 1;
      const current = view;
      current.writingDelta = true;
      if (send({ type: "delta", view: current.number, base, rev, tick: frame.sequence, data }, true, () => {
        current.writingDelta = false;
      })) {
        view.sent = rev;
        view.publishedAt = now;
        view.previous = frame;
        ownerChanged = false;
        view.unapplied.push({ rev, at: now });
        publishMap(now);
      } else if (socket.readyState === WebSocket.OPEN) {
        reset("repair");
      }
    },
  };
};
