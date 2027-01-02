import { trackTurns } from "./tick";
import { writing } from "../changes";
import { requireComponent, hasComponent, TypedEntity } from "../entities";
import { World } from "../ecs";
import { Position, POSITION } from "../components/position";
import { RENDERABLE } from "../components/renderable";
import { add } from "../../game/math/std";
import { REFERENCE } from "../components/reference";
import { MOVABLE } from "../components/movable";
import { getCellEntities } from "./map";
import { Orientation, orientationPoints } from "../components/orientable";
import { rerenderEntity } from "./renderer";
import { PUSHABLE } from "../components/pushable";
import { DISPLACABLE } from "../components/displacable";
import { isControllable, isFrozen } from "./freeze";
import { isDead } from "./damage";
import { MOUNTABLE } from "../components/mountable";
import { isWalkable } from "./movement";
import { PLAYER } from "../components/player";

export const isDisplacable = (world: World, entity: TypedEntity) =>
  hasComponent(entity, DISPLACABLE) && !isFrozen(world, entity) && !isDead(world, entity);

export const getDisplacable = (world: World, position: Position) =>
  getCellEntities(world, position).find((entity) =>
    isDisplacable(world, entity)
  ) as TypedEntity | undefined;

export const getPushTarget = (world: World, position: Position) => {
  const target = getDisplacable(world, position);
  return target && isWalkable(world, requireComponent(target, POSITION), target)
    ? target
    : undefined;
};

export const pushEntity = (
  world: World,
  entity: TypedEntity,
  orientation: Orientation
) => {
  const movement = requireComponent(entity, MOVABLE);
  const targetReference = world.assertByIdAndComponents(
    movement.reference,
    [REFERENCE]
  );

  if (!orientation) return;

  writing(movement);
  movement.orientations = [orientation];

  if (targetReference === world.metadata.gameEntity) return;

  writing(targetReference[REFERENCE]).delta = targetReference[REFERENCE].tick;
  writing(targetReference[REFERENCE]).suspended = false;
  writing(targetReference[REFERENCE]).suspensionCounter = -1;
  rerenderEntity(world, targetReference);
};

export default function setupPush(world: World) {
  let referenceGenerations = -1;
  const entityReferences = trackTurns(world, () => { referenceGenerations = -1; });

  const onUpdate = (delta: number) => {
    const generation = world
      .getEntities([RENDERABLE, REFERENCE])
      .reduce((total, entity) => entity[RENDERABLE].generation + total, 0);

    if (referenceGenerations === generation) return;

    referenceGenerations = generation;

    // stop sliding boxes or drifting boats
    for (const entity of world.getEntities([POSITION, MOVABLE, DISPLACABLE])) {
      if (entity[MOVABLE].momentum || entity[MOUNTABLE]?.passenger) continue;

      const targetReference = world.assertByIdAndComponents(
        entity[MOVABLE].reference,
        [REFERENCE]
      );

      if (targetReference === world.metadata.gameEntity) return;

      writing(entity[MOVABLE]).orientations = [];
      writing(targetReference[REFERENCE]).suspensionCounter = 0;
    }

    // handle player pushing displacable entities
    for (const entity of world.getEntities([POSITION, MOVABLE, PUSHABLE])) {
      const entityId = world.getEntityId(entity);
      const entityReference = world.assertByIdAndComponents(
        entity[MOVABLE].reference,
        [RENDERABLE]
      )[RENDERABLE].generation;

      // skip if reference frame is unchanged
      if (entityReferences[entityId] === entityReference) continue;

      entityReferences[entityId] = entityReference;

      // skip if entity already interacted
      if (entity[MOVABLE].lastInteraction === entityReference) continue;

      // skip if unable to interact
      if (!isControllable(world, entity)) continue;

      const targetOrientation: Orientation | null =
        entity[MOVABLE].momentum ||
        entity[MOVABLE].orientations[0] ||
        entity[MOVABLE].pendingOrientation;

      if (!targetOrientation) continue;

      const delta = orientationPoints[targetOrientation];
      const targetPosition = add(entity[POSITION], delta);
      const targetEntity = getPushTarget(world, targetPosition);
      if (!targetEntity) continue;

      pushEntity(world, targetEntity, targetOrientation);
      if (entity[PLAYER]) writing(requireComponent(targetEntity, DISPLACABLE)).pushSound = entityId;

      // prevent attacking boxes but allow movements
      writing(entity[MOVABLE]).momentum = targetOrientation;
      writing(entity[MOVABLE]).lastInteraction = entityReference;
    }
  };

  return { onUpdate };
}
