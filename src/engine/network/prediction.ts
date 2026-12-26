import type { World } from "../ecs";
import type { StateFrame } from "./replica";
import type { Orientation } from "../components/orientable";
import { systemsFrame } from "../../renderers/interface/clock";
import { usesMovementTurn } from "../systems/trigger";
import { advanceReference } from "../systems/tick";
import { isProcessable } from "../components/reference";
import { Position } from "../components/position";
import { getLocalPlayer } from "../players";
import { isActionable } from "../systems/freeze";
import { steer, updateMovementInterval, walkTarget } from "../systems/movement";
import { signedDistance } from "../../game/math/std";
import { actorTick, axesLeaseMs, worldTickMs } from "./axes";
import {
  getCameraMotion,
  getMotion,
  createMotion,
  previewBump,
  moveMotion,
  retargetMotion,
  setPredictedPosition,
  updateCameraMotion,
  releaseCameraMotion,
  sampleMotion,
} from "../motion";

const trackMotion = (motion: ReturnType<typeof getMotion>) =>
  motion && { motion, x: motion.x, y: motion.y, startedAt: motion.startedAt };

const activeCorrection = (
  tracked: ReturnType<typeof trackMotion>,
  motion: ReturnType<typeof getMotion>,
  time: number
) => {
  if (!tracked || !motion || tracked.motion !== motion ||
      tracked.x !== motion.x || tracked.y !== motion.y ||
      tracked.startedAt !== motion.startedAt) return undefined;
  const sample = sampleMotion(motion, time);
  return sample.x === motion.x && sample.y === motion.y &&
    !sample.velocityX && !sample.velocityY ? undefined : tracked;
};

type Input = { seq: number; tick?: number };
const same = (a: Position, b: Position) => a.x === b.x && a.y === b.y;

/** Only the local actor's movement and clock are replayed. Never run side effects. */
export const createPrediction = (world: World, onCameraRetarget: () => void, now: () => number) => {
  let nextActionAt = 0;
  let anchor: StateFrame["motion"];
  let rollback: {
    actor: NonNullable<ReturnType<typeof actor>>;
    position: Position;
    hero: ReturnType<typeof trackMotion>;
    camera: ReturnType<typeof trackMotion>;
  } | undefined;
  let input: (Input & { dirs: Orientation[] }) | undefined;
  const actions: (Input & { time: number })[] = [];
  let deadline: number | undefined;
  let simulation: ReturnType<typeof begin>;
  let receivedAt = 0;
  let confirmed: Position | undefined;
  const actor = () => getLocalPlayer(world, ["POSITION", "MOVABLE", "PLAYER"]);
  const canPreviewStep = (hero: NonNullable<ReturnType<typeof actor>>) =>
    !hero.PLAYER.popup &&
    !hero.PLAYER.mount &&
    !hero.PLAYER.ghost &&
    isActionable(world, hero);
  const targetMotion = (
    entity: NonNullable<ReturnType<typeof actor>>,
    position: Position
  ) => {
    const size = world.metadata.gameEntity.LEVEL.size;
    if (!getMotion(entity))
      moveMotion(world, entity, entity.POSITION.x, entity.POSITION.y, size, true);
    const motion = getMotion(entity);
    if (motion) {
      const x = motion.x + signedDistance(motion.x, position.x, size);
      const y = motion.y + signedDistance(motion.y, position.y, size);
      retargetMotion(motion, x, y, world.metadata.renderTime, entity.MOVABLE.spring ?? motion.config, true);
    }
    const camera = getCameraMotion(world);
    const x = camera?.x, y = camera?.y;
    const target = updateCameraMotion(world, true, world.metadata.renderTime);
    if (target !== camera || target?.x !== x || target?.y !== y) onCameraRetarget();
  };
  const snapHero = (hero: NonNullable<ReturnType<typeof actor>>) => {
    moveMotion(world, hero, hero.POSITION.x, hero.POSITION.y,
      world.metadata.gameEntity.LEVEL.size, false);
  };
  const begin = (hero: NonNullable<ReturnType<typeof actor>>, at: number) => {
    const frame = world.getEntityById(hero.MOVABLE.reference);
    if (!frame?.REFERENCE || !canPreviewStep(hero) || hero.MOVABLE.momentum) return;
    return {
      worldClock: { ...world.metadata.gameEntity.REFERENCE },
      hero, at, position: { ...hero.POSITION }, reference: { ...frame.REFERENCE },
      movement: { ...hero.MOVABLE }, path: [] as Position[], action: -1, waiting: false,
    };
  };
  const display = (hero: NonNullable<ReturnType<typeof actor>>, position: Position) => {
    const preview = !same(position, hero.POSITION);
    setPredictedPosition(hero, preview ? position : undefined);
    const before = trackMotion(getCameraMotion(world));
    if (preview || getMotion(hero)) targetMotion(hero, position);
    const camera = getCameraMotion(world);
    rollback = preview ? undefined : {
      actor: hero, position: { ...position }, hero: trackMotion(getMotion(hero)),
      camera: camera && (before?.motion !== camera || before.x !== camera.x ||
        before.y !== camera.y) ? trackMotion(camera) : undefined,
    };
  };
  const clear = (snap = false) => {
    const hero = simulation?.hero;
    input = undefined;
    actions.length = 0;
    simulation = undefined;
    deadline = undefined;
    if (!hero) return;
    if (!snap) return display(hero, hero.POSITION);
    setPredictedPosition(hero);
    snapHero(hero);
    releaseCameraMotion(world);
    rollback = undefined;
  };

  // Only an uninterrupted hold can spend another turn without a host decision.
  const advance = (until: number) => {
    if (!simulation || simulation.waiting) return;
    const { hero, movement, reference } = simulation;
    while (simulation.at <= until + 0.001) {
      const { at, action: lastAction } = simulation;
      simulation.at += systemsFrame;
      const turn = advanceReference(reference, systemsFrame);
      // Consume samples terrain and auras on world ticks, before movement.
      if (advanceReference(simulation.worldClock, systemsFrame))
        updateMovementInterval(world, { ...hero, POSITION: simulation.position }, reference);
      if (!turn) continue;
      const dirs = movement.orientations.length ? movement.orientations :
        movement.pendingOrientation ? [movement.pendingOrientation] : [];
      movement.pendingOrientation = undefined;
      // Trigger consumes the same native turn as Movement, even during a hold.
      const action = actions.find(entry => entry.seq > lastAction);
      if (action && action.time <= at + 0.001) {
        simulation.action = action.seq;
        continue;
      }
      const walk = walkTarget(world, hero, simulation.position, dirs);
      if (walk) {
        simulation.position = walk.target;
        simulation.path.push(walk.target);
        // Allow the initial stride and two more turns during a stall.
        if (simulation.path.length >= 3) {
          simulation.waiting = true;
          return;
        }
      }
    }
  };

  const change = (dirs: Orientation[], seq: number) => {
    const hero = actor();
    if (!hero || !canPreviewStep(hero)) return clear();
    const time = world.metadata.renderTime;
    if (confirmed && !same(confirmed, hero.POSITION)) clear();
    input = { dirs: [...dirs], seq };
    if (simulation) {
      // A turn or release can race the host's next movement tick. Keep
      // the current stride until we know which direction it sampled.
      simulation.waiting = true;
      return;
    }
    simulation = begin(hero, time);
    if (!simulation) return;
    confirmed = { ...hero.POSITION };
    // A quiet server need not send a frame just because an idle clock
    // finished its cooldown. Preserve that progress before the next press.
    if (simulation.reference.suspensionCounter === 0 || simulation.reference.suspended)
      for (let t = receivedAt + systemsFrame; t <= time && !isProcessable(simulation.reference); t += systemsFrame)
        advanceReference(simulation.reference, systemsFrame);
    simulation.waiting = !isProcessable(simulation.reference);

    steer(simulation.movement, simulation.reference, dirs);
    advance(time);
    // The idle clock may have one update of surplus and the press can
    // arrive one update later. Don't predict an early repeat before the
    // first host sample. Confirmed movement uses the exact native clock.
    if (simulation.path.length) simulation.at += 2 * systemsFrame;
    display(hero, simulation.position);
  };
  return {
    move(held: Orientation[], sequence: number) {
      if (!held.length && !simulation) return;
      change(held, sequence);
      deadline = held.length ? undefined : now() + axesLeaseMs(actorTick(world)) + worldTickMs;
    },
    applied(seq: number, tick: number) {
      const entry = input?.seq === seq ? input : actions.find(action => action.seq === seq);
      if (entry) entry.tick = tick;
    },
    rejected(seq: number) {
      if (input?.seq === seq) clear();
      const index = actions.findIndex(action => action.seq === seq);
      if (index >= 0) actions.splice(index, 1);
    },
    action(kind: string, seq: number) {
      const hero = actor();
      if (hero && canPreviewStep(hero) && usesMovementTurn(kind))
        actions.push({ seq, time: world.metadata.renderTime });
      if (
        hero &&
        !hero.PLAYER.popup &&
        isActionable(world, hero) &&
        (kind === "spell" || kind === "skill") &&
        world.metadata.renderTime >= nextActionAt &&
        (hero.ACTIONABLE?.[kind] || (kind === "skill" && hero.ACTIONABLE?.tool))
      ) {
        nextActionAt =
          world.metadata.renderTime +
          (world.getEntityById(hero.MOVABLE.reference)?.REFERENCE?.tick || worldTickMs);
        return previewBump(world, hero, hero.ORIENTABLE?.facing || "up");
      }
    },
    receive(frame: StateFrame, reset: boolean) {
      receivedAt = world.metadata.renderTime;
      const motion = frame.motion;
      const fresh = !!motion && motion.tick > (anchor?.tick ?? -1);
      const turns = fresh && anchor && motion.axisSeq === anchor.axisSeq
        ? motion.nativeRef - anchor.nativeRef : 0;
      if (reset || fresh) anchor = motion;
      const hero = actor();
      while (actions[0]?.tick !== undefined && actions[0].tick <= frame.sequence)
        actions.shift();
      if (!reset && !simulation) return;
      if (reset || !hero || !input || hero !== simulation?.hero) return clear(reset);
      const momentum = hero.MOVABLE.momentum;
      if (!momentum && !canPreviewStep(hero)) return clear();

      const time = world.metadata.renderTime;
      const size = world.metadata.gameEntity.LEVEL.size;
      const distance = confirmed ? Math.abs(signedDistance(confirmed.x, hero.POSITION.x, size)) +
        Math.abs(signedDistance(confirmed.y, hero.POSITION.y, size)) : 0;
      confirmed = { ...hero.POSITION };
      if (distance > 2) return clear(true);

      // Doors and ice move the actor without sampling the held input.
      // Follow the host through the slide, then replay from its landing cell.
      if (momentum) {
        simulation.waiting = true;
        simulation.movement.momentum = momentum;
        const next = walkTarget(world, hero, hero.POSITION, [momentum]);
        // A late doorway frame can already agree with the predicted landing.
        return display(hero, next && same(next.target, simulation.position) ? next.target : hero.POSITION);
      }
      const landing = simulation.movement.momentum && distance === 1;
      if (distance && !landing && (!fresh || motion.result !== "moved")) return clear();
      const sampled = motion?.axisSeq === input.seq;
      if (!sampled && distance && !simulation.waiting) return clear();
      if (fresh && motion.result === "blocked" && (sampled || !input.dirs.length)) return clear();
      if (!input.dirs.length && input.tick !== undefined &&
          input.tick <= frame.sequence && !hero.MOVABLE.pendingOrientation)
        return clear();

      // A packet can acknowledge just the first of several visible steps.
      // Keep later steps on screen, even if a release is already in transit.
      if (simulation.path.length && !landing) {
        if (!fresh) return;
        const index = simulation.path.findIndex(point => same(point, hero.POSITION));
        if (index >= 0) {
          simulation.path.splice(0, index + 1);
          if (simulation.path.length) return;
        } else simulation.path.length = 0;
      }
      if (distance > 1 && !(sampled && turns >= distance) && !same(simulation.position, hero.POSITION))
        return clear();
      if (!sampled) {
        if (fresh || landing) {
          simulation.position = { ...hero.POSITION };
          display(hero, simulation.position);
        }
        return;
      }

      // Repeat from the confirmed stride's clock. Arrival latency is not
      // additional time to spend on the next step.
      const next = begin(hero, time + systemsFrame);
      if (!next) return clear();
      // Retain held intent across an acknowledgment. A movement result may
      // settle several simulated steps even though its edge sequence is unchanged.
      if (!hero.MOVABLE.orientations.length) {
        steer(next.movement, next.reference, input.dirs);
        next.movement.pendingOrientation = hero.MOVABLE.pendingOrientation;
      }
      simulation = next;
      display(hero, next.position);
    },
    owns(id: number) {
      return !!simulation && world.getEntityId(simulation.hero) === id;
    },
    render(stalled: boolean) {
      if (deadline !== undefined && now() >= deadline) clear();
      if (simulation && !stalled) {
        const previous = simulation.position;
        advance(world.metadata.renderTime);
        if (simulation.position !== previous) display(simulation.hero, simulation.position);
      }
      if (!rollback) return;
      const { actor: owner, position } = rollback;
      const time = world.metadata.renderTime;
      if (owner !== actor() || owner.POSITION.x !== position.x || owner.POSITION.y !== position.y) {
        rollback = undefined;
        return;
      }
      // A later retarget (including a different camera target) is not part of this correction.
      const hero = rollback.hero = activeCorrection(rollback.hero, getMotion(owner), time);
      const camera = rollback.camera = activeCorrection(rollback.camera, getCameraMotion(world), time);
      if (stalled) {
        if (hero) snapHero(owner);
        if (camera) Object.assign(camera.motion, createMotion(camera.x, camera.y, time, camera.motion.config));
        rollback = undefined;
      } else if (!hero && !camera) rollback = undefined;
    },
    clear() {
      clear();
      nextActionAt = 0;
    },
  };
};
