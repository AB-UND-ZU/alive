import { previewPosition } from "./turnPreview";
import type { World } from "../ecs";
import type { ServerTiming } from "./serverClock";
import { systemsFrame } from "../../renderers/interface/clock";
import { getAttackables, getContactTarget } from "../systems/damage";
import { orientationPoints } from "../components/orientable";
import { arrivingMob, canContest, nextMobCell, onWorldClock } from "./contact";
import type { StateFrame } from "./replica";
import type { Orientation } from "../components/orientable";
import { opensBuildMenu, previewHarvest, previewPlot, previewTool } from "./harvest";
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
import { isActionable } from "../systems/freeze";
import { isContested, isWalkable, walkTarget } from "../systems/movement";
import { combine, signedDistance } from "../../game/math/std";
import { actorTick, Arrival, createSteering, stepWindow, worldTickMs } from "./axes";
import {
  getCameraMotion,
  getMotion,
  getRenderedPosition,
  createMotion,
  previewBump,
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
  tick?: number;
  arrival?: Arrival;
  dirs: Orientation[];
  preview?: ReturnType<typeof previewMelee> | ReturnType<typeof previewPickup> | ReturnType<typeof previewHarvest> | ReturnType<typeof previewTouch>;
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
  let sequence = 0, serverTime = 0;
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
  let owner: ReturnType<typeof actor>;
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
  const display = (hero: NonNullable<ReturnType<typeof actor>>, position: Position, approach?: Position) => {
    const preview = !same(position, hero.POSITION);
    previewPosition(world, hero, preview ? position : undefined);
    const before = trackMotion(getCameraMotion(world));
    if (approach || preview || getMotion(hero)) targetMotion(hero, approach ?? position);
    const camera = getCameraMotion(world);
    rollback = preview || approach ? undefined : {
      actor: hero, position: { ...position }, hero: trackMotion(getMotion(hero)),
      camera: camera && (before?.motion !== camera || before.x !== camera.x ||
        before.y !== camera.y) ? trackMotion(camera) : undefined,
    };
  };
  const clear = (snap = false, keepHeld = false) => {
    if (!keepHeld) steering.clear();
    sailing.clear(snap);
    for (const step of steps) step.preview?.settle(false);
    steps.length = 0;
    const hero = owner;
    owner = undefined;
    confirmed = undefined;
    if (!hero) return;
    if (!snap) return display(hero, hero.POSITION);
    previewPosition(world, hero);
    snapHero(hero);
    // Dash borrows MOVABLE, not the camera. Keep its continuous map coordinates.
    if (!getActiveSpell(world, hero, "castDash")) releaseCameraMotion(world);
    rollback = undefined;
  };
  const replay = (fresh?: Input, delta = 0) => {
    if (!owner) return;
    let position = owner.POSITION;
    let approach: Position | undefined;
    const allowed = canPreviewStep(owner) && !owner.MOVABLE.momentum;
    for (const step of steps) {
      if (!step.preview) continue;
      predictedHealth.delete(step.preview.target);
      if (!allowed) {
        step.preview.settle(false);
        step.preview = undefined;
      }
    }
    if (allowed) {
      for (const [index, step] of steps.entries()) {
        const facing = step.dirs[0];
        const window = step.arrival && stepWindow(world, sequence, steps.slice(0, index + 1));
        const cell = combine(world.metadata.gameEntity.LEVEL.size, position, orientationPoints[facing]);
        const target = step.arrival && getContactTarget(world, owner, cell);
        // Damage precedes movement. A monster can vacate or enter the
        // attack cell only on a strictly earlier turn.
        const leaving = target && window?.moved && nextMobCell(world, target) && isWalkable(world, cell, target);
        const entering = window?.moved && !target ? arrivingMob(world, cell) : undefined;
        if (step === fresh && !step.preview && !leaving)
          step.preview = previewMelee(world, owner, position, facing, delta, entering,
            !!(target && window?.inReach && onWorldClock(world, target)));
        if (step.preview) {
          if (!leaving && step.preview.replay(position, entering)) continue;
          step.preview.settle(false);
          step.preview = undefined;
        }
        // Beyond the monster forecast, arrival still bounds a fixed decay.
        // Movement runs before removal, so the preceding update must clear it.
        const earliest = step.tick ?? window?.earliest ?? step.arrival?.early;
        const decay = target?.SEQUENCABLE?.states.decay;
        const cleared = earliest !== undefined && target?.HARVESTABLE && target.DROPPABLE && target.STATS?.hp === 0 &&
          decay?.name === "creatureDecay" && decay.started !== undefined &&
          serverTime + (earliest - sequence - 1) * systemsFrame >
            decay.started + decayDelay(decay.args.fast) + decayTime + 0.001 &&
          isWalkable(world, cell, target) && getAttackables(world, cell).length === 1;
        const next = leaving || cleared ? { target: cell } : walkTarget(world, owner, position, step.dirs);
        if (!next) continue;
        if (!leaving && step.tick === undefined && isContested(world, owner, next.target,
            unit => !window || canContest(world, unit, window.turns))) {
          // A monster acts first. Start the spring without entering a cell it may occupy.
          const size = world.metadata.gameEntity.LEVEL.size;
          approach = {
            x: position.x + 0.2 * signedDistance(position.x, next.target.x, size),
            y: position.y + 0.2 * signedDistance(position.y, next.target.y, size),
          };
          break;
        }
        position = next.target;
      }
    }
    display(owner, position, approach);
    if (!steps.length && !steering.direction) owner = undefined;
  };
  return {
    get direction() { return steering.direction; },
    move: steering.move,
    assigned(seq: number, tick: number) {
      const step = steps.find(entry => entry.seq === seq);
      if (!step || step.tick !== undefined) return;
      step.arrival = { early: tick, late: tick };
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
        step.preview?.settle(false);
        replay();
        // A refusal can arrive without a world update to redraw the target.
        if (step.preview) notifyPresentations(world);
      }
    },
    action(kind: string, seq: number, ahead = 0) {
      const hero = actor();
      if (hero && canPreviewStep(hero) && usesMovementTurn(kind)) steering.reserve(seq, ahead);
      if (hero && kind === "interact" && hero.ACTIONABLE?.mount && canPreviewStep(hero))
        return sailing.board(hero, hero.ACTIONABLE.mount, seq);
      if (hero && kind === "interact" && hero.CONDITIONABLE?.build && !hero.PLAYER.popup)
        return previewPlot(world, hero);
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
        if (kind === "skill" && hero.ACTIONABLE?.toolEquipped) {
          if (opensBuildMenu(world, hero)) return;
          const tool = previewTool(world, hero);
          if (tool) return tool;
        }
        return previewBump(world, hero, steering.direction || hero.ORIENTABLE?.facing || "up");
      }
    },
    receive(frame: StateFrame, reset: boolean) {
      sequence = frame.sequence;
      serverTime = frame.serverTime;
      const hero = actor();
      sailing.receive(frame.motion?.axisSeq ?? -1, reset, serverTime);
      if (reset || (owner && owner !== hero)) return clear(true);
      if (!owner || !hero) return;
      const size = world.metadata.gameEntity.LEVEL.size;
      const distance = confirmed ? Math.abs(signedDistance(confirmed.x, hero.POSITION.x, size)) +
        Math.abs(signedDistance(confirmed.y, hero.POSITION.y, size)) : 0;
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
        const step = steps.shift()!;
        step.preview?.settle(true, step.tick);
      }
      if (hero.MOVABLE.momentum) {
        const next = walkTarget(world, hero, hero.POSITION, [hero.MOVABLE.momentum]);
        if (next && same(next.target, getRenderedPosition(hero))) return;
      }
      replay();
    },
    hasLaterBump(seq: number) {
      return steps.some(step => step.seq > seq && step.preview);
    },
    owns(id: number) {
      return sailing.owns(id) || (!!owner && world.getEntityId(owner) === id);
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
      const dirs = steering.sample(delta);
      const hero = dirs && actor();
      if (hero && dirs && hero.MOVABLE.momentum) {
        // The host spends this turn automatically. Show the landing on its
        // own stride rather than combining it with the next held step.
        if (!stalled && owner === hero && !hero.PLAYER.popup && !hero.PLAYER.mount) {
          const next = walkTarget(world, hero, hero.POSITION, [hero.MOVABLE.momentum]);
          if (next) display(hero, next.target);
        }
      } else if (hero && dirs && !stalled && steps.length < maxPendingAxes) {
        const seq = sendStep?.(dirs);
        if (seq !== undefined) {
          if (dirs.length && hero.PLAYER.mount && sailing.steer(hero, dirs[0], seq)) return;
          owner = hero;
          confirmed = { ...hero.POSITION };
          const origin = getRenderedPosition(hero);
          const preview = canPreviewStep(hero) && dirs.length
            ? previewTouch(world, hero, origin, dirs[0]) ??
              previewPickup(world, hero, origin, dirs[0]) ??
              previewHarvest(world, hero, origin, dirs[0])
            : undefined;
          const cutoff = (time: number) => sequence + 1 + Math.max(0, Math.floor((time - serverTime) / systemsFrame));
          const arrival = timing && {
            early: cutoff(timing.arrival - timing.margin), late: cutoff(timing.arrival + timing.margin),
          };
          const step = { seq, dirs, preview, arrival };
          steps.push(step);
          deadline = now() + Math.max(1000, maxPendingAxes * actorTick(world));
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
