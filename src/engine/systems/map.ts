import { writing } from "../changes";
import { updateSoundPositions } from "../../game/sound/spatial";
import { moveMotion } from "../motion";
import { hasComponent, TypedEntity } from "../entities";
import { World } from "../ecs";
import { Position, POSITION } from "../components/position";
import { LEVEL } from "../components/level";
import { LIGHT } from "../components/light";
import { add, normalize } from "../../game/math/std";
import { biomeDirections, isPathable } from "./movement";
import {
  getOverlappingCell,
  iterateMatrixFromCenter,
} from "../../game/math/matrix";
import { INVENTORY } from "../components/inventory";
import { rerenderEntity } from "./renderer";
import { EQUIPPABLE } from "../components/equippable";
import {
  Sequencable,
  SEQUENCABLE,
  SEQUENCABLE_ACTIVE,
  hasStates,
  SequenceState,
} from "../components/sequencable";
import { RENDERABLE } from "../components/renderable";
import { MOVABLE } from "../components/movable";
import { POPUP } from "../components/popup";
import { removePopup } from "./popup";

export const invalidateOcclusion = (world: World) => {
  world.metadata.occlusionGeneration += 1;
};

export const updateWalkable = (world: World, position: Position) => {
  if (world.metadata.presentation || world.metadata.region) return;
  // update walkable map after initialization
  const level = world.metadata.gameEntity[LEVEL];

  // Only the simulation owns a doubled path grid. Replicas install collisions per frame.
  if (level.walkable.length === level.size * 2) {
    for (let x = -1; x <= 1; x += 1) {
      for (let y = -1; y <= 1; y += 1) {
        const target = add(position, { x, y });
        const walkable = getOverlappingCell(level.walkable, target.x, target.y);
        const newWalkable = isPathable(world, target) ? 1 : 0;

        // update duplicated values
        if (walkable !== newWalkable) {
          for (let offsetX = 0; offsetX <= 1; offsetX += 1) {
            for (let offsetY = 0; offsetY <= 1; offsetY += 1) {
              const normalizedX = normalize(
                target.x + offsetX * level.size,
                level.size * 2
              );
              const normalizedY = normalize(
                target.y + offsetY * level.size,
                level.size * 2
              );
              writing(level.walkable[normalizedX])[normalizedY] = newWalkable;
            }
          }
        }
      }
    }
  }
};

// Replicas batch walkability and lighting updates after a whole frame.
export const setCellEntity = (
  cell: Record<string, TypedEntity<"POSITION">>,
  id: string | number,
  entity?: TypedEntity<"POSITION">
) => {
  if (entity) writing(cell)[id] = entity;
  else delete writing(cell)[id];
  cellEntities.delete(cell);
};

export const registerEntity = (world: World, entity: TypedEntity) => {
  if (!hasComponent(entity, POSITION)) {
    throw new Error(`Unable to register position for entity ${entity}!`);
  }

  const position = entity[POSITION];
  const level = world.metadata.gameEntity[LEVEL];

  const normalizedX = normalize(position.x, level.size);
  const normalizedY = normalize(position.y, level.size);

  world.metadata.region?.cell(position);
  const column = (writing(level.map)[normalizedX] = level.map[normalizedX] || {});
  const cell = (writing(column)[normalizedY] = column[normalizedY] || {});

  setCellEntity(cell, world.getEntityId(entity), entity);
  world.metadata.ecs.spatialChange?.(world.getEntityId(entity), undefined, normalizedX * level.size + normalizedY);

  // ensure position is normalized
  writing(entity[POSITION]).x = normalizedX;
  writing(entity[POSITION]).y = normalizedY;

  // The publication worker and speculative worlds have no biome grid.
  if (entity.BEHAVIOUR && world.metadata.role === "authority") {
    const directions = biomeDirections(world, entity);
    if (directions) writing(entity.BEHAVIOUR).biomeDirections = directions;
  }

  if ((entity[LIGHT]?.darkness ?? 0) > 0) invalidateOcclusion(world);
  updateWalkable(world, position);
};

export const unregisterEntity = (world: World, entity: TypedEntity) => {
  const position = entity[POSITION];

  if (!position) {
    console.warn(entity);
    throw new Error(`Unable to unregister position for entity ${entity}!`);
  }

  let cell = getCell(world, position);

  let matchingEntry = Object.entries(cell).find(
    ([_, cellEntity]) => cellEntity === entity
  );

  if (!matchingEntry) {
    // traverse entire map from entity center to try recovering
    const level = world.metadata.gameEntity[LEVEL];
    // A replica has no terrain matrix to search for a detached reader.
    if (!level.cells.length) return;
    iterateMatrixFromCenter(level.cells, position, (x, y) => {
      cell = getCell(world, { x, y });

      matchingEntry = Object.entries(cell).find(
        ([_, cellEntity]) => cellEntity === entity
      );

      if (matchingEntry) {
        console.warn(
          "Recovered missing cell for entity",
          entity,
          "at position",
          position,
          "!"
        );
        return true;
      }
    });
  }

  if (matchingEntry) {
    setCellEntity(cell, matchingEntry[0]);
    world.metadata.ecs.spatialChange?.(Number(matchingEntry[0]), position.x * world.metadata.gameEntity[LEVEL].size + position.y, undefined);
  } else {
    console.warn("Unable to unregister", entity, "at position", position, "!");
  }

  if ((entity[LIGHT]?.darkness ?? 0) > 0) invalidateOcclusion(world);
  updateWalkable(world, position);
};

export const disposeParticles = (
  world: World,
  sequenceState: SequenceState<{}>
) => {
  // clean up orphaned particles
  for (const particleName in sequenceState.particles) {
    const particleEntity = world.assertById(
      sequenceState.particles[particleName]
    );
    disposeEntity(world, particleEntity);
    delete writing(sequenceState.particles)[particleName];
  }
};

export const disposeFrame = (
  world: World,
  frame: TypedEntity<"RENDERABLE">,
  deferredRemoval?: boolean
) => {
  // A deferred frame is still in reference queries until cleanup. Counting
  // its generation twice can mask the next turn when it disappears.
  writing(world.metadata.sequenceEntity[RENDERABLE]).generation += frame[RENDERABLE].generation;
  writing(frame[RENDERABLE]).generation = 0;
  disposeEntity(world, frame, deferredRemoval);
};

export const removeSequenceState = (
  world: World,
  entity: TypedEntity,
  name: keyof Sequencable["states"]
) => {
  const sequencable = entity[SEQUENCABLE];
  if (!sequencable) return;
  delete writing(sequencable.states)[name];
  if (hasComponent(entity, SEQUENCABLE_ACTIVE) && !hasStates(sequencable))
    world.removeComponentFromEntity(entity, SEQUENCABLE_ACTIVE, false);
};

export const disposeSequence = (
  world: World,
  entity: TypedEntity,
  sequenceName: keyof Sequencable["states"]
) => {
  const sequenceState = entity[SEQUENCABLE]?.states[sequenceName];
  if (!sequenceState) return;
  const frameEntity = world.assertByIdAndComponents(sequenceState.reference, [RENDERABLE]);
  disposeFrame(world, frameEntity, true);
  disposeParticles(world, sequenceState);
  removeSequenceState(world, entity, sequenceName);
};

// Owned entities can also occur later in a bulk cleanup snapshot.
const disposedEntities = new WeakSet<TypedEntity>();
export const isDisposed = (entity: TypedEntity) => disposedEntities.has(entity);

export const disposeEntity = (
  world: World,
  entity: TypedEntity,
  deferredRemoval?: boolean,
  removeItems = true
) => {
  if (isDisposed(entity)) return;
  disposedEntities.add(entity);

  if (hasComponent(entity, POSITION)) {
    unregisterEntity(world, entity);
  }

  if (removeItems && hasComponent(entity, INVENTORY)) {
    for (const itemId of entity[INVENTORY].items) {
      const itemEntity = world.assertById(itemId);
      world.removeEntity(itemEntity, deferredRemoval);
    }
  }

  if (removeItems && hasComponent(entity, EQUIPPABLE)) {
    for (const itemId of Object.values(entity[EQUIPPABLE]) as number[]) {
      const itemEntity = world.getEntityById(itemId);
      if (!itemEntity) continue;
      world.removeEntity(itemEntity, deferredRemoval);
    }
  }

  if (hasComponent(entity, POPUP)) {
    removePopup(world, entity);
  }

  // clean up any remaining sequences
  Object.keys((entity[SEQUENCABLE] as Sequencable)?.states || {}).forEach(
    (sequenceName) => {
      disposeSequence(world, entity, sequenceName as keyof Sequencable["states"]);
    }
  );

  // clean up movable frames
  const movableReference = entity[MOVABLE]?.reference;
  if (
    movableReference &&
    movableReference !== world.getEntityId(world.metadata.gameEntity)
  ) {
    const referenceEntity = world.assertByIdAndComponents(movableReference, [RENDERABLE]);
    disposeFrame(world, referenceEntity, true);
  }

  world.removeEntity(entity, deferredRemoval);
};

export const moveEntity = (
  world: World,
  entity: TypedEntity,
  position: Position,
  animate = true
) => {
  const size = world.metadata.gameEntity[LEVEL].size;

  if (!hasComponent(entity, POSITION)) throw new Error("Cannot move an entity without a position");
  moveMotion(world, entity, position.x, position.y, size, animate);
  unregisterEntity(world, entity);
  writing(entity[POSITION]).x = normalize(position.x, size);
  writing(entity[POSITION]).y = normalize(position.y, size);
  registerEntity(world, entity);
  updateSoundPositions(world, entity, animate);
};

// Object.values() of each cell is cached until the cell changes. A changed
// cell gets a new array, so callers iterating while mutating keep a snapshot
const cellEntities = new WeakMap<object, TypedEntity<"POSITION">[]>();
const emptyCell = Object.freeze([]) as unknown as TypedEntity<"POSITION">[];

export const getCellEntities = (world: World, position: Position): TypedEntity<"POSITION">[] => {
  const level = world.metadata.gameEntity[LEVEL];
  world.metadata.region?.cell(position);
  const cell =
    level.map[normalize(position.x, level.size)]?.[
      normalize(position.y, level.size)
    ];
  if (!cell) return emptyCell;

  let values = cellEntities.get(cell);
  if (!values) {
    values = Object.freeze(Object.values(cell)) as TypedEntity<"POSITION">[];
    cellEntities.set(cell, values);
  }
  return values;
};

export const getCell = (world: World, position: Position) => {
  const level = world.metadata.gameEntity[LEVEL];
  const normalizedX = normalize(position.x, level.size);
  const normalizedY = normalize(position.y, level.size);
  world.metadata.region?.cell(position);
  return level.map[normalizedX]?.[normalizedY] || {};
};

type ListenerEntities = { count: number; entries: TypedEntity<"POSITION">[] };

export default function setupMap(world: World) {
  const addedEntities: ListenerEntities = { count: 0, entries: [] };
  const removedEntities: ListenerEntities = { count: 0, entries: [] };

  const onUpdate = (delta: number) => {
    // ensure components added to ECS are reflected in map
    world.metadata.ecs.ecs.cleanup();
    world.getEntities([POSITION], "added", addedEntities);
    world.getEntities([POSITION], "removed", removedEntities);

    // automatically register mapped entities but expect removal to happen through disposeEntity()
    for (let i = 0; i < addedEntities.count; i++) {
      const addedEntity = addedEntities.entries[i];

      // prevent registering if entity was removed in same frame
      if (!world.getEntityId(addedEntity)) continue;

      registerEntity(world, addedEntity);
    }

    // force rerender to make new entities appear immediately
    if (addedEntities.count > 0) {
      rerenderEntity(world, world.metadata.sequenceEntity);
    }

    // nonetheless warn if not disposed properly
    for (let i = 0; i < removedEntities.count; i++) {
      const removedEntity = removedEntities.entries[i];
      if (
        removedEntity[POSITION] && getCellEntities(world, removedEntity[POSITION]).indexOf(
          removedEntity
        ) !== -1
      ) {
        console.error(
          Date.now(),
          "Entity not disposed properly!",
          removedEntity
        );
      }
    }
  };

  return { onUpdate };
}
