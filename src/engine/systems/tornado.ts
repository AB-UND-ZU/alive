import { writing } from "../changes";
import { none } from "../../game/assets/sprites";
import { copy } from "../../game/math/std";
import { entities } from "..";
import { getEmptyCastable } from "../components/castable";
import { Position } from "../components/position";
import { SequenceState, TornadoSequence } from "../components/sequencable";
import { World } from "../ecs";
import { TypedEntity } from "../entities";
import { disposeEntity } from "./map";
import { createSequence, getSequence } from "./sequence";

export function createTornado(
  world: World, position: Position, inward?: TornadoSequence["inward"]
) {
  const tornado = entities.createTornado(world, {
    BELONGABLE: { faction: "hostile" },
    CASTABLE: { ...getEmptyCastable(world, world.metadata.gameEntity), reproc: 3 },
    MOVABLE: {
      orientations: [],
      reference: world.getEntityId(world.metadata.gameEntity),
      spring: { duration: 200 },
      lastInteraction: 0,
      flying: true,
      swimming: false,
    },
    ORIENTABLE: {},
    POSITION: copy(position),
    RENDERABLE: { generation: 0 },
    SEQUENCABLE: { states: {} },
    SPRITE: none,
  });
  writing(tornado.CASTABLE).caster = world.getEntityId(tornado);
  if (inward) Object.assign(writing(tornado.CASTABLE), { burn: 1, reproc: 2, retrigger: 2 });
  createSequence<"tornado", TornadoSequence>(world, tornado, "tornado", "tornadoSpin", {
    element: inward ? "fire" : "air", inward, position: copy(position), radius: 0, amount: 2,
    exertables: [], gusts: [], generation: 0,
  });
  return tornado;
}

export function disposeTornado(world: World, tornado: TypedEntity) {
  for (const id of getSequence(world, tornado, "tornado")?.args.exertables ?? []) {
    const area = world.getEntityById(id);
    if (area) disposeEntity(world, area, false);
  }
  disposeEntity(world, tornado, false);
}

export const tornadoSpeed = 25;
export const tornadoMoveTicks = 3;

export function gustShrinkTime(state: SequenceState<TornadoSequence>, target: number) {
  const limit = 4 * target * (target + 1);
  const gustStep = state.args.inward?.gustStep ?? tornadoSpeed;
  return state.args.gusts.reduce((remaining, { radius, generation }) => radius <= target
    ? remaining
    : Math.max(remaining, (generation + (radius * 2 + 1) ** 2 - limit) * gustStep - state.elapsed), 0);
}
