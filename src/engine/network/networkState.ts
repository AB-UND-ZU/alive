import type { Cue, SoundEvent } from "../../game/sound/events";
import type { LevelName } from "../components/level";
import type { Entity, TypedEntity } from "../entities";
import type { World } from "../ecs";
import type { WorldSnapshot } from "../snapshot";
import { decodeWireState } from "./codec";
import { isWireInteger as uint, isWireRecord as record, wireFields } from "../protocol";
import type { Motion } from "../actorInput";
import type { StateFrame } from "./replica";
import type { Effect } from "../effectEvents";
import type { DialogSequence, Sequencable } from "../components/sequencable";
import { orientations } from "../components/orientable";

const realms: LevelName[] = ["LEVEL_MENU", "LEVEL_TUTORIAL", "LEVEL_ISLAND", "LEVEL_GLACIER"];
export const isRealm = (value: unknown): value is LevelName => realms.includes(value as LevelName);
const components = new Set<keyof Entity>([...realms,
  "ACTIONABLE", "AFFECTABLE", "ATTACKABLE", "BAITABLE", "BEHAVIOUR", "BELONGABLE", "BLOCKABLE", "BREWABLE",
  "BUILDABLE", "BUMPABLE", "BURNABLE", "CASTABLE", "CLICKABLE", "COLLECTABLE", "COLLIDABLE", "CONDITIONABLE",
  "COVERABLE", "DISPLACABLE", "DROPPABLE", "ENTERABLE", "EQUIPPABLE", "EXERTABLE", "FARMABLE", "FISHABLE", "FOCUSABLE",
  "FOG", "CRAFTABLE", "FORGABLE", "FRAGMENT", "FREEZABLE", "HARVESTABLE", "HOMING", "HOOKABLE", "IDENTIFIABLE",
  "IMMERSIBLE", "INVENTORY", "ITEM", "LAYER", "LEVEL", "LIQUID", "LIGHT", "LOCKABLE", "LOOTABLE", "MELEE", "MOUNTABLE",
  "MOVABLE", "NPC", "ORIENTABLE", "PARTICLE", "PLAYER", "POI", "POPUP", "POSITION", "PROJECTILE", "PUSHABLE",
  "RECHARGABLE", "REFERENCE", "REFILLABLE", "REMAINABLE", "RENDERABLE", "RESTORABLE", "REVIVABLE", "SEQUENCABLE",
  "SHOOTABLE", "SHADOWABLE", "SOUL", "SPAWNABLE", "SPIKABLE", "SPRITE", "STATS", "STRUCTURABLE", "SWIMMABLE",
  "TEMPO", "TAMEABLE", "TOOLTIP", "TRACKABLE", "VANISHABLE", "VIEWABLE", "WARPABLE",
]);
const known = (key: string) => components.has(key as keyof Entity);

export type Reset = { view: number; scope: number; actor: number; realm: LevelName; tick: number; baseTick?: number };
export type EffectEvent = { cue?: Cue; kind: "effect"; id: number; tick: number; time?: number } & Effect;
export type ViewEvent = { kind: "sound"; id: number; tick: number; time: number; event: SoundEvent } | EffectEvent;
export type NetworkSnapshot = Omit<WorldSnapshot, "entities"> & { entities: [number, TypedEntity][] };
type DialogTiming = Partial<Pick<DialogSequence, "timestamp" | "active" | "lengthOffset" | "orientation">>;
export type SequenceClock = [id: number, name: keyof Sequencable["states"], elapsed: number, dialog?: DialogTiming];
export type Waypoint = [tick: number, actor: number, cell: number, time: number];
export type StateBody = {
  time: number;
  next: number;
  waypoints?: Waypoint[];
  snapshot: NetworkSnapshot;
  removed: number[];
  removedComponents: [number, (keyof Entity)[]][];
  cells: number[] | null;
  visibleCells: number[] | null;
  sight?: [hidden: number[], revealed: number[]];
  clocks?: SequenceClock[];
  motion: Motion | null;
  events: ViewEvent[];
};

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const isDialogTiming = (value: unknown) => record(value) && Object.keys(value).length > 0 &&
  wireFields(value, "timestamp", "active", "lengthOffset", "orientation") &&
  (!Object.hasOwn(value, "timestamp") || finite(value.timestamp)) &&
  (!Object.hasOwn(value, "active") || typeof value.active === "boolean") &&
  (!Object.hasOwn(value, "lengthOffset") || uint(value.lengthOffset)) &&
  (!Object.hasOwn(value, "orientation") || value.orientation === undefined || orientations.some(direction => direction === value.orientation));
const position = (value: unknown) => record(value) && finite(value.x) && finite(value.y) &&
  Math.abs(value.x) < 1_000_000 && Math.abs(value.y) < 1_000_000;

export const decodeFrame = (data: unknown): unknown => {
  if (!Array.isArray(data)) return decodeWireState(data);
  const [common, personal, actor, clock] = data;
  if (data.length !== 4 || typeof common !== "string" || !uint(actor) || !uint(clock)) throw Error("Invalid view");
  const shared = decodeWireState(JSON.parse(common)) as StateBody;
  const own = decodeWireState(personal) as StateBody;
  const other = ([id]: [number, ...unknown[]]) => id !== actor && id !== clock;
  shared.snapshot.entities = shared.snapshot.entities.filter(other).concat(own.snapshot.entities);
  shared.removed.push(...own.removed);
  shared.removedComponents = shared.removedComponents.filter(other).concat(own.removedComponents);
  shared.clocks = [...(shared.clocks || []).filter(other), ...(own.clocks || [])];
  if (!shared.clocks.length) delete shared.clocks;
  if (own.events.length) shared.events = shared.events.concat(own.events).sort((a, b) => a.id - b.id).slice(-256);
  if (own.waypoints) shared.waypoints = own.waypoints;
  shared.motion = own.motion;
  return shared;
};

/** Validate the projection and lineage anchors before mutating the live replica. */
export const readNetworkFrame = (data: unknown, world: World, reset: Reset, tick: number, full: boolean, local = false): StateFrame => {
  const body = local ? data : decodeFrame(data);
  if (!record(body) || !finite(body.time) || body.time < 0 || !finite(body.next) || body.next < body.time ||
      !wireFields(body, "time", "next", "snapshot", "removed", "removedComponents", "cells", "visibleCells", "sight", "clocks", "motion", "events", "waypoints")) throw Error("Invalid state body");
  const { snapshot, removed, removedComponents, cells, visibleCells, sight, clocks, motion, events } = body;
  if (!record(snapshot) || !wireFields(snapshot, "nextId", "playtime", "game", "sequence", "render", "entities") ||
    !uint(snapshot.nextId) || !uint(snapshot.game) || !uint(snapshot.sequence) || !uint(snapshot.render) ||
    !finite(snapshot.playtime) || snapshot.playtime < 0 || !Array.isArray(snapshot.entities) ||
    !Array.isArray(removed) || !Array.isArray(removedComponents) ||
    !Array.isArray(events) || events.length > 256 ||
    (full && (removed.length || removedComponents.length))) throw Error("Invalid state snapshot");
  const nextId = snapshot.nextId;
  const members = new Map<number, Record<string, unknown>>();
  for (const pair of snapshot.entities) {
    if (!Array.isArray(pair) || pair.length !== 2 || !uint(pair[0], nextId) || !record(pair[1]) ||
      members.has(pair[0]) || !Object.keys(pair[1]).every(known) ||
      ("POSITION" in pair[1] && !position(pair[1].POSITION))) throw Error("Invalid state entity");
    members.set(pair[0], pair[1]);
  }
  const lost = new Set<number>();
  for (const id of removed) {
    if (!uint(id, nextId) || members.has(id) || lost.has(id)) throw Error("Invalid entity removal");
    lost.add(id);
  }
  const stripped = new Map<number, Set<string>>();
  for (const pair of removedComponents) {
    if (!Array.isArray(pair) || pair.length !== 2 || !uint(pair[0], nextId) || !Array.isArray(pair[1]) ||
      lost.has(pair[0]) || stripped.has(pair[0]) || !pair[1].every((name: unknown) =>
        typeof name === "string" && known(name) && !Object.hasOwn(members.get(pair[0]) ?? {}, name))) throw Error("Invalid component removal");
    stripped.set(pair[0], new Set(pair[1]));
  }
  const component = (id: number, key: keyof Entity) => {
    if (lost.has(id) || stripped.get(id)?.has(key)) return;
    const patch = members.get(id);
    if (patch && Object.hasOwn(patch, key)) return patch[key];
    return full ? undefined : world.getEntityById(id)?.[key];
  };
  if (clocks !== undefined) {
    if (full || !Array.isArray(clocks) || clocks.length > 16_384) throw Error("Invalid sequence clocks");
    const seen = new Set<string>();
    for (const row of clocks) {
      if (!Array.isArray(row) || (row.length !== 3 && row.length !== 4) || !uint(row[0], nextId) || typeof row[1] !== "string" ||
        !finite(row[2]) || Object.hasOwn(members.get(row[0]) ?? {}, "SEQUENCABLE")) throw Error("Invalid sequence clock");
      const [id, name, , dialog] = row;
      const states = (component(id, "SEQUENCABLE") as Sequencable | undefined)?.states;
      const key = `${id}:${name}`;
      if (!states || !Object.hasOwn(states, name) || !states[name as keyof typeof states] || seen.has(key))
        throw Error("Missing or duplicate sequence clock");
      if (row.length === 4 && (name !== "dialog" || states.dialog?.name !== "dialogText" ||
          !record(states.dialog.args) || !isDialogTiming(dialog) ||
          !Object.keys(dialog as object).every(field => Object.hasOwn(states.dialog!.args, field))))
        throw Error("Invalid dialog timing");
      seen.add(key);
    }
  }
  const level = component(snapshot.game, "LEVEL");
  // Movement can be suspended during a transition. Validate its reference
  // whenever the actor has movement, independent of which system owns it.
  const movable = component(reset.actor, "MOVABLE");
  if (!record(level) || !uint(level.size, 512) || level.size < 1 || level.name !== reset.realm ||
    !record(component(reset.actor, "PLAYER")) || !position(component(reset.actor, "POSITION")) ||
    (movable !== undefined && (!record(movable) || !uint(movable.reference) ||
      !record(component(movable.reference, "REFERENCE")))) ||
    !record(component(snapshot.sequence, "RENDERABLE")) || !record(component(snapshot.render, "RENDERABLE"))) throw Error("Missing state anchor");
  const maxCell = level.size * level.size - 1;
  const validCellList = (value: unknown): value is number[] => Array.isArray(value) &&
    value.length <= maxCell + 1 && value.every((cell) => uint(cell, maxCell));
  const validCells = (value: unknown) => value === null ? !full : validCellList(value);
  if (!validCells(cells) || !validCells(visibleCells)) throw Error("Invalid state cells");
  let sightCells = visibleCells as number[] | null;
  if (sight !== undefined) {
    if (full || visibleCells !== null || !Array.isArray(sight) || sight.length !== 2 ||
      !validCellList(sight[0]) || !validCellList(sight[1])) throw Error("Invalid sight change");
    const previous = world.metadata.visibleCells;
    const next = new Set(previous);
    for (const cell of sight[0]) if (!next.delete(cell)) throw Error("Invalid sight removal");
    for (const cell of sight[1]) {
      if (previous.has(cell) || next.has(cell)) throw Error("Invalid sight addition");
      next.add(cell);
    }
    sightCells = [...next];
  }
  if (motion !== null && (!record(motion) || !wireFields(motion, "axisSeq", "nativeRef", "tick", "result") ||
    (motion.axisSeq !== null && !uint(motion.axisSeq)) || !uint(motion.nativeRef) || !uint(motion.tick, tick) ||
    !["idle", "blocked", "moved"].includes(String(motion.result)))) throw Error("Invalid motion result");
  const time = body.time;
  if (body.waypoints !== undefined && (full || !Array.isArray(body.waypoints) ||
      body.waypoints.length > 256 || !body.waypoints.every((point, index, list) =>
        Array.isArray(point) && point.length === 4 && finite(point[3]) && point[3] >= 0 && point[3] <= time && uint(point[0], tick) &&
        (!index || point[0] >= list[index - 1][0]) && uint(point[1]) && uint(point[2], maxCell))))
    throw Error("Invalid movement history");
  const frame = body as StateBody;
  for (const event of events) {
    if (!record(event) || !uint(event.id) || !uint(event.tick, tick) || !finite(event.time) || event.time < 0 || event.time > frame.time) throw Error("Invalid view event");
    if (event.kind === "sound" && record(event.event) && typeof event.event.preset === "string" && record(event.event.options)) continue;
    if (event.kind === "effect" && ["launch", "impact", "targeted-weather", "terrain"].includes(String(event.effect)) &&
      (event.source === null || uint(event.source)) && Array.isArray(event.targets) && event.targets.length <= 512 &&
      event.targets.every((id) => uint(id)) && Array.isArray(event.cells) && event.cells.length <= 512 &&
      event.cells.every((cell) => uint(cell, maxCell))) continue;
    throw Error("Unknown view event");
  }
  return {
    sequence: tick,
    serverTime: frame.time,
    realm: reset.realm,
    snapshot: frame.snapshot as WorldSnapshot,
    removed: full ? undefined : frame.removed,
    removedComponents: frame.removedComponents,
    cells: frame.cells ?? undefined,
    visibleCells: sightCells ?? undefined,
    clocks: frame.clocks,
    waypoints: frame.waypoints,
    motion: frame.motion,
    effects: frame.events.filter((event): event is EffectEvent => event.kind === "effect"),
    sounds: frame.events.flatMap((event) => event.kind === "sound" ? [{ ...event.event, id: event.id, time: event.time }] : []),
  };
};
