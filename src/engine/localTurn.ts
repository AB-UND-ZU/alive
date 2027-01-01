import setupBallistics, { getShootable } from "./systems/ballistics";
import { atImpact, soundBatch } from "./network/sound";
import { isDecaying, playDeath } from "./systems/drop";
import setupPopup from "./systems/popup";
import { updateActions } from "./systems/action";
import { getEntityVision } from "./systems/visibility";
import type { Position } from "./components/position";
import type { TypedEntity } from "./entities";
import type { Orientation } from "./components/orientable";
import { getSlide } from "./systems/freeze";
import { isImmersible } from "./systems/immersion";
import setupMovement, { setMovementOrientations, walkTarget } from "./systems/movement";
import setupDamage from "./systems/damage";
import setupPush from "./systems/push";
import { unregisterEntity } from "./systems/map";
import type { World } from "./ecs";
import type { NativeVerb } from "./network/input";
import type { TerminalResult } from "./network/commandLedger";
import { createPlayerInput } from "./actorInput";
import { grantNativePermits } from "./nativePermits";
import { prepareNativeOrder, withNativeOrder } from "./nativeOrder";
import { createRegion, Unresolved } from "./region";
import { getRenderedPosition } from "./motion";
import { getLocalPlayer, getPlayerInterface } from "./players";
import { advanceWorld } from "./localHost";
import setupTick from "./systems/tick";
import setupTrigger from "./systems/trigger";
import { getDashDistance } from "./systems/magic";
import { arrowShot } from "../game/assets/sequences";
import { moveEntity } from "./systems/map";

// Owner motion can arrive before a redraw of the reference entity. The last
// spent turn is a lower bound for its generation on a partial projection.
function readyReference(world: World, actor: TypedEntity<"MOVABLE">) {
  const clock = world.assertByIdAndComponents(actor.MOVABLE.reference, ["REFERENCE", "RENDERABLE"]);
  clock.RENDERABLE.generation = Math.max(clock.RENDERABLE.generation, actor.MOVABLE.lastInteraction);
  clock.REFERENCE.delta = clock.REFERENCE.tick;
  return clock.REFERENCE;
}

// The input scheduler has already selected this turn. Resolve its action
// slot with the same input admission, native permit and trigger as the host.
export function localTurn(view: World, verb: NativeVerb) {
  const hero = getLocalPlayer(view, ["POSITION", "MOVABLE", "ACTIONABLE"]);
  if (!hero) return;
  const id = view.getEntityId(hero);
  try {
    const fork = createRegion(view);
    const sounds = soundBatch();
    return fork.run(world => {
      const actor = world.assertByIdAndComponents(id, ["POSITION", "MOVABLE", "ACTIONABLE", "PLAYER"]);
      const menu = getPlayerInterface(view, hero, "use", ["POPUP", "VIEWABLE"]);
      if (!menu) return;
      world.getEntityById(view.getEntityId(menu));
      const from = getRenderedPosition(hero);
      if (from.x !== actor.POSITION.x || from.y !== actor.POSITION.y)
        moveEntity(world, actor, { ...from });
      for (const effect of view.getEntities(["CASTABLE", "SEQUENCABLE"]))
        if (effect.CASTABLE.caster === id) world.getEntityById(view.getEntityId(effect));
      const input = createPlayerInput(world, id);
      const at = world.metadata.elapsed;
      const tick = world.metadata.commit + 1;
      let outcome: TerminalResult | undefined;
      input.setClock(at, tick);
      if (!input.enqueueCommand(verb, 0, at, result => { outcome = result; })) return;
      input.onUpdate();
      readyReference(world, actor);
      world.addSystem(setupTick);
      world.addSystem(() => ({ onUpdate: () => prepareNativeOrder(world) }));
      world.addSystem(setupTrigger);
      if (verb.kind === "left" || verb.kind === "right") world.addSystem(setupPopup);
      withNativeOrder(world, () => grantNativePermits(world, [
        { actor, intents: input.nativeIntents(tick, 1) },
      ]), () => advanceWorld(world, at));
      input.finishNative();
      if (!outcome || outcome.commitTick === null) return;
      if (verb.kind === "left" || verb.kind === "right" || verb.kind === "use") {
        updateActions(world, [world.assertComponents(actor, ["RENDERABLE"])]);
        if (actor.LIGHT && getEntityVision(world, actor).visibility !== getEntityVision(view, hero).visibility)
          actor.LIGHT = getEntityVision(world, actor);
      }
      const effect = world.getEntityByIdAndComponents(outcome.effectId, ["SEQUENCABLE", "RENDERABLE"]);
      const spell = effect?.SEQUENCABLE.states.spell;
      if (effect && spell?.name === "castDash")
        spell.args.range = getDashDistance(world, effect, spell.args.range);
      const arrow = effect?.SEQUENCABLE.states.arrow;
      const path = [];
      let interval = 0;
      if (effect && arrow) {
        const shot = world.assertComponents(effect, ["MOVABLE", "ORIENTABLE", "POSITION", "PROJECTILE"]);
        interval = world.assertByIdAndComponents(shot.MOVABLE.reference, ["REFERENCE"]).REFERENCE.tick;
        for (let n = 0; n <= arrow.args.range; n++) {
          arrow.elapsed = n * interval;
          const { finished } = arrowShot(world, shot, arrow);
          path.push({ ...shot.POSITION });
          if (finished) break;
        }
      } else if (effect?.SEQUENCABLE.states.aura?.name === "totemAura" && effect.POSITION)
        path.push({ ...effect.POSITION });
      return { actor, effect, fork, sounds, bytes: fork.bytes, path, interval };
    }, sounds.collect);
  } catch (error) {
    if (error instanceof Unresolved) return;
    throw error;
  }
}

// A launch may be acknowledged before the arrow lands. Recheck the last
// visible cell before spending the impact slot on the native collision.
export function forecastArrow(view: World, turn: NonNullable<ReturnType<typeof localTurn>>, seq: number) {
  const { effect, fork, path, interval } = turn;
  if (!effect?.PROJECTILE || !interval || path.length < 2) return;
  const cell = path[path.length - 1];
  const target = getShootable(view, cell);
  if (target?.FOG?.visibility !== "visible") return;
  atImpact(view, seq, (path.length - 1) * interval, () => {
    if (target.FOG?.visibility !== "visible" || getShootable(view, cell) !== target) return;
    try {
      fork.run(world => {
        delete effect.SEQUENCABLE.states.arrow;
        setupBallistics(world, effect).onUpdate(0);
      }, turn.sounds.collect);
      turn.sounds.flush(view, seq);
    } catch (error) {
      if (!(error instanceof Unresolved)) throw error;
    }
  });
}

// Keep all outstanding steps on the same detached occupancy grid. A fresh
// baseline discards this fork, including reservations and pushed positions.
export function localSteps(view: World, hero: TypedEntity<"MOVABLE" | "POSITION">) {
  let branch: ReturnType<typeof createRegion> | undefined;
  let frozen = false;
  let momentum = hero.MOVABLE.momentum;
  return (dirs: Orientation[], origin: Position, box?: TypedEntity, vacated?: TypedEntity) => {
    if (frozen) return;
    try {
      // Ordinary footsteps only read occupancy. Use the engine's pure
      // movement and momentum queries until the first structural change.
      if (!branch && !box && !vacated && !hero.MOVABLE.swimming && !hero.MOVABLE.flying &&
          !isImmersible(view, origin)) {
        const next = walkTarget(view, hero, origin, dirs);
        if (!next) return;
        const { sliding, targetMovable } = getSlide(view, hero, next.target, next.direction);
        momentum = sliding && targetMovable ? next.direction : undefined;
        return { target: next.target, momentum, box: undefined };
      }
      if (!branch) {
        branch = createRegion(view);
        branch.world.addSystem(setupTick);
        branch.world.addSystem(setupPush);
        branch.world.addSystem(setupMovement);
      }
      return branch.run(world => {
        const actor = world.assertByIdAndComponents(view.getEntityId(hero), ["POSITION", "MOVABLE"]);
        if (actor.POSITION.x !== origin.x || actor.POSITION.y !== origin.y)
          moveEntity(world, actor, { ...origin });
        actor.MOVABLE.momentum = momentum;
        if (vacated) {
          const target = world.assertById(view.getEntityId(vacated));
          unregisterEntity(world, target);
          world.removeEntity(target, false);
        }
        const pushed = box && world.assertByIdAndComponents(view.getEntityId(box), ["POSITION"]);
        if (!actor.MOVABLE.momentum && actor.AFFECTABLE?.freeze === 1) actor.AFFECTABLE.freeze = 0;
        setMovementOrientations(world, actor, dirs);
        Object.assign(readyReference(world, actor), { suspended: false, suspensionCounter: -1 });
        advanceWorld(world, world.metadata.elapsed);
        if (actor.POSITION.x === origin.x && actor.POSITION.y === origin.y) return;
        momentum = actor.MOVABLE.momentum;
        return {
          target: { ...actor.POSITION },
          momentum,
          box: pushed && { ...pushed.POSITION },
        };
      });
    } catch (error) {
      if (!(error instanceof Unresolved)) throw error;
      frozen = true;
      return;
    }
  };
}

// Earlier predicted steps can change both sides of a contact. Resolve it
// from those poses on the same grid, including shields and weapon procs.
export function localContact(view: World, source: TypedEntity, target: TypedEntity,
  origin: Position, cell: Position, facing: Orientation, hp: number) {
  try {
    const fork = createRegion(view);
    const sounds = soundBatch();
    let spell: TypedEntity | undefined;
    return fork.run(world => {
      const actor = world.assertByIdAndComponents(view.getEntityId(source), ["POSITION", "MOVABLE", "MELEE"]);
      const victim = world.assertByIdAndComponents(view.getEntityId(target), ["POSITION", "STATS"]);
      if (actor.POSITION.x !== origin.x || actor.POSITION.y !== origin.y)
        moveEntity(world, actor, { ...origin });
      if (victim.POSITION.x !== cell.x || victim.POSITION.y !== cell.y)
        moveEntity(world, victim, { ...cell });
      victim.STATS.hp = hp;
      const before = actor.MELEE.hits;
      const shield = victim.CONDITIONABLE?.block?.amount;
      setMovementOrientations(world, actor, [facing]);
      Object.assign(readyReference(world, actor), { suspended: false, suspensionCounter: -1 });
      world.addSystem(setupTick);
      world.addSystem(draft => setupDamage(draft, actor));
      advanceWorld(world, world.metadata.elapsed);
      if (actor.MELEE.hits === before) return;
      const blocked = shield && shield !== victim.CONDITIONABLE?.block?.amount;
      if (victim.DROPPABLE && victim.TAMEABLE?.owner === undefined && !victim.BURNABLE?.burning &&
          !victim.BURNABLE?.combusted && isDecaying(world, victim)) playDeath(world, victim);
      return {
        hp: victim.STATS.hp, actor, victim, sounds, fork, spell,
        block: blocked ? victim.SEQUENCABLE?.states.message?.args.messages.at(-1) : undefined,
      };
    }, (sound, cause, phase) => {
      if (cause?.CASTABLE && (phase === "spear" || phase === "bolt")) spell = cause;
      sounds.collect(sound, cause, phase);
    });
  } catch (error) {
    if (!(error instanceof Unresolved)) throw error;
    return;
  }
}
