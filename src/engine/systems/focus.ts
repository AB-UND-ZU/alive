import { writing } from "../changes";
import { World } from "../ecs";
import { POSITION } from "../components/position";
import { RENDERABLE } from "../components/renderable";
import { REFERENCE } from "../components/reference";
import { rerenderEntity } from "./renderer";
import { FOCUSABLE } from "../components/focusable";
import { moveEntity } from "./map";
import { ITEM } from "../components/item";
import { isLootable } from "./collect";
import { isDead } from "./damage";
import { PLAYER } from "../components/player";
import { getIdentifierAndComponents } from "../utils";

export default function setupFocus(world: World) {
  let referenceGenerations = -1;
  if (world.metadata.regional) world.metadata.restoreClocks.push(() => { referenceGenerations = -1; });

  const onUpdate = (delta: number) => {
    const generation = world
      .getEntities([RENDERABLE, REFERENCE])
      .reduce((total, entity) => entity[RENDERABLE].generation + total, 0);

    if (referenceGenerations === generation) return;

    const firstUpdate = referenceGenerations === -1;
    referenceGenerations = generation;

    const compassEntity = getIdentifierAndComponents(world, "compass", [ITEM]);
    const carrierEntity =
      compassEntity && world.getEntityById(compassEntity[ITEM].carrier);

    // handle focus highlights and trigger on any reference frame changes for simplicity
    for (const entity of world.getEntities([FOCUSABLE, RENDERABLE, POSITION])) {
      const owner = entity[FOCUSABLE].owner;
      const heroEntity =
        owner === undefined
          ? world.getEntity([PLAYER, POSITION])
          : world.getEntityByIdAndComponents(owner, [PLAYER, POSITION]);
      if (world.metadata.warpPlayer && owner === undefined) continue;
      if (firstUpdate && heroEntity) {
        moveEntity(world, entity, heroEntity[POSITION], false);
      }
      let targetId = entity[FOCUSABLE].target;
      let pendingId = entity[FOCUSABLE].pendingTarget;

      // focus compass on initial drop
      if (
        !targetId &&
        !pendingId &&
        carrierEntity &&
        isLootable(world, carrierEntity) &&
        heroEntity &&
        !isDead(world, heroEntity)
      ) {
        writing(entity[FOCUSABLE]).pendingTarget = compassEntity[ITEM].carrier;
        writing(entity[FOCUSABLE]).highlight = "quest";
        pendingId = entity[FOCUSABLE].pendingTarget;
      }

      let targetEntity = world.getEntityByIdAndComponents(targetId, [POSITION]);
      const pendingEntity = world.getEntityByIdAndComponents(pendingId, [
        POSITION,
      ]);

      // skip if no target
      if (!targetId && !pendingId) continue;

      // handle removing focus
      if (targetEntity && !pendingEntity) {
        writing(entity[FOCUSABLE]).target = undefined;
        rerenderEntity(world, entity);
        continue;
      }

      // handle target disappearing
      if (!targetEntity && !pendingEntity) {
        writing(entity[FOCUSABLE]).target = undefined;
        writing(entity[FOCUSABLE]).pendingTarget = undefined;
        rerenderEntity(world, entity);
        continue;
      }

      // handle changing focus
      if (pendingEntity && targetEntity !== pendingEntity) {
        writing(entity[FOCUSABLE]).target = pendingId;
        targetEntity = pendingEntity;
      }

      // keep focused position on target
      if (
        targetEntity &&
        (entity[POSITION].x !== targetEntity[POSITION].x ||
          entity[POSITION].y !== targetEntity[POSITION].y)
      ) {
        moveEntity(world, entity, targetEntity[POSITION]);
        rerenderEntity(world, entity);
      }
    }
  };

  return { onUpdate };
}
