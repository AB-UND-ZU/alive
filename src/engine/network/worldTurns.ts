import { combine, signedDistance } from "../../game/math/std";
import { systemsFrame } from "../../renderers/interface/clock";
import type { World } from "../ecs";
import type { TypedEntity } from "../entities";
import { Orientation, orientationPoints } from "../components/orientable";
import type { Position } from "../components/position";
import { golemPose } from "../systems/ai";
import { getAbilityStats } from "../../game/balancing/abilities";
import type { AuraSequence, SequenceState } from "../components/sequencable";
import { getPresentations, notifyPresentations, predictedBarOffset, presentationSprites } from "../presentation";
import { createTurnPreview, refresh } from "./turnPreview";
import { getLocalPlayer } from "../players";
import { getMotion, getRenderedPosition, moveMotion, retargetMotion, setPredictedPosition, updateCameraMotion } from "../motion";
import { getClickable } from "../systems/click";
import { isFriendlyFire } from "../systems/damage";
import { isFlyable, isWalkable } from "../systems/movement";
import { getSpikable } from "../systems/spike";
import { tornadoMoveTicks } from "../systems/tornado";

type Actor = TypedEntity<"POSITION">;

// Preview fixed turns only. Keep the same spring through confirmation.
export const createWorldTurns = (world: World) => {
  const pending = new Map<Actor, number>();
  const bolts = new Map<Actor, { at: number; facing: Orientation; state: SequenceState<AuraSequence> }>();
  let last = -Infinity;
  let pendingPush: { hero: Actor; origin: Position; target: Position; at: number } | undefined;
  const aim = (actor: Actor, target: Position) => {
    const size = world.metadata.gameEntity.LEVEL.size;
    if (!getMotion(actor)) moveMotion(world, actor, actor.POSITION.x, actor.POSITION.y, size, true);
    const motion = getMotion(actor);
    if (motion) retargetMotion(motion, motion.x + signedDistance(motion.x, target.x, size),
      motion.y + signedDistance(motion.y, target.y, size), world.metadata.renderTime);
  };
  const show = (actor: Actor, target: Position, time: number) => {
    pending.set(actor, time);
    setPredictedPosition(actor, target);
    aim(actor, target);
    if (actor.PLAYER) updateCameraMotion(world, true, world.metadata.renderTime);
  };
  return {
    owns: (actor: Actor) => pending.has(actor),
    receive(time: number, reset: boolean) {
      if (reset) last = -Infinity;
      if (reset || (pendingPush && time >= pendingPush.at - 0.001)) pendingPush = undefined;
      for (const [caster, { at, facing, state }] of bolts) {
        if (!reset && time + 0.001 < at) continue;
        bolts.delete(caster);
        if (reset) continue;
        const id = world.getEntityId(caster);
        const local = getPresentations(world);
        const spell = world.getEntities(["CASTABLE", "SEQUENCABLE", "ORIENTABLE"]).find(entity =>
          entity.CASTABLE.caster === id && entity.SEQUENCABLE.states.aura?.name === "castBolt1" &&
          entity.ORIENTABLE.facing === facing);
        const live = spell?.SEQUENCABLE.states.aura;
        const source = local.get(id);
        if (spell && live && source?.previewBolt === state) {
          delete source.previewBolt;
          state.reference = live.reference;
          state.started = live.started;
          const key = world.getEntityId(spell);
          local.set(key, { ...local.get(key), aura: state });
          refresh(caster);
        } else createTurnPreview(world).settle(false)(caster, "previewBolt", state);
      }
      for (const [actor, at] of pending) {
        if (!reset && time + 0.001 < at) continue;
        pending.delete(actor);
        const posed = presentationSprites.delete(actor);
        if (predictedBarOffset.delete(actor) || posed) refresh(actor);
        setPredictedPosition(actor);
        if (!reset && actor.POSITION) aim(actor, actor.POSITION);
      }
    },
    render(through: number, generation: number, moving: boolean) {
      if (pendingPush && through + 0.001 >= pendingPush.at) {
        const { hero, target, origin, at } = pendingPush;
        pendingPush = undefined;
        if (!moving && hero.POSITION?.x === origin.x && hero.POSITION.y === origin.y)
          show(hero, target, at);
      }
      const game = world.metadata.gameEntity;
      if (generation <= game.RENDERABLE.generation || generation <= last) return;
      last = generation;
      if (generation !== game.RENDERABLE.generation + 1) return;
      const at = through;
      const hero = getLocalPlayer(world, ["POSITION", "PLAYER", "MOVABLE", "STATS"]);
      const size = game.LEVEL.size;
      let changed = false;
      for (const actor of world.getEntities(["BEHAVIOUR", "NPC", "POSITION", "STATS"])) {
        if ((actor.NPC.type !== "golem" && actor.NPC.type !== "goldGolem") || actor.STATS.hp <= 0) continue;
        const pattern = actor.BEHAVIOUR.patterns.find(p =>
          p.name !== "dialog" && !(p.name === "wait" && p.memory.ticks === 0));
        if (pattern?.name !== "golem") continue;
        const phase = pattern.memory.phase;
        if ((phase === 41 || phase === 42) && actor.ORIENTABLE?.facing && actor.CASTABLE && !bolts.has(actor)) {
          const material = actor.NPC.type === "goldGolem" ? "diamond" : "gold";
          const { range, duration, delay } = getAbilityStats({ spell: "bolt", material }, actor.NPC.type);
          const state = createTurnPreview(world).start<AuraSequence>(actor, "previewBolt", "castBolt1",
            { material, range, duration, delay, progress: 0, areas: [] });
          bolts.set(actor, { at, facing: actor.ORIENTABLE.facing, state });
        }
        if (phase === 2 || phase === 4) {
          predictedBarOffset.set(actor, phase === 2 ? 0 : 1);
          pending.set(actor, at);
          refresh(actor);
        }
        for (const { limb, sprite, position } of golemPose(world, actor, phase)) {
          changed = true;
          presentationSprites.set(limb, sprite);
          refresh(limb);
          show(limb, position, at);
        }
      }
      if (changed) notifyPresentations(world);
      // The ring follows the storm one update later. Magic can push the
      // player on the next update after that.
      for (const storm of world.getEntities(["CASTABLE", "SEQUENCABLE", "POSITION", "MOVABLE"])) {
        const { tornado, npc } = storm.SEQUENCABLE.states;
        if (!tornado || !tornado.args.radius || npc?.name !== "wanderingTornadoNpc") continue;
        const { lastMove, orientation } = npc.args.memory;
        if (!orientation || generation - lastMove < tornadoMoveTicks) continue;
        const center = combine(size, storm.POSITION, orientationPoints[orientation as Orientation]);
        if (!isFlyable(world, center)) continue;
        show(storm, center, at);
        if (!hero || moving || hero.PLAYER.popup || hero.PLAYER.mount || hero.STATS.hp <= 0 ||
            hero.CONDITIONABLE?.block || hero.BELONGABLE?.faction === "fire" || hero.LAYER?.structure ||
            getRenderedPosition(hero) !== hero.POSITION || isFriendlyFire(world, storm, hero)) continue;
        const x = signedDistance(center.x, hero.POSITION.x, size);
        const y = signedDistance(center.y, hero.POSITION.y, size);
        const radius = tornado.args.radius;
        if (Math.max(Math.abs(x), Math.abs(y)) !== radius || Math.abs(x) === Math.abs(y)) continue;
        const delta = Math.abs(x) === radius ? { x: -Math.sign(x), y: 0 } : { x: 0, y: -Math.sign(y) };
        let target = hero.POSITION;
        for (let n = 0; n < Math.min(2, radius); n++) {
          const next = combine(size, target, delta);
          if (!isWalkable(world, next) || getClickable(world, next) || getSpikable(world, next)) break;
          target = next;
        }
        if (target !== hero.POSITION) pendingPush = { hero, origin: { ...hero.POSITION }, target, at: at + 2 * systemsFrame };
      }
    },
  };
};
