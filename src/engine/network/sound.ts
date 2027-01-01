import { play } from "../../game/sound";
import { captureSounds, SoundEvent, SoundSink } from "../../game/sound/events";
import type { World } from "../ecs";
import type { StateFrame } from "./replica";
import { POSITION } from "../components/position";

export const completionSounds = new WeakMap<object, () => void>();

type Pending = { remaining: number; resolve: () => void };
const deadlines = new WeakMap<World, Map<number, Pending>>();
export function atImpact(world: World, seq: number, remaining: number, resolve: () => void) {
  deadlines.get(world)?.set(seq, { remaining, resolve });
}

type Preview = (seq: number, phase: string, occurrence: number, sound: SoundEvent) => void;
type WorldCue = { sound: SoundEvent; phase: string; occurrence: number };
type WorldPreview = (actor: number, turn: number, cue: WorldCue) => void;
const autonomous = new WeakMap<World, WorldPreview>();
export function previewUnit(world: World, actor: number, turn: number, cues?: WorldCue[]) {
  if (cues) for (const cue of cues) autonomous.get(world)?.(actor, turn, cue);
}

const listeners = new WeakMap<World, Preview>();

// A detached turn may abort on missing state. Only release its sounds once
// the caller has accepted the result, outside the simulation capture scope.
export function soundBatch() {
  const events: { sound: SoundEvent; phase: string }[] = [];
  const counts = new Map<string, number>();
  const collect: SoundSink = (sound, _, phase = sound.preset) => events.push({ sound, phase });
  return {
    collect,
    flush(world: World, seq: number) {
      const emit = listeners.get(world);
      for (const { sound, phase } of events) {
        const index = counts.get(phase) ?? 0;
        counts.set(phase, index + 1);
        emit?.(seq, phase, index, sound);
      }
      events.length = 0;
    },
  };
}

export function previewSound(world: World, seq: number, run: () => void) {
  if (!listeners.has(world)) return;
  const batch = soundBatch();
  captureSounds(batch.collect, run);
  batch.flush(world, seq);
}

function output(world: World, sound: SoundEvent, own: boolean, signal: AbortSignal, age = 0) {
  const id = world.metadata.localPlayerId;
  const player = world.getEntityByIdAndComponents(id, [POSITION]);
  if (!player || (sound.source?.owner !== undefined && sound.source.owner !== id)) return;
  const origin = world.getEntityByIdAndComponents(sound.source?.entity, [POSITION]) ??
    (sound.source?.position && { POSITION: sound.source.position });
  play(world, origin, sound.preset, {
    ...sound.options,
    actor: own && sound.direct ? player : origin,
    delay: Math.max(0, (sound.options.delay || 0) - age),
  }, signal);
}

export const createSoundPlayer = () => {
  let lastId: number | undefined;
  let session = new AbortController();
  const pending = new Map<number, Pending>();
  const scheduled = new Map<number, AbortController>();
  function cancel(seq?: number) {
    if (seq !== undefined) {
      pending.delete(seq);
      scheduled.get(seq)?.abort();
      scheduled.delete(seq);
      return;
    }
    for (const controller of scheduled.values()) controller.abort();
    scheduled.clear();
    pending.clear();
    session.abort();
    session = new AbortController();
  }
  let current: World | undefined;
  // Sequence numbers never repeat within a connection. A shifted commit,
  // corrected target or different block preset still spends the same slot.
  const heard = new Map<number, Set<string>>();
  let floor = -1;
  function first(seq: number, phase: string, occurrence: number) {
    if (seq <= floor) return false;
    // More than the entire replay queue and five seconds of admitted input.
    if (seq > floor + 256) {
      floor = seq - 256;
      for (const old of heard.keys()) if (old <= floor) {
        cancel(old);
        heard.delete(old);
      }
    }
    let slots = heard.get(seq);
    if (!slots) heard.set(seq, slots = new Set());
    const key = phase === "contact" ? phase : phase + ":" + occurrence;
    if (slots.has(key) || slots.size >= 512) return false;
    slots.add(key);
    return true;
  }
  const turns = new Map<number, Set<string>>();
  let latest = -1;
  function firstUnit(actor: number, turn: number, phase: string, occurrence: number) {
    if (turn > latest) {
      latest = turn;
      for (const previous of turns.keys()) if (previous < latest - 8) turns.delete(previous);
    }
    if (turn < latest - 8) return false;
    let entries = turns.get(turn);
    if (!entries) turns.set(turn, entries = new Set());
    const key = [actor, phase, occurrence].join(":");
    if (entries.has(key) || entries.size >= 1024) return false;
    entries.add(key);
    return true;
  }
  const unit: WorldPreview = (actor, turn, { sound, phase, occurrence }) => {
    if (current && firstUnit(actor, turn, phase, occurrence)) output(current, sound, false, session.signal);
  };
  const preview: Preview = (seq, phase, occurrence, sound) => {
    if (!current || !first(seq, phase, occurrence)) return;
    let controller = scheduled.get(seq);
    if (!controller) scheduled.set(seq, controller = new AbortController());
    output(current, sound, true, controller.signal);
  };
  return {
    cancel,
    advance(delta: number) {
      for (const [seq, entry] of pending) {
        entry.remaining -= delta;
        if (entry.remaining > 0) continue;
        pending.delete(seq);
        if (entry.remaining >= -500) entry.resolve();
      }
    },
    reset(keepHistory = false) {
      cancel();
      if (current) {
        deadlines.delete(current);
        listeners.delete(current);
        autonomous.delete(current);
      }
      current = undefined;
      lastId = undefined;
      if (!keepHistory) {
        heard.clear();
        turns.clear();
        latest = -1;
        floor = -1;
      }
    },
    receive(world: World, frame: StateFrame, paused = false, time = frame.serverTime,
      conn?: number, scope?: number) {
      current = world;
      if (paused) {
        deadlines.delete(world);
        listeners.delete(world);
        autonomous.delete(world);
      } else {
        deadlines.set(world, pending);
        listeners.set(world, preview);
        autonomous.set(world, unit);
      }
      const live = lastId !== undefined && !paused;
      lastId ??= 0;
      for (const event of frame.sounds || []) {
        if (event.id <= lastId) continue;
        lastId = event.id;
        if (event.cue?.worldTurn !== undefined &&
            !firstUnit(event.cue.action.actor[2], event.cue.worldTurn, event.cue.phase, event.cue.occurrence)) continue;
        const { action, phase, occurrence } = event.cue ?? {};
        const command = action?.command;
        const own = !!command && command.conn === conn && command.scope === scope &&
          action.actor[2] === world.metadata.localPlayerId &&
          action.actor[1] === world.metadata.gameEntity.LEVEL.name;
        if (own && !first(command.seq, phase!, occurrence!)) continue;
        const age = time - event.time;
        if (live && age <= 500 && event.time <= frame.serverTime) output(world, event, own, session.signal, age);
      }
    },
  };
};
