import { combine } from "../../game/math/std";
import type { World } from "../ecs";
import type { TypedEntity } from "../entities";
import { orientationPoints, orientations } from "../components/orientable";
import type { Position } from "../components/position";
import { canAdvancePrism, chaseOrientations, roseEscape } from "../systems/ai";
import { getAttackables } from "../systems/damage";
import { isControllable } from "../systems/freeze";
import { isWalkable } from "../systems/movement";

export const onWorldClock = (world: World, unit: TypedEntity) =>
  unit.MOVABLE?.reference === world.getEntityId(world.metadata.gameEntity);

// Only project a visible walk with a known first choice. Never roll the
// host's random turn at a wall, pick a diagonal or move a confirmed entity.
export const nextMobCell = (world: World, unit: TypedEntity) => {
  if (!unit.NPC || !unit.POSITION || unit.FOG?.visibility !== "visible" ||
      !onWorldClock(world, unit) || !isControllable(world, unit) ||
      unit.FRAGMENT || unit.STRUCTURABLE || unit.MOVABLE?.flying || unit.MOVABLE?.swimming) return;
  const pattern = unit.BEHAVIOUR?.patterns.find(p =>
    p.name !== "eye" && p.name !== "vulnerable" && !(p.name === "wait" && p.memory.ticks === 0));
  const size = world.metadata.gameEntity.LEVEL.size;
  let direction;
  if (pattern?.name === "prism") {
    direction = unit.ORIENTABLE?.facing;
    if (!direction) return;
    const target = combine(size, unit.POSITION, orientationPoints[direction]);
    if (!canAdvancePrism(world, world.assertComponents(unit, ["POSITION"]), target)) return;
  } else if (pattern?.name === "rose" && !unit.ORIENTABLE?.facing) {
    direction = roseEscape(world, unit.POSITION)?.[0];
  } else if (pattern?.name === "chase" || (pattern?.name === "chase_slow" && !pattern.memory.stepped)) {
    const choices = chaseOrientations(world, unit.POSITION, pattern.memory.range);
    if (choices?.length === 1) direction = choices[0];
  }
  if (!direction) return;
  const target = combine(size, unit.POSITION, orientationPoints[direction]);
  if (world.metadata.gameEntity.LEVEL.initialized[target.x]?.[target.y] && isWalkable(world, target))
    return target;
};

export const canContest = (world: World, unit: TypedEntity, turns: number) => {
  if (!onWorldClock(world, unit)) return true;
  if (!turns) return false;
  const first = unit.BEHAVIOUR?.patterns[0];
  return unit.MOVABLE?.momentum !== undefined || first?.name !== "wait" || first.memory.ticks < turns;
};

export const arrivingMob = (world: World, cell: Position) => {
  for (const direction of orientations) {
    const from = combine(world.metadata.gameEntity.LEVEL.size, cell, orientationPoints[direction]);
    for (const unit of getAttackables(world, from)) {
      const to = nextMobCell(world, unit);
      if (to && to.x === cell.x && to.y === cell.y) return unit;
    }
  }
};
