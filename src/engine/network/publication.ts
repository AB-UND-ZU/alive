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
  function apply(header: SaveHeader, pages: SavePage[]) {
    // Allocate before linking. A single cut may contain forward references,
    // aliases, cycles and a replacement that reuses an earlier entity ID.
    for (const page of pages) for (const [key, row] of page.rows) {
      if (key > 0) {
        if (!records.has(key)) records.set(key, (Array.isArray(row) ? [] : {}) as Fields);
      } else if (!row) {
        const old = world.getEntityById(-key);
        if (old) world.removeEntity(old, false);
      } else if (!world.getEntityById(-key)) world.restoreEntity(-key);
    }
    const resolve = (value: unknown) => {
      if (!value || typeof value !== "object") return value;
      if ("$entity" in value) return world.getEntityById(Number(value.$entity));
      if (!("ref" in value)) return value;
      const record = records.get(Number(value.ref));
      if (!record) throw Error("Missing publication dependency");
      return record;
    };
    for (const page of pages) for (const [key, row] of page.rows) {
      if (!row) continue;
      const entity = key < 0;
      const target = entity ? world.getEntityById(-key)! as Fields : records.get(key)!;
      if (Array.isArray(target)) target.length = Number(row.length);
      for (const name in target) if (!(name in row)) {
        if (entity) ECS.removeComponentFromEntity(ecs, target, name, false);
        else delete target[name];
      }
      for (const name in row) {
        const field = resolve(row[name]);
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
