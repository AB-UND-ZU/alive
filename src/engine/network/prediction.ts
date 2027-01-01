import { localSteps } from "../localTurn";
import { previewCast } from "../actionPreviews";
import { previewPosition } from "./turnPreview";
import type { World } from "../ecs";
import type { ServerTiming } from "./serverClock";
import { systemsFrame } from "../../renderers/interface/clock";
import { getAttackables, getContactTarget, isDead, isFriendlyFire } from "../systems/damage";
import { orientationPoints } from "../components/orientable";
import { arrivingMob, canContest, nextMobCell, onWorldClock } from "./contact";
import type { StateFrame } from "./replica";
import type { Orientation } from "../components/orientable";
import { blocksToolPush, opensBuildMenu, previewHarvest, previewLine, previewPlot } from "./harvest";
import { createSailing } from "./sailing";
import { previewTouch } from "./worldTurns";
import { previewPickup } from "./pickup";
import { decayDelay, decayTime } from "../../game/assets/utils";
import { previewMelee } from "./melee";
import { notifyPresentations, predictedHealth } from "../presentation";
import { usesMovementTurn } from "../systems/trigger";
import { Position } from "../components/position";
import { maxPendingAxes } from "../protocol";
import { getLocalPlayer } from "../players";
import { getActiveSpell } from "../systems/magic";
import { isActionable, isControllable } from "../systems/freeze";
import { aimedHook } from "../systems/fishing";
import { getPushTarget } from "../systems/push";
import type { TypedEntity } from "../entities";
import { play } from "../../game/sound";
import { previewSound } from "./sound";
import { playStep, isContested, isWalkable, walkTarget } from "../systems/movement";
import { combine, signedDistance } from "../../game/math/std";
import { actorTick, Arrival, createSteering, stepWindow, worldTickMs } from "./axes";
import {
  aim,
  getCameraMotion,
  getMotion,
  getRenderedPosition,
  createMotion,
  moveMotion,
  retargetMotion,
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

type Input = {
  seq: number;
  attempted?: boolean;
  slideFrom?: Position;
  tick?: number;
  arrival?: Arrival;
  dirs: Orientation[];
  preview?: ReturnType<typeof previewMelee> | ReturnType<typeof previewPickup> | ReturnType<typeof previewHarvest> | ReturnType<typeof previewLine> | ReturnType<typeof previewTouch>;
};
const same = (a: Position, b: Position) => a.x === b.x && a.y === b.y;

/** Replay local turns without applying gameplay side effects. */
export const createPrediction = (
  world: World,
  onCameraRetarget: () => void,
  now: () => number,
  sendStep?: (dirs: Orientation[]) => number | undefined
) => {
  let nextActionAt = 0;
  let serverTime = 0;
  const steering = createSteering(world, now);
  const sailing = createSailing(world);
  let rollback: {
    actor: NonNullable<ReturnType<typeof actor>>;
    position: Position;
    hero: ReturnType<typeof trackMotion>;
    camera: ReturnType<typeof trackMotion>;
  } | undefined;
  const steps: Input[] = [];
  let deadline = 0;
  const renewDeadline = () => {
    deadline = now() + Math.max(1000, maxPendingAxes * actorTick(world));
  };
  let pressedAt: number | undefined;
  let owner: ReturnType<typeof actor>;
  let confirmed: Position | undefined;
  let thawing = false;
  const actor = () => getLocalPlayer(world, ["POSITION", "MOVABLE", "PLAYER"]);
  const canPreviewStep = (hero: NonNullable<ReturnType<typeof actor>>, sliding = false) =>
    !hero.PLAYER.popup &&
    !hero.PLAYER.mount &&
    !hero.PLAYER.ghost &&
    (sliding ? hero.PLAYER.connected !== false && !isDead(world, hero) : isActionable(world, hero));
  const targetMotion = (
    entity: NonNullable<ReturnType<typeof actor>>,
    position: Position,
    time: number
  ) => {
    const size = world.metadata.gameEntity.LEVEL.size;
    if (!getMotion(entity))
      moveMotion(world, entity, entity.POSITION.x, entity.POSITION.y, size, true);
    const motion = getMotion(entity);
    if (motion) {
      const x = motion.x + signedDistance(motion.x, position.x, size);
      const y = motion.y + signedDistance(motion.y, position.y, size);
      retargetMotion(motion, x, y, time, entity.MOVABLE.spring ?? motion.config, true);
    }
    const camera = getCameraMotion(world);
    const x = camera?.x, y = camera?.y;
    const target = updateCameraMotion(world, true, time);
    if (target !== camera || target?.x !== x || target?.y !== y) onCameraRetarget();
  };
  const snapHero = (hero: NonNullable<ReturnType<typeof actor>>) => {
    moveMotion(world, hero, hero.POSITION.x, hero.POSITION.y,
      world.metadata.gameEntity.LEVEL.size, false);
  };
  const display = (hero: NonNullable<ReturnType<typeof actor>>, position: Position, approach?: Position, time = world.metadata.renderTime) => {
    const preview = !same(position, hero.POSITION);
    previewPosition(world, hero, preview ? position : undefined);
    const before = trackMotion(getCameraMotion(world));
    if (approach || preview || getMotion(hero)) targetMotion(hero, approach ?? position, time);
    const camera = getCameraMotion(world);
    rollback = preview || approach ? undefined : {
      actor: hero, position: { ...position }, hero: trackMotion(getMotion(hero)),
      camera: camera && (before?.motion !== camera || before.x !== camera.x ||
        before.y !== camera.y) ? trackMotion(camera) : undefined,
    };
  };
  let pushed: TypedEntity<"POSITION"> | undefined;
  const displayPush = (box?: TypedEntity<"POSITION">, destination?: Position, time = world.metadata.renderTime) => {
    if (pushed && pushed !== box && pushed.POSITION) {
      previewPosition(world, pushed);
      aim(world, pushed, pushed.POSITION);
    }
    pushed = box;
    if (box && destination) {
      previewPosition(world, box, destination);
      aim(world, box, destination, box.MOVABLE?.spring, time);
    }
  };
  const clear = (snap = false, keepHeld = false) => {
    if (!keepHeld) {
      steering.clear();
      pressedAt = undefined;
    }
    if (keepHeld) steering.slide();
    sailing.clear(snap);
    displayPush();
    for (const step of steps) step.preview?.settle(false);
    steps.length = 0;
    const hero = owner;
    owner = undefined;
    confirmed = undefined;
    thawing = false;
    if (!hero) return;
    if (!snap) return display(hero, hero.POSITION);
    previewPosition(world, hero);
    snapHero(hero);
    // Dash borrows MOVABLE, not the camera. Keep its continuous map coordinates.
    if (!getActiveSpell(world, hero, "castDash")) releaseCameraMotion(world);
    rollback = undefined;
  };
  const replay = (fresh?: Input, delta = 0, landed = false) => {
    if (!owner) return;
    let position = owner.POSITION;
    let approach: Position | undefined;
    let box: TypedEntity<"POSITION"> | undefined;
    let destination: Position | undefined;
    const hero = owner;
    const allowed = canPreviewStep(hero, !!hero.MOVABLE.momentum || thawing);
    let momentum = allowed ? owner.MOVABLE.momentum : undefined;
    const advance = localSteps(world, hero);
    for (const step of steps) {
      if (!step.preview) continue;
      if (step.preview.target !== hero) predictedHealth.delete(step.preview.target);
      if (!allowed) {
        step.preview.settle(false);
        step.preview = undefined;
      }
    }
    if (allowed) {
      for (const [index, step] of steps.entries()) {
        const facing = step.dirs[0];
        if (step.slideFrom) {
          if (momentum !== facing || !same(position, step.slideFrom)) continue;
          const next = advance([facing], position);
          momentum = next?.momentum;
          if (next) position = next.target;
          continue;
        }
        if (momentum) break;
        const window = step.arrival && stepWindow(world, serverTime, steps.slice(0, index + 1));
        const cell = combine(world.metadata.gameEntity.LEVEL.size, position, orientationPoints[facing]);
        if (aimedHook(world, owner, position, facing)) {
          if (step === fresh && !step.preview) step.preview = previewLine(world, owner, position, facing, step.seq);
          continue;
        }
        // Collection and movement both run before Sequence. Only the previous
        // update can have landed the item or removed its former carrier.
        const before = (window?.earliest ?? step.arrival?.early ?? serverTime) - 0.001;
        if (step === fresh && !step.preview)
          step.preview = previewTouch(world, owner, position, facing) ??
            previewPickup(world, owner, position, facing, undefined, {
              before, seq: step.seq,
              // Presentation adds this paint in full. Only the part after contact belongs to the flight.
              elapsed: Math.min(delta, steering.remainder) - delta,
            }) ??
            previewHarvest(world, owner, position, facing, step.seq);
        // Harvest and collection spend the turn before push. Replay queued
        // pushes from the last preview without changing map occupancy.
        if (!step.preview && owner.PUSHABLE && isControllable(world, owner)) {
          const candidate = destination && same(destination, cell) ? box : getPushTarget(world, cell);
          if (candidate?.POSITION && candidate.MOVABLE && !candidate.MOUNTABLE &&
              !candidate.MOVABLE.momentum && candidate.FOG?.visibility === "visible") {
            if (blocksToolPush(world, owner, cell)) continue;
            if (box && candidate !== box) break;
            const next = advance([facing], position, candidate);
            if (next?.box) {
              if (step === fresh) previewSound(world, step.seq, () => {
                play(world, candidate, "push");
                playStep(world, hero, next.target, actorTick(world));
              });
              box = world.assertComponents(candidate, ["POSITION"]);
              destination = next.box;
              position = next.target;
              momentum = next.momentum;
            }
            continue;
          }
        }
        const target = getContactTarget(world, owner, cell);
        // Damage precedes movement. A monster can vacate or enter the
        // attack cell only on a strictly earlier turn.
        const leaving = target && window?.moved && nextMobCell(world, target) && isWalkable(world, cell, target);
        const entering = window?.moved && !target ? arrivingMob(world, cell) : undefined;
        // The forecast covers one world turn. After a stall a roaming mob
        // may already have moved again. Recover the contact on a fresh receipt.
        const beyondForecast = target?.BEHAVIOUR && onWorldClock(world, target) &&
          window && window.turns > 1 && !window.moved;
        if (step === fresh && !step.preview && !leaving && !beyondForecast)
          step.preview = previewMelee(world, owner, position, facing, delta, entering,
            !!(target && window?.inReach && onWorldClock(world, target)), step);
        if (step.preview) {
          if (!leaving && step.preview.replay(position, entering)) continue;
          step.preview.settle(false);
          step.preview = undefined;
        }
        const decay = target?.SEQUENCABLE?.states.decay;
        const dying = target?.DROPPABLE && target.STATS?.hp === 0 && decay?.name === "creatureDecay";
        const removed = dying && !target.PLAYER && !target.FRAGMENT && !target.STRUCTURABLE &&
          !target.BURNABLE?.combusted && decay.started !== undefined &&
          before >= decay.started + decayDelay(decay.args.fast) + decayTime + 0.0005;
        // Weapon contact spends this turn even when a second direction is open.
        if (dying && !removed && owner.MELEE && owner.EQUIPPABLE?.weapon &&
            isControllable(world, owner) && !isFriendlyFire(world, owner, target)) continue;
        const cleared = removed && isWalkable(world, cell, target) && getAttackables(world, cell).length === 1;
        const next = advance(step.dirs, position, undefined, leaving || cleared ? target : undefined);
        if (!next) continue;
        if (!leaving && step.tick === undefined && isContested(world, owner, next.target,
            unit => canContest(world, unit, next.target, window?.turns))) {
          // A monster acts first. Start the spring without entering a cell it may occupy.
          const size = world.metadata.gameEntity.LEVEL.size;
          approach = {
            x: position.x + 0.2 * signedDistance(position.x, next.target.x, size),
            y: position.y + 0.2 * signedDistance(position.y, next.target.y, size),
          };
          break;
        }
        if (step === fresh && !step.attempted)
          previewSound(world, step.seq, () => playStep(world, hero, next.target, actorTick(world)));
        position = next.target;
        momentum = next.momentum;
      }
    }
    steering.slide(momentum, landed);
    // A held turn can
    // use the fraction of this paint following its turn, never a correction.
    const time = world.metadata.renderTime - (fresh ? Math.min(delta, steering.remainder) : 0);
    displayPush(box, destination, time);
    display(owner, position, approach, time);
    if (!steps.length && !steering.direction && !momentum) owner = undefined;
  };
  return {
    get direction() { return steering.direction; },
    move(dirs: Orientation[], ahead = 0) {
      if (dirs.length && !steering.direction) pressedAt = now();
      steering.move(dirs, ahead);
    },
    assigned(seq: number, time: number) {
      const step = steps.find(entry => entry.seq === seq);
      if (!step || step.tick !== undefined) return;
      // A late receipt can leave a full queue of turns still to play.
      renewDeadline();
      step.arrival = { early: time, late: time };
      replay(step);
    },
    applied(seq: number, tick: number) {
      const step = steps.find(entry => entry.seq === seq);
      if (step) step.tick = tick;
      else steering.retire(seq);
    },
    rejected(seq: number) {
      sailing.rejected(seq);
      steering.retire(seq);
      const index = steps.findIndex(entry => entry.seq === seq);
      if (index >= 0) {
        const [step] = steps.splice(index, 1);
        while (steps[index]?.slideFrom && steps[index].seq === seq) steps.splice(index, 1);
        step.preview?.settle(false);
        replay();
        // A refusal can arrive without a world update to redraw the target.
        if (step.preview) notifyPresentations(world);
      }
    },
    reserve: steering.reserve,
    action(kind: string, seq: number, ahead = 0, queued?: { direction?: Orientation }) {
      const hero = actor();
      if (!queued && hero && canPreviewStep(hero) && usesMovementTurn(kind)) steering.reserve(seq, ahead);
      if (hero && kind === "interact" && hero.ACTIONABLE?.mount && canPreviewStep(hero))
        return sailing.board(hero, hero.ACTIONABLE.mount, seq);
      if (hero && kind === "interact" && hero.CONDITIONABLE?.build && !hero.PLAYER.popup)
        return previewPlot(world, hero);
      if (
        hero &&
        !hero.PLAYER.popup &&
        isActionable(world, hero) &&
        (kind === "spell" || kind === "skill") &&
        (queued || world.metadata.renderTime >= nextActionAt) &&
        (hero.ACTIONABLE?.[kind] || (kind === "skill" && hero.ACTIONABLE?.tool))
      ) {
        nextActionAt =
          world.metadata.renderTime +
          (world.getEntityById(hero.MOVABLE.reference)?.REFERENCE?.tick || worldTickMs);
        if (kind === "skill" && opensBuildMenu(world, hero)) return;
        return previewCast(world, kind, queued ? queued.direction : steering.direction, seq);
      }
    },
    receive(frame: StateFrame, reset: boolean) {
      serverTime = frame.serverTime;
      const hero = actor();
      sailing.receive(frame.motion?.axisSeq ?? -1, reset, serverTime);
      if (reset || (owner && owner !== hero)) return clear(true);
      if (hero?.AFFECTABLE?.freeze !== 1) thawing = false;
      if (!owner || !hero) return;
      const size = world.metadata.gameEntity.LEVEL.size;
      const distance = confirmed ? Math.abs(signedDistance(confirmed.x, hero.POSITION.x, size)) +
        Math.abs(signedDistance(confirmed.y, hero.POSITION.y, size)) : 0;
      // A forced turn has no command receipt. Its landing can reach us
      // before the local reference spends the turn.
      const landed = !!steering.momentum && !steps.length && distance === 1;
      // A single layer of ice can outlive its last automatic step for a
      // few frames. The slide refreshes it for one world tick, so it clears
      // before the next ordinary stride. Other freezes still block inputs.
      if (hero.AFFECTABLE?.freeze === 1 && !hero.MOVABLE.momentum &&
          (landed || steps.some(step => step.slideFrom &&
            same(combine(size, step.slideFrom, orientationPoints[step.dirs[0]]), hero.POSITION))))
        thawing = true;
      confirmed = { ...hero.POSITION };
      // A delayed frame can confirm several strides in one position change.
      // Keep the spring and held input when the host confirms that path.
      const last = frame.motion?.axisSeq ?? -1;
      if (distance > 2) {
        const confirmedSteps = steps.filter(step => step.seq <= last);
        if (confirmedSteps.length < distance || !same(getRenderedPosition(hero), hero.POSITION))
          return clear(true);
      }

      // A frame can settle several turns, including a return to the same cell.
      while (steps.length && (steps[0].seq <= last || (steps[0].tick ?? Infinity) <= frame.sequence)) {
        const pending = steps[0];
        if (pending.slideFrom && hero.MOVABLE.momentum === pending.dirs[0] &&
            same(pending.slideFrom, hero.POSITION) && (pending.seq === last || pending.seq === -1)) break;
        const step = steps.shift()!;
        step.preview?.settle(true, step.tick);
      }
      if (hero.MOVABLE.momentum && steps.length && !steps[0].slideFrom) {
        const next = walkTarget(world, hero, hero.POSITION, [hero.MOVABLE.momentum]);
        if (next && same(next.target, getRenderedPosition(hero))) return;
      }
      replay(undefined, 0, landed);
    },
    hasLaterBump(seq: number) {
      return steps.some(step => step.seq > seq && step.preview);
    },
    owns(id: number) {
      return sailing.owns(id) || (!!pushed && world.getEntityId(pushed) === id) || (!!owner && world.getEntityId(owner) === id);
    },
    render(stalled: boolean, delta: number, timing?: ServerTiming) {
      // When the stream stops, hold the bounded preview until an update
      // can settle it. Expiring a command must not release a held key.
      if (steps.length && now() >= deadline) {
        const held = !!steering.direction;
        const waiting = stalled && held && steps.length === maxPendingAxes;
        // An outcome may precede the frame that contains its committed position.
        if (!waiting && steps[0].tick === undefined) clear(false, held);
      }
      sailing.render(delta, timing?.time);
      // A released tap still earns the full cooldown. A new hold cannot
      // bank a second stride from the time before keydown during a stall.
      const held = pressedAt !== undefined && steering.direction ? now() - pressedAt : delta;
      const maxRemainder = delta - held > 2 * systemsFrame ? Math.max(0, held - systemsFrame) : undefined;
      pressedAt = undefined;
      const dirs = steering.sample(delta, maxRemainder);
      const hero = dirs && actor();
      if (hero && dirs && !stalled && steps.length < maxPendingAxes) {
        // Replay automatic turns alongside normal strides. They share the
        // preceding command's sequence and never enqueue another host input.
        const slideFrom = steering.momentum ? { ...getRenderedPosition(hero) } : undefined;
        const seq = slideFrom ? steps[steps.length - 1]?.seq ?? -1 : sendStep?.(dirs);
        if (seq !== undefined) {
          if (dirs.length && hero.PLAYER.mount && sailing.steer(hero, dirs[0], seq)) return;
          owner = hero;
          confirmed = { ...hero.POSITION };
          const arrival = timing && {
            early: timing.arrival - timing.margin, late: timing.arrival + timing.margin,
          };
          const step = { seq, dirs, arrival, slideFrom };
          steps.push(step);
          renewDeadline();
          replay(step, delta);
        }
      }
      if (!rollback) return;
      const { actor: corrected, position } = rollback;
      const time = world.metadata.renderTime;
      if (corrected !== actor() || corrected.POSITION.x !== position.x || corrected.POSITION.y !== position.y) {
        rollback = undefined;
        return;
      }
      // A later retarget (including a different camera target) is not part of this correction.
      const correction = rollback.hero = activeCorrection(rollback.hero, getMotion(corrected), time);
      const camera = rollback.camera = activeCorrection(rollback.camera, getCameraMotion(world), time);
      if (stalled) {
        if (correction) snapHero(corrected);
        if (camera) Object.assign(camera.motion, createMotion(camera.x, camera.y, time, camera.motion.config));
        rollback = undefined;
      } else if (!correction && !camera) rollback = undefined;
    },
    clear() {
      clear();
      nextActionAt = 0;
    },
  };
};
