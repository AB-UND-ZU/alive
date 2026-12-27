import type { World } from "../ecs";
import type { TypedEntity } from "../entities";
import { Orientation, orientationPoints } from "../components/orientable";
import type { Position } from "../components/position";
import type { ConditionSequence } from "../components/sequencable";
import { add } from "../../game/math/std";
import { spriteRef } from "../../game/assets/spriteIds";
import { getHarvestTarget, saplings } from "../systems/harvest";
import { isSnowy } from "../systems/freeze";
import { castableSkill } from "../systems/action";
import { getPresentations, notifyPresentations, presentationSprites, toolSwings } from "../presentation";
import { createTurnPreview, refresh } from "./turnPreview";

export const previewTool = (world: World, hero: TypedEntity<"POSITION">) => {
  const item = world.getEntityByIdAndComponents(hero.EQUIPPABLE?.tool, ["ITEM"]);
  const tool = item?.ITEM.tool;
  if (!item || (tool !== "axe" && tool !== "pickaxe" && tool !== "shovel")) return;
  const { material } = item.ITEM;
  if (!material || !hero.CONDITIONABLE || hero.CONDITIONABLE[tool] ||
      !hero.INVENTORY || !castableSkill(world, world.assertComponents(hero, ["POSITION", "INVENTORY"]), item))
    return () => {};
  const { start, settle } = createTurnPreview(world);
  const state = start<ConditionSequence>(hero, "condition",
    tool === "shovel" ? "shovelCondition" : "toolCondition", { material, modifier: 0 });
  return (rejected = false) => settle(!rejected)(hero, "condition", state, hero.SEQUENCABLE?.states.condition);
};

export const previewHarvest = (
  world: World, hero: TypedEntity<"POSITION">, origin: Position, facing: Orientation
) => {
  const item = world.getEntityByIdAndComponents(hero.EQUIPPABLE?.tool, ["ITEM"]);
  const tool = item?.ITEM.tool;
  if (!item || (tool !== "axe" && tool !== "pickaxe") || !hero.ACTIONABLE?.toolEquipped) return;
  const state = getPresentations(world).get(world.getEntityId(hero))?.condition;
  if (state?.name !== "toolCondition" || isSnowy(world, add(origin, orientationPoints[facing]))) return;
  const target = getHarvestTarget(world, { ...hero, POSITION: origin }, item, facing);
  if (!target?.HARVESTABLE || target.FOG?.visibility !== "visible") return;
  const previous = toolSwings.get(state);
  // A held direction can reach its next turn before the last impact arrives.
  const available = previous?.target === target && previous.cancel
    ? Math.min(target.HARVESTABLE.amount, previous.remaining) : target.HARVESTABLE.amount;
  if (available <= 0) return;
  const remaining = available - (hero.CONDITIONABLE?.[tool]?.amount ?? 0);
  const swing = { target, facing, started: state.elapsed, remaining };
  toolSwings.set(state, swing);
  return {
    target,
    replay(from: Position) {
      return from.x === origin.x && from.y === origin.y &&
        getHarvestTarget(world, { ...hero, POSITION: from }, item, facing) === target;
    },
    settle(confirmed: boolean) {
      const current = toolSwings.get(state);
      if (current === swing && !confirmed) {
        current.cancel?.();
        toolSwings.delete(state);
      }
    },
  };
};

// Only draw a scheduled stage while its confirmation is in flight. Harvest,
// snow and replacement by a mature crop stay under the host's control.
export const createGrowthPrediction = (world: World) => {
  const growing = new Set<TypedEntity>();
  let generation = -1;
  return (through: number, confirmed = false) => {
    if (confirmed && through >= 0 && through < generation) return;
    if (!confirmed && through === generation) return;
    generation = through;
    for (const entity of growing) {
      presentationSprites.delete(entity);
      refresh(entity);
    }
    growing.clear();
    if (generation <= world.metadata.gameEntity.RENDERABLE.generation) return;
    for (const soil of world.getEntities(["FARMABLE", "POSITION"])) {
      const { progress, nextGeneration, sapling } = soil.FARMABLE;
      if (progress === undefined || nextGeneration === undefined || nextGeneration > generation ||
          !saplings[progress + 1] || isSnowy(world, soil.POSITION)) continue;
      const entity = world.getEntityByIdAndComponents(sapling, ["SPRITE", "FOG"]);
      if (entity?.FOG.visibility !== "visible") continue;
      presentationSprites.set(entity, spriteRef(saplings[progress + 1]));
      growing.add(entity);
      refresh(entity);
    }
    if (growing.size) notifyPresentations(world);
  };
};
