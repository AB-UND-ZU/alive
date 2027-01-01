import type { World } from "../ecs";
import type { TypedEntity } from "../entities";
import { getDistance } from "../../game/math/std";
import { getSightCells } from "./visibility";
import { onSameLayer } from "./enter";
import { isDead } from "./damage";

const challenges = new WeakMap<TypedEntity, number>();

// Only the authority picks a challenger. Once announced, the next target and
// the effective turn travel with the mob, including on region entry.
export function selectTarget(
  world: World,
  mob: TypedEntity<"POSITION" | "BEHAVIOUR">,
  turn: number
) {
  const state = mob.BEHAVIOUR;
  const tracks = state.patterns.some((p) => p.name === "eye" || p.name === "orb");
  const players = world.getEntities(["PLAYER", "POSITION"]).filter((p) => {
    if (p.PLAYER.ghost || isDead(world, p)) return false;
    if (!tracks || world.metadata.controlled) return true;
    return (
      onSameLayer(world, p, mob) &&
      getSightCells(p).some((cell) => cell.x === mob.POSITION.x && cell.y === mob.POSITION.y)
    );
  });
  const distance = (p: (typeof players)[number]) =>
    getDistance(mob.POSITION, p.POSITION, world.metadata.gameEntity.LEVEL.size);
  const nearest = players.sort(
    (a, b) => distance(a) - distance(b) || world.getEntityId(a) - world.getEntityId(b)
  )[0];
  if (!tracks) return nearest;
  if (state.switchAt !== undefined && turn >= state.switchAt) {
    state.target = state.pendingTarget;
    delete state.switchAt;
    delete state.pendingTarget;
  }
  const active = players.find((p) => world.getEntityId(p) === state.target);
  if (world.metadata.controlled) return active;
  if (state.pendingTarget && !players.some((p) => world.getEntityId(p) === state.pendingTarget)) {
    delete state.pendingTarget;
    delete state.switchAt;
  }
  if (state.pendingTarget) {
    if (!active) delete state.target;
    return active;
  }
  const id = nearest && world.getEntityId(nearest);
  if (!active || !nearest || distance(active) >= 8) {
    state.target = id;
    challenges.delete(mob);
    return nearest;
  }
  if (distance(nearest) < distance(active)) {
    if (challenges.get(mob) === id) {
      state.pendingTarget = id;
      state.switchAt = turn + 2;
      challenges.delete(mob);
    } else challenges.set(mob, id);
  } else challenges.delete(mob);
  return active;
}
