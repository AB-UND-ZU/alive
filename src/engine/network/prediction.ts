import type { World } from "../ecs";
import type { StateFrame } from "./replica";
import type { Orientation } from "../components/orientable";
import { orientationPoints } from "../components/orientable";
import { Position } from "../components/position";
import { getLocalPlayer } from "../players";
import { isActionable } from "../systems/freeze";
import { isWalkable } from "../systems/movement";
import { normalize, signedDistance } from "../../game/math/std";
import {
  getMotion,
  previewBump,
  moveMotion,
  retargetMotion,
  setPredictedPosition,
  updateCameraMotion,
  releaseCameraMotion,
} from "../motion";

/** One speculative visual step; confirmed components are never modified. */
export const createPrediction = (world: World) => {
  let nextActionAt = 0;
  let anchorTick = -1;
  let intent: { held: Orientation[]; sequence: number } | undefined;
  let pending:
    | {
        actor: NonNullable<ReturnType<typeof actor>>;
        from: Position;
        to: Position;
        sequence: number;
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
    updateCameraMotion(world, true, world.metadata.renderTime);
  };
  const cancel = (snap = false) => {
    if (!pending) return;
    const { actor } = pending;
    setPredictedPosition(actor);
    if (snap) {
      moveMotion(world, actor, actor.POSITION.x, actor.POSITION.y,
        world.metadata.gameEntity.LEVEL.size, false);
      releaseCameraMotion(world);
    } else targetMotion(actor, actor.POSITION);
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
        cancel(true);
        intent = undefined;
        anchorTick = frame.motion?.tick ?? -1;
        return;
      }
      const motion = frame.motion;
      const fresh = !!motion && motion.tick > anchorTick;
      if (fresh) anchorTick = motion.tick;
      if (pending) {
        const { actor: owner, from, to, sequence } = pending;
        const position = owner.POSITION;
        const hit = position.x === to.x && position.y === to.y;
        const changed = position.x !== from.x || position.y !== from.y;
        const size = world.metadata.gameEntity.LEVEL.size;
        const distance = Math.abs(signedDistance(to.x, position.x, size)) +
          Math.abs(signedDistance(to.y, position.y, size));
        if (changed || (fresh && (motion.axisSeq ?? -1) >= sequence) ||
          (frame.motion === undefined && (frame.movementSequence ?? -1) >= sequence) ||
          !canPreviewStep(owner)) {
          if (hit) {
            setPredictedPosition(owner);
            pending = undefined;
          } else cancel(distance > 1);
        }
        if (distance > 1 && changed) return;
      }
      if (fresh && motion.result === "moved" && intent && motion.axisSeq === intent.sequence)
        predict(intent.held, intent.sequence);
    },
    owns(id: number) {
      return !!pending && world.getEntityId(pending.actor) === id;
    },
    clear() {
      cancel();
      intent = undefined;
      nextActionAt = 0;
    },
  };
};
