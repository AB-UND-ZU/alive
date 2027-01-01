import { getLocalPlayer } from "../players";
import { getRenderedPosition } from "../motion";
import { advanceReference } from "../systems/tick";
import { steer, updateMovementInterval } from "../systems/movement";
import type { World } from "../ecs";
import { systemsFrame } from "../../renderers/interface/clock";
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
    // This first command can reach the host several updates after the
    // snapshot. An idle player accrues cooldown but cannot bank strides.
    for (let at = systemsFrame; at <= ahead + 0.001; at += systemsFrame) {
      // A suspended clock already caps its cooldown. Keep its wake-up
      // mode so an action followed by a hold keeps the native stride phase.
      if (!reference.suspended) reference.suspensionCounter = 0;
      advanceReference(reference, systemsFrame);
      if (advanceReference(worldClock, systemsFrame)) updateMovementInterval(world, hero, reference);
    }
    // A key can arrive partway through the fixed update. Starting a new
    // interval here delays every stride by the same fraction of a frame.
    const time = world.metadata.renderTime;
    const update = Math.floor((time + 0.001) / systemsFrame);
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
      elapsed: Math.max(0, time - update * systemsFrame),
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
        delta = Math.min(delta, Math.max(systemsFrame, now() - clock.pressedAt));
        clock.pressedAt = undefined;
      }
      // Finish an idle cooldown across a missed paint, but never replay held input.
      if (delta > 2 * reference.tick) {
        clock.elapsed = reference.suspensionCounter === 0
          ? Math.ceil(reference.tick / systemsFrame) * systemsFrame
          : systemsFrame;
      } else clock.elapsed += delta;
      while (clock.elapsed + 0.001 >= systemsFrame) {
        clock.elapsed -= systemsFrame;
        const turn = advanceReference(reference, systemsFrame);
        const worldTurn = advanceReference(worldClock, systemsFrame);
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
          // Keep the remaining fixed updates after a missed paint, but never bank a second turn.
          clock.elapsed = Math.min(clock.elapsed, maxRemainder, Math.max(0, reference.tick - systemsFrame));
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
  world: World, sequence: number, inputs: { arrival?: Arrival; tick?: number }[]
) => {
  const hero = getLocalPlayer(world, ["POSITION", "MOVABLE", "PLAYER"]);
  const clock = hero && world.getEntityById(hero.MOVABLE.reference)?.REFERENCE;
  if (!hero || !clock || inputs.some(input => !input.arrival && !input.tick)) return;
  const project = (edge: keyof Arrival) => {
    const reference = { ...clock };
    const game = { ...world.metadata.gameEntity.REFERENCE };
    let index = 0, turns = 0;
    // Two world turns are enough to distinguish a single predictable move.
    for (let tick = sequence + 1; tick <= sequence + 30; tick++) {
      const input = inputs[index];
      const ready = tick >= (input.tick ?? input.arrival![edge]);
      reference.suspensionCounter = ready ? -1 : 0;
      if (ready) reference.suspended = false;
      const turn = advanceReference(reference, systemsFrame);
      const before = turns;
      if (advanceReference(game, systemsFrame)) {
        turns++;
        updateMovementInterval(world, hero, reference);
      }
      if (ready && (turn || input.tick === tick) && ++index === inputs.length)
        return { before, turns, tick };
      if (turns === 2) return;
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
