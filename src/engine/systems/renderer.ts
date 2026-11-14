import { presentationGenerations } from "../presentation";
import { updateParticleMotion } from "../motion";
import { requireComponent, TypedEntity } from "../entities";
import { RENDERABLE } from "../components/renderable";
import { World } from "../ecs";
import { REFERENCE } from "../components/reference";
import { MOVABLE } from "../components/movable";
import { EQUIPPABLE } from "../components/equippable";
import { Sequencable, SEQUENCABLE } from "../components/sequencable";
import { LEVEL } from "../components/level";

export const rerenderEntity = (world: World, entity: TypedEntity) => {
  updateParticleMotion(world, entity);
  if (world.metadata.presentation && world.getEntityId(entity) > 0)
    presentationGenerations.set(entity, (presentationGenerations.get(entity) || 0) + 1);
  else requireComponent(entity, RENDERABLE).generation += 1;
};

export const getEntityGeneration = (world: World, entity: TypedEntity) => {
  const renderableGeneration =
    requireComponent(entity, RENDERABLE).generation + (presentationGenerations.get(entity) || 0);
  const movable = entity[MOVABLE];
  const movableGeneration = movable
    ? world.assertByIdAndComponents(movable.reference, [RENDERABLE])[RENDERABLE]
        .generation
    : 0;
  const sequencable = entity[SEQUENCABLE] as Sequencable;
  const sequencableGeneration = sequencable
    ? Object.values(sequencable.states).reduce(
        (total, state) =>
          total +
          world.assertByIdAndComponents(state.reference, [RENDERABLE])[
            RENDERABLE
          ].generation,
        0
      )
    : 0;

  const equipmentGenerations: number = entity[EQUIPPABLE]
    ? Object.values<number>(entity[EQUIPPABLE])
        .filter(Boolean)
        .reduce(
          (total, item) =>
            total + getEntityGeneration(world, world.assertById(item)),
          0
        )
    : 0;

  return (
    renderableGeneration +
    movableGeneration +
    sequencableGeneration +
    equipmentGenerations
  );
};

export default function setupRenderer(world: World) {
  let referencesGeneration = -1;
  let worldName = "";

  const onUpdate = (delta: number) => {
    // reset all generations on changing worlds
    if (worldName !== world.metadata.gameEntity[LEVEL].name) {
      for (const listener of Object.values(world.metadata.listeners)) {
        listener(true);
      }

      worldName = world.metadata.gameEntity[LEVEL].name;
      referencesGeneration = -1;
      return;
    }

    const generation = world
      .getEntities([RENDERABLE, REFERENCE])
      .reduce((total, entity) => entity[RENDERABLE].generation + total, 0);

    if (referencesGeneration === generation) return;

    referencesGeneration = generation;

    for (const listener of Object.values(world.metadata.listeners)) {
      listener();
    }
  };

  return { onUpdate };
}
