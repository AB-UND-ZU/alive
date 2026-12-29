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
import { homingSprite, isHomingOrbit } from "../systems/homing";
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

const previewImpact = (world: World, shot: Shot, victim: TypedEntity) => {
  if (!shot.CASTABLE.magic || shot.CASTABLE.retrigger) return;
  const caster = world.getEntityById(shot.CASTABLE.caster);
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

const discTypes = new Set(["ironDisc", "goldDisc", "ironOrbit", "ilexTulip", "rubyDisc", "fireDisc", "fireOrbit"]);

// A snapshot can arrive just before or just after the host consumes a
// waypoint. Advance a private cursor only when the disc reaches that cell.
const discHeading = (world: World, { type, target, positions }: Shot["HOMING"]) => {
  let index = 0;
  return (position: Position): Orientation | undefined => {
    if (target !== undefined) {
      const goal = world.getEntityById(target)?.POSITION;
      return goal && relativeOrientations(world, position, goal)[0];
    }
    const point = positions[index];
    if (!point) return;
    if (point.x === position.x && point.y === position.y) {
      index++;
      if (index === positions.length && isHomingOrbit(type)) index = 0;
    }
    return positions[index] && relativeOrientations(world, position, positions[index])[0];
  };
};

type Leg = { at: number; from: Position; position: Position; heading?: Orientation };

const matchesPath = (world: World, shot: TypedEntity, path: Leg[]) => {
  if (!shot.HOMING || shot.HOMING.decayedGeneration !== undefined || !shot.CASTABLE ||
      shot.FOG?.visibility !== "visible" || !shot.POSITION ||
      (!shot.CASTABLE.retrigger && Object.keys(shot.CASTABLE.affected).length)) return false;
  const heading = discHeading(world, shot.HOMING);
  let position = shot.POSITION;
  for (const leg of path) {
    if (position.x !== leg.from.x || position.y !== leg.from.y ||
        !world.metadata.gameEntity.LEVEL.initialized[leg.position.x]?.[leg.position.y]) return false;
    if (shot.HOMING.target !== undefined) return true;
    const facing = heading(position);
    if (!facing) return false;
    position = combine(world.metadata.gameEntity.LEVEL.size, position, orientationPoints[facing]);
    if (position.x !== leg.position.x || position.y !== leg.position.y ||
        !isFlyable(world, position)) return false;
  }
  return true;
};

export const createDiscTurns = (world: World) => {
  const pending = new Map<TypedEntity, {
    at: number; hit?: boolean; sprout?: boolean; path?: Leg[];
    finish: (accepted: boolean) => void;
  }>();
  return {
    owns: (entity: TypedEntity) => pending.has(entity),
    receive(time: number, reset: boolean) {
      for (const [shot, { at, finish, path }] of pending) {
        if (!reset && time + 0.001 < at) {
          if (!path) continue;
          // A partial confirmation must not pull the spring back one leg.
          while (path.length && path[0].at <= time + 0.001) path.shift();
          if (matchesPath(world, shot, path)) continue;
        }
        pending.delete(shot);
        finish(!reset);
      }
    },
    render(through: number, times: number[]) {
      const game = world.metadata.gameEntity;
      const at = times[0];
      const generation = game.RENDERABLE.generation + 1;
      const size = game.LEVEL.size;
      let changed = false;
      const orient = (shot: Shot, heading?: Orientation) => {
        if (!heading || (presentationFacings.get(shot) ?? shot.ORIENTABLE?.facing) === heading) return;
        presentationFacings.set(shot, heading);
        refresh(shot);
        changed = true;
      };
      if (times.length)
        for (const actor of world.getEntities(["BEHAVIOUR", "NPC", "POSITION", "STATS", "SEQUENCABLE"])) {
          if ((actor.NPC.type !== "ilexElite" && actor.NPC.type !== "ilexTulip") || pending.has(actor)) continue;
          const finish = previewVolley(world, actor);
          if (finish) pending.set(actor, { at, finish });
        }
      for (const shot of world.getEntities(["HOMING", "CASTABLE", "POSITION", "MOVABLE", "SPRITE"])) {
        const { type, target, positions, decayedGeneration } = shot.HOMING;
        if (shot.FOG?.visibility !== "visible" || !discTypes.has(type)) continue;
        const turn = pending.get(shot);
        const last = turn?.path?.at(-1);
        // A new untargeted disc turns to its first waypoint on the update
        // after launch, even when its movement clock has yet to advance.
        if (last && through + 0.001 >= last.at + systemsFrame) orient(shot, last.heading);
        else if (!turn && target === undefined && !shot.ORIENTABLE?.facing &&
            !presentationFacings.has(shot) && positions.length)
          orient(shot, discHeading(world, shot.HOMING)(shot.POSITION));
        else if (!turn && shot.ORIENTABLE?.facing) presentationFacings.delete(shot);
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
        if (!times.length || shot.MOVABLE.lastInteraction === generation) continue;
        if (turn && (!turn.path || turn.hit || target !== undefined || turn.path.length >= times.length)) continue;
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
        const heading = discHeading(world, shot.HOMING);
        const path = turn?.path ?? [];
        let position = shot.POSITION;
        let facing = heading(position);
        for (const leg of path) {
          position = leg.position;
          facing = heading(position);
        }
        for (let i = path.length; facing && i < times.length; i++) {
          const time = times[i];
          if (shot.HOMING.ttl && generation + i - shot.HOMING.generation > shot.HOMING.ttl) break;
          const next = combine(size, position, orientationPoints[facing]);
          if (!game.LEVEL.initialized[next.x]?.[next.y] || !isFlyable(world, next)) break;
          setPredictedPosition(shot, next);
          aim(world, shot, next, shot.MOVABLE.spring, world.metadata.renderTime - (through - time));
          const victim = !shot.CASTABLE.retrigger &&
            getAffectables(world, next).find(unit => !isFriendlyFire(world, shot, unit));
          const impact = victim && previewImpact(world, shot, victim);
          if (target === undefined) orient(shot, facing);
          facing = !victim && target === undefined ? heading(next) : undefined;
          path.push({ at: time, from: position, position: next, heading: facing });
          position = next;
          if (through + 0.001 >= time + systemsFrame) orient(shot, facing);
          pending.set(shot, { at: time, path, hit: !!victim, finish: accepted => {
            if (impact) impact(accepted);
            presentationFacings.delete(shot);
            setPredictedPosition(shot);
            if (accepted && shot.POSITION) aim(world, shot, shot.POSITION);
          } });
        }
      }
      if (changed) notifyPresentations(world);
    },
  };
};
