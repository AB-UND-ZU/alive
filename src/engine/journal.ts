import type { World } from "./ecs";
import type { TypedEntity } from "./entities";
import type { Fields, SaveHeader, SaveRow } from "./saveGraph";
import { beforeCopy, observeWrites } from "./changes";
import { signKeys } from "../game/assets/signContent";
import { startSimulation } from "./simulation";

const derived = new Set(["SEQUENCABLE_ACTIVE", "BURNABLE_COMBUSTED", "DROPPABLE_PENDING"]);

// Keep root order independent of splices in ECS queries. During a cut the
// index is pinned and only structural changes go to the successor.
export function createJournal(world: World) {
  const ecs = world.metadata.ecs;
  const roots = new Map<number, TypedEntity>();
  for (const entity of ecs.entities) {
    if (!ecs.deferredRemovals.entities.has(entity))
      roots.set(world.getEntityId(entity), entity);
  }
  let changed = new Map<number, TypedEntity | null>();
  let dirty = new Set<object>();
  let ids = new WeakMap<object, number>();
  let next = 1;
  const roles = new WeakMap<object, string>();
  let busy = false;
  let deleted = new WeakMap<object, number>();
  const mark = (value: object) => {
    if (ids.has(value)) dirty.add(value);
  };
  const observer = new WeakRef(mark);
  ecs.membership = (id, value) => {
    if (!value && busy && roots.has(id)) deleted.set(roots.get(id)!, id);
    changed.set(id, value);
    if (!busy) {
      if (value) roots.set(id, value);
      else roots.delete(id);
    }
  };

  const seal = (clean: boolean) => {
    if (busy) throw new Error("Save capture still active");
    if (clean) {
      ids = new WeakMap();
      next = 1;
    }
    const hosted = !!world.metadata.warpPlayer;
    const header: SaveHeader = {
      ...(!hosted ? { progress: startSimulation(world.metadata) } : {}),
      nextId: ecs.nextId,
      playtime: world.metadata.playtime,
      game: world.getEntityId(world.metadata.gameEntity),
      sequence: world.getEntityId(world.metadata.sequenceEntity),
      render: world.getEntityId(world.metadata.renderEntity),
    };
    const rows = clean ? roots : changed;
    const edits = clean ? undefined : dirty;
    changed = new Map();
    dirty = new Set();
    busy = true;
    const copies = new WeakMap<object, Fields>();
    const release = beforeCopy(value => {
      if (!copies.has(value)) copies.set(value,
        (Array.isArray(value) ? value.slice() : { ...value }) as Fields);
    });
    const pending: object[] = [];
    const encode = (value: unknown, role?: string) => {
      if (!value || typeof value !== "object") return value;
      if (hosted) {
        const sign = signKeys.get(value);
        if (sign) return sign;
      }
      const entity = deleted.get(value) ?? ecs.entityIds.get(value);
      if (entity) return { $entity: entity };
      let ref = ids.get(value);
      if (!ref) {
        ref = next++;
        ids.set(value, ref);
        observeWrites(value, observer);
        pending.push(value);
      }
      if (role) roles.set(value, role);
      return { ref };
    };
    function record(id: number, source: object): SaveRow {
      const frozen = copies.get(source);
      if (frozen) dirty.add(source);
      const data = frozen ?? source as Fields;
      const row = (Array.isArray(data) ? [] : {}) as Fields;
      const role = roles.get(source);
      for (const key in data) {
        if (id < 0 && derived.has(key)) continue;
        if (hosted && role === "PLAYER" && key === "admin") continue;
        if (hosted && role === "LEVEL") {
          if (key === "serverPlayers") continue;
          if (key === "map" || key === "walkable") {
            row[key] = key === "map" ? {} : [];
            continue;
          }
        }
        row[key] = encode(data[key], id < 0 ? key : undefined);
      }
      return [id, row];
    }
    function* read(): Generator<SaveRow> {
      for (const [id, entity] of rows) {
        if (entity) {
          ids.set(entity, -id);
          observeWrites(entity, observer);
          yield record(-id, entity);
        } else yield [-id, null];
      }
      if (edits) for (const value of edits) {
        const id = ids.get(value);
        if (id && (id > 0 || (!rows.has(-id) && roots.get(-id) === value)))
          yield record(id, value);
      }
      for (let index = 0; index < pending.length; index++) {
        const value = pending[index];
        yield record(ids.get(value)!, value);
      }
    }
    const finish = () => {
      release();
      busy = false;
      deleted = new WeakMap();
      for (const [id, value] of changed) {
        if (value) roots.set(id, value);
        else roots.delete(id);
      }
    };
    return { header, read, finish };
  };
  return { seal, mark };
}

export type SaveCut = ReturnType<ReturnType<typeof createJournal>["seal"]>;

// The persistence worker requests the next page only after it has received
// the previous one. Yield between pages even during a large replacement.
export function* savePages(cuts: SaveCut[]) {
  for (const [realm, cut] of cuts.entries()) {
    let rows: SaveRow[] = [];
    let started = performance.now();
    for (const row of cut.read()) {
      rows.push(row);
      if (rows.length >= 384 || (!(rows.length % 32) && performance.now() - started > 0.65)) {
        yield { realm, rows };
        rows = [];
        started = performance.now();
      }
    }
    if (rows.length) yield { realm, rows };
  }
}
