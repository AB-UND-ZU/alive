import { relativeOrientations } from "../../game/math/path";
import { combine } from "../../game/math/std";
import { none } from "../../game/assets/sprites";
import { spriteRef } from "../../game/assets/spriteIds";
import { orientationPoints } from "../components/orientable";
import type { Position } from "../components/position";
import type { World } from "../ecs";
import type { TypedEntity } from "../entities";
import { aim, setPredictedPosition } from "../motion";
import { notifyPresentations, predictedHealth, presentationSprites } from "../presentation";
import { amountMessage, calculateDamage, isFriendlyFire } from "../systems/damage";
import { homingSprite } from "../systems/homing";
import { getAffectables } from "../systems/magic";
import { isFlyable } from "../systems/movement";
import { createTurnPreview, refresh } from "./turnPreview";

type Shot = TypedEntity<"POSITION" | "CASTABLE" | "HOMING" | "MOVABLE" | "SPRITE">;

// Until the server creates the projectile, only its launch sprite exists.
export const previewDiscs = (
  world: World, caster: TypedEntity, origins: Position[], type: "goldDisc" | "ironDisc" | "ilexTulip", targeted = false
) => {
  const { start, settle } = createTurnPreview(world);
  const state = start(caster, "launch", "discLaunch", { origins, type, targeted });
  return () => settle(false)(caster, "launch", state);
};

const previewImpact = (world: World, shot: Shot, position: Position) => {
  if (!shot.CASTABLE.magic || shot.CASTABLE.retrigger) return;
  const caster = world.getEntityById(shot.CASTABLE.caster);
  const victim = getAffectables(world, position).find(unit => !isFriendlyFire(world, shot, unit));
  if (!caster || !victim?.STATS || !victim.SEQUENCABLE || victim.STATS.hp <= 0 ||
      victim.FOG?.visibility !== "visible" || victim.FRAGMENT || victim.CONDITIONABLE?.block ||
      predictedHealth.has(victim) || victim.SEQUENCABLE.states.marker) return;
  const { hp, damage } = calculateDamage(world, shot.CASTABLE, caster, victim);
  if (!damage || !hp) return;
  const before = victim.STATS.hp;
  const { start, settle, announce } = createTurnPreview(world);
  const marker = start(victim, "marker", "amountMarker", { amount: -damage, orientation: "up", type: "magic" });
  const message = announce(victim, amountMessage(-damage, "up", "magic"));
  predictedHealth.set(victim, hp);
  return (confirmed: boolean) => {
    const accepted = confirmed && (victim.STATS?.hp ?? Infinity) < before;
    predictedHealth.delete(victim);
    settle(accepted)(victim, "marker", marker, victim.SEQUENCABLE?.states.marker);
    message(accepted);
  };
};

export const createDiscTurns = (world: World) => {
  const pending = new Map<TypedEntity, { at: number; hit?: boolean; finish: (accepted: boolean) => void }>();
  return {
    owns: (entity: TypedEntity) => pending.has(entity),
    receive(time: number, reset: boolean) {
      for (const [shot, { at, finish }] of pending) {
        if (!reset && time + 0.001 < at) continue;
        pending.delete(shot);
        finish(!reset);
      }
    },
    render(at: number, generation: number) {
      const game = world.metadata.gameEntity;
      const size = game.LEVEL.size;
      let changed = false;
      for (const shot of world.getEntities(["HOMING", "CASTABLE", "POSITION", "MOVABLE", "SPRITE"])) {
        const { type, target, positions, decayedGeneration } = shot.HOMING;
        if (shot.FOG?.visibility !== "visible" ||
            (type !== "goldDisc" && type !== "ironDisc" && type !== "ilexTulip")) continue;
        const hit = !shot.CASTABLE.retrigger && Object.keys(shot.CASTABLE.affected).length > 0;
        if ((hit || decayedGeneration !== undefined) && !pending.has(shot) && presentationSprites.delete(shot)) {
          refresh(shot);
          changed = true;
        }
        if (type === "goldDisc" && target !== undefined && decayedGeneration === undefined && !hit && !pending.get(shot)?.hit) {
          const sprite = homingSprite(type, true, at);
          if ((presentationSprites.get(shot) ?? shot.SPRITE).id !== sprite.id) {
            presentationSprites.set(shot, sprite);
            refresh(shot);
            changed = true;
          }
        }
        if (generation !== game.RENDERABLE.generation + 1 || pending.has(shot) ||
            shot.MOVABLE.lastInteraction === generation) continue;
        if (decayedGeneration !== undefined || hit) {
          if ((decayedGeneration ?? game.RENDERABLE.generation) < generation) {
            presentationSprites.set(shot, spriteRef(none));
            refresh(shot);
            changed = true;
            pending.set(shot, { at, finish: () => { presentationSprites.delete(shot); refresh(shot); } });
          }
          continue;
        }
        const waypoint = target !== undefined ? world.getEntityById(target)?.POSITION :
          positions.find(p => p.x !== shot.POSITION.x || p.y !== shot.POSITION.y);
        if (!waypoint) continue;
        const facing = relativeOrientations(world, shot.POSITION, waypoint)[0];
        if (!facing) continue;
        const next = combine(size, shot.POSITION, orientationPoints[facing]);
        if (!isFlyable(world, next)) continue;
        setPredictedPosition(shot, next);
        aim(world, shot, next);
        const impact = previewImpact(world, shot, next);
        pending.set(shot, { at, hit: !!impact, finish: accepted => {
          impact?.(accepted);
          setPredictedPosition(shot);
          if (accepted && shot.POSITION) aim(world, shot, shot.POSITION);
        } });
      }
      if (changed) notifyPresentations(world);
    },
  };
};
