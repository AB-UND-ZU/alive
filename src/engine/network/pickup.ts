import { getLootDelay, lootSpeed } from "../../game/assets/utils";
import { combine, getDistance, signedDistance } from "../../game/math/std";
import { Orientation, orientationPoints } from "../components/orientable";
import type { Position } from "../components/position";
import type { World } from "../ecs";
import type { TypedEntity } from "../entities";
import { getMotion, previewBump, sampleMotion, setParticleMotion } from "../motion";
import { getClosestPlayer } from "../players";
import { maxPendingAxes } from "../protocol";
import { pendingPickups, presentations, previewSequences } from "../presentation";
import { previewSound } from "./sound";
import { playPickup, findPickup, getCollecting, getLootable, pickupMessage } from "../systems/collect";
import { createTurnPreview, refresh } from "./turnPreview";

export const previewPickup = (
  world: World, hero: TypedEntity<"POSITION">, origin: Position, facing: Orientation,
  selected?: number, turn?: { before: number; elapsed: number; seq?: number }
) => {
  if ((!hero.COLLECTABLE && !hero.TAMEABLE) || !hero.SEQUENCABLE) return;
  const size = world.metadata.gameEntity.LEVEL.size;
  const landed = (entity: TypedEntity<"POSITION">) => {
    const state = entity.SEQUENCABLE?.states.collect;
    if (!turn || !state || state.started === undefined) return false;
    const distance = getDistance(entity.POSITION, state.args.origin, size);
    return turn.before + 0.001 >= state.started + (state.args.delay || 0) + getLootDelay(world, entity, distance);
  };
  if (hero.SEQUENCABLE.states.collect && !landed(hero)) return;
  const position = combine(size, origin, orientationPoints[facing]);
  const ground = getLootable(world, position);
  const target = ground ?? getCollecting(world, position);
  if (!target || target.LOOTABLE.offering || target.FOG?.visibility !== "visible" || pendingPickups.has(target)) return;
  const flight = target.SEQUENCABLE?.states.collect?.args;
  // Apply the usual pickup rules without changing the confirmed inventory.
  const source = ground ?? (flight?.drop && landed(target) && world.getEntityById(flight.itemId)?.ITEM
    ? { INVENTORY: { items: [flight.itemId] } } : undefined);
  const item = source && findPickup(world, source, hero, selected);
  if (!item || !Number.isFinite(item.ITEM.amount)) return;
  const itemId = world.getEntityId(item);
  const amount = item.ITEM.amount;
  const { local, start, settle, announce } = createTurnPreview(world);
  const bump = !hero.TAMEABLE && previewBump(world, hero, facing);
  const elapsed = turn?.elapsed ?? 0;
  // Another player can be several queued steps closer than their last
  // published position. Let the host announce who won a shared stack.
  const contested = !hero.TAMEABLE && !target.LOOTABLE.personal &&
    getClosestPlayer(world, position, ["COLLECTABLE"], (cell, player) =>
      player !== hero && getDistance(position, cell, size, 1) <= maxPendingAxes + 1);
  if (!contested && turn?.seq !== undefined)
    previewSound(world, turn.seq, () => playPickup(world, hero, item.ITEM));
  const collect = start(hero, "collect", "itemCollect", { origin: position, itemId, amount, drop: false }, elapsed);
  const line = !hero.TAMEABLE && !contested && pickupMessage(world, hero, item.ITEM, amount);
  if (line) line.delay -= elapsed;
  const finishMessage = line && announce(hero, line, true);
  pendingPickups.set(target, itemId);
  refresh(target);

  return {
    target,
    replay(from: Position) {
      if (from.x !== origin.x || from.y !== origin.y) return false;
      const current = getLootable(world, position);
      if (current) return current === target && target.INVENTORY.items.includes(itemId);
      return !ground && getCollecting(world, position) === target &&
        target.SEQUENCABLE?.states.collect?.args.itemId === itemId;
    },
    settle(confirmed: boolean) {
      const current = hero.SEQUENCABLE?.states.collect;
      const accepted = confirmed && (!current || current.args.itemId === itemId);
      pendingPickups.delete(target);
      refresh(target);
      if (bump) bump(!accepted);
      if (presentations.get(world) !== local) return;
      settle(accepted)(hero, "collect", collect, current);
      if (finishMessage) finishMessage(accepted);
    },
  };
};

export const previewDrop = (
  world: World, target: TypedEntity, position: Position, destination: Position, itemId: number, delay = 0, elapsed = 0
) => {
  const size = world.metadata.gameEntity.LEVEL.size;
  const { local, start, settle } = createTurnPreview(world);
  const targetId = world.getEntityId(target);
  const key = `drop-${itemId}`;
  const state = start(target, key, "itemCollect", {
    origin: position, destination, itemId, drop: true, delay,
    amount: world.assertByIdAndComponents(itemId, ["ITEM"]).ITEM.amount,
  }, elapsed);
  return (accepted: boolean) => {
    if (presentations.get(world) !== local || local.get(targetId)?.[key] !== state) return;
    const id = world.getEntityById(itemId)?.ITEM?.carrier;
    const ground = world.getEntityByIdAndComponents(id, ["POSITION", "SEQUENCABLE"]);
    const playing = ground?.SEQUENCABLE.states.collect;
    if (!accepted || !ground || !id || !playing?.args.drop || playing.args.itemId !== itemId) {
      return settle(false)(target, key, state);
    }
    // Move the existing fibre to the real anchor without restarting its flight.
    delete local.get(targetId)![key];
    const fibre = world.getEntityByIdAndComponents(state.particles.loot, ["PARTICLE"]);
    const motion = fibre && getMotion(fibre);
    if (fibre && motion) {
      const corrected = ground.POSITION.x !== destination.x || ground.POSITION.y !== destination.y;
      const time = corrected ? world.metadata.renderTime : motion.startedAt;
      const offset = sampleMotion(motion, time);
      const x = signedDistance(ground.POSITION.x, position.x, size) + offset.x;
      const y = signedDistance(ground.POSITION.y, position.y, size) + offset.y;
      const duration = corrected ? lootSpeed : fibre.PARTICLE.duration!;
      Object.assign(fibre.PARTICLE, { offsetX: 0, offsetY: 0, animatedOrigin: { x, y }, duration });
      setParticleMotion(fibre, x, y, time, duration);
    }
    const collect = { ...playing, elapsed: state.elapsed, particles: state.particles };
    previewSequences.add(collect);
    local.set(id, { ...local.get(id), collect });
    refresh(ground);
  };
};
