import type { SoundEvent } from "../../game/sound/events";
import type { LevelName } from "../components/level";
import type { Entity, TypedEntity } from "../entities";
import type { World } from "../ecs";
import type { WorldSnapshot } from "../snapshot";
import { decodeWireState } from "./codec";
import { isWireInteger as uint, isWireRecord as record, wireFields } from "./protocol";
import type { Motion } from "./input";
import type { StateFrame } from "./replica";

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

export const utf8Bytes = (text: string) => {
  let bytes = 0;
  for (const char of text) {
    const code = char.codePointAt(0)!;
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  }
  return bytes;
};

export type Reset = { view: number; scope: number; axesEpoch: number; actor: number; realm: LevelName; tick: number };
export type ViewEvent = { kind: "sound"; id: number; tick: number; event: SoundEvent } | {
  kind: "effect"; id: number; tick: number; effect: "launch" | "impact" | "targeted-weather" | "terrain";
  source: number | null; targets: number[]; cells: number[];
};
export type NetworkSnapshot = Omit<WorldSnapshot, "entities"> & { entities: [number, TypedEntity][] };
export type StateBody = {
  snapshot: NetworkSnapshot;
  removed: number[];
  removedComponents: [number, (keyof Entity)[]][];
  cells: number[] | null;
  visibleCells: number[] | null;
  motion: Motion | null;
  events: ViewEvent[];
};

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const position = (value: unknown) => record(value) && finite(value.x) && finite(value.y) &&
  Math.abs(value.x) < 1_000_000 && Math.abs(value.y) < 1_000_000;

/** Validate the projection and lineage anchors before mutating the live replica. */
export const readNetworkFrame = (data: unknown, world: World, reset: Reset, tick: number, full: boolean): StateFrame => {
  const body = decodeWireState(data);
  if (!record(body) || !wireFields(body, "snapshot", "removed", "removedComponents", "cells", "visibleCells", "motion", "events")) throw Error("Invalid state body");
  const { snapshot, removed, removedComponents, cells, visibleCells, motion, events } = body;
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
  const level = component(snapshot.game, "LEVEL");
  const movable = component(reset.actor, "MOVABLE");
  if (!record(level) || !uint(level.size, 512) || level.size < 1 || level.name !== reset.realm ||
    !record(component(reset.actor, "PLAYER")) || !position(component(reset.actor, "POSITION")) ||
    !record(movable) || !uint(movable.reference) || !record(component(movable.reference, "REFERENCE")) ||
    !record(component(snapshot.sequence, "RENDERABLE")) || !record(component(snapshot.render, "RENDERABLE"))) throw Error("Missing state anchor");
  const maxCell = level.size * level.size - 1;
  const validCells = (value: unknown) => value === null ? !full : Array.isArray(value) &&
    value.length <= maxCell + 1 && value.every((cell) => uint(cell, maxCell));
  if (!validCells(cells) || !validCells(visibleCells)) throw Error("Invalid state cells");
  if (motion !== null && (!record(motion) || !wireFields(motion, "axisSeq", "nativeRef", "tick", "result") ||
    (motion.axisSeq !== null && !uint(motion.axisSeq)) || !uint(motion.nativeRef) || !uint(motion.tick, tick) ||
    !["idle", "blocked", "moved"].includes(String(motion.result)))) throw Error("Invalid motion result");
  const frame = body as StateBody;
  for (const event of events) {
    if (!record(event) || !uint(event.id) || !uint(event.tick, tick)) throw Error("Invalid view event");
    if (event.kind === "sound" && record(event.event) && typeof event.event.preset === "string" && record(event.event.options)) continue;
    if (event.kind === "effect" && ["launch", "impact", "targeted-weather", "terrain"].includes(String(event.effect)) &&
      (event.source === null || uint(event.source)) && Array.isArray(event.targets) && event.targets.length <= 512 &&
      event.targets.every((id) => uint(id)) && Array.isArray(event.cells) && event.cells.length <= 512 &&
      event.cells.every((cell) => uint(cell, maxCell))) continue;
    throw Error("Unknown view event");
  }
  return {
    sequence: tick,
    serverTime: tick * (1000 / 30),
    realm: reset.realm,
    snapshot: frame.snapshot as WorldSnapshot,
    removed: full ? undefined : frame.removed,
    removedComponents: frame.removedComponents,
    cells: frame.cells ?? undefined,
    visibleCells: frame.visibleCells ?? undefined,
    movementSequence: frame.motion?.axisSeq ?? undefined,
    sounds: frame.events.flatMap((event) => event.kind === "sound" ? [{ ...event.event, id: event.id, time: event.tick * (1000 / 30) }] : []),
  };
};
