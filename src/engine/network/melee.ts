import { getEquipmentStats } from "../../game/balancing/equipment";
import { combine, signedDistance } from "../../game/math/std";
import type { World } from "../ecs";
import type { TypedEntity } from "../entities";
import { Orientation, orientationPoints } from "../components/orientable";
import type { Position } from "../components/position";
import type { Message, SequenceState } from "../components/sequencable";
import { getMotion, previewBump, sampleMotion, setParticleMotion } from "../motion";
import { getPresentations, predictedHealth, presentationGenerations, previewSequences } from "../presentation";
import { amountMessage, calculateDamage, getAttackable, isFriendlyFire, weaponMarker } from "../systems/damage";
import { deathDropDelay, lootSpeed } from "../../game/assets/utils";
import { planDrops } from "../systems/drop";
import { getLootable } from "../systems/collect";
import { disposeParticles } from "../systems/map";
import { actorTick } from "./axes";

const refresh = (entity: TypedEntity) =>
  presentationGenerations.set(entity, (presentationGenerations.get(entity) || 0) + 1);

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
      target.FRAGMENT || target.STRUCTURABLE || isFriendlyFire(world, hero, target) ||
      getLootable(world, position) || hero.CONDITIONABLE?.axe || hero.CONDITIONABLE?.pickaxe)
    return;
  const weapon = world.getEntityByIdAndComponents(hero.EQUIPPABLE?.weapon, ["ITEM"]);
  if (weapon?.ITEM.weapon !== "sword") return;
  const hp = predictedHealth.get(target) ?? target.STATS.hp;
  if (hp <= 0) return;
  const stats = getEquipmentStats(weapon.ITEM, hero.NPC?.type);
  const hit = calculateDamage(world, stats, hero, { ...target, STATS: { ...target.STATS, hp } });
  const type = weaponMarker(stats);
  const local = getPresentations(world);
  const targetId = world.getEntityId(target);
  const hits = hero.MELEE.hits;
  const bump = previewBump(world, hero, facing);

  const start = <A>(entity: TypedEntity, key: string, name: SequenceState<A>["name"], args: A, elapsed = 0) => {
    const id = world.getEntityId(entity);
    const states = local.get(id) || {};
    const state: SequenceState<A> = { name, args, reference: id, particles: {}, elapsed };
    if (states[key]) disposeParticles(world, states[key]);
    states[key] = state;
    local.set(id, states);
    previewSequences.add(state);
    return state;
  };
  const swing = start(hero, "melee", "swordAttack", { facing, rotate: false, tick: actorTick(world) });
  const marker = start(target, "marker", "amountMarker", { amount: -hit.damage, orientation: facing, type });
  const message = local.get(targetId)?.message ?? start(target, "message", "transientMessage", {
    messages: [] as Message[], index: 0, lastMessage: 0, received: 0,
  });
  const line: Message = amountMessage(-hit.damage, facing, type, message.elapsed);
  message.args.messages.push(line);

  // Drop runs after Sequence on the host, so decay starts on the following frame.
  const dying = hit.hp === 0 && target.DROPPABLE && !target.PLAYER && !target.TAMEABLE &&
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
      const adopt = (entity: TypedEntity, key: string, state: SequenceState<{}>, playing?: SequenceState<unknown>) => {
        const states = local.get(world.getEntityId(entity));
        if (states?.[key] !== state) return;
        if (accepted && playing?.name === state.name) {
          state.reference = playing.reference;
          state.started = playing.started;
        } else {
          disposeParticles(world, state);
          delete states[key];
        }
        refresh(entity);
      };
      const current = target.SEQUENCABLE?.states;
      adopt(hero, "melee", swing, hero.SEQUENCABLE?.states.melee);
      adopt(target, "marker", marker, current?.marker);
      if (decay) adopt(target, "decay", decay, current?.decay);
      const messages = current?.message;
      // Another player can hit the same target before our turn is processed.
      const echo = accepted ? messages?.args.messages.find(entry =>
        entry.stack !== undefined && entry.stack >= message.args.received &&
        entry.line.length === line.line.length &&
        entry.line.every((sprite, i) => sprite.id === line.line[i].id)
      )?.stack : undefined;
      if (echo !== undefined && messages) {
        message.reference = messages.reference;
        message.started = messages.started;
        for (const { stack, ...other } of messages.args.messages) {
          if (stack !== undefined && stack >= message.args.received && stack < echo)
            message.args.messages.push(other);
        }
        message.args.received = echo + 1;
      } else {
        message.args.messages = message.args.messages.filter((entry: Message) => entry !== line);
        if (line.stack !== undefined)
          for (const [key, id] of Object.entries(message.particles)) {
            if (!key.startsWith(`char-${line.stack}-`)) continue;
            const particle = world.getEntityById(id);
            if (particle) world.removeEntity(particle, false);
            delete message.particles[key];
          }
        if (!message.args.messages.length) adopt(target, "message", message);
      }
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
