import type { World } from "../ecs";
import type { StateFrame } from "./replica";
import type { Orientation } from "../components/orientable";
import { orientationPoints } from "../components/orientable";
import { Position } from "../components/position";
import { getLocalPlayer } from "../players";
import { isActionable } from "../systems/freeze";
import { isWalkable } from "../systems/movement";
import { normalize, signedDistance } from "../../game/math/std";
import { worldTickMs } from "./axes";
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

/** One speculative visual step; confirmed components are never modified. */
export const createPrediction = (world: World, onCameraRetarget: () => void) => {
  let nextActionAt = 0;
  let anchorTick = -1;
  let rollback: {
    actor: NonNullable<ReturnType<typeof actor>>;
    position: Position;
    hero: ReturnType<typeof trackMotion>;
    camera: ReturnType<typeof trackMotion>;
  } | undefined;
  let intent: { held: Orientation[]; sequence: number; confirmed?: Position } | undefined;
  let pending:
    | {
        actor: NonNullable<ReturnType<typeof actor>>;
        from: Position;
        to: Position;
        sequence: number;
        releaseRemaining?: number;
      }
    | undefined;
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
    if (motion)
      retargetMotion(
        motion,
        motion.x + signedDistance(motion.x, position.x, size),
        motion.y + signedDistance(motion.y, position.y, size),
        world.metadata.renderTime
      );
    const camera = getCameraMotion(world);
    const x = camera?.x, y = camera?.y;
    const target = updateCameraMotion(world, true, world.metadata.renderTime);
    if (target !== camera || target?.x !== x || target?.y !== y) onCameraRetarget();
  };
  const snapHero = (hero: NonNullable<ReturnType<typeof actor>>) => {
    moveMotion(world, hero, hero.POSITION.x, hero.POSITION.y,
      world.metadata.gameEntity.LEVEL.size, false);
  };
  const cancel = (snap = false) => {
    if (!pending) return;
    const { actor, from } = pending;
    setPredictedPosition(actor);
    if (snap) {
      snapHero(actor);
      releaseCameraMotion(world);
    } else {
      const previousCamera = trackMotion(getCameraMotion(world));
      targetMotion(actor, actor.POSITION);
      // An in-place rollback must settle even if input is still held or is cleared.
      // A different confirmed cell is an authoritative move, not a rollback.
      if (actor.POSITION.x === from.x && actor.POSITION.y === from.y) {
        const camera = getCameraMotion(world);
        rollback = {
          actor, position: from, hero: trackMotion(getMotion(actor)),
          camera: camera && (previousCamera?.motion !== camera ||
            previousCamera.x !== camera.x || previousCamera.y !== camera.y)
            ? trackMotion(camera) : undefined,
        };
      }
    }
    pending = undefined;
  };
  const predict = (held: Orientation[], sequence: number) => {
    const hero = actor();
    if (pending || !hero || !held.length || !canPreviewStep(hero)) return;
    const reference = world.getEntityById(hero.MOVABLE.reference)?.REFERENCE;
    if (!reference) return;
    const offset = orientationPoints[held[0]],
      size = world.metadata.gameEntity.LEVEL.size;
    const to = {
      x: normalize(hero.POSITION.x + offset.x, size),
      y: normalize(hero.POSITION.y + offset.y, size),
    };
    if (!isWalkable(world, to, hero)) return;
    rollback = undefined;
    pending = {
      actor: hero,
      from: { ...hero.POSITION },
      to,
      sequence,
    };
    setPredictedPosition(hero, to);
    targetMotion(hero, to);
  };
  return {
    move(held: Orientation[], sequence: number) {
      // Reaim from the last confirmed cell, not from the uncommitted target.
      if (pending && intent?.held[0] !== held[0]) cancel();
      if (pending) pending.sequence = sequence;
      intent = { held, sequence };
      predict(held, sequence);
    },
    action(kind: string) {
      const hero = actor();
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
          (world.getEntityById(hero.MOVABLE.reference)?.REFERENCE?.tick || 350);
        previewBump(world, hero, hero.ORIENTABLE?.facing || "up");
      }
    },
    receive(frame: StateFrame, reset: boolean) {
      if (reset) {
        rollback = undefined;
        cancel(true);
        intent = undefined;
        anchorTick = frame.motion?.tick ?? -1;
        return;
      }
      const motion = frame.motion;
      const fresh = !!motion && motion.tick > anchorTick;
      if (fresh) anchorTick = motion.tick;
      if (intent?.confirmed) {
        const owner = actor();
        const { x, y } = intent.confirmed;
        // A confirmation belongs to the cell it reached, not to knockback
        // or other position changes that leave the native anchor untouched.
        if (fresh || !owner || owner.POSITION.x !== x || owner.POSITION.y !== y ||
            !canPreviewStep(owner)) intent.confirmed = undefined;
      }
      if (!pending) return;
      const { actor: owner, from, to, sequence } = pending;
      const position = owner.POSITION;
      const changed = position.x !== from.x || position.y !== from.y;
      const actionable = canPreviewStep(owner);
      if (!changed && !(fresh && (motion.axisSeq ?? -1) >= sequence) && actionable) return;
      if (position.x !== to.x || position.y !== to.y) {
        const size = world.metadata.gameEntity.LEVEL.size;
        const displacement = Math.abs(signedDistance(from.x, position.x, size)) +
          Math.abs(signedDistance(from.y, position.y, size));
        cancel(displacement > 2);
        return;
      }
      setPredictedPosition(owner);
      pending = undefined;
      // Only a matching predicted step certifies this particular stride.
      // A coalesced state may contain both a walk and a separate displacement.
      if (actionable && fresh && motion.result === "moved" &&
          motion.axisSeq === sequence && intent?.sequence === sequence) intent.confirmed = to;
    },
    owns(id: number) {
      return !!pending && world.getEntityId(pending.actor) === id;
    },
    release() {
      intent = undefined;
      // Let one in-flight world tick settle this already displayed step.
      if (pending) pending.releaseRemaining = worldTickMs;
    },
    render(delta: number, stalled: boolean) {
      // A packet confirms a step; it doesn't set the walking tempo. Reuse
      // the native stride interval from the start of the displayed step.
      if (!stalled && intent?.confirmed && !pending) {
        const hero = actor();
        const motion = hero && getMotion(hero);
        const interval = hero && world.getEntityById(hero.MOVABLE.reference)?.REFERENCE?.tick;
        if (motion && interval !== undefined && world.metadata.renderTime >= motion.startedAt + interval) {
          intent.confirmed = undefined;
          predict(intent.held, intent.sequence);
        }
      }
      if (pending?.releaseRemaining !== undefined) {
        pending.releaseRemaining -= delta;
        if (pending.releaseRemaining <= 0) cancel();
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
      cancel();
      intent = undefined;
      nextActionAt = 0;
    },
  };
};
