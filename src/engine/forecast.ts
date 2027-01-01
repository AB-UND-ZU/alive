import type { World } from "./ecs";
import type { TypedEntity } from "./entities";
import type { Position } from "./components/position";
import { createRegion, Unresolved } from "./region";
import setupAi from "./systems/ai";
import setupTick, { turnDelay } from "./systems/tick";
import setupDamage from "./systems/damage";
import setupMovement from "./systems/movement";
import { advanceWorld } from "./localHost";

type Forecast = {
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
  const result: Forecast = { positions: new Map(), health: new Map(), strikes: new Set(), bytes: 0 };
  forecasts.set(view, result);
  const game = view.metadata.gameEntity;
  const delay = turnDelay(game.REFERENCE);
  if (!Number.isFinite(delay)) return result;
  const clock = view.getEntityId(game);
  const actors = view.getEntities(["POSITION", "MOVABLE"]).filter(actor =>
    actor.PLAYER || actor.MOVABLE.reference === clock);
  if (!actors.some(actor => actor.BEHAVIOUR)) return result;
  try {
    const fork = createRegion(view);
    fork.run(world => {
      for (const actor of actors) {
        const unit = world.assertByIdAndComponents(view.getEntityId(actor), ["POSITION", "MOVABLE"]);
        if (unit.PLAYER) {
          unit.MOVABLE.orientations = [];
          delete unit.MOVABLE.pendingOrientation;
          delete unit.MOVABLE.momentum;
        }
      }
      for (const part of view.getEntities(["FRAGMENT", "POSITION"]))
        if (part.MOVABLE?.reference === clock) world.getEntityById(view.getEntityId(part));
      world.addSystem(setupTick);
      world.addSystem(setupAi);
      world.addSystem(setupDamage);
      world.addSystem(setupMovement);
      advanceWorld(world, world.metadata.elapsed + delay);
      for (const actor of actors) {
        const next = world.getEntityById(view.getEntityId(actor));
        if (!next?.POSITION) continue;
        result.positions.set(actor, { ...next.POSITION });
        if (actor.MELEE && next.MELEE && next.MELEE.hits > actor.MELEE.hits) result.strikes.add(actor);
        if (next.STATS) result.health.set(actor, next.STATS.hp);
      }
    });
    result.bytes = fork.bytes;
  } catch (error) {
    if (!(error instanceof Unresolved)) throw error;
    result.unresolved = error;
    result.positions.clear();
    result.health.clear();
    result.strikes.clear();
  }
  return result;
}
