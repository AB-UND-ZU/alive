import createWorld, { type World } from "./ecs";
import type { TypedEntity } from "./entities";
import type { Position } from "./components/position";
import { isPathable } from "./systems/movement";
import { setCellEntity } from "./systems/map";
import { normalize } from "../game/math/std";
import { captureSounds, SoundSink } from "../game/sound/events";

export type Region = {
  deciding?: number;
  allocate: () => void;
  load: (id: number) => void;
  cell: (position: Position) => void;
  missing: (id?: number) => never;
};

export class Unresolved extends Error {
  constructor(readonly reason: "budget" | "cell" | "entity", readonly id?: number) {
    super(reason);
  }
}

export const regionLimit = 2 * 1024 * 1024;

// A fork reads only installed, viewer-specific component pages. Detach a row
// on its first use, including nested AI memory, before handing it to any system.
export function createRegion(view: World, limit = regionLimit, excluded?: Set<number>) {
  const world = createWorld("speculative");
  const source = view.metadata;
  const level = source.gameEntity.LEVEL;
  const loaded = new Set<number>();
  const cells = new Set<number>();
  let bytes = 0;
  function charge(cost: number) {
    if ((bytes += cost) > limit) throw new Unresolved("budget");
  }
  const copies = new WeakMap<object, object>();
  function detach<T>(value: T): T {
    if (!value || typeof value !== "object") {
      charge(typeof value === "string" ? 16 + value.length * 2 : 16);
      return value;
    }
    // Sequence arguments can alias component data or refer back to an
    // actor. Preserve that identity within this fork only.
    const previous = copies.get(value);
    if (previous) return previous as T;
    const id = source.ecs.entityIds.get(value);
    if (id !== undefined) return world.assertById(id) as T;
    charge(64);
    const result = (Array.isArray(value) ? [] : {}) as T & object;
    copies.set(value, result);
    for (const key in value) {
      charge(32);
      result[key] = detach(value[key]);
    }
    return result;
  }
  function load(id: number) {
    if (id <= 0 || loaded.has(id)) return;
    if (excluded?.has(id)) throw new Unresolved("entity", id);
    const row = view.getEntityById(id);
    if (!row) return;
    charge(128);
    loaded.add(id);
    const actor = world.restoreEntity(id);
    copies.set(row, actor);
    for (const key of Object.keys(row) as (keyof TypedEntity)[]) {
      const value = key === "LEVEL" ? {
        ...level, map: {}, aiGeneration: source.gameEntity.RENDERABLE.generation,
        initialized: level.initialized,
        walkable: Object.assign([], { region: {
          size: 2 * level.size,
          weight(x: number, y: number) {
            const point = { x: x % level.size, y: y % level.size };
            cell(point);
            return isPathable(world, point) ? 1 : 0;
          },
        } }),
      } : detach(row[key]);
      world.addComponentToEntity(actor, key, value as never);
    }
  }
  function cell(point: Position) {
    const x = normalize(point.x, level.size), y = normalize(point.y, level.size);
    const index = x * level.size + y;
    if (cells.has(index)) return;
    if (!level.initialized[x]?.[y]) throw new Unresolved("cell", index);
    charge(128);
    cells.add(index);
    const map = world.metadata.gameEntity.LEVEL.map;
    const result = (map[x] ??= {})[y] ??= {};
    for (const key in level.map[x]?.[y]) {
      const id = Number(key);
      if (id <= 0) continue;
      const actor = world.getEntityByIdAndComponents(id, ["POSITION"]);
      if (actor && actor.POSITION.x === x && actor.POSITION.y === y)
        setCellEntity(result, id, actor);
    }
  }
  const missing = (id?: number): never => { throw new Unresolved("entity", id); };
  Object.assign(world.metadata, {
    region: { load, cell, missing, allocate: () => charge(1024) }, headless: true, initial: false, scheduled: true,
    localPlayerId: source.localPlayerId, elapsed: source.elapsed, renderTime: source.elapsed,
    epoch: source.epoch, commit: source.commit, dimensions: source.dimensions,
  });
  for (const key of ["gameEntity", "sequenceEntity", "renderEntity"] as const)
    Object.assign(world.metadata, { [key]: world.assertById(view.getEntityId(source[key])) });
  return {
    world, detach,
    get bytes() { return bytes; },
    run<T>(apply: (draft: World) => T, receive: SoundSink = () => {}) {
      return captureSounds(receive, () => apply(world));
    },
  };
}
