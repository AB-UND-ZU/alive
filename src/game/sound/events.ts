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
  occurrence: number;
};
export type SoundEvent = {
  cue?: Cue;
  preset: SoundPreset;
  options: Omit<SfxOptions<SoundPreset>, "actor">;
  source?: SoundSource;
};
let sink: ((event: SoundEvent) => void) | undefined;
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
  receive: (event: SoundEvent) => void,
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
  sink({
    preset,
    options: audio,
    source: emitter || owner !== undefined ? { ...emitter, owner } : undefined,
  });
  return true;
};
