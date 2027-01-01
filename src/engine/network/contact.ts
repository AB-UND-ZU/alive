import { displayTurn } from "../presentation";
import { combine } from "../../game/math/std";
import type { World } from "../ecs";
import type { TypedEntity } from "../entities";
import { orientationPoints, orientations } from "../components/orientable";
import type { Position } from "../components/position";
import { forecastTurn } from "../forecast";
import { getAttackables } from "../systems/damage";
import { getClosestPlayer } from "../players";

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

export const nextMobCell = (world: World, unit: TypedEntity) => {
  if (!unit.POSITION || !unit.BEHAVIOUR || !onWorldClock(world, unit)) return;
  const next = forecastTurn(world).positions.get(unit);
  if (next && (unit.POSITION.x !== next.x || unit.POSITION.y !== next.y)) return next;
};

export const canContest = (world: World, unit: TypedEntity, target: Position, turns?: number) => {
  if (!onWorldClock(world, unit)) return true;
  if (turns === 0) return false;
  if (turns !== 1) return true;
  const next = forecastTurn(world).positions.get(unit);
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
