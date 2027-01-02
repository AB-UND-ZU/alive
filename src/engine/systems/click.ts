import { trackTurns } from "./tick";
import { writing } from "../changes";
import { orderNativeAttempts, reportNativeMotion } from "../nativeOrder";
import { bumpEntity } from "../motion";
import { requireComponent, hasComponent, TypedEntity } from "../entities";
import { World } from "../ecs";
import { Position, POSITION } from "../components/position";
import { RENDERABLE } from "../components/renderable";
import { add } from "../../game/math/std";
import { REFERENCE } from "../components/reference";
import { MOVABLE } from "../components/movable";
import { getCellEntities } from "./map";
import {
  ORIENTABLE,
  Orientation,
  orientationPoints,
} from "../components/orientable";
import { isControllable } from "./freeze";
import { getLimbs, getRoot } from "./damage";
import { STRUCTURABLE } from "../components/structurable";
import { COVERABLE } from "../components/coverable";
import { BUMPABLE } from "../components/bumpable";
import { CLICKABLE } from "../components/clickable";
import { PLAYER } from "../components/player";
import { rerenderEntity } from "./renderer";
import { isFragment } from "./enter";
import { FRAGMENT } from "../components/fragment";
import { MOUNTABLE } from "../components/mountable";

export const isClickable = (world: World, entity: TypedEntity) =>
  hasComponent(entity, CLICKABLE);

export const getClickables = (world: World, position: Position) =>
  getCellEntities(world, position)
    .map((entity) => {
      if (isClickable(world, entity)) return entity;
      if (isFragment(world, entity)) {
        const structurableEntity = world.getEntityById(
          entity[FRAGMENT].structure
        );
        if (structurableEntity && isClickable(world, structurableEntity))
          return structurableEntity;
      }

      return undefined;
    })
    .filter(Boolean) as TypedEntity[];

export const getClickable = (
  world: World,
  position: Position,
  ignoreSnow = false
) =>
  getClickables(world, position).find(
    (clickable) =>
      !requireComponent(clickable, CLICKABLE).clicked &&
      !(ignoreSnow && clickable[COVERABLE]?.type === "snow")
  );

export const clickEntity = (
  world: World,
  entity: TypedEntity,
  target: TypedEntity,
  orientation: Orientation
) => {
  if (entity[ORIENTABLE] && !getRoot(world, entity)[STRUCTURABLE]?.rigid) {
    writing(entity[ORIENTABLE]).facing = orientation;
  }
  if (entity[BUMPABLE]) bumpEntity(world, entity, orientation);
  if (!world.metadata.warpPlayer || !target.IDENTIFIABLE?.name.startsWith("settings_"))
    writing(requireComponent(target, CLICKABLE)).clicked = true;
  rerenderEntity(world, entity);
};

export default function setupClick(world: World) {
  let referenceGenerations = -1;
  const entityReferences = trackTurns(world, () => { referenceGenerations = -1; });

  const onUpdate = (delta: number) => {
    const generation = world
      .getEntities([RENDERABLE, REFERENCE])
      .reduce((total, entity) => entity[RENDERABLE].generation + total, 0);

    if (referenceGenerations === generation) return;

    referenceGenerations = generation;

    const actors = world.getEntities([POSITION, MOVABLE, BUMPABLE]);
    for (const entity of orderNativeAttempts(world, actors, "movement")) {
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
      if (!isControllable(world, entity) || entity[MOUNTABLE]) continue;

      const targetOrientation: Orientation | null =
        entity[MOVABLE].momentum ||
        entity[MOVABLE].orientations[0] ||
        entity[MOVABLE].pendingOrientation;

      if (!targetOrientation) continue;

      const delta = orientationPoints[targetOrientation];
      const limbs = entity[STRUCTURABLE]?.rigid ? getLimbs(world, entity) : [entity];
      for (const limb of limbs) {
        const targetPosition = add(requireComponent(limb, POSITION), delta);
        const target = getClickable(world, targetPosition);
        if (!target || (requireComponent(target, CLICKABLE).player && !entity[PLAYER])) continue;

        clickEntity(world, limb, target, targetOrientation);
        reportNativeMotion(world, entity, entityReference, "idle");
        writing(entity[MOVABLE]).lastInteraction = entityReference;
      }
    }
  };

  return { onUpdate };
}
