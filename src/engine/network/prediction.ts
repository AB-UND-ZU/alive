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

type Input = { dirs: Orientation[]; seq: number; time: number; tick?: number };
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
  const inputs: Input[] = [];
  const actions: Omit<Input, "dirs">[] = [];
  let applied: Input | undefined;
  let deadline: number | undefined;
  let simulation: ReturnType<typeof begin>;
  let lastPress = -Infinity;
  let uncertainFrom = Infinity;
  let uncertainUntil = -Infinity;
  let receivedAt = 0;
  let origin: number | undefined;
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
      const dx = signedDistance(motion.x, position.x, size);
      const dy = signedDistance(motion.y, position.y, size);
      const spring = entity.MOVABLE?.spring ?? motion.config;
      // A reversal can put the confirmed cell two steps away. Limit the
      // initial spring force to one stride without changing normal steps.
      const distance = Math.hypot(dx, dy);
      retargetMotion(motion, motion.x + dx, motion.y + dy, world.metadata.renderTime,
        distance > 1 && spring.tension ? { ...spring, tension: spring.tension / distance } : spring);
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
      movement: { ...hero.MOVABLE }, sequence: -1, action: -1, waiting: false,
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
    inputs.length = 0;
    actions.length = 0;
    applied = undefined;
    origin = undefined;
    lastPress = uncertainUntil = -Infinity;
    uncertainFrom = Infinity;
    simulation = undefined;
    deadline = undefined;
    if (!hero) return;
    if (!snap) return display(hero, hero.POSITION);
    setPredictedPosition(hero);
    snapHero(hero);
    releaseCameraMotion(world);
    rollback = undefined;
  };

  // Changes are sampled at the next native update. In particular, changing
  // direction cannot restart a stride that has already consumed its turn.
  const advance = (until: number) => {
    if (!simulation || simulation.waiting) return;
    const { hero, movement, reference } = simulation;
    while (simulation.at <= until + 0.001) {
      for (const input of inputs) {
        if (input.seq <= simulation.sequence) continue;
        if (input.time > simulation.at + 0.001) break;
        steer(movement, reference, input.dirs);
        simulation.sequence = input.seq;
      }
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
      // When presses straddle the host's sampling boundary, the next
      // stride also needs the confirmed position. A new frame restarts replay.
      if (at >= uncertainFrom && at + 0.001 < uncertainUntil) {
        simulation.waiting = true;
        return;
      }
      const walk = walkTarget(world, hero, simulation.position, dirs);
      if (walk) simulation.position = walk.target;
    }
  };

  const change = (dirs: Orientation[], seq: number) => {
    const hero = actor();
    if (!hero || !canPreviewStep(hero) || inputs.length >= 64) return clear();
    const time = world.metadata.renderTime;
    if (confirmed && !same(confirmed, hero.POSITION)) clear();
    if (!simulation) {
      simulation = begin(hero, time);
      if (!simulation) return;
      confirmed = { ...hero.POSITION };
      // A quiet server need not send a frame just because an idle clock
      // finished its cooldown. Preserve that progress before the next press.
      if (simulation.reference.suspensionCounter === 0 || simulation.reference.suspended)
        for (let t = receivedAt + systemsFrame; t <= time && !isProcessable(simulation.reference); t += systemsFrame)
          advanceReference(simulation.reference, systemsFrame);
      if (!isProcessable(simulation.reference)) simulation.at += systemsFrame;
    }
    if (dirs.length) {
      if (time - lastPress < 2 * systemsFrame) {
        if (lastPress > uncertainUntil) uncertainFrom = time;
        uncertainUntil = lastPress + 2 * systemsFrame;
      }
      lastPress = time;
    }
    inputs.push({ dirs: [...dirs], seq, time: Math.max(simulation.at, time) });
    if (dirs.length && simulation.at === time) advance(time);
    display(hero, simulation.position);
  };
  return {
    move(held: Orientation[], sequence: number) {
      deadline = undefined;
      change(held, sequence);
    },
    applied(seq: number, tick: number) {
      const input = inputs.find(entry => entry.seq === seq) || actions.find(entry => entry.seq === seq);
      if (input) input.tick = tick;
    },
    rejected(seq: number) {
      for (const queue of [inputs, actions]) {
        const index = queue.findIndex(input => input.seq === seq);
        if (index >= 0) queue.splice(index, 1);
      }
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
      if (reset || !hero || hero !== simulation?.hero) return clear(reset);
      const momentum = hero.MOVABLE.momentum;
      if (!momentum && !canPreviewStep(hero)) return clear();

      const time = world.metadata.renderTime;
      const size = world.metadata.gameEntity.LEVEL.size;
      const distance = confirmed ? Math.abs(signedDistance(confirmed.x, hero.POSITION.x, size)) +
        Math.abs(signedDistance(confirmed.y, hero.POSITION.y, size)) : 0;
      confirmed = { ...hero.POSITION };
      if (distance > 2) return clear(true);

      // Outcomes arrive in order before the state that contains their effects.
      // Keep later inputs even when an older move reaches a different cell.
      while (inputs.length) {
        const input = inputs[0];
        const tick = input.tick ?? (fresh && motion.axisSeq === input.seq ? motion.tick : undefined);
        if (tick === undefined || tick > frame.sequence) break;
        applied = { ...input, tick };
        inputs.shift();
      }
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
      if (!applied || applied.tick === undefined) {
        if (distance) return clear();
        return;
      }
      // One packet can confirm several turns of the same hold. Rebase the
      // remaining turns even when the predicted actor is already further on.
      const continued = motion?.axisSeq === applied.seq && turns >= distance;
      if (distance > 1 && !continued && !same(simulation.position, hero.POSITION)) return clear();
      if (fresh && motion.result === "blocked" && !inputs.some(input => input.dirs.length)) return clear();
      if (!applied.dirs.length && !inputs.length && !hero.MOVABLE.pendingOrientation) return clear();

      // Anchor once per hold. A delayed edge measures time in transit,
      // not extra simulation time to spend on the next stride.
      origin ??= applied.time - applied.tick * systemsFrame;
      const base = Math.min(time, origin + frame.sequence * systemsFrame);
      const next = begin(hero, base + systemsFrame);
      if (!next) return clear();
      // Retain held intent across an acknowledgment. A movement result may
      // settle several simulated steps even though its edge sequence is unchanged.
      if (applied.dirs.length && !hero.MOVABLE.orientations.length) {
        steer(next.movement, next.reference, applied.dirs);
        next.movement.pendingOrientation = hero.MOVABLE.pendingOrientation;
      }
      simulation = next;
      advance(time);
      display(hero, next.position);
    },
    owns(id: number) {
      return !!simulation && world.getEntityId(simulation.hero) === id;
    },
    release(sequence = Number.MAX_SAFE_INTEGER) {
      if (!simulation) return;
      change([], sequence);
      deadline = now() + (sequence === Number.MAX_SAFE_INTEGER ? worldTickMs : axesLeaseMs(actorTick(world)) + worldTickMs);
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
