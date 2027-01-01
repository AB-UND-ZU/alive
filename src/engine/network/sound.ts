import { play } from "../../game/sound";
import { captureSounds, SoundEvent, SoundSink } from "../../game/sound/events";
import type { World } from "../ecs";
import type { StateFrame } from "./replica";
import { POSITION } from "../components/position";

type Preview = (seq: number, phase: string, occurrence: number, sound: SoundEvent) => void;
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

function output(world: World, sound: SoundEvent, own: boolean, age = 0) {
  const id = world.metadata.localPlayerId;
  const player = world.getEntityByIdAndComponents(id, [POSITION]);
  if (!player || (sound.source?.owner !== undefined && sound.source.owner !== id)) return;
  const origin = world.getEntityByIdAndComponents(sound.source?.entity, [POSITION]) ??
    (sound.source?.position && { POSITION: sound.source.position });
  play(world, origin, sound.preset, {
    ...sound.options,
    actor: own && sound.preset === "hit" ? player : origin,
    delay: Math.max(0, (sound.options.delay || 0) - age),
  });
}

export const createSoundPlayer = () => {
  let lastId: number | undefined;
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
      for (const old of heard.keys()) if (old <= floor) heard.delete(old);
    }
    let slots = heard.get(seq);
    if (!slots) heard.set(seq, slots = new Set());
    const key = phase === "contact" ? phase : phase + ":" + occurrence;
    if (slots.has(key) || slots.size >= 512) return false;
    slots.add(key);
    return true;
  }
  const preview: Preview = (seq, phase, occurrence, sound) => {
    if (current && first(seq, phase, occurrence)) output(current, sound, true);
  };
  return {
    reset(keepHistory = false) {
      if (current) listeners.delete(current);
      current = undefined;
      lastId = undefined;
      if (!keepHistory) {
        heard.clear();
        floor = -1;
      }
    },
    receive(world: World, frame: StateFrame, paused = false, time = frame.serverTime,
      conn?: number, scope?: number) {
      current = world;
      if (paused) listeners.delete(world);
      else listeners.set(world, preview);
      const live = lastId !== undefined && !paused;
      lastId ??= 0;
      for (const event of frame.sounds || []) {
        if (event.id <= lastId) continue;
        lastId = event.id;
        const { action, phase, occurrence } = event.cue ?? {};
        const command = action?.command;
        const own = !!command && command.conn === conn && command.scope === scope &&
          action.actor[2] === world.metadata.localPlayerId &&
          action.actor[1] === world.metadata.gameEntity.LEVEL.name;
        if (own && !first(command.seq, phase!, occurrence!)) continue;
        const age = time - event.time;
        if (live && age <= 500 && event.time <= frame.serverTime) output(world, event, own, age);
      }
    },
  };
};
