import { writing } from "../changes";
import { changeSoundLayer } from "../../game/sound/spatial";
import { hasComponent, TypedEntity } from "../entities";
import { World } from "../ecs";
import { Position, POSITION } from "../components/position";
import { RENDERABLE } from "../components/renderable";
import { REFERENCE } from "../components/reference";
import { MOVABLE } from "../components/movable";
import { getCellEntities } from "./map";
import { rerenderEntity } from "./renderer";
import { ENTERABLE } from "../components/enterable";
import { LIGHT } from "../components/light";
import { FRAGMENT } from "../components/fragment";
import { STRUCTURABLE } from "../components/structurable";
import { VIEWABLE } from "../components/viewable";
import { isInside, LAYER } from "../components/layer";
import { PLAYER } from "../components/player";
import { getLockable } from "./action";

export const isFragment = (world: World, entity: TypedEntity): entity is TypedEntity<"FRAGMENT"> => hasComponent(entity, FRAGMENT);

export const isStructurable = (world: World, entity: TypedEntity): entity is TypedEntity<"STRUCTURABLE"> =>
  hasComponent(entity, STRUCTURABLE);

export const isEnterable = (world: World, entity: TypedEntity): entity is TypedEntity<"ENTERABLE"> =>
  hasComponent(entity, ENTERABLE);

export const getEnterable = (world: World, position: Position) =>
  getCellEntities(world, position).find((entity) =>
    isEnterable(world, entity)
  ) as TypedEntity<"POSITION" | "ENTERABLE"> | undefined;

export const getFragment = (world: World, position: Position) =>
  getCellEntities(world, position).find((entity) =>
    isFragment(world, entity)
  ) as TypedEntity<"POSITION" | "FRAGMENT"> | undefined;

export const getFragments = (world: World, position: Position) =>
  getCellEntities(world, position).filter((entity) =>
    isFragment(world, entity)
  ) as TypedEntity<"POSITION" | "FRAGMENT">[];

export const isOpaque = (world: World, entity: TypedEntity) =>
  hasComponent(entity, LIGHT) && entity[LIGHT].darkness > 0;

export const getOpaque = (world: World, position: Position) =>
  getCellEntities(world, position).find((entity) => isOpaque(world, entity)) as
    | TypedEntity<"POSITION" | "LIGHT">
    | undefined;

export { isInside };

export const isOutside = (world: World, entity: TypedEntity, structure?: number) =>
  !!structure && entity?.LAYER?.structure !== structure;

export const onSameLayer = (world: World, first: TypedEntity, second: TypedEntity) =>
  first[LAYER]?.structure === second[LAYER]?.structure;

export const structureAt = (world: World, entity: TypedEntity, position: Position) => {
  const fragment = getFragment(world, position);
  if (!fragment || entity[MOVABLE]?.flying || (entity[LAYER]?.structure && getLockable(world, position))) return;
  const id = fragment[FRAGMENT].structure;
  if (world.getEntityByIdAndComponents(id, [STRUCTURABLE])?.[VIEWABLE]) return id;
};

export default function setupEnter(world: World) {
  let referenceGenerations = -1;
  if (world.metadata.regional) world.metadata.restoreClocks.push(() => { referenceGenerations = -1; });
  const entityReferences: Record<string, number | string> = {};

  const onUpdate = (delta: number) => {
    const generation = world
      .getEntities([RENDERABLE, REFERENCE])
      .reduce((total, entity) => entity[RENDERABLE].generation + total, 0);

    if (referenceGenerations === generation) return;

    referenceGenerations = generation;

    // handle entities entering and leaving structures
    for (const entity of world.getEntities([LAYER, POSITION, RENDERABLE])) {
      const entityId = world.getEntityId(entity);
      const entityReference = entity[MOVABLE]
        ? world.assertByIdAndComponents(entity[MOVABLE].reference, [
            RENDERABLE,
          ])[RENDERABLE].generation
        : entity[RENDERABLE].generation;

      // A teleport or knockback can move a player while their clock is idle.
      const key = entity[PLAYER]
        ? `${entityReference}:${entity[POSITION].x},${entity[POSITION].y}`
        : entityReference;
      if (entityReferences[entityId] === key) continue;
      entityReferences[entityId] = key;

      const previousStructure = entity[LAYER].structure;
      const currentStructure = structureAt(world, entity, entity[POSITION]);

      if (currentStructure !== previousStructure) {
        writing(entity[LAYER]).structure = currentStructure;
        changeSoundLayer(world, entity);
        rerenderEntity(world, entity);

        // trigger rerender for enterables
        if (entity[PLAYER]) {
          const enterableEntities = world
            .getEntities([ENTERABLE, RENDERABLE, FRAGMENT, LAYER])
            .filter(
              (building) =>
                building[FRAGMENT].structure === currentStructure ||
                building[FRAGMENT].structure === previousStructure
            );

          for (const enterableEntity of enterableEntities) {
            rerenderEntity(world, enterableEntity);
          }

          // center viewpoint in building
          if (currentStructure) {
            const currentEntity = world.assertByIdAndComponents(
              currentStructure,
              [STRUCTURABLE, VIEWABLE]
            );
            writing(currentEntity[VIEWABLE]).active = true;
          } else if (previousStructure) {
            const previousEntity = world.assertByIdAndComponents(
              previousStructure,
              [STRUCTURABLE, VIEWABLE]
            );
            writing(previousEntity[VIEWABLE]).active = false;
          }
        }
      }
    }
  };

  return { onUpdate };
}
