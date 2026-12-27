import { getEquipmentStats } from "../../game/balancing/equipment";
import { combine, signedDistance } from "../../game/math/std";
import type { World } from "../ecs";
import type { TypedEntity } from "../entities";
import { Orientation, orientationPoints, orientations } from "../components/orientable";
import type { Position } from "../components/position";
import { getRenderedPosition, getMotion, previewBump, sampleMotion, setParticleMotion } from "../motion";
import { getPresentations, predictedHealth, previewSequences } from "../presentation";
import { amountMessage, calculateDamage, getAttackable, getRoot, isFriendlyFire, weaponMarker } from "../systems/damage";
import { deathDropDelay, lootSpeed } from "../../game/assets/utils";
import { planDrops } from "../systems/drop";
import { getLootable } from "../systems/collect";
import { createTurnPreview, refresh } from "./turnPreview";
import { actorTick } from "./axes";
import { advanceReference } from "../systems/tick";
import { isControllable } from "../systems/freeze";
import { invertOrientation } from "../../game/math/path";
import { getClosestPlayer, getLocalPlayer } from "../players";
import { systemsFrame } from "../../renderers/interface/clock";

// Only presentation states and negative-ID particles are speculative. The next
// confirmed frame owns the target, its inventory and every ground container.
export const previewMelee = (
  world: World, hero: TypedEntity<"POSITION">, origin: Position, facing: Orientation, delta: number
) => {
  const size = world.metadata.gameEntity.LEVEL.size;
  const position = combine(size, origin, orientationPoints[facing]);
  const target = getAttackable(world, position);
  if (!target?.STATS || !target.SEQUENCABLE || !target.POSITION || !hero.MELEE ||
      target.FOG?.visibility !== "visible" || target.CONDITIONABLE?.block ||
      isFriendlyFire(world, hero, target) ||
      getLootable(world, position) || hero.CONDITIONABLE?.axe || hero.CONDITIONABLE?.pickaxe)
    return;
  const root = getRoot(world, target);
  const multipart = target.FRAGMENT || target.STRUCTURABLE;
  if (multipart && root?.NPC?.type !== "golem" && root?.NPC?.type !== "goldGolem") return;
  const impact = getAttackable(world, position, true);
  const markerTarget = impact?.SEQUENCABLE ? impact : target;
  const weapon = world.getEntityByIdAndComponents(hero.EQUIPPABLE?.weapon, ["ITEM"]);
  if (weapon?.ITEM.weapon !== "sword") return;
  const hp = predictedHealth.get(target) ?? target.STATS.hp;
  if (hp <= 0) return;
  const stats = getEquipmentStats(weapon.ITEM, hero.NPC?.type);
  const hit = calculateDamage(world, stats, hero, { ...target, STATS: { ...target.STATS, hp } });
  if (hero.NPC && target.PLAYER && !hit.hp) return;
  const type = weaponMarker(stats);
  const { local, start, settle, announce } = createTurnPreview(world);
  const targetId = world.getEntityId(target);
  const hits = hero.MELEE.hits;
  const bump = previewBump(world, hero, facing);

  const swing = start(hero, "melee", "swordAttack", { facing, rotate: false, tick: actorTick(world, world.getEntityId(hero)) });
  const marker = start(markerTarget, "marker", "amountMarker", { amount: -hit.damage, orientation: facing, type });
  const finishMessage = announce(markerTarget, amountMessage(-hit.damage, facing, type));

  // Drop runs after Sequence on the host, so decay starts on the following frame.
  const dying = !multipart && hit.hp === 0 && target.DROPPABLE && !target.PLAYER && !target.TAMEABLE &&
    !target.BURNABLE?.burning && !target.BURNABLE?.combusted;
  const decay = dying && start(target, "decay", "creatureDecay", { fast: false }, -delta);
  const items = dying ? target.INVENTORY?.items.filter(id => {
    const item = world.getEntityById(id)?.ITEM;
    return item && !item.bound && !(item.weapon === "sword" && item.material === "wood");
  }) : undefined;
  const drops = items?.length ? planDrops(world, position, items).map(({ itemId, position: destination }) => {
    const key = `drop-${itemId}`;
    const state = start(target, key, "itemCollect", {
      origin: position, destination, itemId, drop: true, delay: deathDropDelay,
      amount: world.assertByIdAndComponents(itemId, ["ITEM"]).ITEM.amount,
    }, -delta);
    return { key, state };
  }) : [];

  return {
    target,
    replay(from: Position) {
      if (from.x !== origin.x || from.y !== origin.y || getAttackable(world, position) !== target ||
          (predictedHealth.get(target) ?? target.STATS?.hp) !== hp) return false;
      predictedHealth.set(target, hit.hp);
      return true;
    },
    settle(confirmed: boolean) {
      const accepted = confirmed && (hero.MELEE?.hits ?? 0) > hits &&
        world.getEntityById(targetId) === target && (target.STATS?.hp ?? Infinity) < hp;
      bump(!accepted);
      predictedHealth.delete(target);
      if (getPresentations(world) !== local) return;
      const adopt = settle(accepted);
      const current = target.SEQUENCABLE?.states;
      adopt(hero, "melee", swing, hero.SEQUENCABLE?.states.melee);
      adopt(markerTarget, "marker", marker, markerTarget.SEQUENCABLE?.states.marker);
      if (decay) adopt(target, "decay", decay, current?.decay);
      finishMessage(accepted);
      for (const { key, state } of drops) {
        const { itemId, destination } = state.args;
        const id = world.getEntityById(itemId)?.ITEM?.carrier;
        const ground = world.getEntityByIdAndComponents(id, ["POSITION", "SEQUENCABLE"]);
        const playing = ground?.SEQUENCABLE.states.collect;
        if (!accepted || !ground || !id || !playing?.args.drop || playing.args.itemId !== itemId) {
          adopt(target, key, state);
          continue;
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
      }
    },
  };
};

// A visible chase toward an adjacent player has only one direction. An
// expired wait is removed on that same turn. Other AI decisions stay remote.
const chasing = (enemy: TypedEntity) => {
  for (const pattern of enemy.BEHAVIOUR?.patterns ?? []) {
    if (pattern.name === "wait" && pattern.memory.ticks === 0) continue;
    if (pattern.name === "eye") continue;
    return pattern.name === "chase";
  }
  return false;
};

// Extrapolate at most one sword strike from a visible adjacent enemy.
// The host still chooses the victim and decides whether the attack succeeds.
export const createIncomingMelee = (world: World) => {
  let pending: { time: number; strike: NonNullable<ReturnType<typeof previewMelee>> } | undefined;
  return {
    receive(time: number, reset: boolean) {
      if (!pending || (!reset && time + 0.001 < pending.time)) return;
      pending.strike.settle(!reset);
      pending = undefined;
    },
    render(serverTime: number, delta: number) {
      // The memory connection publishes its next turn immediately after paint.
      const through = world.metadata.renderTime + (world.metadata.network?.local ? systemsFrame : 0);
      if (pending || through <= serverTime) return;
      const player = getLocalPlayer(world, ["POSITION", "STATS"]);
      if (!player || player.STATS.hp <= 0 || getRenderedPosition(player) !== player.POSITION) return;
      const size = world.metadata.gameEntity.LEVEL.size;
      for (const facing of orientations) {
        const from = combine(size, player.POSITION, orientationPoints[facing]);
        const enemy = getAttackable(world, from);
        if (!enemy?.NPC || !enemy.POSITION || !enemy.MELEE || !enemy.MOVABLE ||
            enemy.FOG?.visibility !== "visible" || predictedHealth.get(enemy) === 0 ||
            !isControllable(world, enemy) || !chasing(enemy)) continue;
        const direction = invertOrientation(facing);
        const clock = world.getEntityById(enemy.MOVABLE.reference)?.REFERENCE;
        if (!clock || clock.suspended) continue;
        const reference = { ...clock };
        for (let time = serverTime + systemsFrame; time <= Math.min(through, serverTime + clock.tick + systemsFrame) + 0.001; time += systemsFrame) {
          if (!advanceReference(reference, systemsFrame)) continue;
          if (getClosestPlayer(world, from, []) !== player || getAttackable(world, player.POSITION) !== player) break;
          const strike = previewMelee(world, world.assertComponents(enemy, ["POSITION"]), from, direction, delta);
          if (strike) {
            strike.replay(from);
            pending = { time, strike };
            return;
          }
          break;
        }
      }
    },
  };
};
