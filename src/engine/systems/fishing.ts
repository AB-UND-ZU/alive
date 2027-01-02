import { trackTurns } from "./tick";
import { writing } from "../changes";
import { reportNativeMotion } from "../nativeOrder";
import { bumpEntity } from "../motion";
import { hasComponent, TypedEntity } from "../entities";
import { World } from "../ecs";
import { Position, POSITION } from "../components/position";
import { RENDERABLE } from "../components/renderable";
import { REFERENCE } from "../components/reference";
import { MOVABLE } from "../components/movable";
import { disposeEntity, getCellEntities } from "./map";
import { rerenderEntity } from "./renderer";
import { ACTIONABLE } from "../components/actionable";
import { EQUIPPABLE } from "../components/equippable";
import { ITEM } from "../components/item";
import { addToInventory } from "./collect";
import { INVENTORY } from "../components/inventory";
import { CONDITIONABLE } from "../components/conditionable";
import { isControllable, isSnowy } from "./freeze";
import { Orientation, orientationPoints } from "../components/orientable";
import { HOOKABLE } from "../components/hookable";
import { isWalkable } from "./movement";
import { isSubmerged } from "./immersion";
import { BUMPABLE } from "../components/bumpable";
import { BAITABLE } from "../components/baitable";
import { attemptBubbleAbsorb } from "./magic";
import { add, combine, getDistance } from "../../game/math/std";
import { LEVEL } from "../components/level";
import { play } from "../../game/sound";

export const stowHook = (world: World, entity: TypedEntity) => {
  const conditions = entity[CONDITIONABLE];
  if (!conditions?.hook) return;
  if (!conditions.hook.orientation)
    addToInventory(world, entity, { [ITEM]: { stackable: "worm", amount: 1 } }, 1);
  delete writing(conditions).hook;
};

export const getHookables = (world: World, position: Position) =>
  getCellEntities(world, position).filter(
    (entity) => hasComponent(entity, HOOKABLE)
  ) as TypedEntity<"POSITION" | "HOOKABLE">[];

export const getHookable = (world: World, position: Position) =>
  getHookables(world, position)[0];

export const isWireTossable = (world: World, position: Position) =>
  isWalkable(world, position) ||
  getHookable(world, position) ||
  isSubmerged(world, position);

export function canExtendLine(world: World, origin: Position, facing: Orientation, length: number) {
  const size = world.metadata.gameEntity.LEVEL.size;
  const offset = orientationPoints[facing];
  const from = combine(size, origin, { x: offset.x * length, y: offset.y * length });
  const next = combine(size, from, offset);
  return !getHookable(world, from) && !!isWireTossable(world, next);
}

export const aimedHook = (world: World, entity: TypedEntity, origin: Position, direction: Orientation) => {
  const hook = entity[CONDITIONABLE]?.hook;
  if (hook && isControllable(world, entity) && !isSnowy(world, add(origin, orientationPoints[direction])))
    return hook;
};

export default function setupFishing(world: World) {
  let referenceGenerations = -1;
  const entityReferences = trackTurns(world, () => { referenceGenerations = -1; });

  const onUpdate = (delta: number) => {
    const generation = world
      .getEntities([RENDERABLE, REFERENCE])
      .reduce((total, entity) => entity[RENDERABLE].generation + total, 0);

    if (referenceGenerations === generation) return;

    referenceGenerations = generation;

    // handle entities fishing
    for (const entity of world.getEntities([
      ACTIONABLE,
      CONDITIONABLE,
      EQUIPPABLE,
      INVENTORY,
      MOVABLE,
      POSITION,
      RENDERABLE,
    ])) {
      const entityId = world.getEntityId(entity);
      const entityReference = world.assertByIdAndComponents(
        entity[MOVABLE].reference,
        [RENDERABLE]
      )[RENDERABLE].generation;

      // skip if reference frame is unchanged
      if (entityReferences[entityId] === entityReference) continue;

      entityReferences[entityId] = entityReference;

      const targetOrientation: Orientation | null =
        entity[MOVABLE].pendingOrientation || entity[MOVABLE].orientations[0];

      if (!targetOrientation) continue;
      const condition = aimedHook(world, entity, entity[POSITION], targetOrientation);
      if (!condition) continue;

      if (!condition.orientation) {
        writing(condition);
        condition.orientation = targetOrientation;
        rerenderEntity(world, entity);
      }

      // mark as interacted but keep pending movement
      writing(entity[MOVABLE]).lastInteraction = entityReference;
      reportNativeMotion(world, entity, entityReference, "idle");
    }

    // handle catching targets in baits
    for (const entity of world.getEntities([
      BAITABLE,
      BUMPABLE,
      RENDERABLE,
      POSITION,
    ])) {
      const entityId = world.getEntityId(entity);
      const caughtId = entity[BAITABLE].caught;
      const caughtEntity = world.getEntityByIdAndComponents(caughtId, [
        HOOKABLE,
        POSITION,
      ]);
      const size = world.metadata.gameEntity[LEVEL].size;

      // dispose remaining baits
      const casterEntity = world.getEntityById(entity[BAITABLE].caster);
      if (!casterEntity?.[CONDITIONABLE]?.hook) {
        disposeEntity(world, entity);
        continue;
      }

      if (caughtId) {
        // clean up escaped catches
        if (
          !caughtEntity ||
          getDistance(entity[POSITION], caughtEntity[POSITION], size) !== 0
        ) {
          writing(entity[BAITABLE]).caught = undefined;
        }
      }

      // skip if already caught something
      if (entity[BAITABLE].caught) continue;

      const hookable = getHookable(world, entity[POSITION]);

      if (hookable) {
        const hookableId = world.getEntityId(hookable);

        if (attemptBubbleAbsorb(world, hookable)) {
          writing(hookable[HOOKABLE]).escaping = true;
        } else {
          writing(hookable[HOOKABLE]).escaping = false;
        }

        writing(hookable[HOOKABLE]).hooked = entityId;
        writing(hookable[HOOKABLE]).catching = undefined;
        writing(entity[BAITABLE]).caught = hookableId;
        play(world, entity, "fish", { variant: 3 });
        bumpEntity(world, entity, "down");
        rerenderEntity(world, entity);
      }
    }

    // handle hooked entities
    for (const entity of world.getEntities([HOOKABLE, MOVABLE, POSITION, RENDERABLE])) {
      const entityId = world.getEntityId(entity);
      const entityReference = world.assertByIdAndComponents(
        entity[MOVABLE].reference,
        [RENDERABLE]
      )[RENDERABLE].generation;

      // skip if reference frame is unchanged
      if (entityReferences[entityId] === entityReference) continue;

      entityReferences[entityId] = entityReference;

      // skip if not hooked
      if (
        !isControllable(world, entity) ||
        (!entity[HOOKABLE].hooked && !entity[HOOKABLE].catching)
      )
        continue;

      const hookedId = entity[HOOKABLE].hooked;
      const baitEntity =
        hookedId &&
        world.getEntityByIdAndComponents(hookedId, [
          BAITABLE,
          BUMPABLE,
          RENDERABLE,
        ]);
      const catchingId = entity[HOOKABLE].catching;
      const casterEntity = catchingId && world.getEntityById(catchingId);

      // clear up stale hooks
      if ((catchingId && !casterEntity) || (hookedId && !baitEntity)) {
        writing(entity[HOOKABLE]).hooked = undefined;
        writing(entity[HOOKABLE]).catching = undefined;
        writing(entity[HOOKABLE]).escaping = false;
        continue;
      }

      const targetOrientation: Orientation | null =
        entity[MOVABLE].pendingOrientation || entity[MOVABLE].orientations[0];

      if (!targetOrientation) continue;

      if (
        (!baitEntity && !casterEntity) ||
        (!entity[HOOKABLE].catching && entity[HOOKABLE].escaping)
      ) {
        // escape
        if (entity[HOOKABLE].hooked) play(world, entity, "escape", { notes: 4, spacing: 110 });
        writing(entity[HOOKABLE]).hooked = undefined;
        writing(entity[HOOKABLE]).catching = undefined;
        writing(entity[HOOKABLE]).escaping = false;
        continue;
      } else if (!entity[HOOKABLE].escaping && baitEntity) {
        // escape on next movement
        writing(entity[HOOKABLE]).escaping = true;
        play(world, entity, "fish", { variant: 4 });
        bumpEntity(world, baitEntity, "down");
        rerenderEntity(world, baitEntity);

        if (entity[BUMPABLE]) {
          bumpEntity(world, entity, targetOrientation);
        }
      }

      // mark as interacted but keep pending movement
      writing(entity[MOVABLE]).lastInteraction = entityReference;
    }
  };

  return { onUpdate };
}
