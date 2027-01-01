import { signKeys } from "../../game/assets/signContent";
import type { ClientMessage, ReplyChannel } from ".";
import { parseClientMessage } from ".";
import { createBudget } from "../network/commandSession";
import type { createCommandLedger } from "../network/commandLedger";
import type { createHost } from "../network/host";
import { encodeWireState } from "../network/codec";
import { commandBytes, envelopeBytes, splitBody, utf8Bytes } from "./parts";

type Simulation = ReturnType<typeof createHost>;
type Frame = ReturnType<Simulation["frame"]>;
type Fields = Record<string, unknown>;
type Clock = [string, number, Fields?];
type Diff = { changed: Fields; removed: string[]; clocks?: Clock[] };
type Compared = WeakMap<Fields, WeakMap<Fields, Diff>>;
type Update = Omit<Frame, "cells" | "visibleCells"> & {
  cells?: number[];
  visibleCells?: number[];
  removed?: number[];
  removedComponents?: [number, string[]][];
  sight?: [number[], number[]];
  clocks?: [number, ...Clock][];
};
type Parts = NonNullable<ReturnType<typeof splitBody>>;
type View = {
  number: number;
  scope: number;
  publishedAt: number;
  feedback: NonNullable<ReturnType<Simulation["feedback"]>>;
  parts?: Parts;
  previous: Frame;
  applied: number;
  sent: number;
  unapplied: { rev: number; at: number }[];
  mapRev: number;
  mapSource?: object;
  map?: Parts & { at: number };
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
const controlBytesMax = 64 * 1024;
const beforeStateBytes = hardBytes - envelopeBytes - controlBytesMax;
const windowSize = 4;
export const stateCompressionBytes = 1024;

const stateBody = (frame: Update) => ({
  time: frame.serverTime,
  next: frame.next,
  // Built-in signs ship with the game. Sending the release history on
  // every open or close would exceed the delta limit.
  snapshot: {
    ...frame.snapshot,
    entities: frame.snapshot.entities.map(row => {
      const [id, components] = row;
      const popup = components.POPUP as { dialogs?: object } | undefined;
      const key = popup?.dialogs && signKeys.get(popup.dialogs);
      return key ? [id, { ...components, POPUP: { ...popup, dialogs: key } }] : row;
    }),
  },
  removed: frame.removed ?? [],
  removedComponents: frame.removedComponents ?? [],
  cells: frame.cells ?? null,
  visibleCells: frame.visibleCells ?? null,
  ...(frame.sight ? { sight: frame.sight } : {}),
  ...(frame.clocks?.length ? { clocks: frame.clocks } : {}),
  motion: frame.motion,
  ...(frame.waypoints?.length ? { waypoints: frame.waypoints } : {}),
  events: [
    ...frame.sounds
      .map(({ id, tick, time, ...event }) => ({ kind: "sound", id, tick, time, event })),
    ...frame.effects,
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

const sameCells = (a: number[], b: number[]) =>
  a.length === b.length && a.every((cell, index) => cell === b[index]);

const deltaFrame = (before: Frame, frame: Frame, compared: Compared): Update => {
  // ECS order is stable until a removal or a change of view. Index only
  // the remaining rows when the two snapshots first diverge.
  const previous = before.snapshot.entities;
  let index = 0;
  let remaining: Map<number, Fields> | undefined;
  const removedComponents: [number, string[]][] = [];
  const clocks: [number, ...Clock][] = [];
  const entities: [number, Fields][] = [];
  for (const row of frame.snapshot.entities) {
    const [id, components] = row;
    if (!remaining && previous[index]?.[0] !== id)
      remaining = new Map(previous.slice(index));
    const saved = remaining ? remaining.get(id) : previous[index++][1];
    remaining?.delete(id);
    if (components === saved) continue;
    if (!saved) {
      entities.push(row);
      continue;
    }
    const { changed, removed, clocks: ticks } = diffRecord(saved, components, compared);
    if (removed.length) removedComponents.push([id, removed]);
    if (ticks) for (const tick of ticks) clocks.push([id, ...tick]);
    if (Object.keys(changed).length) entities.push([id, changed]);
  }
  let visibleCells, sight: Update["sight"];
  if (!sameCells(before.visibleCells, frame.visibleCells)) {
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
    removed: remaining ? [...remaining.keys()] : previous.slice(index).map(([id]) => id),
    removedComponents,
    clocks,
    cells: sameCells(before.cells, frame.cells) ? undefined : frame.cells,
    visibleCells,
    sight,
  };
};

// If ownership or the player's clock changes, compare complete views across the transition.
const combined = (frame: Frame): Frame => {
  const { parts, snapshot } = frame;
  if (!parts) return frame;
  const entities = snapshot.entities.filter(([id]) => id !== parts.viewer && id !== parts.clock);
  return { ...frame, snapshot: { ...snapshot, entities: entities.concat(parts.personal.entities) } };
};

// Only viewers with the same region and last sent snapshot share an encoded delta.
const broadcasts = new WeakMap<Frame["snapshot"], WeakMap<Frame["snapshot"], string>>();
const encodeFrame = (frame: Frame, compared: Compared, previous?: Frame) => {
  const parts = frame.parts;
  const before = previous?.parts;
  // Only a row crossing the boundary needs a combined diff. A private
  // popup can open or close without invalidating the shared broadcast.
  const crosses = (from: Frame, to: Frame) => from.parts!.personal.entities.some(([id], i) =>
    id !== to.parts!.personal.entities[i]?.[0] &&
    id !== to.parts!.viewer && id !== to.parts!.clock &&
    !to.parts!.personal.entities.some(([other]) => id === other) &&
    to.snapshot.entities.some(([other]) => id === other));
  const changedOwners = before && parts && (crosses(previous, frame) || crosses(frame, previous));
  if (!parts || changedOwners || frame.snapshot === previous?.snapshot ||
      (previous && (!before || before.viewer !== parts.viewer || before.clock !== parts.clock))) {
    const current = combined(frame);
    const update = previous ? deltaFrame(combined(previous), current, compared) : current;
    return encodeWireState(stateBody(update));
  }

  let deltas = broadcasts.get(frame.snapshot);
  if (!deltas) broadcasts.set(frame.snapshot, deltas = new WeakMap());
  const key = previous?.snapshot || frame.snapshot;
  let shared = deltas.get(key);
  if (!shared) {
    // Cue and path eligibility is per viewer, even for equal snapshots.
    const current = { ...frame, motion: null, waypoints: undefined, sounds: [], effects: [] };
    const update = previous && before
      ? deltaFrame(previous, current, compared)
      : current;
    shared = JSON.stringify(encodeWireState(stateBody(update)));
    deltas.set(key, shared);
  }
  const personal = { ...frame, snapshot: parts.personal, cells: [], visibleCells: [] };
  const update = previous && before
    ? deltaFrame({ ...previous, snapshot: before.personal, cells: [], visibleCells: [] }, personal, compared)
    : personal;
  return [shared, encodeWireState(stateBody(update)), parts.viewer, parts.clock];
};

export const createMessageReader = () => {
  const budget = createBudget(120, 40);
  return (data: string, arrival: number) => {
    if (!budget(arrival)) return "busy";
    if (data.length > commandBytes || utf8Bytes(data) > commandBytes) return "protocol";
    try {
      const value = JSON.parse(data);
      return parseClientMessage(value) ?? "protocol";
    } catch {
      return "protocol";
    }
  };
};

/** One command binding and one replication lineage per actor connection. */
export const createPeer = ({ channel, simulation, id, conn, ledger, nextView, clock, reason, observe, binding }: {
  channel: ReplyChannel;
  simulation: Pick<Simulation, "local" | "serverTime" | "tick" | "motion" | "frame" | "mapProjection" | "feedback" | "nearbyActivity"> &
    Partial<Pick<Simulation, "openCommands">>;
  binding?: { scope: number };
  id: string;
  conn: number;
  ledger?: ReturnType<typeof createCommandLedger>;
  nextView: () => number;
  clock: () => number;
  reason: "join" | "resume";
  observe?: (event: Fields) => void;
}) => {
  const localState = simulation.local && channel.state;
  let view: View | undefined;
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
      channel.send(JSON.stringify({ type: "error", code }), false, () => {});
    channel.close(code === "slow" || code === "full" || code === "sequence" ? 1013 : 1008, code);
  };
  const send = (message: Fields, state = false, callback?: (error?: Error) => void) => {
    if (!channel.open) return false;
    const json = JSON.stringify(message);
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
  const commands = binding ? {
    get scope() { return binding.scope; },
    receive: () => false,
    setReady: () => {},
  } : simulation.openCommands!(id, conn, ledger!, (message) => {
    if (message.type === "outcome" && message.commitTick !== null &&
        message.seq !== simulation.motion(id)?.axisSeq) ownerChanged = true;
    send(message.type === "receipt" && message.assignedTick === simulation.tick + 1
      ? { ...message, time: simulation.serverTime, backlog: 0 } : message);
  });
  const reset = (why: "repair" | "transfer") => {
    commands.setReady(false);
    pendingReset = why;
    if (view) view.parts = view.map = undefined;
  };
  const wrotePart = (error?: Error) => {
    writing--;
    if (!error) pump();
  };
  const pump = () => {
    const body = view?.parts ?? view?.map;
    if (!view || !body || !channel.open) return;
    const { header, chunks, bytes } = body;
    while (writing < windowSize && body.next < chunks.length && channel.bufferedAmount < beforeStateBytes) {
      const part = body.next++;
      writing++;
      if (!send({ ...header, part, parts: chunks.length, bytes, data: chunks[part] }, true, wrotePart)) {
        writing--;
        if (body === view.parts) return fail("full");
        break;
      }
      // The socket owns the serialized bytes now. Retain only progress for the ACK.
      chunks[part] = "";
    }
    // Multipart state stays pending until its own revision is acknowledged.
    if (body === view.map && body.next === chunks.length) view.map = undefined;
  };
  const publishMap = (now: number) => {
    if (!view) return;
    const map = simulation.mapProjection(id);
    if (map !== view.mapSource) {
      view.mapSource = map;
      const parts = map && splitBody(map, {
        type: "mapPart", view: view.number, atRev: view.sent, mapRev: ++view.mapRev,
      });
      view.map = parts && { ...parts, at: now };
    }
    if (view.map && now - view.map.at >= 3000) view.map = undefined;
    pump();
  };
  return {
    wake() { ownerChanged = true; },
    welcome(token?: string) {
      send({ type: "welcome", id, conn, ...(token ? { token } : {}), resumed: !token });
    },
    receive(message: ClientMessage, now: number) {
      if (message.type === "cmd") {
        // Do not apply a later command across a gap. A fresh connection
        // starts a new sequence and can still query earlier decisions.
        if (!commands.receive(message, now)) fail("sequence");
      } else if (message.type === "ping") send({ type: "pong", id: message.id, tick: simulation.tick, time: simulation.serverTime, backlog: 0 });
      else if (message.type === "status") {
        if (!statusBudget(now)) return;
        for (const key of message.keys) send(ledger!.lookup(key, now));
      } else if (message.type === "applied") {
        if (!view || pendingReset || message.view !== view.number || message.rev <= view.applied) return;
        if (message.rev > view.sent) return fail("protocol");
        if (view.parts && message.rev === view.sent) {
          if (view.parts.next !== view.parts.chunks.length) return fail("protocol");
          view.parts = undefined;
          // Flush the local view immediately after a multipart transfer.
          if (simulation.local) ownerChanged = true;
        }
        view.applied = message.rev;
        view.unapplied = view.unapplied.filter(({ rev }) => rev > message.rev);
        commands.setReady(true);
      } else if (message.type === "resync") {
        if (!view || pendingReset || message.view !== view.number || !repairBudget(now)) return;
        if (message.rev !== null && message.rev > view.sent) return fail("protocol");
        if (message.mapOnly) {
          if (!view.map) view.mapSource = undefined;
        } else reset("repair");
      } else fail("protocol");
    },
    publish(compared: Compared = new WeakMap(), interval = 0) {
      if (!channel.open) return;
      const feedback = simulation.feedback(id);
      if (!feedback) return fail("unavailable");
      if (view && view.scope !== commands.scope) reset("transfer");
      const now = clock();
      if (view?.unapplied.length && now - view.unapplied[0].at >= 4500) return fail("slow", "apply");
      if (pendingReset) {
        // An obsolete full may still have queued parts. Let those writes
        // drain within the same deadline; don't queue another full over them.
        if (channel.bufferedAmount >= beforeStateBytes) return;
        const frame = simulation.frame(id, -1, true);
        const number = nextView();
        // A halo changes the controlled actor, but not the surrounding world.
        // Keep the new command scope and compare against the last sent scene.
        const base = !localState && pendingReset === "transfer" && view && view.applied >= 0 &&
          view.previous.realm === frame.realm && view.feedback.actor !== feedback.actor &&
          view.previous.sequence < frame.sequence
          ? view.previous : undefined;
        const full = localState ? undefined : splitBody(encodeFrame(frame, compared, base), {
          type: "fullPart", view: number, rev: 0, tick: frame.sequence,
        });
        if (!full && !localState) return fail("full");
        view = { number, scope: commands.scope, publishedAt: now, feedback,
          parts: full, previous: frame, applied: -1, sent: 0,
          unapplied: [{ rev: 0, at: now }], mapRev: 0 };
        send({ type: "reset", view: number, scope: view.scope, actor: feedback.actor,
          realm: frame.realm, tick: frame.sequence, reason: pendingReset, baseTick: base?.sequence });
        pendingReset = undefined;
        if (localState) {
          ownerChanged = true;
          return localState(number, 0, frame.sequence, stateBody(frame));
        }
      }
      if (!view) return;
      if (view.parts) return pump();
      // A socket can have spare ACK slots but a stalled write/compressor.
      // Keep only the newest dirty state until the in-progress write drains.
      if (view.writingDelta || view.sent - view.applied >= windowSize ||
          channel.bufferedAmount >= beforeStateBytes) return;
      if (view.previous.sequence >= simulation.tick) return publishMap(now);
      // While walking, leave room for two landings per round trip. A burst
      // of unrelated updates must not fill the entire acknowledgement window.
      const motion = simulation.motion(id), previous = view.previous.motion;
      if (!simulation.local && !ownerChanged && motion && now - view.publishedAt <= 1000 &&
          motion.tick === previous?.tick && feedback.state === view.feedback.state &&
          view.sent - view.applied >= windowSize - 2) return;
      // A push or teleport can change the tile without an input or a motion result.
      const age = now - view.publishedAt;
      if (!ownerChanged && age < interval &&
          feedback.actor === view.feedback.actor && feedback.state === view.feedback.state &&
          // A killing blow can cancel another attack in the same publication window.
          !simulation.nearbyActivity(id, view.previous.sequence, view.previous.cells, !simulation.local && age < 100)) {
        if (motion?.tick === previous?.tick ||
            (motion?.result === "blocked" && previous?.result === "blocked")) return;
      }
      const frame = simulation.frame(id, view.previous.sequence, true);
      const base = view.sent, rev = base + 1;
      const current = view;
      if (localState) {
        localState(current.number, rev, frame.sequence, stateBody(deltaFrame(current.previous, frame, compared)));
      } else {
        const data = encodeFrame(frame, compared, view.previous);
        current.writingDelta = true;
        if (!send({ type: "delta", view: current.number, base, rev, tick: frame.sequence, data }, true, () => {
          current.writingDelta = false;
        })) {
          current.writingDelta = false;
          if (!channel.open) return;
          // A busy fight can exceed one envelope. Keep the same view and
          // baseline until the client has applied every part of this revision.
          view.parts = splitBody(data, {
            type: "deltaPart", view: current.number, rev, tick: frame.sequence,
          });
          if (!view.parts) return reset("repair");
        }
      }
      view.sent = rev;
      view.publishedAt = now;
      view.previous = frame;
      view.feedback = feedback;
      ownerChanged = false;
      view.unapplied.push({ rev, at: now });
      publishMap(now);
    },
  };
};
