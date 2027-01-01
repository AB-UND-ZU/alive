import { writing } from "../changes";
import { World } from "../ecs";
import { Position, POSITION } from "../components/position";
import { RENDERABLE } from "../components/renderable";
import { add } from "../../game/math/std";
import { REFERENCE } from "../components/reference";
import { MOVABLE } from "../components/movable";
import {
  ORIENTABLE,
  Orientation,
  orientationPoints,
} from "../components/orientable";
import { isControllable, isSnowy } from "./freeze";
import { getLootable } from "./collect";
import { ITEM } from "../components/item";
import { EQUIPPABLE } from "../components/equippable";
import { CONDITIONABLE } from "../components/conditionable";
import { isLimbWalkable } from "./movement";
import { canRedeem } from "./popup";
import { Deal } from "../components/popup";
import { getBuildTarget, isCell, triggerTool } from "./harvest";
import { Construction } from "../../game/balancing/building";
import { hasComponent, TypedEntity } from "../entities";
import { getItemStats } from "../../game/balancing/equipment";
import { BUILDABLE } from "../components/buildable";
import { STATS } from "../components/stats";
import { createCell } from "../../bindings/creation";
import { disposeEntity, getCellEntities } from "./map";
import { getSelectedConstruction } from "./trigger";
import { orientationDelta } from "../../game/math/path";
import { HARVESTABLE } from "../components/harvestable";
import { isImmersible, isSubmerged } from "./immersion";
import { colors } from "../../game/assets/colors";
import {
  addBackground,
  colorizeSprite,
  recolorSprite,
} from "../../game/assets/ui";
import { IMMERSIBLE } from "../components/immersible";
import { LIQUID } from "../components/liquid";
import { COLLIDABLE } from "../components/collidable";
import { FOG } from "../components/fog";
import { LOCKABLE } from "../components/lockable";
import { ENTERABLE } from "../components/enterable";
import { updateShoreline } from "./water";
import { orderNativeAttempts, reportNativeMotion } from "../nativeOrder";
import { noteEffect } from "../effectEvents";
import { play } from "../../game/sound";

export const canPlot = (world: World, entity: TypedEntity, position: Position) => {
  const construction = getSelectedConstruction(world, entity);

  if (!construction) return false;

  if (construction.effort && Object.values(orientationPoints).some(offset =>
    getCellEntities(world, add(position, offset)).some(cell => cell[LOCKABLE])
  )) return false;

  return construction.grounds.some((ground) => {
    const cells = getCellEntities(world, position).filter(
      (cell) =>
        isCell(world, cell) && cell[FOG]?.type !== "air" && !cell[LIQUID] &&
        (!cell[ENTERABLE] || cell[ENTERABLE].reserved || cell[COLLIDABLE] || cell[LOCKABLE])
    );
    if (ground === "air" && cells.length === 0) return true;
    if (
      ground === "sand" &&
      cells.length > 0 &&
      cells.every((cell) =>
        cell[HARVESTABLE] && ["sand", "beach"].includes(cell[HARVESTABLE].resource)
      )
    )
      return true;
    if (
      ground === "path" &&
      cells.length > 0 &&
      cells.every((cell) => cell[HARVESTABLE]?.resource === "path")
    )
      return true;
    if (
      ground === "water" &&
      isImmersible(world, position) && !isSubmerged(world, position) &&
      cells.every((cell) => hasComponent(cell, IMMERSIBLE))
    )
      return true;

    return false;
  });
};

export const canConstruct = (
  world: World,
  entity: TypedEntity<"EQUIPPABLE">,
  construction: Construction
) => {
  const toolItem = world.getEntityByIdAndComponents(entity[EQUIPPABLE].tool, [
    ITEM,
  ]);
  if (!toolItem || toolItem[ITEM].tool !== "hammer") return false;
  const toolStats = getItemStats(toolItem[ITEM]);
  return toolStats.build >= construction.level;
};

export const canBuild = (
  world: World,
  entity: TypedEntity<"EQUIPPABLE">,
  construction: Construction
) => {
  const constructable = canConstruct(world, entity, construction);
  const shoppable = canRedeem(world, entity, getBuildingDeal(construction));
  return shoppable && constructable;
};

export const getPlotPreview = (
  world: World,
  construction: Construction,
  variant: number,
  position: Position
) => {
  const immersible = isImmersible(world, position);
  const previewSprite = colorizeSprite(
    construction.variants[variant].sprite || construction.sprite,
    colors.green,
    colors.lime
  );
  const backgroundSprite = immersible
    ? recolorSprite(previewSprite, { [colors.black]: colors.navy })
    : previewSprite;
  return addBackground(
    [backgroundSprite],
    immersible ? colors.navy : colors.black
  )[0];
};

export const getBuildingDeal = (construction: Construction): Deal => ({
  item: { amount: 0 },
  stock: Infinity,
  prices: construction.parts,
});

export default function setupBuild(world: World) {
  let referenceGenerations = -1;
  const entityReferences: Record<string, number> = {};

  const onUpdate = (delta: number) => {
    const generation = world
      .getEntities([RENDERABLE, REFERENCE])
      .reduce((total, entity) => entity[RENDERABLE].generation + total, 0);

    if (referenceGenerations === generation) return;

    referenceGenerations = generation;

    // handle plots finishing building
    for (const entity of world.getEntities([
      BUILDABLE,
      POSITION,
      RENDERABLE,
      STATS,
    ])) {
      if (entity[STATS].hp < entity[STATS].maxHp) continue;
      noteEffect(world, "terrain", world.getEntityId(entity), entity.POSITION);

      // replace plot with cell
      play(world, entity, "build", { intensity: 2, notes: 3, spacing: 45 });
      createCell(world, entity[POSITION], entity[BUILDABLE].cell, "hidden");
      disposeEntity(world, entity);

      // clear water
      if (
        ["jetty_horizontal", "jetty_vertical"].includes(entity[BUILDABLE].cell)
      ) {
        getCellEntities(world, entity[POSITION]).forEach((cell) => {
          if (hasComponent(cell, IMMERSIBLE)) {
            disposeEntity(world, cell);
          }
        });
        const { x, y } = entity[POSITION];
        writing(world.metadata.gameEntity.LEVEL.cells[x])[y] = entity[BUILDABLE].cell;
        updateShoreline(world, entity[POSITION]);
      }
    }

    // handle player building or reparing
    const builders = world.getEntities([
      POSITION,
      MOVABLE,
      EQUIPPABLE,
      CONDITIONABLE,
      ORIENTABLE,
    ]);
    for (const entity of orderNativeAttempts(world, builders, "movement")) {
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

      // skip if not building or repairing
      const toolItem = world.getEntityByIdAndComponents(
        entity[EQUIPPABLE].tool,
        [ITEM]
      );
      const hammerCondition = entity[CONDITIONABLE].hammer;
      const buildCondition = entity[CONDITIONABLE].build;
      if (
        !isControllable(world, entity) ||
        (!hammerCondition && !buildCondition) ||
        toolItem?.[ITEM].tool !== "hammer"
      )
        continue;

      const targetOrientation: Orientation | null =
        entity[MOVABLE].orientations[0] || entity[MOVABLE].pendingOrientation;

      if (!targetOrientation) continue;

      const targetPosition = add(entity[POSITION], orientationPoints[targetOrientation]);
      if (isSnowy(world, targetPosition)) continue;

      const currentOrientation = entity[ORIENTABLE].facing;
      const construction = getSelectedConstruction(world, entity);

      if (
        buildCondition &&
        construction &&
        construction.variants.length > 1 &&
        currentOrientation
      ) {
        const rotations = orientationDelta(
          currentOrientation,
          targetOrientation
        );
        const clockwise = rotations === 1;
        const counterClockwise = rotations === -1;
        if (clockwise) {
          if (buildCondition.modifier < construction.variants.length - 1) {
            writing(buildCondition).modifier += 1;
            writing(entity[MOVABLE]).orientations = [];
            writing(entity[MOVABLE]).pendingOrientation = undefined;
            writing(entity[MOVABLE]).lastInteraction = entityReference;
            reportNativeMotion(world, entity, entityReference, "idle");
            continue;
          }
          writing(buildCondition).modifier = 0;
        } else if (counterClockwise) {
          if (buildCondition.modifier > 0) {
            writing(entity[MOVABLE]).orientations = [];
            writing(entity[MOVABLE]).pendingOrientation = undefined;
            writing(entity[MOVABLE]).lastInteraction = entityReference;
            reportNativeMotion(world, entity, entityReference, "idle");
            writing(buildCondition).modifier -= 1;
            continue;
          }
          writing(buildCondition).modifier = construction.variants.length - 1;
        }
      }
      writing(entity[ORIENTABLE]).facing = targetOrientation;
      const walkable = isLimbWalkable(world, entity, targetPosition);
      const lootable = getLootable(world, targetPosition, entity);

      let worked = !!buildCondition;
      if (buildCondition) {
        if (currentOrientation === targetOrientation && walkable) {
          continue;
        }
      } else if (hammerCondition) {
        const targetEntity = getBuildTarget(
          world,
          entity,
          toolItem,
          targetOrientation
        );

        if (targetEntity) {
          worked = true;
          triggerTool(world, entity, toolItem);
        } else if (walkable || lootable) {
          // prevent all actions except walking and looting
          continue;
        }
      }

      writing(entity[MOVABLE]).lastInteraction = entityReference;
      reportNativeMotion(world, entity, entityReference, worked ? "idle" : "blocked");
    }
  };

  return { onUpdate };
}
