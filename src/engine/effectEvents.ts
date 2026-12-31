import { LEVEL } from "./components/level";
import type { Position } from "./components/position";
import type { World } from "./ecs";
import { normalize } from "../game/math/std";

export type EffectKind = "move" | "presentation" | "launch" | "impact" | "targeted-weather" | "terrain";
export type Effect = {
  effect: EffectKind;
  source: number | null;
  targets: number[];
  cells: number[];
};

const observers = new WeakMap<World, (event: Effect) => void>();

export const observeEffects = <T>(world: World, observe: (event: Effect) => void, run: () => T) => {
  observers.set(world, observe);
  try { return run(); }
  finally { observers.delete(world); }
};

export const noteEffect = (world: World, effect: EffectKind, source: number | null,
  position: Position, targets: number[] = []) => {
  const observe = observers.get(world);
  if (!observe) return;
  const { size } = world.metadata.gameEntity[LEVEL];
  const cell = normalize(Math.floor(position.x), size) * size + normalize(Math.floor(position.y), size);
  observe({ effect, source, targets: [...new Set(targets)].slice(0, 512), cells: [cell] });
};
