import { relativeOrientations } from "../../game/math/path";
import { combine, getDistance } from "../../game/math/std";
import { unitDefinitions } from "../../game/balancing/units";
import { none } from "../../game/assets/sprites";
import { spriteRef } from "../../game/assets/spriteIds";
import { Orientation, orientationPoints } from "../components/orientable";
import type { Position } from "../components/position";
import type { World } from "../ecs";
import type { TypedEntity } from "../entities";
import { aim, setPredictedPosition } from "../motion";
import { getClosestPlayer } from "../players";
import { systemsFrame } from "../../renderers/interface/clock";
import { notifyPresentations, predictedHealth, presentationFacings, presentationSprites } from "../presentation";
import { ilexTurn } from "../systems/ai";
import { amountMessage, calculateDamage, getLimbs, getRoot, isFriendlyFire } from "../systems/damage";
import { homingSprite } from "../systems/homing";
import { getAffectables } from "../systems/magic";
import { isFlyable } from "../systems/movement";
import { createTurnPreview, refresh } from "./turnPreview";

type Shot = TypedEntity<"POSITION" | "CASTABLE" | "HOMING" | "MOVABLE" | "SPRITE">;

// Until the server creates the projectile, only its launch sprite exists.
export const previewDiscs = (
  world: World, caster: TypedEntity, origins: (Position & { facing?: Orientation })[],
  type: "goldDisc" | "ironDisc" | "ilexTulip" | "ironOrbit", targeted = false
) => {
  const { start, settle } = createTurnPreview(world);
  const state = start(caster, "launch", "discLaunch", { origins, type, targeted });
  return () => settle(false)(caster, "launch", state);
};

// The server marks the firing limbs during the warning. Wait for those
// marks instead of rerolling the attack or the tulip's growing direction.
const previewVolley = (
  world: World, actor: TypedEntity<"BEHAVIOUR" | "NPC" | "POSITION" | "STATS" | "SEQUENCABLE">
) => {
  if ((predictedHealth.get(actor) ?? actor.STATS.hp) <= 0 || actor.FOG?.visibility !== "visible" ||
      presentationSprites.get(actor)?.id === none.id) return;
  const next = actor.BEHAVIOUR.patterns.find(p =>
    !(p.name === "ilex" && p.memory.phase === 40) && p.name !== "dialog" &&
    !(p.name === "wait" && p.memory.ticks === 0));
  if (next?.name === "tulip" && next.memory.rage) {
    const waypoint = next.memory.positions?.find((p: Position) => p.x !== actor.POSITION.x || p.y !== actor.POSITION.y);
    const facing = waypoint && relativeOrientations(world, actor.POSITION, waypoint)[0];
    return previewDiscs(world, actor, [{ ...actor.POSITION, facing }], "ironOrbit");
  }
  if (next?.name !== "ilex") return;
  const phase = next.memory.phase;
  const facing = phase === 11 ? "left" : phase === 21 ? "right" : phase === 41 ? "up" : undefined;
  if (!facing) return;
  const size = world.metadata.gameEntity.LEVEL.size;
  const center = combine(size, actor.POSITION, { x: 0, y: 1 });
  const hero = getClosestPlayer(world, actor.POSITION, ["POSITION"]);
  if (!hero || getDistance(center, hero.POSITION, size) > 10) return;
  const origins = getLimbs(world, actor).flatMap(limb => {
    const position = limb.POSITION;
    if (!position || limb.FOG?.visibility !== "visible" || limb.ORIENTABLE?.facing !== facing) return [];
    if (phase === 21) return relativeOrientations(world, center, position).map(facing => ({ ...position, facing }));
    if (phase === 11) return [{ ...position, facing: ilexTurn(world, center, position).iteration.orientation }];
    return [position];
  });
  if (origins.length)
    return previewDiscs(world, actor, origins, phase === 11 ? "ironDisc" : phase === 21 ? "goldDisc" : "ilexTulip");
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
  const pending = new Map<TypedEntity, { at: number; hit?: boolean; sprout?: boolean; finish: (accepted: boolean) => void }>();
  return {
    owns: (entity: TypedEntity) => pending.has(entity),
    receive(time: number, reset: boolean) {
      for (const [shot, { at, finish }] of pending) {
        if (!reset && time + 0.001 < at) continue;
        pending.delete(shot);
        finish(!reset);
      }
    },
    render(through: number, generation: number, at: number) {
      const game = world.metadata.gameEntity;
      const size = game.LEVEL.size;
      let changed = false;
      if (generation === game.RENDERABLE.generation + 1)
        for (const actor of world.getEntities(["BEHAVIOUR", "NPC", "POSITION", "STATS", "SEQUENCABLE"])) {
          if ((actor.NPC.type !== "ilexElite" && actor.NPC.type !== "ilexTulip") || pending.has(actor)) continue;
          const finish = previewVolley(world, actor);
          if (finish) pending.set(actor, { at, finish });
        }
      for (const shot of world.getEntities(["HOMING", "CASTABLE", "POSITION", "MOVABLE", "SPRITE"])) {
        const { type, target, positions, decayedGeneration } = shot.HOMING;
        if (shot.FOG?.visibility !== "visible" ||
            (type !== "goldDisc" && type !== "ironDisc" && type !== "ilexTulip" && type !== "ironOrbit")) continue;
        // A new untargeted disc turns to its first waypoint on the update
        // after launch, even when its movement clock has yet to advance.
        if (target === undefined && !shot.ORIENTABLE?.facing && !presentationFacings.has(shot) && positions.length) {
          const heading = relativeOrientations(world, shot.POSITION, positions[0])[0];
          if (heading) {
            presentationFacings.set(shot, heading);
            refresh(shot);
            changed = true;
          }
        } else if (shot.ORIENTABLE?.facing) presentationFacings.delete(shot);
        const turn = pending.get(shot);
        if (turn?.sprout && through + 0.001 >= turn.at + systemsFrame) {
          presentationSprites.set(shot, spriteRef(unitDefinitions.ilexTulip.sprite));
          turn.sprout = false;
          refresh(shot);
          changed = true;
        }
        const hit = !shot.CASTABLE.retrigger && Object.keys(shot.CASTABLE.affected).length > 0;
        if ((hit || decayedGeneration !== undefined) && !pending.has(shot) && presentationSprites.delete(shot)) {
          refresh(shot);
          changed = true;
        }
        if (type === "goldDisc" && target !== undefined && decayedGeneration === undefined && !hit && !pending.get(shot)?.hit) {
          const sprite = homingSprite(type, true, through);
          if ((presentationSprites.get(shot) ?? shot.SPRITE).id !== sprite.id) {
            presentationSprites.set(shot, sprite);
            refresh(shot);
            changed = true;
          }
        }
        if (generation !== game.RENDERABLE.generation + 1 || pending.has(shot) ||
            shot.MOVABLE.lastInteraction === generation) continue;
        // The tulip can disappear in the last snapshot before its orbit expires.
        const caster = world.getEntityById(shot.CASTABLE.caster);
        const orphan = type === "ironOrbit" && !caster &&
          world.getEntities(["NPC", "STATS"]).some(unit => unit.NPC.type === "ilexElite" && unit.STATS.hp <= 0);
        if (decayedGeneration !== undefined || hit || orphan) {
          if ((decayedGeneration ?? game.RENDERABLE.generation) < generation) {
            presentationSprites.set(shot, spriteRef(none));
            refresh(shot);
            changed = true;
            const sprout = type === "ilexTulip" && !!caster && !!getRoot(world, caster)?.STATS?.hp &&
              positions[0]?.x === shot.POSITION.x && positions[0].y === shot.POSITION.y;
            pending.set(shot, { at, sprout, finish: () => { presentationSprites.delete(shot); refresh(shot); } });
          }
          continue;
        }
        if (!caster || presentationSprites.get(caster)?.id === none.id ||
            predictedHealth.get(getRoot(world, caster)) === 0) continue;
        if (shot.HOMING.ttl && generation - shot.HOMING.generation > shot.HOMING.ttl) continue;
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
