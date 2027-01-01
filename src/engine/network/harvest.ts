import { play } from "../../game/sound";
import { playHarvest } from "../../game/assets/sequences";
import { previewSound } from "./sound";
import type { World } from "../ecs";
import type { TypedEntity } from "../entities";
import { Orientation, orientationPoints } from "../components/orientable";
import type { Position } from "../components/position";
import { add, combine } from "../../game/math/std";
import { spriteRef } from "../../game/assets/spriteIds";
import { canPlot, getBuildingDeal } from "../systems/build";
import { missingFunds } from "../systems/popup";
import { getItemStats } from "../../game/balancing/equipment";
import { getConditionAmount, getSelectedConstruction } from "../systems/trigger";
import { blocksTool, getBuildTarget, getHarvestTarget, saplings } from "../systems/harvest";
import { isSnowy } from "../systems/freeze";
import { getPresentations, notifyPresentations, pendingHooks, pendingPlots, presentationSprites, toolSwings } from "../presentation";
import { canExtendLine } from "../systems/fishing";
import { disposeParticles } from "../systems/map";
import { refresh } from "./turnPreview";

export const opensBuildMenu = (world: World, hero: TypedEntity) =>
  hero.ACTIONABLE?.toolEquipped && !hero.CONDITIONABLE?.build && !hero.CONDITIONABLE?.hammer &&
  world.getEntityById(hero.EQUIPPABLE?.tool)?.ITEM?.tool === "hammer";

export const previewPlot = (world: World, hero: TypedEntity<"POSITION">) => {
  const construction = getSelectedConstruction(world, hero);
  const target = combine(world.metadata.gameEntity.LEVEL.size, hero.POSITION,
    orientationPoints[hero.ORIENTABLE?.facing || "up"]);
  if (!construction || !canPlot(world, hero, target) ||
      missingFunds(world, hero, getBuildingDeal(construction)).length) return;
  pendingPlots.set(hero, target);
  return () => {
    if (pendingPlots.get(hero) === target) pendingPlots.delete(hero);
  };
};

export const blocksToolPush = (world: World, hero: TypedEntity, cell: Position) => {
  const tool = world.getEntityById(hero.EQUIPPABLE?.tool)?.ITEM?.tool;
  if (tool !== "axe" && tool !== "pickaxe") return false;
  const state = getPresentations(world).get(world.getEntityId(hero))?.condition;
  return !!(hero.CONDITIONABLE?.[tool] || state?.name === "toolCondition") &&
    !isSnowy(world, cell) && blocksTool(world, hero, cell);
};

export const previewHarvest = (
  world: World, hero: TypedEntity<"POSITION">, origin: Position, facing: Orientation, seq?: number
) => {
  const item = world.getEntityByIdAndComponents(hero.EQUIPPABLE?.tool, ["ITEM"]);
  const tool = item?.ITEM.tool;
  if (!item || (tool !== "axe" && tool !== "pickaxe" && tool !== "hammer") || !hero.ACTIONABLE?.toolEquipped) return;
  const state = getPresentations(world).get(world.getEntityId(hero))?.condition;
  if (state?.name !== "toolCondition" || isSnowy(world, add(origin, orientationPoints[facing]))) return;
  const find = (from: Position) => tool === "hammer"
    ? getBuildTarget(world, { ...hero, POSITION: from }, item, facing)
    : getHarvestTarget(world, { ...hero, POSITION: from }, item, facing);
  const target = find(origin);
  if (!target || target.FOG?.visibility !== "visible") return;
  const amount = tool === "hammer" && target.STATS
    ? target.STATS.maxHp - target.STATS.hp : target.HARVESTABLE?.amount;
  if (!amount) return;
  const previous = toolSwings.get(state);
  // A held direction can reach its next turn before the last impact arrives.
  const available = previous?.target === target
    ? Math.min(amount, previous.remaining) : amount;
  if (available <= 0) return;
  // The first swing can precede confirmation of the equip action.
  const strength = hero.CONDITIONABLE?.[tool]?.amount ?? getConditionAmount(tool, getItemStats(item.ITEM), 1);
  const remaining = available - strength;
  const impact = seq === undefined ? undefined : () =>
    previewSound(world, seq, () => playHarvest(world, hero, target, tool));
  const swing = { target, facing, started: state.elapsed, remaining, pending: true, impact };
  toolSwings.set(state, swing);
  return {
    target,
    replay(from: Position) {
      return from.x === origin.x && from.y === origin.y &&
        find(from) === target;
    },
    settle(confirmed: boolean) {
      const current = toolSwings.get(state);
      if (current !== swing) return;
      current.pending = false;
      if (!confirmed) {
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

// Only the line is speculative. Bait and catches belong to the host.
export function previewLine(world: World, hero: TypedEntity, origin: Position, facing: Orientation, seq?: number) {
  const state = getPresentations(world).get(world.getEntityId(hero))?.condition;
  const hook = hero.CONDITIONABLE?.hook;
  if (!hook || hook.orientation || state?.name !== "hookCondition" || pendingHooks.has(state)) return;
  let length = 0;
  while (length < hook.modifier && canExtendLine(world, origin, facing, length)) length++;
  const pending = { ...hook, orientation: facing, generation: state.elapsed, modifier: length };
  pendingHooks.set(state, pending);
  if (seq !== undefined) previewSound(world, seq, () => play(world, hero, "fish", { variant: 1 }));
  refresh(hero);
  return {
    target: hero,
    replay: (from: Position) => from.x === origin.x && from.y === origin.y &&
      getPresentations(world).get(world.getEntityId(hero))?.condition === state,
    settle(accepted: boolean) {
      if (pendingHooks.get(state) !== pending) return;
      pendingHooks.delete(state);
      const actual = hero.CONDITIONABLE?.hook;
      if (accepted && actual?.orientation === facing) {
        state.elapsed = Math.max(state.elapsed, actual.generation + state.elapsed - pending.generation);
      } else {
        disposeParticles(world, state);
        delete state.args.tossed;
      }
      refresh(hero);
    },
  };
}
