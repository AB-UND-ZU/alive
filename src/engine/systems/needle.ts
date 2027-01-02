import { writing } from "../changes";
import { FOCUSABLE } from "../components/focusable";
import { getClosestPlayer } from "../players";
import { World } from "../ecs";
import { POSITION } from "../components/position";
import { RENDERABLE } from "../components/renderable";
import { REFERENCE } from "../components/reference";
import { MOVABLE } from "../components/movable";
import { ORIENTABLE } from "../components/orientable";
import { ITEM } from "../components/item";
import { rerenderEntity } from "./renderer";
import { TRACKABLE } from "../components/trackable";
import {
  getAbsoluteQuadrant,
  relativeOrientations,
} from "../../game/math/path";
import { PLAYER } from "../components/player";
import { getIdentifier } from "../utils";
import { aspectRatio } from "../../renderers/interface/dimensions";
import { LEVEL } from "../components/level";
import { add } from "../../game/math/std";

export default function setupNeedle(world: World) {
  let referenceGenerations = -1;
  if (world.metadata.regional) world.metadata.restoreClocks.push(() => { referenceGenerations = -1; });
  const entityReferences: Record<string, string> = {};

  const onUpdate = (delta: number) => {
    const generation = world
      .getEntities([RENDERABLE, REFERENCE])
      .reduce((total, entity) => entity[RENDERABLE].generation + total, 0);

    if (referenceGenerations === generation) return;

    referenceGenerations = generation;

    // handle needles
    for (const entity of world.getEntities([
      ORIENTABLE,
      TRACKABLE,
      RENDERABLE,
    ])) {
      const entityId = world.getEntityId(entity);
      const originId = entity[ITEM] ? entity[ITEM].carrier : entityId;
      const targetId = entity[TRACKABLE].target;

      const carrier = world.getEntityByIdAndComponents(entity[ITEM]?.carrier, [
        PLAYER,
      ]);
      const owner = world.getEntityByIdAndComponents(entity[FOCUSABLE]?.owner, [
        PLAYER,
      ]);
      const heroEntity = world.metadata.warpPlayer
        ? carrier ||
          owner ||
          getClosestPlayer(
            world,
            entity[POSITION] ||
              world.getEntityById(entity[ITEM]?.carrier)?.POSITION || {
                x: 0,
                y: 0,
              },
            [PLAYER]
          )
        : world.getEntity([PLAYER]);
      const heroId = heroEntity && world.getEntityId(heroEntity);

      if (
        (!world.metadata.warpPlayer || !entity[FOCUSABLE]) &&
        heroId &&
        !entity[TRACKABLE].target
      ) {
        // point dropped compass to hero
        writing(entity[TRACKABLE]).target = heroId;
        continue;
      } else if (
        (originId === targetId && targetId === heroId) ||
        (world.metadata.warpPlayer &&
          carrier &&
          world.getEntityById(targetId)?.[PLAYER])
      ) {
        // point picked up compass to player spawn
        const spawn = getIdentifier(world, "spawn");
        writing(entity[TRACKABLE]).target = spawn && world.getEntityId(spawn);
        continue;
      }

      // reset needle
      if (!originId || !targetId) {
        writing(entity[ORIENTABLE]).facing = undefined;
        continue;
      }

      const originEntity = world.getEntityByIdAndComponents(originId, [
        POSITION,
      ]);
      const targetEntity = world.getEntityByIdAndComponents(targetId, [
        POSITION,
      ]);

      // clear target if focus is lost
      if (!targetEntity || !originEntity) {
        writing(entity[TRACKABLE]).target = undefined;
        continue;
      }

      const originReference = originEntity[MOVABLE]
        ? world.assertByIdAndComponents(originEntity[MOVABLE].reference, [
            RENDERABLE,
          ])[RENDERABLE].generation
        : originEntity[RENDERABLE]?.generation || 0;
      const targetReference = targetEntity[MOVABLE]
        ? world.assertByIdAndComponents(targetEntity[MOVABLE].reference, [
            RENDERABLE,
          ])[RENDERABLE].generation
        : targetEntity[RENDERABLE]?.generation || 0;
      const entityReference = `${originId}.${originReference}:${targetId}.${targetReference}`;

      // skip if reference frame is unchanged
      if (entityReferences[entityId] === entityReference) continue;

      entityReferences[entityId] = entityReference;

      const currentOrientation = entity[ORIENTABLE].facing;
      const size = world.metadata.gameEntity[LEVEL].size;
      const targetOrientations = relativeOrientations(
        world,
        originEntity[POSITION],
        targetEntity[POSITION],
        aspectRatio,
        entity[TRACKABLE].quadrant &&
          add(
            entity[TRACKABLE].quadrant,
            getAbsoluteQuadrant(
              size,
              originEntity[POSITION],
              targetEntity[POSITION]
            )
          )
      );

      // reorient needle lazily, only if within 45° of a linear direction
      // is not matching current orientation, or if flipping edges
      if (
        ((targetOrientations.length === 1 || !currentOrientation) &&
          currentOrientation !== targetOrientations[0]) ||
        !targetOrientations.includes(currentOrientation)
      ) {
        writing(entity[ORIENTABLE]).facing = targetOrientations[0];
        rerenderEntity(world, entity);
        rerenderEntity(world, originEntity);
      }
    }
  };

  return { onUpdate };
}
