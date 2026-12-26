import type { ClientMessage, ReplyChannel } from ".";
import { parseClientMessage, protocolVersion } from ".";
import { createBudget } from "../network/commandSession";
import type { createCommandLedger } from "../network/commandLedger";
import type { createHost } from "../network/host";
import { encodeWireState } from "../network/codec";
import { utf8Bytes } from "../network/networkState";

type Simulation = ReturnType<typeof createHost>;
type Frame = ReturnType<Simulation["frame"]>;
type Fields = Record<string, unknown>;
type Clock = [string, number, Fields?];
type Diff = { changed: Fields; removed: string[]; clocks?: Clock[] };
type Compared = WeakMap<Fields, WeakMap<Fields, Diff>>;
type Update = Omit<Frame, "visibleCells"> & {
  visibleCells?: number[];
  removed?: number[];
  removedComponents?: [number, string[]][];
  sight?: [number[], number[]];
  clocks?: [number, ...Clock][];
};
type Parts = { chunks: string[]; bytes: number; next: number };
type View = {
  number: number;
  scope: number;
  tick: number;
  publishedAt: number;
  full?: Parts;
  previous: Frame;
  applied: number;
  sent: number;
  unapplied: { rev: number; at: number }[];
  mapRev: number;
  mapSource?: object;
  map?: Parts & { atRev: number; rev: number; at: number };
  writingDelta?: boolean;
};

// Projected components are graphs of arrays, plain objects and primitives.
const equal = (a: unknown, b: unknown, seen = new WeakMap<object, object>()): boolean => {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object" ||
      Array.isArray(a) !== Array.isArray(b)) return false;
  if (seen.has(a)) return seen.get(a) === b;
  seen.set(a, b);
  const names = Object.keys(a);
  return names.length === Object.keys(b).length &&
    names.every(key => Object.hasOwn(b, key) && equal((a as Fields)[key], (b as Fields)[key], seen));
};

const hardBytes = 256 * 1024;
const beforeStateBytes = 128 * 1024;
const envelopeBytes = 64 * 1024;
const fullBytes = 2 * 1024 * 1024;
const fullParts = 64;
const mapBytes = 384 * 1024;
const mapParts = 16;
const controlBytesMax = 64 * 1024;
const windowSize = 4;
export const stateCompressionBytes = 1024;
const partHeaderBytes = utf8Bytes(JSON.stringify({ v: protocolVersion, type: "fullPart",
  view: Number.MAX_SAFE_INTEGER, rev: 0, tick: Number.MAX_SAFE_INTEGER,
  part: fullParts - 1, parts: fullParts, bytes: fullBytes, data: "" }));

const mapHeaderBytes = utf8Bytes(JSON.stringify({ v: protocolVersion, type: "mapPart",
  view: Number.MAX_SAFE_INTEGER, atRev: Number.MAX_SAFE_INTEGER,
  mapRev: Number.MAX_SAFE_INTEGER, part: mapParts - 1, parts: mapParts, bytes: mapBytes, data: "" }));

const splitBody = (graph: unknown, bytesMax = fullBytes, partsMax = fullParts, header = partHeaderBytes) => {
  const body = JSON.stringify(graph);
  const bytes = utf8Bytes(body);
  if (bytes > bytesMax) return;
  const chunks: string[] = [];
  let start = 0, size = header;
  for (let i = 0; i < body.length; i++) {
    // JSON in an envelope escapes quotes and backslashes a second time.
    const code = body.codePointAt(i)!;
    const width = code === 34 || code === 92 ? 2 :
      code < 128 ? 1 : code < 2048 ? 2 : code < 65536 ? 3 : 4;
    if (size + width > envelopeBytes) {
      chunks.push(body.slice(start, i));
      start = i;
      size = header;
    }
    size += width;
    if (code > 65535) i++;
  }
  chunks.push(body.slice(start));
  if (chunks.length > partsMax) return;
  return { bytes, chunks };
};

const stateBody = (frame: Update, actor: number, full: boolean) => ({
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

const dialogTiming = (before: Fields, after: Fields) => {
  if (!before || !after) return;
  const keys = Object.keys(after);
  if (keys.length !== Object.keys(before).length) return;
  const patch: Fields = {};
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
type SequenceData = { states: Record<string, Fields & { args: Fields; elapsed: number }> };
const sequenceClocks = (saved: SequenceData, next: SequenceData) => {
  if (!saved?.states || !next?.states || Object.keys(saved).length !== 1 || Object.keys(next).length !== 1)
    return;
  const keys = Object.keys(next.states);
  if (keys.length !== Object.keys(saved.states).length) return;
  const clocks: Clock[] = [];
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

const diffRecord = (saved: Fields, components: Fields, compared: Compared) => {
  let matches = compared.get(saved);
  if (!matches) compared.set(saved, matches = new WeakMap());
  let diff = matches.get(components);
  if (diff) return diff;
  const changed: Fields = {};
  const removed: string[] = [];
  let clocks;
  for (const key of Object.keys(components)) {
    if (Object.is(components[key], saved[key])) continue;
    if (key === "SEQUENCABLE" && (clocks = sequenceClocks(saved[key] as SequenceData, components[key] as SequenceData))) continue;
    if (!equal(components[key], saved[key])) changed[key] = components[key];
  }
  for (const key of Object.keys(saved))
    if (!Object.hasOwn(components, key)) removed.push(key);
  diff = { changed, removed, clocks };
  matches.set(components, diff);
  return diff;
};

const deltaFrame = (before: Frame, frame: Frame, compared: Compared): Update => {
  const previous = new Map(before.snapshot.entities);
  const removedComponents: [number, string[]][] = [];
  const clocks: [number, ...Clock][] = [];
  const entities = frame.snapshot.entities.flatMap<[number, Fields]>(([id, components]) => {
    const saved = previous.get(id);
    previous.delete(id);
    if (!saved) return [[id, components]];
    if (components === saved) return [];
    const { changed, removed, clocks: ticks } = diffRecord(saved, components, compared);
    if (removed.length) removedComponents.push([id, removed]);
    if (ticks) for (const tick of ticks) clocks.push([id, ...tick]);
    return Object.keys(changed).length ? [[id, changed]] : [];
  });
  let visibleCells, sight: Update["sight"];
  if (!equal(before.visibleCells, frame.visibleCells)) {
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
    cells: equal(before.cells, frame.cells) ? undefined : frame.cells,
    visibleCells,
    sight,
    sounds: frame.sounds.filter(({ tick }) => tick > before.sequence),
    effects: frame.effects?.filter(({ tick }) => tick > before.sequence),
  };
};

export const createMessageReader = () => {
  const budget = createBudget(120, 40);
  return (data: string, arrival: number) => {
    if (!budget(arrival)) return "busy";
    if (data.length > 4096 || utf8Bytes(data) > 4096) return "protocol";
    try {
      const value = JSON.parse(data);
      return parseClientMessage(value) ?? (value?.v === protocolVersion ? "protocol" : "version");
    } catch {
      return "protocol";
    }
  };
};

/** One command binding and one replication lineage per actor connection. */
export const createPeer = ({ channel, simulation, id, conn, ledger, nextView, nextScope, clock, reason, observe }: {
  channel: ReplyChannel;
  simulation: Simulation;
  id: string;
  conn: number;
  ledger: ReturnType<typeof createCommandLedger>;
  nextView: () => number;
  nextScope: () => number;
  clock: () => number;
  reason: "join" | "resume";
  observe?: (event: Fields) => void;
}) => {
  let view: View | undefined, axesEpoch: number | undefined;
  let pendingReset: typeof reason | "repair" | "transfer" | undefined = reason;
  let writing = 0;
  let controlBytes = 0;
  const statusBudget = createBudget(2, 2);
  const repairBudget = createBudget(1, 2);
  const fail = (code: string, phase?: string) => {
    if (!channel.open) return;
    if (code === "slow") {
      const oldest = view?.unapplied[0];
      observe?.({ kind: "state-stall", conn, view: view?.number, phase, tick: simulation.tick,
        buffered: channel.bufferedAmount, pending: view?.unapplied.length, writing,
        oldest: oldest?.rev, age: oldest && clock() - oldest.at });
    }
    if (channel.bufferedAmount < beforeStateBytes)
      channel.send(JSON.stringify({ v: protocolVersion, type: "error", code }), false, () => {});
    channel.close(code === "slow" || code === "full" ? 1013 : 1008, code);
  };
  const send = (message: Fields, state = false, callback?: (error?: Error) => void) => {
    if (!channel.open) return false;
    const json = JSON.stringify({ v: protocolVersion, ...message });
    const size = utf8Bytes(json);
    if (state && size > envelopeBytes) {
      observe?.({ kind: "state-limit", type: message.type, bytes: size, tick: message.tick });
      return false;
    }
    if (channel.bufferedAmount + size > hardBytes || (!state && controlBytes + size > controlBytesMax)) {
      fail("slow", "buffer");
      return false;
    }
    if (!state) controlBytes += size;
    // ws skips small messages by threshold only in no-context mode. Keep the
    // same floor when a peer negotiated context reuse, and never compress control.
    const compress = state && size >= stateCompressionBytes;
    channel.send(json, compress, (error) => {
      if (!state) controlBytes -= size;
      callback?.(error);
    });
    return true;
  };
  let ownerChanged = false;
  const commands = simulation.openCommands(id, conn, ledger, (message) => {
    if (message.type === "outcome" && message.commitTick !== null) ownerChanged = true;
    send(message);
  }, nextScope);
  const reset = (why: "repair" | "transfer") => {
    commands.setReady(false);
    pendingReset = why;
    if (view) view.full = view.map = undefined;
  };
  const wrotePart = (error?: Error) => {
    writing--;
    if (!error) pump();
  };
  const wroteMapPart = (error?: Error) => {
    writing--;
    if (!error) pumpMap();
  };
  const pump = () => {
    if (!view?.full || !channel.open) return;
    const { full, number: current, tick } = view;
    // Keep a small pipeline instead of paying a write callback for each part.
    while (writing < windowSize && full.next < full.chunks.length && channel.bufferedAmount < beforeStateBytes) {
      const part = full.next++;
      writing++;
      if (!send({ type: "fullPart", view: current, rev: 0, tick, part,
        parts: full.chunks.length, bytes: full.bytes, data: full.chunks[part],
      }, true, wrotePart)) {
        writing--;
        return fail("full");
      }
    }
  };
  const pumpMap = () => {
    if (!view?.map || !channel.open) return;
    const { map, number } = view;
    while (writing < windowSize && map.next < map.chunks.length && channel.bufferedAmount < beforeStateBytes) {
      const part = map.next++;
      writing++;
      if (!send({ type: "mapPart", view: number, atRev: map.atRev, mapRev: map.rev,
        parts: map.chunks.length, bytes: map.bytes, data: map.chunks[part], part,
      }, true, wroteMapPart)) { writing--; break; }
    }
    if (map.next === map.chunks.length) view.map = undefined;
  };
  const publishMap = (now: number) => {
    if (!view) return;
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
    welcome(token?: string) {
      send({ type: "welcome", id, conn, ...(token ? { token } : {}), resumed: !token });
    },
    receive(message: ClientMessage, ordinal: number, now: number) {
      if (message.type === "cmd") {
        if (!commands.receive(message, ordinal, now)) fail("protocol");
      } else if (message.type === "hold") commands.renew(message, now);
      else if (message.type === "ping") send({ type: "pong", tick: simulation.tick });
      else if (message.type === "status") {
        if (!statusBudget(now)) return;
        for (const key of message.keys) send(ledger.lookup(key, now));
      } else if (message.type === "applied") {
        if (!view || pendingReset || message.view !== view.number || message.rev <= view.applied) return;
        if (message.rev > view.sent || (view.full && view.full.next !== view.full.chunks.length)) return fail("protocol");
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
    publish(compared: Compared = new WeakMap(), interval = 0) {
      if (!channel.open) return;
      const actor = simulation.actorId(id);
      if (actor === undefined) return fail("unavailable");
      if (view && view.scope !== commands.scope) reset("transfer");
      const now = clock();
      if (view?.unapplied.length && now - view.unapplied[0].at >= 4500) return fail("slow", "apply");
      if (pendingReset) {
        // An obsolete full may still have queued parts. Let those writes
        // drain within the same deadline; don't queue another full over them.
        if (channel.bufferedAmount >= beforeStateBytes) return;
        const frame = simulation.frame(id, true, true);
        const full = splitBody(encodeWireState(stateBody(frame, actor, true)));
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
      if (!view) return;
      if (view.full) return pump();
      // A socket can have spare ACK slots but a stalled write/compressor.
      // Keep only the newest dirty state until the in-progress write drains.
      if (view.writingDelta || view.sent - view.applied >= windowSize ||
          channel.bufferedAmount >= beforeStateBytes) return;
      if (view.previous.sequence >= simulation.tick) return publishMap(now);
      // Quiet state follows the world tick. New owner movement feedback can
      // settle prediction early; repeating a known block need not rebuild the view.
      // New Map rows must wait for the state that contains their popup or zoom.
      const age = now - view.publishedAt;
      if (!ownerChanged && age < interval &&
          !(age >= 100 && simulation.nearbyActivity(id, view.previous.sequence, view.previous.cells ?? []))) {
        const motion = simulation.motion(id), previous = view.previous.motion;
        if (motion?.tick === previous?.tick) return;
        if (motion?.result === "blocked" && previous?.result === "blocked" &&
            motion.axisSeq === previous.axisSeq) {
          const before = view.previous.snapshot.entities.find(([entity]) => entity === actor)?.[1].POSITION as { x: number; y: number } | undefined;
          const position = simulation.worldFor(id)?.getEntityById(actor)?.POSITION;
          if (before && position && before.x === position.x && before.y === position.y) return;
        }
      }
      const frame = simulation.frame(id, true, true);
      const body = stateBody(deltaFrame(view.previous, frame, compared), actor, false);
      const data = encodeWireState(body);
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
      } else if (channel.open) {
        reset("repair");
      }
    },
  };
};
