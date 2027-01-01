import { maxPendingAxes } from "../protocol";
import { getLocalPlayer } from "../players";
import { getRenderedPosition } from "../motion";
import { advanceReference, turnDelay } from "../systems/tick";
import { steer, updateMovementInterval } from "../systems/movement";
import type { World } from "../ecs";
import type { Orientation } from "../components/orientable";

export const worldTickMs = 350;
export const actorTick = (world: World, id = world.metadata.localPlayerId) => {
  const actor = id !== undefined && world.getEntityById(id);
  if (!actor || !actor.MOVABLE || actor.PLAYER?.popup) return worldTickMs;
  const tick = world.getEntityById(actor.MOVABLE.reference)?.REFERENCE?.tick;
  return tick && tick > 10 ? tick : worldTickMs;
};

export const createSteering = (world: World, now?: () => number) => {
  const start = (ahead = 0) => {
    const hero = getLocalPlayer(world, ["POSITION", "MOVABLE", "PLAYER"]);
    const frame = hero && world.getEntityById(hero.MOVABLE.reference);
    if (!hero || !frame?.REFERENCE) return;
    const reference = { ...frame.REFERENCE };
    const worldClock = { ...world.metadata.gameEntity.REFERENCE };
    // Idle time earns one turn, even if several world turns have elapsed.
    while (ahead > 0) {
      const dt = Math.min(ahead, turnDelay(worldClock));
      if (!reference.suspended) reference.suspensionCounter = 0;
      advanceReference(reference, dt);
      if (advanceReference(worldClock, dt)) updateMovementInterval(world, hero, reference);
      ahead -= dt;
    }
    return {
      hero,
      movement: {
        orientations: [] as Orientation[],
        pendingOrientation: undefined,
        momentum: undefined as Orientation | undefined,
      },
      reference,
      popup: !!hero.PLAYER.popup,
      worldClock,
      elapsed: 0,
      landed: false,
      pressedAt: undefined as number | undefined,
    };
  };
  let clock: ReturnType<typeof start>;
  const actions: number[] = [];
  return {
    get direction() { return clock?.movement.orientations[0]; },
    get momentum() { return clock?.movement.momentum; },
    slide(momentum?: Orientation, landed = false) {
      if (!clock || (!landed && clock.movement.momentum === momentum)) return;
      clock.movement.momentum = momentum;
      if (landed) clock.landed = true;
      if (momentum) {
        clock.reference.suspended = false;
        clock.reference.suspensionCounter = -1;
      } else if (!clock.movement.orientations.length && !actions.length && !clock.movement.pendingOrientation) {
        clock.reference.suspensionCounter = landed ? 1 : 0;
      }
    },
    get remainder() { return Math.max(0, clock?.elapsed ?? 0); },
    clear() {
      clock = undefined;
      actions.length = 0;
    },
    reserve(seq: number, ahead = 0) {
      actions.push(seq);
      clock ??= start(ahead);
      if (!clock) return;
      clock.reference.suspended = false;
      if (clock.reference.suspensionCounter !== -1) clock.reference.suspensionCounter = actions.length;
    },
    retire(seq: number) {
      const index = actions.indexOf(seq);
      if (index >= 0) actions.splice(index, 1);
    },
    move(dirs: Orientation[], ahead = 0) {
      if (!dirs.length && !clock?.movement.orientations.length) return;
      clock ??= start(ahead);
      if (!clock) return;
      const { hero, movement, reference } = clock;
      if (hero.PLAYER.popup && dirs.length && !movement.orientations.length)
        reference.delta = reference.tick;
      if (dirs.length && !movement.orientations.length && reference.delta >= reference.tick)
        clock.pressedAt = now?.();
      steer(movement, reference, [...dirs], true, !!actions.length);
    },
    sample(delta: number, maxRemainder = Infinity) {
      if (!clock) return;
      const { hero, movement, reference, worldClock } = clock;
      if (!hero.MOVABLE) return;
      // A ready press can spend one turn immediately, not the idle time before it.
      if (clock.pressedAt !== undefined && now) {
        delta = Math.min(delta, Math.max(0, now() - clock.pressedAt));
        clock.pressedAt = undefined;
      }
      if (delta > 2 * reference.tick && reference.suspensionCounter !== 0) delta = 0;
      clock.elapsed += Math.min(delta, reference.tick);
      while (clock.elapsed > 0 || turnDelay(reference) === 0) {
        const dt = Math.min(clock.elapsed, turnDelay(reference), turnDelay(worldClock));
        clock.elapsed -= dt;
        const turn = advanceReference(reference, dt);
        const worldTurn = advanceReference(worldClock, dt);
        // Opening and closing a menu change haste on the actor's turn.
        // The popup itself can be previewed between those turns.
        if (turn && clock.popup !== !!hero.PLAYER.popup) {
          clock.popup = !!hero.PLAYER.popup;
          updateMovementInterval(world, hero, reference);
        } else if (worldTurn && clock.popup === !!hero.PLAYER.popup) {
          updateMovementInterval(world, { ...hero, POSITION: getRenderedPosition(hero) }, reference);
        }
        if (!turn) continue;
        const dirs = movement.orientations.length ? movement.orientations :
          movement.pendingOrientation ? [movement.pendingOrientation] : [];
        movement.pendingOrientation = undefined;
        if (clock.landed) {
          clock.landed = false;
          continue;
        }
        if (movement.momentum) return [movement.momentum];
        if (actions.shift() !== undefined) continue;
        if (dirs.length) {
          // Keep the remaining time after a missed paint, but never bank a second turn.
          clock.elapsed = Math.min(clock.elapsed, maxRemainder, Math.max(0, reference.tick - 0.001));
          // A single press sets the vessel's course until the next turn or shore.
          if (hero.PLAYER.mount) movement.orientations = [];
          return dirs;
        }
      }
    },
  };
};

export type Arrival = { early: number; late: number };

// A receipt gives the first eligible update, not the turn that spends the
// input. Replay queued steps on a private copy of the owner's cooldown.
export const stepWindow = (
  world: World, time: number, inputs: { arrival?: Arrival }[]
) => {
  const hero = getLocalPlayer(world, ["POSITION", "MOVABLE", "PLAYER"]);
  const clock = hero && world.getEntityById(hero.MOVABLE.reference)?.REFERENCE;
  if (!hero || !clock || inputs.some(input => !input.arrival)) return;
  const project = (edge: keyof Arrival) => {
    const reference = { ...clock };
    const game = { ...world.metadata.gameEntity.REFERENCE };
    let at = time, turns = 0;
    for (const [index, input] of inputs.entries()) {
      const arrival = Math.max(at, input.arrival![edge]);
      for (;;) {
        const due = Math.max(arrival, at + Math.max(0, reference.tick - reference.delta));
        const instant = Math.min(due, at + turnDelay(game));
        if (!Number.isFinite(instant)) return;
        const delta = instant - at;
        at = instant;
        const ready = due - instant <= 0.0005;
        reference.suspensionCounter = ready ? -1 : 0;
        if (ready) {
          reference.suspended = false;
          reference.delta = Math.max(0, reference.tick - delta);
        }
        advanceReference(reference, delta);
        const before = turns;
        if (advanceReference(game, delta)) {
          turns++;
          updateMovementInterval(world, hero, reference);
        }
        if (ready) {
          if (index === inputs.length - 1) return { before, turns, tick: at };
          break;
        }
        // A second world turn can precede the second queued stride.
        // Keep its cooldown even when the target may have moved twice.
        if (turns > maxPendingAxes) return;
      }
    }
  };
  const early = project("early"), late = project("late");
  if (!early || !late) return;
  return {
    earliest: early.tick,
    turns: late.turns,
    inReach: late.before === 0,
    moved: early.before === 1 && late.before === 1,
  };
};
