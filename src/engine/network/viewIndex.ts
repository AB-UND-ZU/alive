import type { World } from "../ecs";
import type { TypedEntity } from "../entities";
import type { Position } from "../components/position";
import { normalize } from "../../game/math/std";

// A position bucket plus the non-spatial dependencies replaces the global
// entity scan. Keep ECS insertion order even across wrapped window edges.
export function createViewIndex(world: World) {
  const buckets = new Map<number, Set<TypedEntity>>();
  const previous = new WeakMap<TypedEntity, number>();
  const order = new WeakMap<TypedEntity, number>();
  let next = 0;
  function remove(entity: TypedEntity) {
    const key = previous.get(entity);
    if (key !== undefined) {
      const bucket = buckets.get(key)!;
      bucket.delete(entity);
      if (!bucket.size) buckets.delete(key);
      previous.delete(entity);
    }
  }
  function update(entity: TypedEntity) {
    if (!order.has(entity)) order.set(entity, ++next);
    const { size } = world.metadata.gameEntity.LEVEL;
    const p = entity.POSITION;
    // Landmarks, long range spells and weather can matter outside the window.
    const key = !p || entity.IDENTIFIABLE || entity.VIEWABLE || entity.CASTABLE ||
        entity.SEQUENCABLE?.states.weather ? -1 :
      normalize(p.x, size) * size + normalize(p.y, size);
    if (previous.get(entity) === key) return;
    remove(entity);
    previous.set(entity, key);
    let bucket = buckets.get(key);
    if (!bucket) buckets.set(key, bucket = new Set());
    bucket.add(entity);
  }
  function candidates(centers: Position[], width: number, height: number) {
    const { size } = world.metadata.gameEntity.LEVEL;
    const result = new Set(buckets.get(-1));
    for (const center of centers) {
      for (let i = 0; i < Math.min(size, width * 2 + 1); i++) {
        const x = normalize(center.x - width + i, size);
        for (let j = 0; j < Math.min(size, height * 2 + 1); j++) {
          const bucket = buckets.get(x * size + normalize(center.y - height + j, size));
          if (bucket) for (const entity of bucket) result.add(entity);
        }
      }
    }
    return [...result].sort((a, b) => order.get(a)! - order.get(b)!);
  }
  return { update, remove, candidates, changed: new Set<number>() };
}

export const viewIndexes = new WeakMap<World, ReturnType<typeof createViewIndex>>();
