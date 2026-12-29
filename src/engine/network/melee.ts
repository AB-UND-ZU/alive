import { none } from "../../game/assets/sprites";
import { spriteRef } from "../../game/assets/spriteIds";
import { getAbilityStats } from "../../game/balancing/abilities";
import { getEquipmentStats } from "../../game/balancing/equipment";
import { combine } from "../../game/math/std";
import type { World } from "../ecs";
import type { TypedEntity } from "../entities";
import { Orientation, orientationPoints, orientations } from "../components/orientable";
import type { AuraSequence, SlashSequence } from "../components/sequencable";
import type { Position } from "../components/position";
import { getRenderedPosition, previewBump } from "../motion";
import { completedPresentations, getPresentations, predictedHealth, presentationSprites } from "../presentation";
import { amountMessage, calculateDamage, getAttackable, getContactCast, getContactTarget, getRoot, isFriendlyFire, weaponMarker } from "../systems/damage";
import { deathDropDelay } from "../../game/assets/utils";
import { planDrops } from "../systems/drop";
import { getLootable } from "../systems/collect";
import { previewDrop } from "./pickup";
import { createTurnPreview, refresh } from "./turnPreview";
import { actorTick } from "./axes";
import { advanceReference } from "../systems/tick";
import { getPushTarget } from "../systems/push";
import { isControllable } from "../systems/freeze";
import { invertOrientation } from "../../game/math/path";
import { canAdvancePrism } from "../systems/ai";
import { getClosestPlayer, getLocalPlayer } from "../players";
import { systemsFrame } from "../../renderers/interface/clock";

// Only presentation states and negative-ID particles are speculative. The next
// confirmed frame owns the target, its inventory and every ground container.
export const previewMelee = (
  world: World, hero: TypedEntity<"POSITION">, origin: Position, facing: Orientation, delta: number,
  arriving?: TypedEntity, inReach = false
) => {
  const size = world.metadata.gameEntity.LEVEL.size;
  const position = combine(size, origin, orientationPoints[facing]);
  const target = arriving ?? getContactTarget(world, hero, position);
  if (!target?.STATS || !target.SEQUENCABLE || !target.POSITION || !hero.MELEE ||
      target.FOG?.visibility !== "visible" || target.CONDITIONABLE?.block ||
      isFriendlyFire(world, hero, target) ||
      getLootable(world, position) || hero.CONDITIONABLE?.axe || hero.CONDITIONABLE?.pickaxe)
    return;
  // Push consumes contact even if the box cannot move into the next cell.
  if (hero.PUSHABLE && isControllable(world, hero) && getPushTarget(world, position)) return;
  const root = getRoot(world, target);
  const multipart = target.FRAGMENT || target.STRUCTURABLE;
  if (multipart && root?.NPC?.type !== "golem" && root?.NPC?.type !== "goldGolem" &&
      root?.NPC?.type !== "ilexElite") return;
  const weapon = world.getEntityByIdAndComponents(hero.EQUIPPABLE?.weapon, ["ITEM"]);
  if (!weapon?.ITEM.weapon || (hero.NPC && weapon.ITEM.weapon !== "sword")) return;
  // A roaming target may leave the cell before the host processes our step.
  const uncertain = hero.PLAYER && target.NPC && target.MOVABLE && !inReach && !world.metadata.network?.local;
  const confirmedHp = target.STATS.hp;
  const hp = predictedHealth.get(target) ?? confirmedHp;
  if (hp <= 0) return;
  const cast = getContactCast(world, weapon, target);
  const stats = cast?.ITEM.weapon === "wand"
    ? getAbilityStats(cast.ITEM, hero.NPC?.type)
    : getEquipmentStats(weapon.ITEM, hero.NPC?.type);
  const estimate = (health: number) =>
    calculateDamage(world, stats, hero, { ...target, STATS: { ...target.STATS!, hp: health } });
  const hit = estimate(hp);
  if (hero.NPC && target.PLAYER && !hit.hp) return;
  const { local, start, settle, settleCast, announce } = createTurnPreview(world);
  const targetId = world.getEntityId(target);
  const hits = hero.MELEE.hits;
  const bump = previewBump(world, hero, facing);

  const prediction = {
    target,
    replay(from: Position, incoming?: TypedEntity) {
      if (from.x !== origin.x || from.y !== origin.y || (incoming ?? getContactTarget(world, hero, position)) !== target)
        return false;
      // An earlier hit can change health while the next swing is in flight.
      // The swing alone depends on the target staying alive and in reach.
      if (uncertain) return (target.STATS?.hp ?? 0) > 0;
      const current = predictedHealth.get(target) ?? target.STATS?.hp;
      if (!current) return false;
      // A cast can be confirmed before its damage, or another attacker can hit
      // the same player. Recalculate health without restarting the animation.
      if (current !== hp && !(hero.PLAYER && (target.PLAYER || inReach))) return false;
      const next = current === hp ? hit : estimate(current);
      if (next.damage !== hit.damage) return false;
      predictedHealth.set(target, next.hp);
      return true;
    },
  };

  if (cast) {
    const { material, element, element3 } = cast.ITEM;
    const state = cast.ITEM.weapon === "spear"
      ? start<SlashSequence>(hero, "previewWeapon", "chargeSpear", {
          facing, material, element, element3, tick: actorTick(world, world.getEntityId(hero)),
          castable: world.getEntityId(hero), exertables: [],
        })
      : start<AuraSequence>(hero, "previewWeapon", "castBolt1", {
          // Contact bolts hit the first cell. A late reply must not send the preview through it.
          material, element, range: 1, duration: 1, delay: stats.delay,
          progress: 0, areas: [], memory: { orientation: facing },
        });
    return {
      ...prediction,
      settle(confirmed: boolean, tick?: number) {
        // A cast can be confirmed one frame before its hit area deals damage.
        const accepted = confirmed && (hero.MELEE?.hits ?? 0) > hits;
        bump(!accepted);
        predictedHealth.delete(target);
        settleCast(hero, "previewWeapon", state, facing, accepted, tick);
      },
    };
  }

  const impact = getContactTarget(world, hero, position, true);
  const markerTarget = impact?.SEQUENCABLE ? impact : target;
  const type = weaponMarker(stats);
  const swing = start(hero, "melee", "swordAttack", { facing, rotate: false, tick: actorTick(world, world.getEntityId(hero)) });
  if (uncertain) {
    return {
      ...prediction,
      settle(confirmed: boolean) {
        const accepted = confirmed && (hero.MELEE?.hits ?? 0) > hits;
        bump(!accepted);
        if (getPresentations(world) === local)
          settle(accepted)(hero, "melee", swing, hero.SEQUENCABLE?.states.melee);
      },
    };
  }
  // As on the host, simultaneous hits share the scratch but queue both amounts.
  const active = local.get(world.getEntityId(markerTarget))?.marker;
  const marker = (!active || completedPresentations.has(active)) &&
    start(markerTarget, "marker", "amountMarker", { amount: -hit.damage, orientation: facing, type });
  const finishMessage = announce(markerTarget, amountMessage(-hit.damage, facing, type));

  // Drop runs after Sequence on the host, so decay starts on the following frame.
  const dying = !multipart && hit.hp === 0 && target.DROPPABLE && !target.PLAYER && !target.TAMEABLE &&
    !target.BURNABLE?.burning && !target.BURNABLE?.combusted;
  // Ilex removes its tulips as soon as the killing blow lands.
  const tulips = hit.hp === 0 && target.NPC?.type === "ilexElite"
    ? world.getEntities(["NPC"]).filter(unit => unit.NPC.type === "ilexTulip") : [];
  for (const tulip of tulips) {
    presentationSprites.set(tulip, spriteRef(none));
    refresh(tulip);
  }
  const decay = dying && start(target, "decay", "creatureDecay", { fast: false }, -delta);
  const items = dying ? target.INVENTORY?.items.filter(id => {
    const item = world.getEntityById(id)?.ITEM;
    return item && !item.bound && !(item.weapon === "sword" && item.material === "wood");
  }) : undefined;
  const drops = items?.length ? planDrops(world, position, items).map(({ itemId, position: destination }) =>
    previewDrop(world, target, position, destination, itemId, deathDropDelay, -delta)
  ) : [];

  return {
    ...prediction,
    settle(confirmed: boolean) {
      const accepted = confirmed && (hero.MELEE?.hits ?? 0) > hits &&
        world.getEntityById(targetId) === target && (target.STATS?.hp ?? Infinity) < confirmedHp;
      bump(!accepted);
      for (const tulip of tulips) {
        presentationSprites.delete(tulip);
        refresh(tulip);
      }
      predictedHealth.delete(target);
      if (getPresentations(world) !== local) return;
      const adopt = settle(accepted);
      const current = target.SEQUENCABLE?.states;
      adopt(hero, "melee", swing, hero.SEQUENCABLE?.states.melee);
      const shared = marker || (accepted && active);
      if (shared && (accepted || shared.started === undefined))
        adopt(markerTarget, "marker", shared, markerTarget.SEQUENCABLE?.states.marker);
      if (decay) adopt(target, "decay", decay, current?.decay);
      finishMessage(accepted);
      for (const drop of drops) drop(accepted);
    },
  };
};

// An expired wait is removed on the same turn. Only project a known
// direction toward the adjacent player, never a random turn at a wall.
const attacks = (world: World, enemy: TypedEntity, direction: Orientation, cell: Position) => {
  for (const pattern of enemy.BEHAVIOUR?.patterns ?? []) {
    if (pattern.name === "wait" && pattern.memory.ticks === 0) continue;
    if (pattern.name === "eye") continue;
    if (pattern.name === "prism") return enemy.ORIENTABLE?.facing === direction &&
      canAdvancePrism(world, world.assertComponents(enemy, ["POSITION"]), cell);
    return pattern.name === "chase" || (pattern.name === "chase_slow" && !pattern.memory.stepped);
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
    render(serverTime: number, through: number, delta: number) {
      if (pending || through <= serverTime) return;
      const player = getLocalPlayer(world, ["POSITION", "STATS"]);
      if (!player || player.STATS.hp <= 0 || getRenderedPosition(player) !== player.POSITION) return;
      const size = world.metadata.gameEntity.LEVEL.size;
      for (const facing of orientations) {
        const from = combine(size, player.POSITION, orientationPoints[facing]);
        const enemy = getAttackable(world, from);
        if (!enemy?.NPC || !enemy.POSITION || !enemy.MELEE || !enemy.MOVABLE ||
            enemy.FOG?.visibility !== "visible" || predictedHealth.get(enemy) === 0 ||
            !isControllable(world, enemy)) continue;
        const direction = invertOrientation(facing);
        const clock = world.getEntityById(enemy.MOVABLE.reference)?.REFERENCE;
        if (!clock || clock.suspended) continue;
        const reference = { ...clock };
        for (let time = serverTime + systemsFrame; time <= Math.min(through, serverTime + clock.tick + systemsFrame) + 0.001; time += systemsFrame) {
          if (!advanceReference(reference, systemsFrame)) continue;
          if (getClosestPlayer(world, from, []) !== player || getAttackable(world, player.POSITION) !== player ||
              !attacks(world, enemy, direction, player.POSITION)) break;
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
