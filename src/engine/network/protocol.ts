import { cellNames } from "../../bindings/creation";
import type { Sprite } from "../components/sprite";
import type { Entity, TypedEntity } from "../entities";
import type { LevelName } from "../components/level";
import { orientations } from "../components/orientable";
import type { Source, StateFrame } from "./views";
import type { mapData } from "../mapPresentation";
import { signKeys } from "../../game/assets/signContent";
import { resolveSprite, spriteRef } from "../../game/assets/spriteIds";

const levels: LevelName[] = ["LEVEL_MENU", "LEVEL_TUTORIAL", "LEVEL_ISLAND", "LEVEL_GLACIER"];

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
  "LEVEL",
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
const enums = [...orientations, "visible", "fog", "hidden", "unit", "terrain", "object", "air", "float"];
export const serialize = (update: Update) => {
  // JSON visits the same sprite references in order on both ends. Keep
  // indices local to this packet so missed publications need no history.
  const sprites = new Map<string, number>();
  return JSON.stringify(update, (_, v) => {
    if (typeof v === "number" && !Number.isFinite(v))
      return { $number: String(v) };
    if (v && typeof v === "object") {
      const sign = signKeys.get(v);
      if (sign) return sign;
      if ("layers" in v && "id" in v) {
        const index = sprites.get(v.id);
        if (index !== undefined) return { $sprite: index };
        sprites.set(v.id, sprites.size);
        return { $sprite: spriteRef(v) };
      }
    }
    return v;
  });
};

export const deserialize = (value: string): Update => {
  const sprites: Sprite[] = [];
  return JSON.parse(value, (_, v) => {
    if (v?.$number) return Number(v.$number);
    if (v?.$sprite === undefined) return v;
    if (typeof v.$sprite === "number") {
      const sprite = sprites[v.$sprite];
      if (!sprite) throw Error("Invalid sprite");
      return sprite;
    }
    const sprite = resolveSprite(v.$sprite);
    sprites.push(sprite);
    return sprite;
  });
};

type Rectangle = [number, number, number, number];
type Row = [number, number, ...unknown[]];
type Pair = [number, number];

export type Update = {
  t: number;
  tick: number;
  next: number;
  clock?: number;
  reset?: {
    view: number; player: number; level: number; epoch: number; size: number;
    game: number; sequence: number; render: number;
  };
  cells?: { add: Rectangle[]; remove: Rectangle[]; tiles: number[] };
  sight?: [number[], number[]];
  set?: Row[];
  patch?: [number, number, number, unknown][];
  remove?: Pair[];
  leave?: number[];
  sounds?: StateFrame["sounds"];
  map?: ReturnType<typeof mapData>;
  ok?: number[];
  reject?: number[];
};

type Records = Map<number, Record<string, unknown>>;
export type Frame = {
  reset: NonNullable<Update["reset"]>;
  t: number;
  tick: number;
  next: number;
  rows: Records;
  cells: Map<number, number>;
  visible: Set<number>;
  source?: Source;
  edited?: { keys: number[]; leave: number[]; before?: Records };
};

// Merge equal runs on adjacent columns into a rectangle. This handles
// wrapping, cameras offset from the actor and not-yet-generated cells.
function rectangles(indices: number[], size: number) {
  const result: Rectangle[] = [];
  for (let i = 0; i < indices.length;) {
    const start = indices[i++];
    const x = Math.floor(start / size), y = start % size;
    let height = 1;
    while (y + height < size && indices[i] === start + height) {
      height++;
      i++;
    }
    const last = result.at(-1);
    if (last && last[0] + last[2] === x && last[1] === y && last[3] === height) last[2]++;
    else result.push([x, y, 1, height]);
  }
  return result;
}

function pack(name: keyof Entity, value: unknown) {
  const schema = fields[name];
  if (!schema || !value || typeof value !== "object") return [value];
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
  return result;
}

function unpack(name: keyof Entity, values: unknown[]) {
  const schema = fields[name];
  if (!schema) {
    if (values.length !== 1) throw Error("Invalid component");
    return values[0];
  }
  if (values.length > schema.length + 1) throw Error("Invalid fields");
  const output: Record<string, unknown> = {};
  values.forEach((v, i) => {
    if (v === null) return;
    if (i === schema.length) {
      if (!v || typeof v !== "object" || Array.isArray(v) ||
          Object.keys(v).some(key => schema.includes(key) || key === "__proto__")) throw Error("Invalid extension");
      Object.assign(output, v);
    } else
      output[schema[i]] =
        (name === "FOG" || name === "ORIENTABLE") && typeof v === "number" ? enums[v] : v;
  });
  return output;
}

// Snapshots share unchanged subtrees, even when a component root changed.
export function equal(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object" ||
      Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  for (const key of keys)
    if (!Object.hasOwn(b, key) || !equal((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key])) return false;
  return true;
}

export function project(state: StateFrame, view: number): Frame {
  const { game, sequence, render, entities, nextId } = state.snapshot;
  const { t, player, size, epoch, delta, source } = state;
  // Each socket owns one publication cursor. Move it forward in place,
  // retaining just the overwritten rows until the delta has been encoded.
  const rows = delta?.prior.rows ?? new Map(entities);
  let edited: Frame["edited"];
  if (delta) {
    const before: Records = new Map();
    const keys: number[] = [];
    for (const [id, data] of entities) {
      const old = rows.get(id);
      if (old === data) continue;
      if (old) before.set(id, old);
      keys.push(id);
      rows.set(id, data);
    }
    const leave = delta.leave.filter(id => rows.delete(id));
    edited = { keys, leave, before };
  }
  return {
    reset: { view, player, level: levels.indexOf(state.realm), epoch, size, game, sequence, render },
    t, tick: state.sequence, next: nextId,
    rows, source, edited,
    cells: state.tiles ?? new Map(state.cells.map((id, i) => [id, state.terrain[i]])),
    visible: delta && source?.sight === delta.prior.source?.sight && state.tiles === delta.prior.cells ? delta.prior.visible : new Set(state.visibleCells),
  };
}

export function difference(frame: Frame, previous?: Frame): Update {
  const { t, tick, next, reset, rows, cells, visible } = frame;
  const update: Update = { t, tick, next };
  if (!previous) update.reset = reset;
  const add = cells === previous?.cells ? [] : [...cells.keys()].filter(i => previous?.cells.get(i) !== cells.get(i));
  const remove = previous && cells !== previous.cells ? [...previous.cells.keys()].filter(i => !cells.has(i)) : [];
  if (add.length || remove.length) update.cells = {
    add: rectangles(add, reset.size), remove: rectangles(remove, reset.size),
    tiles: add.map(id => cells.get(id)!),
  };
  const seen = visible === previous?.visible ? [] : [...visible].filter(i => !previous?.visible.has(i));
  const lost = previous && visible !== previous.visible ? [...previous.visible].filter(i => !visible.has(i)) : [];
  if (seen.length || lost.length) update.sight = [lost, seen];
  const level = levels[reset.level];
  for (const id of frame.edited?.keys ?? rows.keys()) {
    const row = rows.get(id)!;
    const old = (frame.edited?.before ?? previous?.rows)?.get(id);
    if (row === old) continue;
    for (const key in row) {
      const name = key as keyof Entity;
      if (name === level || equal(row[key], old?.[key])) continue;
      const code = codes.get(name);
      if (code === undefined) throw Error("Unknown component " + key);
      const values = pack(name, row[key]);
      if (old?.[key] && values.length > 2) {
        const before = pack(name, old[key]);
        if (before.length === values.length) {
          let changed = -1;
          for (let i = 0; i < values.length; i++) {
            if (equal(before[i], values[i])) continue;
            if (changed !== -1 || values[i] === undefined) { changed = -1; break; }
            changed = i;
          }
          if (changed !== -1) {
            (update.patch ??= []).push([id, code, changed, values[changed]]);
            continue;
          }
        }
      }
      (update.set ??= []).push([id, code, ...values]);
    }
    if (old) for (const key in old)
      if (!(key in row) && key !== level) (update.remove ??= []).push([id, codes.get(key as keyof Entity)!]);
  }
  if (frame.edited) {
    if (frame.edited.leave.length) update.leave = frame.edited.leave;
    frame.edited = undefined;
  } else if (previous) for (const id of previous.rows.keys())
    if (!rows.has(id)) (update.leave ??= []).push(id);
  return update;
}

export function applyUpdate(update: Update, base?: Frame): Frame {
  if (update.reset) base = undefined;
  const reset = update.reset ?? base?.reset;
  const { t, tick, next } = update;
  if (!reset || !levels[reset.level] || !Number.isFinite(t) || t < (base?.t ?? 0) ||
      !Number.isSafeInteger(next) || !Number.isSafeInteger(tick) || tick < (base?.tick ?? 0) ||
      !Number.isInteger(reset.size) || reset.size < 1 || reset.size > 1024) throw Error("Invalid frame");
  const { size } = reset;
  if (update.ok || update.reject) {
    const resolved = [...(update.ok ?? []), ...(update.reject ?? [])];
    if (new Set(resolved).size !== resolved.length || resolved.some(n => !Number.isSafeInteger(n) || n < 0))
      throw Error("Invalid command result");
  }
  const rows: Records = new Map(base?.rows);
  const edited = new Set<number>();
  const left = new Set(update.leave);
  if (left.size !== (update.leave?.length ?? 0)) throw Error("Duplicate exit");
  const writes = new Map<number, Set<number>>();
  const edit = (id: number, code: number, field = -1) => {
    if (left.has(id) || !Number.isInteger(code) || !components[code] || !Number.isSafeInteger(id) ||
        id < 1 || id >= next) throw Error("Invalid row");
    const k = id * components.length + code;
    const written = writes.get(k) ?? new Set<number>();
    if (written.has(field) || written.has(-1) || (field === -1 && written.size))
      throw Error("Conflicting operations");
    written.add(field);
    writes.set(k, written);
    if (!edited.has(id)) {
      rows.set(id, { [levels[reset.level]]: {}, ...rows.get(id) });
      edited.add(id);
    }
    return rows.get(id)!;
  };
  for (const id of left) if (!rows.delete(id)) throw Error("Invalid exit");
  for (const [id, code] of update.remove ?? []) {
    const row = edit(id, code);
    if (!(components[code] in row)) throw Error("Missing component");
    delete row[components[code]];
  }
  for (const [id, code, ...values] of update.set ?? []) {
    const row = edit(id, code);
    row[components[code]] = unpack(components[code], values);
  }
  for (const [id, code, index, value] of update.patch ?? []) {
    const row = edit(id, code, index);
    const name = components[code];
    if (!(name in row) || !Number.isInteger(index) || index < 0) throw Error("Invalid patch");
    const values = pack(name, row[name]);
    if (index >= values.length) throw Error("Invalid patch");
    values[index] = value;
    row[name] = unpack(name, values);
  }
  const actor = rows.get(reset.player) as TypedEntity | undefined;
  if (!actor?.PLAYER || !actor.POSITION || ![actor.POSITION.x, actor.POSITION.y].every(n =>
      Number.isInteger(n) && n >= 0 && n < size)) throw Error("Missing actor");
  const visible = update.sight || !base ? new Set(base?.visible) : base.visible;
  const cells = update.cells || !base ? new Map(base?.cells) : base.cells;
  const touched = update.cells && new Set<number>();
  const change = (rects: Rectangle[], tiles?: number[]) => {
    let i = 0;
    for (const [x, y, width, height] of rects) {
      if (![x,y,width,height].every(Number.isInteger) || x < 0 || y < 0 || width < 1 || height < 1 ||
          x + width > size || y + height > size) throw Error("Invalid cell range");
      for (let col = x; col < x + width; col++) for (let row = y; row < y + height; row++) {
        const id = col * size + row;
        if (touched!.has(id)) throw Error("Duplicate cell");
        touched!.add(id);
        if (tiles) {
          const tile = tiles[i++];
          if (!Number.isInteger(tile) || tile < 0 || tile >= cellNames.length) throw Error("Invalid terrain");
          cells.set(id, tile);
        } else if (!cells.delete(id)) throw Error("Unknown cell");
      }
    }
    if (tiles && tiles.length !== i) throw Error("Invalid terrain");
  };
  if (update.cells) {
    change(update.cells.remove);
    change(update.cells.add, update.cells.tiles);
  }
  if (update.sight) {
    for (const i of update.sight[0]) if (!visible.delete(i)) throw Error("Unknown sight");
    for (const i of update.sight[1]) {
      if (!cells.has(i) || base?.visible.has(i) || visible.has(i)) throw Error("Invalid sight");
      visible.add(i);
    }
  }
  return { t, tick, next, reset, rows, cells, visible, edited: { keys: [...edited], leave: [...left] } };
}
