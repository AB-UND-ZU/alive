import { none } from "../../game/assets/sprites";
import { copy } from "../../game/math/std";
import { entities } from "..";
import { getEmptyCastable } from "../components/castable";
import { Position } from "../components/position";
import { TornadoSequence } from "../components/sequencable";
import { World } from "../ecs";
import { TypedEntity } from "../entities";
import { disposeEntity } from "./map";
import { createSequence, getSequence } from "./sequence";

export function createTornado(world: World, position: Position) {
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
  tornado.CASTABLE.caster = world.getEntityId(tornado);
  createSequence<"tornado", TornadoSequence>(world, tornado, "tornado", "tornadoSpin", {
    element: "air", position: copy(position), radius: 0, amount: 2,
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
