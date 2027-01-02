import type { Message } from "../engine/components/sequencable";
import { resolveSprite, spriteRef } from "../game/assets/spriteIds";
import { Entity, TypedEntity } from "../engine/entities";
import { World } from "../engine/ecs";
import { normalize, signedDistance } from "../game/math/std";
import { createMatrix } from "../game/math/matrix";
import { isPathable } from "../engine/systems/movement";
import { moveMotion, updateCameraMotion } from "../engine/motion";
import { registerEntity } from "../engine/systems/map";
import { size } from "./room";
import { orientations } from "../engine/components/orientable";
import { emptyReceivedStats } from "../engine/components/player";

// Build-local component numbers. Keep the wire schema beside its codec.
const components: (keyof Entity)[] = [
  "ACTIONABLE",
  "AFFECTABLE",
  "ATTACKABLE",
  "BAITABLE",
  "BEHAVIOUR",
  "BELONGABLE",
  "BLOCKABLE",
  "BREWABLE",
  "BUILDABLE",
  "BUMPABLE",
  "BURNABLE",
  "BURNABLE_COMBUSTED",
  "CASTABLE",
  "CLICKABLE",
  "COLLECTABLE",
  "COLLIDABLE",
  "CONDITIONABLE",
  "COVERABLE",
  "DISPLACABLE",
  "DROPPABLE",
  "DROPPABLE_PENDING",
  "ENTERABLE",
  "EQUIPPABLE",
  "EXERTABLE",
  "FARMABLE",
  "FISHABLE",
  "FOCUSABLE",
  "FOG",
  "CRAFTABLE",
  "FORGABLE",
  "FRAGMENT",
  "FREEZABLE",
  "HARVESTABLE",
  "HOMING",
  "HOOKABLE",
  "IDENTIFIABLE",
  "IMMERSIBLE",
  "INVENTORY",
  "ITEM",
  "LAYER",
  "LIQUID",
  "LIGHT",
  "LOCKABLE",
  "LOOTABLE",
  "MELEE",
  "MOUNTABLE",
  "MOVABLE",
  "NPC",
  "ORIENTABLE",
  "PARTICLE",
  "PLAYER",
  "POI",
  "POPUP",
  "POSITION",
  "PROJECTILE",
  "PUSHABLE",
  "RECHARGABLE",
  "REFERENCE",
  "REFILLABLE",
  "REMAINABLE",
  "RENDERABLE",
  "RESTORABLE",
  "REVIVABLE",
  "SEQUENCABLE",
  "SEQUENCABLE_ACTIVE",
  "SHOOTABLE",
  "SHADOWABLE",
  "SOUL",
  "SPAWNABLE",
  "SPIKABLE",
  "SPRITE",
  "STATS",
  "STRUCTURABLE",
  "SWIMMABLE",
  "TEMPO",
  "TAMEABLE",
  "TOOLTIP",
  "TRACKABLE",
  "VANISHABLE",
  "VIEWABLE",
  "WARPABLE",
];
const codes = new Map(components.map((name, index) => [name, index]));
const fields: Partial<Record<keyof Entity, string[]>> = {
  POSITION: ["x", "y"],
  REFERENCE: ["tick", "delta", "suspended", "suspensionCounter"],
  RENDERABLE: ["generation"],
  SPRITE: ["id", "amount", "custom", "definition"],
  FOG: ["visibility", "type", "fixed"],
  STATS: [
    "hp",
    "mp",
    "xp",
    "maxHp",
    "maxMp",
    "level",
    "haste",
    "power",
    "wisdom",
    "armor",
    "bless",
    "resist",
    "vision",
    "damp",
    "thaw",
    "spike",
    "maxXp",
    "maxXpCap",
    "maxHpCap",
    "maxMpCap",
  ],
  MOVABLE: ["orientations", "reference", "lastInteraction", "pendingOrientation"],
  ORIENTABLE: ["facing"],
  INVENTORY: ["items"],
  SEQUENCABLE: ["states"],
  PARTICLE: ["offsetX", "offsetY", "offsetZ", "duration", "animatedOrigin"],
  POPUP: [
    "active",
    "verticalIndezes",
    "horizontalIndex",
    "selections",
    "deals",
    "ingredients",
    "recipes",
    "tabs",
    "viewpoint",
  ],
};
const enums = [...orientations, "visible", "fog", "hidden", "unit", "terrain", "object"];
const infinity = "\u0000inf";
const stringify = (value: unknown) =>
  JSON.stringify(value, (_, v) => {
    if (v === Infinity) return infinity;
    if (v?.layers && v.id) return { $sprite: spriteRef(v) };
    return v;
  });
const parse = (value: string) =>
  JSON.parse(value, (_, v) =>
    v === infinity ? Infinity : v?.$sprite ? resolveSprite(v.$sprite) : v
  );
type Rectangle = [number, number, number, number];
type CellChange = { add: Rectangle[]; remove: Rectangle[] };
type Row = [number, number, ...unknown[]];
type Pair = [number, number];
export type Update = {
  t: number;
  next: number;
  reset?: { view: number; player: number; level: number };
  cells?: CellChange;
  set?: Row[];
  patch?: [number, number, number, unknown][];
  remove?: Pair[];
  leave?: number[];
  events?: { at: number; message: Message }[];
  ok?: number[];
  reject?: number[];
};

// Encoded values are immutable. Successive confirmed frames share all untouched
// rows, including nested sequences and inventory arrays.
type Records = Map<number, Map<number, string>>;
export type Frame = {
  messages?: Map<Message, { at: number; message: Message }>;
  player: number;
  t: number;
  next: number;
  rows: Records;
  region: Rectangle;
};
export const regionAt = ({ x, y }: Entity["POSITION"]): Rectangle => [
  normalize(x - 20, size),
  normalize(y - 13, size),
  41,
  27,
];
const includes = ([x, y, w, h]: Rectangle, p: Entity["POSITION"]) =>
  normalize(p.x - x, size) < w && normalize(p.y - y, size) < h;

function strips(from: Rectangle, to: Rectangle): Rectangle[] {
  const [x, y, w, h] = from;
  const dx = signedDistance(x, to[0], size);
  const dy = signedDistance(y, to[1], size);
  if (Math.abs(dx) >= w || Math.abs(dy) >= h) return [from];
  const result: Rectangle[] = [];
  if (dx) result.push([normalize(dx > 0 ? x : x + w + dx, size), y, Math.abs(dx), h]);
  if (dy)
    result.push([
      normalize(x + Math.max(dx, 0), size),
      normalize(dy > 0 ? y : y + h + dy, size),
      w - Math.abs(dx),
      Math.abs(dy),
    ]);
  return result;
}

function pack(name: keyof Entity, value: unknown) {
  const schema = fields[name];
  if (!schema || !value || typeof value !== "object") return stringify([value]);
  const result: unknown[] = [];
  const tail: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(value)) {
    if (v === undefined) continue;
    const index = schema.indexOf(key);
    if (index < 0) tail[key] = v;
    else
      result[index] =
        (name === "FOG" || name === "ORIENTABLE") && typeof v === "string" && enums.includes(v)
          ? enums.indexOf(v)
          : v;
  }
  if (Object.keys(tail).length) result[schema.length] = tail;
  return name === "POPUP" || name === "SEQUENCABLE" || name === "STATS"
    ? stringify(result)
    : JSON.stringify(result);
}

function unpack(name: keyof Entity, value: string) {
  const values: unknown[] = parse(value);
  const schema = fields[name];
  if (!schema) return values[0];
  const output: Record<string, unknown> = {};
  values.forEach((v, i) => {
    if (v === null) return;
    if (i === schema.length) Object.assign(output, v);
    else
      output[schema[i]] =
        (name === "FOG" || name === "ORIENTABLE") && typeof v === "number" ? enums[v] : v;
  });
  return output;
}

function encode(entity: TypedEntity) {
  const values = new Map<number, string>();
  for (const name of Object.keys(entity) as (keyof Entity)[]) {
    const code = codes.get(name);
    if (code !== undefined && entity[name] !== undefined)
      values.set(code, pack(name, entity[name]));
  }
  return values;
}

function visibleEntity(world: World, entity: TypedEntity, player: number) {
  const id = world.getEntityId(entity);
  if (id === player && entity.SEQUENCABLE?.states.message) {
    const states = { ...entity.SEQUENCABLE.states };
    delete states.message;
    return { ...entity, SEQUENCABLE: { states } };
  }
  if (entity.PLAYER && id !== player) {
    // Nearby players can be hit and drawn, but their controls, bag and menus are private.
    const { weapon, tool, spell } = entity.EQUIPPABLE ?? {};
    return {
      ...entity,
      PLAYER: {
        username: entity.PLAYER.username,
        ghost: entity.PLAYER.ghost,
        receivedStats: emptyReceivedStats,
        defeatedUnits: {},
        kills: 0,
        deaths: 0,
        quickItems: {},
        chatHistory: [],
      },
      VIEWABLE: undefined,
      INVENTORY: { items: [] },
      EQUIPPABLE: { weapon, tool, spell },
      ACTIONABLE: undefined,
      COLLECTABLE: undefined,
      SEQUENCABLE: { states: {} },
      MOVABLE: entity.MOVABLE && {
        ...entity.MOVABLE,
        orientations: [],
        pendingOrientation: undefined,
      },
      LIGHT: entity.LIGHT && { ...entity.LIGHT, visibility: 0 },
    };
  }
  if (entity.POPUP?.owner && entity.POPUP.owner !== player)
    return { ...entity, POPUP: undefined, SEQUENCABLE: { states: {} } };
  if (entity.STRUCTURABLE && entity.VIEWABLE)
    return {
      ...entity,
      VIEWABLE: { ...entity.VIEWABLE, active: world.assertById(player).LAYER?.structure === id },
    };
  const states = entity.SEQUENCABLE?.states;
  if (states?.interact?.args.reader && states.interact.args.reader !== player) {
    const visible = { ...states };
    delete visible.interact;
    return { ...entity, SEQUENCABLE: { states: visible } };
  }
  if (states?.popup) {
    // A dialog can contain hundreds of glyphs. Transmit its selection and
    // phase, then let displayPopup compose the glyphs at the local size.
    return {
      ...entity,
      SEQUENCABLE: { states: { ...states, popup: { ...states.popup, particles: {} } } },
    };
  }
  return entity;
}

export function project(world: World, player: number): Frame {
  const hero = world.assertByIdAndComponents(player, ["POSITION"]);
  const region = regionAt(hero.POSITION);
  const rows: Records = new Map();
  const selected = new Set<number>([
    world.getEntityId(world.metadata.gameEntity),
    world.getEntityId(world.metadata.sequenceEntity),
    world.getEntityId(world.metadata.renderEntity),
  ]);
  for (const entity of world.getEntities(["POSITION"])) {
    if (entity.FISHABLE) continue;
    const owner = entity.IDENTIFIABLE?.owner;
    if (owner && !entity.PLAYER && owner !== player) continue;
    if (entity.POPUP?.owner && entity.POPUP.owner !== player && !entity.CRAFTABLE && !entity.NPC)
      continue;
    if (
      owner === player ||
      (includes(region, entity.POSITION) &&
        (!entity.VIEWABLE || entity.PLAYER || entity.STRUCTURABLE))
    )
      selected.add(world.getEntityId(entity));
  }
  // Follow references even when the dependency has no cell of its own.
  for (const id of selected) {
    const source = world.getEntityById(id);
    if (!source) continue;
    const entity: TypedEntity = visibleEntity(world, source, player);
    rows.set(id, encode(entity));
    const include = (id?: number) => {
      if (id) selected.add(id);
    };
    include(entity.MOVABLE?.reference);
    include(entity.POPUP?.viewpoint);
    include(entity.FRAGMENT?.structure);
    include(entity.PLAYER?.popup);
    include(entity.EXERTABLE?.castable);
    include(entity.BAITABLE?.caught);
    include(entity.HOOKABLE?.hooked);
    include(entity.HOOKABLE?.catching);
    for (const hit of Object.values(entity.CASTABLE?.affected ?? {})) include(hit.frame);
    entity.INVENTORY?.items.forEach(include);
    Object.values(entity.EQUIPPABLE ?? {}).forEach(include);
    for (const state of Object.values(entity.SEQUENCABLE?.states ?? {})) {
      include(state.reference);
      if ("castable" in state.args && typeof state.args.castable === "number")
        include(state.args.castable);
      if ("areas" in state.args && Array.isArray(state.args.areas))
        state.args.areas.forEach(include);
      if ("exertables" in state.args && Array.isArray(state.args.exertables))
        state.args.exertables.forEach(include);
      Object.values(state.particles).forEach(include);
      if ("itemId" in state.args && typeof state.args.itemId === "number")
        include(state.args.itemId);
    }
  }
  const state = hero.SEQUENCABLE?.states.message;
  const messages: Frame["messages"] = new Map();
  // Server message objects remain stable as their display phase changes.
  // Keep the identity in the previous projection only, never on the wire.
  state?.args.messages.forEach((message) => {
    const at = world.metadata.elapsed - state.elapsed + message.delay;
    messages.set(message, { at, message: { ...message, stack: undefined } });
  });
  return {
    t: world.metadata.elapsed,
    next: world.metadata.ecs.nextId,
    region,
    rows,
    player,
    messages,
  };
}

export function difference(frame: Frame, previous?: Frame): Update {
  const update: Update = { t: frame.t, next: frame.next };
  if (previous)
    for (const [key, event] of frame.messages ?? []) {
      if (!previous.messages?.has(key)) (update.events ??= []).push(event);
    }
  if (!previous) update.cells = { add: [frame.region], remove: [] };
  else if (frame.region[0] !== previous.region[0] || frame.region[1] !== previous.region[1])
    update.cells = {
      add: strips(frame.region, previous.region),
      remove: strips(previous.region, frame.region),
    };
  for (const [id, row] of frame.rows) {
    const old = previous?.rows.get(id);
    for (const [code, value] of row) {
      const prior = old?.get(code);
      if (value === prior) continue;
      const values: unknown[] = JSON.parse(value);
      if (prior && values.length > 3) {
        const before = JSON.parse(prior);
        const changed = values
          .map((v, i) => (JSON.stringify(before[i]) === JSON.stringify(v) ? -1 : i))
          .filter((i) => i >= 0);
        if (before.length === values.length && changed.length === 1) {
          const i = changed[0];
          (update.patch ??= []).push([id, code, i, values[i]]);
          continue;
        }
      }
      (update.set ??= []).push([id, code, ...values]);
    }
    if (old)
      for (const code of old.keys()) if (!row.has(code)) (update.remove ??= []).push([id, code]);
  }
  if (previous)
    for (const id of previous.rows.keys()) if (!frame.rows.has(id)) (update.leave ??= []).push(id);
  return update;
}

export function applyUpdate(update: Update, base?: Frame): Frame {
  if (
    (!base && !update.reset) ||
    (base && update.t < base.t) ||
    !Number.isSafeInteger(update.t) ||
    !Number.isSafeInteger(update.next)
  )
    throw Error("Missing base");
  const writes = new Map<string, Set<number>>();
  const claim = (id: number, code: number, field = -1) => {
    const key = id + "/" + code;
    const written = writes.get(key) ?? new Set<number>();
    if (written.has(field) || written.has(-1) || (field === -1 && written.size))
      throw Error("Conflicting operations");
    written.add(field);
    writes.set(key, written);
  };
  const rows: Records = new Map(base?.rows);
  const edited = new Set<number>();
  const left = new Set(update.leave);
  const edit = (id: number, code: number) => {
    if (
      left.has(id) ||
      !components[code] ||
      !Number.isSafeInteger(id) ||
      id < 1 ||
      id >= update.next
    )
      throw Error("Invalid row");
    if (!edited.has(id)) {
      rows.set(id, new Map(rows.get(id)));
      edited.add(id);
    }
    return rows.get(id)!;
  };
  for (const id of left) if (!rows.delete(id)) throw Error("Invalid exit");
  for (const [id, code] of update.remove ?? []) {
    claim(id, code);
    if (!edit(id, code).delete(code)) throw Error("Missing component");
  }
  for (const [id, code, ...values] of update.set ?? []) {
    claim(id, code);
    edit(id, code).set(code, JSON.stringify(values));
  }
  for (const [id, code, index, value] of update.patch ?? []) {
    claim(id, code, index);
    const row = edit(id, code);
    const values = JSON.parse(row.get(code) ?? "null");
    if (!values || !Number.isInteger(index) || index < 0 || index >= values.length)
      throw Error("Invalid patch");
    values[index] = value;
    row.set(code, JSON.stringify(values));
  }
  const player = update.reset?.player ?? base!.player;
  if (!rows.get(player)?.has(components.indexOf("PLAYER"))) throw Error("Missing player");
  const position = rows.get(player)?.get(components.indexOf("POSITION"));
  if (!position) throw Error("Missing actor");
  const cell = unpack("POSITION", position) as Entity["POSITION"];
  if (![cell.x, cell.y].every((n) => Number.isInteger(n) && n >= 0 && n < size))
    throw Error("Invalid position");
  const region = regionAt(cell);
  const expected = base
    ? { add: strips(region, base.region), remove: strips(base.region, region) }
    : { add: [region], remove: [] };
  if (JSON.stringify(update.cells ?? { add: [], remove: [] }) !== JSON.stringify(expected))
    throw Error("Invalid coverage");
  return { t: update.t, next: update.next, rows, region, player };
}

export function checkpoint(world: World, previous: Frame): Frame {
  const region = previous.region;
  const rows: Records = new Map();
  for (const e of world.metadata.ecs.entities) {
    const id = world.getEntityId(e);
    const old = previous.rows.get(id);
    const row = encode(e);
    const same =
      old &&
      old.size === row.size &&
      Array.from(row).every(([key, value]) => old.get(key) === value);
    rows.set(id, same ? old : row);
  }
  return {
    t: world.metadata.elapsed,
    next: world.metadata.ecs.nextId,
    rows,
    region,
    player: world.metadata.controlled!,
  };
}

// Preserve the world and entity objects held by React. Replace changed component
// values, then rebuild the derived spatial index before any system can run.
export function restore(world: World, frame: Frame) {
  world.metadata.elapsed = world.metadata.renderTime = world.metadata.playtime = frame.t;
  const level = world.metadata.gameEntity.LEVEL;
  level.map = {};
  level.walkable = [];
  const [x, y, w, h] = frame.region;
  for (const column of level.initialized) column.fill(false);
  for (let dx = 0; dx < w; dx++)
    for (let dy = 0; dy < h; dy++) level.initialized[(x + dx) % size][(y + dy) % size] = true;
  const localParticles = new Set<number>();
  const message = world.getEntityById(frame.player)?.SEQUENCABLE?.states.message;
  if (message) {
    localParticles.add(message.reference);
    for (const id of Object.values(message.particles)) localParticles.add(id);
  }
  for (const entity of world.getEntities(["POPUP", "SEQUENCABLE"])) {
    const current = entity.SEQUENCABLE.states.popup;
    const incoming = frame.rows
      .get(world.getEntityId(entity))
      ?.get(components.indexOf("SEQUENCABLE"));
    if (!current || !incoming) continue;
    const next = (unpack("SEQUENCABLE", incoming) as Entity["SEQUENCABLE"]).states.popup;
    if (next && !Object.keys(next.particles).length) {
      for (const id of Object.values(current.particles)) localParticles.add(id);
    }
  }
  for (const entity of world.metadata.ecs.entities.slice()) {
    if (localParticles.has(world.getEntityId(entity))) continue;
    if (!frame.rows.has(world.getEntityId(entity))) world.removeEntity(entity, false);
  }
  for (const [id, row] of frame.rows) {
    let entity = world.getEntityById(id);
    if (!entity) {
      entity = world.restoreEntity(id);
      world.addComponentToEntity(entity, "LEVEL_TUTORIAL", {});
    }
    const current = encode(entity);
    for (const code of current.keys())
      if (!row.has(code))
        world.removeComponentFromEntity(
          entity as TypedEntity<keyof Entity>,
          components[code],
          false
        );
    for (const [code, value] of row) {
      if (current.get(code) === value) continue;
      const name = components[code];
      const data = unpack(name, value) as Entity[typeof name];
      if (name === "SEQUENCABLE") {
        const popup = (data as Entity["SEQUENCABLE"]).states.popup;
        if (popup && !Object.keys(popup.particles).length) {
          const prior = entity.SEQUENCABLE?.states.popup;
          if (prior) popup.particles = prior.particles;
          else {
            popup.args.windowHeight = 0;
            delete popup.args.generation;
          }
        }
      }
      if (name === "POSITION" && entity.POSITION) {
        const { x, y } = data as Entity["POSITION"];
        moveMotion(world, entity as TypedEntity<"POSITION">, x, y, size, true);
      }
      if (entity[name]) Object.assign(entity, { [name]: data });
      else world.addComponentToEntity(entity, name, data);
    }
    if (id === frame.player && message && entity.SEQUENCABLE)
      entity.SEQUENCABLE.states.message = message;
    if (entity.POSITION) registerEntity(world, entity);
  }
  // React may retain a predicted particle until the next paint. Never reuse
  // that object for an unrelated server creation, even across a rollback.
  world.metadata.ecs.nextId = Math.max(1_000_000_000, world.metadata.ecs.nextId, frame.next);
  world.cleanup();
  // The pathfinder uses a duplicated matrix for wrapped paths. Only the
  // covered rectangle can be traversed, including its known empty cells.
  level.walkable = createMatrix<0 | 1>(size * 2, size * 2, 0);
  for (let i = x; i < x + w; i++)
    for (let j = y; j < y + h; j++) {
      const a = i % size,
        b = j % size;
      if (isPathable(world, { x: a, y: b })) {
        level.walkable[a][b] =
          level.walkable[a + size][b] =
          level.walkable[a][b + size] =
          level.walkable[a + size][b + size] =
            1;
      }
    }
  const interaction = world.assertById(frame.player).PLAYER?.interaction;
  if (interaction) world.metadata.interact = interaction;
  const turns: Record<string, number> = {};
  for (const actor of world.getEntities(["MOVABLE"])) {
    turns[world.getEntityId(actor)] = world.assertByIdAndComponents(actor.MOVABLE.reference, [
      "RENDERABLE",
    ]).RENDERABLE.generation;
  }
  for (const reset of world.metadata.restoreClocks) reset(turns);
  updateCameraMotion(world);
}
