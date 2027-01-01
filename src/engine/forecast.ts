import type { SoundEvent } from "../game/sound/events";
import type { World } from "./ecs";
import type { TypedEntity } from "./entities";
import type { Position } from "./components/position";
import { getDistance } from "../game/math/std";
import { createRegion, regionLimit, Unresolved } from "./region";
import { sequenceDelay } from "../game/assets/sequences";
import { prepareSight } from "./systems/visibility";
import setupAi from "./systems/ai";
import setupTick, { turnDelay } from "./systems/tick";
import setupFreeze from "./systems/freeze";
import setupPush from "./systems/push";
import setupDamage from "./systems/damage";
import setupMovement from "./systems/movement";
import { advanceWorld } from "./localHost";

type Forecast = {
  sounds: Map<number, { sound: SoundEvent; phase: string; occurrence: number }[]>;
  positions: Map<TypedEntity, Position>;
  health: Map<TypedEntity, number>;
  strikes: Set<TypedEntity>;
  bytes: number;
  unresolved?: Unresolved;
};
const forecasts = new WeakMap<World, Forecast>();
export const invalidateForecast = (view: World) => forecasts.delete(view);

// Compute a whole contact phase before reserving any destinations. Reads of
// cells and equipment pull their dependencies into this same isolated fork.
export function forecastTurn(view: World): Forecast {
  const cached = forecasts.get(view);
  if (cached) return cached;
  const result: Forecast = { sounds: new Map(), positions: new Map(), health: new Map(), strikes: new Set(), bytes: 0 };
  forecasts.set(view, result);
  const game = view.metadata.gameEntity;
  const delay = turnDelay(game.REFERENCE);
  if (!Number.isFinite(delay)) return result;
  const clock = view.getEntityId(game);
  const actors = view.getEntities(["POSITION", "MOVABLE"]).filter(actor =>
    actor.PLAYER || actor.MOVABLE.reference === clock);
  // If an actor needs an unavailable row, retry once without its whole
  // occupancy group. A lookup crossing back into that group stops the retry.
  const excluded = new Set<number>();
  for (let attempt = 0; attempt < 2; attempt++) {
    const active = attempt ? actors.filter(actor => !excluded.has(view.getEntityId(actor))) : actors;
    if (!active.some(actor => actor.BEHAVIOUR)) break;
    let fork: ReturnType<typeof createRegion> | undefined;
    try {
      fork = createRegion(view, regionLimit - result.bytes, excluded);
      fork.run(world => {
        for (const actor of active) {
          const unit = world.assertByIdAndComponents(view.getEntityId(actor), ["POSITION", "MOVABLE"]);
          if (unit.PLAYER) {
            unit.MOVABLE.orientations = [];
            delete unit.MOVABLE.pendingOrientation;
            delete unit.MOVABLE.momentum;
          }
        }
        world.addSystem(setupTick);
        world.addSystem(setupFreeze);
        world.addSystem(setupAi);
        world.addSystem(setupPush);
        world.addSystem(setupDamage);
        world.addSystem(setupMovement);
        advanceWorld(world, world.metadata.elapsed + delay);
        for (const actor of active) {
          const next = world.getEntityById(view.getEntityId(actor));
          if (!next?.POSITION) continue;
          result.positions.set(actor, { ...next.POSITION });
          if (actor.MELEE && next.MELEE && next.MELEE.hits > actor.MELEE.hits) result.strikes.add(actor);
          if (next.STATS) result.health.set(actor, next.STATS.hp);
        }
      }, (sound, actor, phase = sound.preset) => {
        if (phase !== "slide" && phase !== "tumbleweed" && phase !== "contact" && phase !== "danger") return;
        const id = actor ? fork!.world.getEntityId(actor) : sound.source?.entity;
        if (id === undefined || view.getEntityById(id)?.FOG?.visibility !== "visible") return;
        const cues = result.sounds.get(id) ?? [];
        cues.push({ sound, phase, occurrence: cues.filter(cue => cue.phase === phase).length });
        result.sounds.set(id, cues);
      });
      result.bytes += fork.bytes;
      break;
    } catch (error) {
      if (!(error instanceof Unresolved)) throw error;
      result.unresolved = error;
      result.bytes += fork?.bytes ?? 0;
      result.positions.clear();
      result.health.clear();
      result.strikes.clear();
      result.sounds.clear();
      const failed = fork?.world.metadata.region?.deciding;
      if (attempt || !failed || error.reason === "budget") break;
      const source = actors.find(actor => view.getEntityId(actor) === failed);
      if (!source) break;
      const group = new Set([source]);
      for (const unit of group) {
        excluded.add(view.getEntityId(unit));
        for (const actor of actors) {
          if (getDistance(unit.POSITION, actor.POSITION, game.LEVEL.size, 1, false) <= 2 ||
              actor.FRAGMENT?.structure === view.getEntityId(unit) ||
              unit.FRAGMENT?.structure === view.getEntityId(actor)) group.add(actor);
        }
      }
    }
  }
  return result;
}

export function forecastPet(view: World, pet: TypedEntity, owner: TypedEntity, delay: number) {
  try {
    return createRegion(view).run(world => {
      const actor = world.assertByIdAndComponents(view.getEntityId(pet),
        ["POSITION", "MOVABLE", "SEQUENCABLE", "TAMEABLE", "INVENTORY", "STATS", "BEHAVIOUR"]);
      const hero = world.assertByIdAndComponents(view.getEntityId(owner), ["POSITION", "LIGHT"]);
      world.assertById(actor.MOVABLE.reference);
      const pickup = actor.SEQUENCABLE.states.collect;
      // Cargo is already assigned. Only the in-flight animation prevents
      // using it, and a tie resolves after AI in the sequence phase.
      if (pickup && actor.INVENTORY.items.includes(pickup.args.itemId)) {
        const start = pickup.started ?? world.metadata.elapsed - pickup.elapsed;
        if (start + sequenceDelay(world, actor, { ...pickup, elapsed: 0 }) <
            world.metadata.elapsed + delay - 0.0005)
          delete actor.SEQUENCABLE.states.collect;
      }
      prepareSight(world, hero);
      for (const spell of view.getEntities(["POSITION", "CASTABLE"]))
        world.getEntityById(view.getEntityId(spell));
      for (const player of world.getEntities(["PLAYER", "MOVABLE"])) {
        player.MOVABLE.orientations = [];
        delete player.MOVABLE.pendingOrientation;
      }
      world.addSystem(setupTick);
      world.addSystem(setupFreeze);
      world.addSystem(setupAi);
      world.addSystem(setupPush);
      world.addSystem(setupDamage);
      world.addSystem(setupMovement);
      advanceWorld(world, world.metadata.elapsed + delay);
      const dropped = world.getEntities(["POSITION", "LOOTABLE", "SEQUENCABLE"]).find(item =>
        world.getEntityId(item) < 0 && item.LOOTABLE.droppedBy === view.getEntityId(pet) &&
        item.SEQUENCABLE.states.collect?.args.drop);
      return { actor, dropped };
    });
  } catch (error) {
    if (!(error instanceof Unresolved)) throw error;
    return;
  }
}
