import type { World } from "../../engine/ecs";
import type { Entity } from "ecs";
import type { Position } from "../../engine/components/position";
import type { SoundPreset, SfxOptions } from ".";

export type SoundSource = {
  owner?: number;
  entity?: number;
  position?: Position;
};
export type Cue = {
  action: import("../../engine/simulation").Action;
  commit: number;
  phase: string;
  worldTurn?: number;
  occurrence: number;
};
export type SoundEvent = {
  cue?: Cue;
  direct?: true;
  preset: SoundPreset;
  options: Omit<SfxOptions<SoundPreset>, "actor">;
  source?: SoundSource;
};
// Keep the spatial origin separate from the actor or child spell that
// earned the cue. Only the host serializes the resolved cause.
export type SoundSink = (event: SoundEvent, cause?: Entity, phase?: string) => void;
// Presentation callbacks play directly and share the lifetime of their view.
export const soundSessions = new WeakMap<World, AbortSignal>();
let sink: SoundSink | undefined;
let cause: Entity | undefined;
let phase: string | undefined;
const lethal = new WeakMap<Entity, Entity>();

export function withSoundCause<T>(entity: Entity, name: string, run: () => T) {
  const previous = cause, previousPhase = phase;
  cause = entity;
  phase = name;
  try {
    return run();
  } finally {
    cause = previous;
    phase = previousPhase;
  }
}

export function lethalCause(victim: Entity, attacker: Entity) {
  if (sink && victim.STATS?.hp === 0) lethal.set(victim, attacker);
}
let source: SoundSource | undefined;

export const soundSource = (
  world: World,
  entity?: Entity,
  privateSound = false
): SoundSource => ({
  owner: privateSound
    ? entity?.PLAYER
      ? world.getEntityId(entity)
      : entity?.POPUP?.owner
    : undefined,
  entity: entity && world.getEntityId(entity),
  position: entity?.POSITION && { ...entity.POSITION },
});

export const withSoundSource = <T>(next: SoundSource, run: () => T): T => {
  const previous = source;
  source = next;
  try {
    return run();
  } finally {
    source = previous;
  }
};

export const captureSounds = <T>(
  receive: SoundSink,
  run: () => T
): T => {
  const previous = sink;
  sink = receive;
  try {
    return run();
  } finally {
    sink = previous;
  }
};

export const captureSound = (
  world: World | undefined,
  origin: Entity | undefined,
  preset: SoundPreset,
  options: SfxOptions<SoundPreset> = {}
) => {
  if (!sink) return false;
  const { actor, ...audio } = options;
  const owner = !origin && world && actor?.PLAYER
    ? world.getEntityId(actor)
    : source?.owner;
  const emitter = world && origin ? soundSource(world, origin) : undefined;
  const fatal = preset === "die" && origin ? lethal.get(origin) : undefined;
  if (fatal && origin) lethal.delete(origin);
  sink({
    preset,
    ...(actor?.PLAYER && actor !== origin && origin ? { direct: true } : {}),
    options: audio,
    source: emitter || owner !== undefined ? { ...emitter, owner } : undefined,
  }, cause ?? fatal ?? actor, phase ?? (preset === "hit" && actor ? "contact" : preset));
  return true;
};
