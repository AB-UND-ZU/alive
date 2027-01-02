import { observeWrites } from "../changes";
import type { World } from "../ecs";
import type { TypedEntity } from "../entities";

// One set of writes per world, shared by all viewers. Only subscribe to
// records that have actually been sent. The ECS owns their lifetime.
export function trackChanges(world: World) {
  const { ecs } = world.metadata;
  const columns = new WeakMap<object, number>();
  const tiles = {
    changed: new Map<unknown[], unknown[]>(),
    mark(value: object) {
      const column = value as unknown[];
      if (!tiles.changed.has(column)) tiles.changed.set(column, column.slice());
    },
  };
  const invalidate = new WeakRef(tiles.mark);
  const level = world.metadata.gameEntity.LEVEL;
  for (const grid of [level.cells, level.initialized]) grid.forEach((column, x) => {
    columns.set(column, x);
    observeWrites(column, invalidate);
  });
  let pending = new Set<number>();
  ecs.regionChange = id => pending.add(id);
  type Mark = (value: object) => void;
  const watched = new WeakMap<TypedEntity, Mark>();
  const edits = new Map<WeakRef<Mark>, Set<object>>();
  // Only a changed container can introduce a new child. Stop walking as
  // soon as the child already has this owner (including circular links).
  function trackChildren(value: object, ref: WeakRef<Mark>) {
    for (const key in value) {
      const child = (value as Record<string, unknown>)[key];
      if (child && typeof child === "object" && !Object.isFrozen(child) &&
          !ecs.entityIds.get(child) && observeWrites(child, ref)) trackChildren(child, ref);
    }
  }
  function watch(id: number, entity: TypedEntity) {
    if (entity.LEVEL || entity.PLAYER || entity.REFERENCE || watched.has(entity)) return;
    const mark: Mark = value => {
      pending.add(id);
      let values = edits.get(ref);
      if (!values) edits.set(ref, values = new Set());
      values.add(value);
    };
    const ref = new WeakRef(mark);
    watched.set(entity, mark);
    observeWrites(entity, ref);
    trackChildren(entity, ref);
  }
  return () => {
    const edited = pending;
    pending = new Set();
    for (const [ref, values] of edits)
      for (const value of values) trackChildren(value, ref);
    edits.clear();
    for (const e of world.getEntities(["PLAYER"])) edited.add(world.getEntityId(e));
    for (const e of world.getEntities(["REFERENCE"])) edited.add(world.getEntityId(e));
    for (const e of world.getEntities(["SEQUENCABLE_ACTIVE"])) edited.add(world.getEntityId(e));
    const roots: [number, TypedEntity | undefined][] = [];
    for (const id of edited) {
      const entity = world.getEntityById(id);
      if (!entity?.REFERENCE || entity === world.metadata.gameEntity ||
          entity === world.metadata.sequenceEntity || entity === world.metadata.renderEntity) roots.push([id, entity]);
    }
    const terrain = [];
    for (const [column, before] of tiles.changed) {
      const x = columns.get(column)!;
      for (let y = 0; y < column.length; y++)
        if (column[y] !== before[y]) terrain.push({ x, y });
    }
    tiles.changed.clear();
    return { edited, roots, watch, terrain };
  };
}

export type Changes = ReturnType<ReturnType<typeof trackChanges>>;
