import type { World } from "./ecs";
import type { TypedEntity } from "./entities";
import { traverse, Fields, PageRequest, PageReply, SaveHeader, SaveRow } from "./saveGraph";
import { beforeCopy, observeWrites } from "./changes";
import { signKeys } from "../game/assets/signContent";
import { startSimulation } from "./simulation";

const derived = new Set(["SEQUENCABLE_ACTIVE", "BURNABLE_COMBUSTED", "DROPPABLE_PENDING"]);

// Every realm sealed at the same instant sees the same first write.
// Share one copy even when the realm graphs reference the same object.
export function freezeBatch(realms = 1) {
  if (!realms) throw Error("Cannot freeze an empty batch");
  const copies = new WeakMap<object, Fields>();
  const stop = beforeCopy(value => {
    if (!copies.has(value)) copies.set(value,
      (Array.isArray(value) ? value.slice() : { ...value }) as Fields);
  });
  return { copies, release() { if (--realms === 0) stop(); } };
}

// Keep root order independent of splices in ECS queries. During a cut the
// index is pinned and only structural changes go to the successor.
export function createJournal(world: World, publication = false) {
  const ecs = world.metadata.ecs;
  const roots = new Map<number, TypedEntity>();
  for (const entity of ecs.entities) {
    if (!ecs.deferredRemovals.entities.has(entity))
      roots.set(world.getEntityId(entity), entity);
  }
  let changed = new Map<number, TypedEntity | null>();
  let replaced = new Set<number>();
  let dirty = new Set<object>();
  let ids = new WeakMap<object, number>();
  // Component records may outlive their last entity link and be reused.
  // Only retire a mirror record once its source is unreachable.
  let retired: number[] = [];
  let registry: FinalizationRegistry<number> | undefined;
  let next = 1;
  const roles = new WeakMap<object, string>();
  let busy = false;
  let deleted = new WeakMap<object, number>();
  const mark = (value: object) => {
    if (ids.has(value)) dirty.add(value);
  };
  const observer = new WeakRef(mark);
  ecs[publication ? "publication" : "membership"] = (id, value) => {
    if (!value && busy && roots.has(id)) deleted.set(roots.get(id)!, id);
    if (value && changed.get(id) === null) {
      changed.delete(id);
      replaced.add(id);
    }
    changed.set(id, value);
    if (!busy) {
      if (value) roots.set(id, value);
      else roots.delete(id);
    }
  };

  const seal = (clean: boolean, batch?: ReturnType<typeof freezeBatch>) => {
    if (busy) throw new Error("Save capture still active");
    if (clean) {
      ids = new WeakMap();
      next = 1;
      if (publication) {
        retired = [];
        const generation = retired;
        registry = new FinalizationRegistry(id => generation.push(id));
      }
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
    const removals = retired.length ? retired.splice(-1024) : [];
    const rows = clean ? roots : changed;
    const edits = clean ? undefined : dirty;
    const replacements = replaced;
    replaced = new Set();
    changed = new Map();
    dirty = new Set();
    busy = true;
    const { copies, release } = batch ?? freezeBatch();
    const first = next;
    const sources: object[] = [];
    const encode = (value: unknown, role?: string) => {
      if (!value || typeof value !== "object") return value;
      if (hosted) {
        const sign = signKeys.get(value);
        if (sign) return sign;
      }
      const entity = deleted.get(value) ?? ecs.entityIds.get(value);
      if (entity) return { $entity: entity };
      let ref = ids.get(value);
      if (!ref || ref < 0) {
        ref = next++;
        ids.set(value, ref);
        registry?.register(value, ref);
        observeWrites(value, observer);
        sources.push(value);
      }
      if (role) roles.set(value, role);
      return { ref };
    };
    let weight = 0;
    function record(id: number, source: object): SaveRow {
      const frozen = copies.get(source);
      if (frozen) dirty.add(source);
      const data = frozen ?? source as Fields;
      const row = (Array.isArray(data) ? [] : {}) as Fields;
      const role = roles.get(source);
      for (const key in data) {
        if (!publication && id < 0 && derived.has(key)) continue;
        if (!publication && hosted && role === "PLAYER" && key === "admin") continue;
        if (hosted && role === "LEVEL") {
          if (publication ? key === "objects" || key === "biomes" || key === "cellPositions"
            : key === "serverPlayers") continue;
          if (key === "map" || key === "walkable") {
            row[key] = key === "map" ? {} : [];
            continue;
          }
        }
        const value = data[key];
        // Limit clone work for dense arrays and text as well as row count.
        // The last record is indivisible, including an oversized dialog.
        if (publication) weight += 32 + 2 * key.length + (typeof value === "string" ? 2 * value.length : 0);
        row[key] = encode(value, id < 0 ? key : undefined);
      }
      return [id, row];
    }
    function* readRoots(): Generator<SaveRow> {
      for (const key of removals) yield [key, null];
      for (const [id, entity] of rows) {
        if (entity) {
          if (!clean && replacements.has(id)) yield [-id, null];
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
    }
    const rootRows = readRoots();
    const read = ({ realm, offset, limit }: PageRequest): PageReply => {
      const started = performance.now();
      const rows: SaveRow[] = [];
      let rootsDone = !!offset;
      weight = 0;
      while (rows.length < 256 && weight < 128 * 1024) {
        if (offset) {
          if (offset > limit) break;
          const value = sources[offset - first];
          if (!value) throw new Error("Missing source record");
          rows.push(record(offset++, value));
        } else {
          const item = rootRows.next();
          if (item.done) {
            rootsDone = true;
            break;
          }
          rows.push(item.value);
        }
        if (!(rows.length % 32) && performance.now() - started >= 0.55) break;
      }
      return { realm, rows, first, rootsDone };
    };
    const finish = () => {
      release();
      busy = false;
      deleted = new WeakMap();
      for (const [id, value] of changed) {
        if (replaced.has(id)) roots.delete(id);
        if (value) roots.set(id, value);
        else roots.delete(id);
      }
    };
    return { header, read, finish };
  };
  return { seal, mark, get initialized() { return !!registry; } };
}

export type SaveCut = ReturnType<ReturnType<typeof createJournal>["seal"]>;

// Synchronous adapter for tests and environments without Worker support.
export function savePages(cuts: SaveCut[]) {
  const traversal = traverse(cuts.map(cut => cut.header));
  for (let request = traversal.pull(); request; request = traversal.pull())
    traversal.receive(cuts[request.realm].read(request));
  return traversal.pages;
}
