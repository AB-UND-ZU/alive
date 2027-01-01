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
  // Keep the most recent membership changes. A dormant viewer falling
  // outside this history rebuilds once from the current buckets.
  const changes: number[] = [];
  let revision = 0;
  const windows = new WeakMap<TypedEntity, {
    bounds: string; cells: Set<number>; revision: number; rows: TypedEntity[];
  }>();
  const touch = (key: number) => { changes[revision++ % 2048] = key; };
  let next = 0;
  function remove(entity: TypedEntity) {
    const key = previous.get(entity);
    if (key !== undefined) {
      const bucket = buckets.get(key)!;
      bucket.delete(entity);
      touch(key);
      if (!bucket.size) buckets.delete(key);
      previous.delete(entity);
    }
  }
  function update(entity: TypedEntity) {
    if (!order.has(entity)) order.set(entity, ++next);
    const { size } = world.metadata.gameEntity.LEVEL;
    const p = entity.POSITION;
    // Landmarks, long range spells and weather can matter outside the window.
    // Offset particles and carried items are reached through references.
    if (!p && (entity.PARTICLE || (entity.ITEM?.carrier && !entity.IDENTIFIABLE))) {
      remove(entity);
      return;
    }
    const key = !p || entity.IDENTIFIABLE || entity.VIEWABLE || entity.CASTABLE ||
        entity.SEQUENCABLE?.states.weather ? -1 :
      normalize(p.x, size) * size + normalize(p.y, size);
    if (previous.get(entity) === key) return;
    remove(entity);
    previous.set(entity, key);
    let bucket = buckets.get(key);
    if (!bucket) buckets.set(key, bucket = new Set());
    bucket.add(entity);
    touch(key);
  }
  function candidates(viewer: TypedEntity, centers: Position[], width: number, height: number) {
    const { size } = world.metadata.gameEntity.LEVEL;
    const bounds = [size, width, height, ...centers.flatMap(p => [p.x, p.y])].join(",");
    const last = windows.get(viewer);
    const cached = last && revision - last.revision <= changes.length ? last : undefined;
    const same = cached?.bounds === bounds;
    const cells = same ? cached.cells : new Set([-1]);
    if (!same) for (const center of centers) {
      for (let i = 0; i < Math.min(size, width * 2 + 1); i++) {
        const x = normalize(center.x - width + i, size);
        for (let j = 0; j < Math.min(size, height * 2 + 1); j++)
          cells.add(x * size + normalize(center.y - height + j, size));
      }
    }
    const refresh = new Set<number>();
    if (!same) for (const key of cells)
      if (!cached?.cells.has(key)) refresh.add(key);
    if (cached) for (let i = cached.revision; i < revision; i++) {
      const key = changes[i % changes.length];
      if (cells.has(key)) refresh.add(key);
    }
    if (same && !refresh.size) {
      cached.revision = revision;
      return cached.rows;
    }
    // A shifted window keeps its interior rows. Moving into another bucket
    // invalidates both ends, including crossings of the world seam.
    const rows = cached?.rows.filter(entity => {
      const key = previous.get(entity);
      return key !== undefined && cells.has(key) && !refresh.has(key);
    }) ?? [];
    for (const key of refresh) {
      const bucket = buckets.get(key);
      if (bucket) for (const entity of bucket) rows.push(entity);
    }
    rows.sort((a, b) => order.get(a)! - order.get(b)!);
    windows.set(viewer, { bounds, cells, revision, rows });
    return rows;
  }
  return { update, remove, candidates, changed: new Set<number>() };
}

export const viewIndexes = new WeakMap<World, ReturnType<typeof createViewIndex>>();
