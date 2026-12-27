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

export const createSteering = (world: World) => {
  const start = () => {
    const hero = getLocalPlayer(world, ["POSITION", "MOVABLE", "PLAYER"]);
    const frame = hero && world.getEntityById(hero.MOVABLE.reference);
    if (!hero || !frame?.REFERENCE) return;
    return {
      hero, movement: { orientations: [] as Orientation[], pendingOrientation: undefined },
      reference: { ...frame.REFERENCE },
      popup: !!hero.PLAYER.popup,
      worldClock: { ...world.metadata.gameEntity.REFERENCE },
      elapsed: 0,
    };
  };
  let clock: ReturnType<typeof start>;
  const actions: number[] = [];
  return {
    get direction() { return clock?.movement.orientations[0]; },
    clear() {
      clock = undefined;
      actions.length = 0;
    },
    reserve(seq: number) {
      actions.push(seq);
      clock ??= start();
      if (!clock) return;
      clock.reference.suspended = false;
      if (clock.reference.suspensionCounter !== -1) clock.reference.suspensionCounter = actions.length;
    },
    retire(seq: number) {
      const index = actions.indexOf(seq);
      if (index >= 0) actions.splice(index, 1);
    },
    move(dirs: Orientation[]) {
      if (!dirs.length && !clock?.movement.orientations.length) return;
      clock ??= start();
      if (!clock) return;
      const { hero, movement, reference } = clock;
      if (hero.PLAYER.popup && dirs.length && !movement.orientations.length)
        reference.delta = reference.tick;
      steer(movement, reference, [...dirs], true, !!actions.length);
    },
    sample(delta: number) {
      if (!clock) return;
      const { hero, movement, reference, worldClock } = clock;
      if (!hero.MOVABLE) return;
      // A suspended tab cannot supply turns for the missed frames.
      clock.elapsed = delta > 2 * reference.tick ? systemsFrame : clock.elapsed + delta;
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
        if (actions.shift() !== undefined) continue;
        if (dirs.length && !hero.MOVABLE.momentum) {
          // Keep the remaining fixed updates after a missed paint, but never bank a second turn.
          clock.elapsed = Math.min(clock.elapsed, Math.max(0, reference.tick - systemsFrame));
          // A single press sets the vessel's course until the next turn or shore.
          if (hero.PLAYER.mount) movement.orientations = [];
          return dirs;
        }
      }
    },
  };
};
