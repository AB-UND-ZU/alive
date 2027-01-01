import { decisionDraw, type Lifetime, type Spawn } from "./simulation";
import { random as integer, shuffle as permute, weightedIndex } from "../game/math/std";
import type { World } from "./ecs";
import type { TypedEntity } from "./entities";

type Decision = {
  world: World;
  seed: number;
  actor: Lifetime | Spawn;
  turn: number;
  phase: string;
  draws?: Map<string, number>;
  children: number;
};

// The engine runs one synchronous actor at a time. Only movement helpers
// consult this scope. Generation, rewards and particle choices stay separate.
let current: Decision | undefined;

export function* decisions<T extends TypedEntity>(
  world: World, actors: T[], phase: string
) {
  const previous = current;
  const { LEVEL, RENDERABLE } = world.metadata.gameEntity;
  const seed = LEVEL.movementSeed ?? 0;
  try {
    // A restored or streamed filter may have acquired its members out of order.
    for (let i = 1; i < actors.length; i++)
      if (world.getEntityId(actors[i - 1]) > world.getEntityId(actors[i])) {
        actors = actors.slice().sort((a, b) => world.getEntityId(a) - world.getEntityId(b));
        break;
      }
    for (const actor of actors) {
      const reference = actor.TAMEABLE && world.getEntityById(actor.MOVABLE?.reference);
      const turn = reference?.RENDERABLE?.generation ?? RENDERABLE.generation;
      current = {
        world, seed, turn, phase,
        actor: actor.BEHAVIOUR?.birth ?? [seed, LEVEL.name, world.getEntityId(actor)],
        children: 0,
      };
      const region = world.metadata.region;
      if (region) region.deciding = world.getEntityId(actor);
      yield actor;
      if (region) delete region.deciding;
    }
  } finally {
    current = previous;
  }
}

export function birth(world: World): Spawn | undefined {
  if (!current || current.world !== world) return;
  const { seed, actor, turn, phase } = current;
  // Bound the identity size even for a long chain of summons.
  const part = (index: number) =>
    (decisionDraw(seed, actor, turn, phase + ".spawn", index) * 2 ** 32).toString(36);
  return [part(0) + "-" + part(1), current.children++];
}

export function draw(name: string) {
  if (!current) return Math.random();
  const { seed, actor, turn, phase } = current;
  const draws = current.draws ??= new Map();
  const index = draws.get(name) ?? 0;
  draws.set(name, index + 1);
  return decisionDraw(seed, actor, turn, phase + "." + name, index);
}

export const random = (min: number, max: number) => integer(min, max, () => draw("range"));
export const choice = <T>(...values: T[]) =>
  values[integer(0, values.length - 1, () => draw("choice"))];
export const shuffle = <T>(values: T[]) => permute(values, () => draw("shuffle"));
export const distribution = (...counts: number[]) => weightedIndex(counts, () => draw("weight"));

export function actorRandom(world: World, entity: TypedEntity, name: string) {
  const { LEVEL, RENDERABLE } = world.metadata.gameEntity;
  const seed = LEVEL.movementSeed ?? 0;
  const actor = entity.BEHAVIOUR?.birth ??
    [seed, LEVEL.name, world.getEntityId(entity)] as const;
  let index = 0;
  return () => decisionDraw(seed, actor, RENDERABLE.generation, name, index++);
}
