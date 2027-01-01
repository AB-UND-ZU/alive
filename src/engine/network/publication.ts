import { createViewIndex, viewIndexes } from "./viewIndex";
import { getSignContent } from "../../bindings/creation";
import { createWorld } from "..";
import type { World } from "../ecs";
import type { Fields, SaveHeader, SavePage } from "../saveGraph";
import ECS from "../vendor/ecs";
import type { createHost } from "./host";
import type { EffectEvent, Waypoint } from "./networkState";
import { createViews, ViewInput, ViewSound } from "./views";

type Batch = ReturnType<ReturnType<typeof createHost>["capturePublication"]>["data"];

// Only the publication worker owns these entities. There are no gameplay
// systems, input queues or credentials in this world.
function createProjection() {
  const world = createWorld();
  world.metadata.warpPlayer = () => {};
  const ecs = world.metadata.ecs;
  const records = new Map<number, Fields>();
  const index = createViewIndex(world);
  viewIndexes.set(world, index);
  // Most records have one parent. Shared inventories, clocks and sequence
  // arguments invalidate every owning row when their contents change.
  const parents = new Map<number, number | Set<number>>();
  const numbers = new WeakMap<object, number>();
  const unlink = (value: unknown, owner: number) => {
    if (!value || typeof value !== "object") return;
    const id = numbers.get(value);
    if (!id) return;
    const links = parents.get(id);
    if (links === owner) parents.delete(id);
    else if (links instanceof Set) links.delete(owner);
  };
  const link = (id: number, owner: number) => {
    const links = parents.get(id);
    if (links === undefined) parents.set(id, owner);
    else if (typeof links === "number") {
      if (links !== owner) parents.set(id, new Set([links, owner]));
    } else links.add(owner);
  };
  function apply(header: SaveHeader, pages: SavePage[]) {
    // Allocate before linking. A single cut may contain forward references,
    // aliases, cycles and a replacement that reuses an earlier entity ID.
    for (const page of pages) for (const [key, row] of page.rows) {
      if (key > 0) {
        if (!row) {
          const old = records.get(key);
          if (old) for (const value of Object.values(old)) unlink(value, key);
          records.delete(key);
          parents.delete(key);
        } else if (!records.has(key)) {
          const value = (Array.isArray(row) ? [] : {}) as Fields;
          records.set(key, value);
          numbers.set(value, key);
        }
      } else if (!row) {
        const old = world.getEntityById(-key);
        if (old) {
          index.remove(old);
          index.changed.add(-key);
          for (const value of Object.values(old)) unlink(value, key);
          world.removeEntity(old, false);
        }
      } else if (!world.getEntityById(-key)) world.restoreEntity(-key);
    }
    const changed = new Set<number>();
    const resolve = (value: unknown, owner: number) => {
      if (!value || typeof value !== "object") return value;
      if ("$entity" in value) return world.getEntityById(Number(value.$entity));
      if (!("ref" in value)) return value;
      const record = records.get(Number(value.ref));
      if (!record) throw Error("Missing publication dependency");
      link(Number(value.ref), owner);
      return record;
    };
    for (const page of pages) for (const [key, row] of page.rows) {
      if (!row) continue;
      const entity = key < 0;
      const target = entity ? world.getEntityById(-key)! as Fields : records.get(key)!;
      changed.add(key);
      for (const name in target) unlink(target[name], key);
      if (Array.isArray(target)) target.length = Number(row.length);
      for (const name in target) if (!(name in row)) {
        if (entity) ECS.removeComponentFromEntity(ecs, target, name, false);
        else delete target[name];
      }
      for (const name in row) {
        const field = resolve(row[name], key);
        const value = name === "dialogs" && (field === "help_sign" || field === "updates_sign")
          ? getSignContent(field) : field;
        if (entity && !(name in target)) ECS.addComponentToEntity(ecs, target, name, value!);
        else target[name] = value;
      }
    }
    world.cleanup();
    ecs.nextId = header.nextId;
    world.metadata.playtime = header.playtime;
    world.metadata.gameEntity = world.assertByIdAndComponents(header.game, ["LEVEL", "REFERENCE", "RENDERABLE"]);
    world.metadata.sequenceEntity = world.assertById(header.sequence) as typeof world.metadata.sequenceEntity;
    world.metadata.renderEntity = world.assertById(header.render) as typeof world.metadata.renderEntity;
    for (const key of changed) {
      if (key < 0) {
        index.changed.add(-key);
        const entity = world.getEntityById(-key);
        if (entity) index.update(entity);
      } else {
        const links = parents.get(key);
        if (typeof links === "number") changed.add(links);
        else if (links) for (const parent of links) changed.add(parent);
      }
    }
  }
  return { world, apply };
}

function retain<T>(history: WeakMap<World, T[]>, world: World, events: T[] | undefined, limit: number) {
  if (events?.length) history.set(world, [...(history.get(world) ?? []), ...events].slice(-limit));
}

export function createPublication() {
  const realms = new Map<string, ReturnType<typeof createProjection>>();
  const inputs = new Map<string, ViewInput>();
  const paths = new WeakMap<World, Waypoint[]>();
  const effects = new WeakMap<World, EffectEvent[]>();
  const sounds = new WeakMap<World, ViewSound[]>();
  let sequence = -1, elapsed = 0;
  const actor = (id: string) => {
    const slot = inputs.get(id);
    if (!slot) return;
    const { world } = slot;
    const player = world.getEntityByIdAndComponents(slot.id, ["PLAYER", "POSITION"]);
    if (player) return { world, player };
  };
  return {
    local: false,
    get tick() { return sequence; },
    get serverTime() { return elapsed; },
    motion: (id: string) => inputs.get(id)?.input.motion,
    ...createViews({ actor, inputs, time: () => ({ sequence, elapsed }), paths, effects, sounds }),
    apply(batch: Batch, pages: SavePage[]) {
      if (batch.sequence < sequence) throw Error("Stale publication");
      const grouped = batch.realms.map(() => [] as SavePage[]);
      for (const page of pages) grouped[page.realm].push(page);
      batch.realms.forEach(({ name, header, ...events }, i) => {
        let realm = realms.get(name);
        if (!realm) realms.set(name, realm = createProjection());
        realm.apply(header, grouped[i]);
        const { world } = realm;
        world.metadata.elapsed = batch.elapsed;
        retain(paths, world, events.paths, 256);
        retain(effects, world, events.effects, 256);
        retain(sounds, world, events.sounds, 512);
      });
      inputs.clear();
      for (const { id, actor, realm, motion } of batch.seats)
        inputs.set(id, { world: realms.get(realm)!.world, id: actor, input: { motion } });
      sequence = batch.sequence;
      elapsed = batch.elapsed;
    },
  };
}
