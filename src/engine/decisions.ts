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

// The engine runs one synchronous actor at a time. Generation, rewards
// and particle choices stay outside the actor's decision stream.
let current: Decision | undefined;

function decision(world: World, actor: TypedEntity, phase: string): Decision {
  const { LEVEL, RENDERABLE } = world.metadata.gameEntity;
  const seed = LEVEL.movementSeed ?? 0;
  const reference = actor.TAMEABLE && world.getEntityById(actor.MOVABLE?.reference);
  return {
    world, seed, phase,
    turn: reference?.RENDERABLE?.generation ?? RENDERABLE.generation,
    actor: actor.BEHAVIOUR?.birth ?? [seed, LEVEL.name, world.getEntityId(actor)],
    children: 0,
  };
}

export function withDecision<T>(world: World, actor: TypedEntity, phase: string, run: () => T) {
  const previous = current;
  current = decision(world, actor, phase);
  try {
    return run();
  } finally {
    current = previous;
  }
}

export function* decisions<T extends TypedEntity>(
  world: World, actors: T[], phase: string
) {
  const previous = current;
  try {
    // Streamed IDs may arrive out of order. Provisional IDs count down,
    // so their birth order follows every already confirmed actor.
    const order = (actor: T) => {
      const id = world.getEntityId(actor);
      return id < 0 ? world.metadata.ecs.nextId - id : id;
    };
    for (let i = 1; i < actors.length; i++)
      if (order(actors[i - 1]) > order(actors[i])) {
        actors = actors.slice().sort((a, b) => order(a) - order(b));
        break;
      }
    for (const actor of actors) {
      current = decision(world, actor, phase);
      yield actor;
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

// Count the current eligible turn as one, then wait for the first success.
export function waitTurns(chance: number, roll: number) {
  return 1 + Math.floor(Math.log1p(-roll) / Math.log1p(-chance));
}

export function actorRandom(world: World, entity: TypedEntity, name: string) {
  const { LEVEL, RENDERABLE } = world.metadata.gameEntity;
  const seed = LEVEL.movementSeed ?? 0;
  const actor = entity.BEHAVIOUR?.birth ??
    [seed, LEVEL.name, world.getEntityId(entity)] as const;
  let index = 0;
  return () => decisionDraw(seed, actor, RENDERABLE.generation, name, index++);
}
