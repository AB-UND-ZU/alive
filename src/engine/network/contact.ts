import { displayTurn } from "../presentation";
import { relativeOrientations } from "../../game/math/path";
import { combine, getDistance } from "../../game/math/std";
import type { World } from "../ecs";
import type { TypedEntity } from "../entities";
import { orientationPoints, orientations } from "../components/orientable";
import type { Position } from "../components/position";
import { canAdvancePrism, chaseOrientations, eyeCanChase, roseEscape } from "../systems/ai";
import { getAttackables } from "../systems/damage";
import { isControllable } from "../systems/freeze";
import { getClosestPlayer } from "../players";
import { isMovable, isWalkable } from "../systems/movement";

export const onWorldClock = (world: World, unit: TypedEntity) =>
  unit.MOVABLE?.reference === world.getEntityId(world.metadata.gameEntity);

export function pursuitTarget(world: World, unit: TypedEntity) {
  const plan = unit.BEHAVIOUR?.targeting;
  if (!plan) return unit.POSITION && getClosestPlayer(world, unit.POSITION, ["POSITION"]);
  const tick = Math.max(displayTurn(world), world.metadata.gameEntity.RENDERABLE.generation + 1);
  const id = plan.effective !== undefined && tick >= plan.effective ? plan.pending : plan.active;
  const player = world.getEntityByIdAndComponents(id ?? undefined, ["POSITION", "PLAYER", "STATS"]);
  if (player && player.STATS.hp > 0 && !player.PLAYER.ghost && player.PLAYER.connected !== false)
    return player;
}

// Only project a visible walk with a known first choice. Never roll the
// host's random turn at a wall, pick a diagonal or move a confirmed entity.
export const nextMobCell = (world: World, unit: TypedEntity) => {
  if (!unit.NPC || !unit.POSITION || unit.FOG?.visibility !== "visible" ||
      !onWorldClock(world, unit) || !isControllable(world, unit) ||
      unit.FRAGMENT || unit.STRUCTURABLE || unit.MOVABLE?.flying || unit.MOVABLE?.swimming) return;
  const pattern = unit.BEHAVIOUR?.patterns.find(p =>
    p.name !== "eye" && p.name !== "vulnerable" && !(p.name === "wait" && p.memory.ticks === 0));
  const size = world.metadata.gameEntity.LEVEL.size;
  const targetPlayer = pursuitTarget(world, unit);
  if (pattern?.name !== "prism" && unit.BEHAVIOUR?.targeting && !targetPlayer) return;
  if (unit.BEHAVIOUR?.patterns.some(p => p.name === "eye")) {
    const player = targetPlayer;
    if (!player || !eyeCanChase(getDistance(unit.POSITION, player.POSITION, size, 0.69), !unit.TOOLTIP?.idle)) return;
  }
  let direction;
  if (pattern?.name === "prism") {
    direction = unit.ORIENTABLE?.facing;
    if (!direction) return;
    const target = combine(size, unit.POSITION, orientationPoints[direction]);
    if (!canAdvancePrism(world, world.assertComponents(unit, ["POSITION"]), target)) return;
  } else if ((pattern?.name === "orb" || pattern?.name === "violet") &&
             !pattern.memory.stationary && !unit.ORIENTABLE?.facing && !unit.TOOLTIP?.idle) {
    // At melee range both casters flee straight away before trying a random sidestep.
    const hero = targetPlayer;
    if (!hero || getDistance(hero.POSITION, unit.POSITION, size, 1) !== 1) return;
    direction = relativeOrientations(world, hero.POSITION, unit.POSITION, 1)[0];
    if (!direction || !isMovable(world, unit, combine(size, unit.POSITION, orientationPoints[direction]))) return;
  } else if (pattern?.name === "rose" && !unit.ORIENTABLE?.facing) {
    direction = roseEscape(world, unit.POSITION, targetPlayer)?.[0];
  } else if (pattern?.name === "chase" || (pattern?.name === "chase_slow" && !pattern.memory.stepped)) {
    const choices = chaseOrientations(world, unit.POSITION, pattern.memory.range, targetPlayer);
    if (choices?.length === 1) direction = choices[0];
  }
  if (!direction) return;
  const target = combine(size, unit.POSITION, orientationPoints[direction]);
  if (world.metadata.gameEntity.LEVEL.initialized[target.x]?.[target.y] && isWalkable(world, target))
    return target;
};

export const canContest = (world: World, unit: TypedEntity, target: Position, turns?: number) => {
  if (!onWorldClock(world, unit)) return true;
  if (turns === 0) return false;
  if (unit.MOVABLE?.momentum) return true;
  const patterns = unit.BEHAVIOUR?.patterns;
  // A training dummy has a movement clock for regeneration, but no walk.
  if (!unit.MOVABLE?.orientations.length && patterns?.length &&
      patterns.every(p => p.name === "wait" || p.name === "dummy")) return false;
  if (turns === undefined) return true;
  if (patterns?.[0]?.name === "wait" && patterns[0].memory.ticks >= turns) return false;
  const first = patterns?.find(p => p.name !== "wait" || p.memory.ticks > 0);
  // An aligned fairy can flee or sidestep, but cannot move toward
  // the player unless dodging a projectile or following an escape path.
  if (turns === 1 && first?.name === "fairy" && unit.POSITION &&
      !first.memory.escape?.length && !world.getEntity(["PROJECTILE"])) {
    const hero = getClosestPlayer(world, unit.POSITION, ["POSITION"]);
    const size = world.metadata.gameEntity.LEVEL.size;
    if (hero && getDistance(hero.POSITION, unit.POSITION, size, 1) === 2 &&
        getDistance(hero.POSITION, target, size, 1) === 1) {
      const away = relativeOrientations(world, hero.POSITION, unit.POSITION)[0];
      if (away && isMovable(world, unit, combine(size, unit.POSITION, orientationPoints[away]))) return false;
    }
  }
  // A camp that spots a nearby player spends its first turn raising the alarm.
  if (turns === 1 && unit.POSITION && first?.name === "bandit_camp" && !first.memory.engaged) {
    const hero = getClosestPlayer(world, unit.POSITION, ["POSITION"]);
    if (hero && getDistance(hero.POSITION, unit.POSITION, world.metadata.gameEntity.LEVEL.size, 1, false) <= 2)
      return false;
  }
  // A facing caster spends the next turn shooting or resting between steps.
  if (turns === 1 && unit.ORIENTABLE?.facing && (first?.name === "orb" || first?.name === "violet"))
    return false;
  if (turns === 1 && unit.POSITION && first?.name === "tumbleweed") {
    // It rolls right, then returns west across the desert while hidden.
    const facing = first.memory.hidden ? "left" : "right";
    const cell = combine(world.metadata.gameEntity.LEVEL.size, unit.POSITION, orientationPoints[facing]);
    return cell.x === target.x && cell.y === target.y;
  }
  const next = turns === 1 && nextMobCell(world, unit);
  return !next || (next.x === target.x && next.y === target.y);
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
