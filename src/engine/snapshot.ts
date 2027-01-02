import { SimulationPoint, startSimulation } from "./simulation";
import { getDistance } from "../game/math/std";
import { playerPopup } from "./systems/cooperation";
import { Fog, fogVisibility } from "./components/fog";
import { hasStates, SEQUENCABLE_ACTIVE, sharesWeatherDrops } from "./components/sequencable";
import { BURNABLE_COMBUSTED } from "./components/burnable";
import { DROPPABLE_PENDING } from "./components/droppable";
import type {
  WeatherSequence,
  Sequencable,
  SequenceState,
} from "./components/sequencable";
import { isPresentationSequence } from "./presentation";
import { SEQUENCABLE } from "./components/sequencable";
import { getPrivateOwner, wornItems } from "./players";
import { LIQUID } from "./components/liquid";
import { RENDERABLE } from "./components/renderable";
import { REFERENCE } from "./components/reference";
import createWorld, { World } from "./ecs";
import { Entity, hasComponent, TypedEntity } from "./entities";
import { LEVEL } from "./components/level";
import { getSignContent } from "../bindings/creation";
import { isAuthoredSignContent, signKeys } from "../game/assets/signContent";

/**
 * Plain copy of all entities of a world. Shared objects stay shared within a
 * snapshot, so it must be stored with structured cloning (e.g. IndexedDB) to
 * keep that sharing and values like Infinity intact.
 */
export type WorldSnapshot = {
  progress?: SimulationPoint;
  nextId: number;
  playtime: number;
  game: number;
  sequence: number;
  render: number;
  entities: [number, Record<string, unknown>][];
};

type EntityToken = { $entity: number };

// also accept objects of other realms, e.g. as returned by structured cloning
const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  if (!value || typeof value !== "object") return false;
  if (Array.isArray(value)) return true;

  const prototype = Object.getPrototypeOf(value);
  return !prototype || !Object.getPrototypeOf(prototype);
};

const copyValue = (
  value: unknown,
  replace: (value: object) => unknown,
  copies: Map<unknown, unknown>
): unknown => {
  if (!isPlainObject(value)) return value;

  const replaced = replace(value);
  if (replaced !== undefined) return replaced;

  const existing = copies.get(value);
  if (existing) return existing;

  const copy = (Array.isArray(value) ? [] : {}) as Record<string, unknown>;
  copies.set(value, copy);

  for (const key in value) {
    copy[key] = copyValue(value[key], replace, copies);
  }

  return copy;
};

const findPresentationRecords = (world: World) => {
  const playerClocks = new Set(
    world.getEntities(["PLAYER", "MOVABLE"]).map(player => player.MOVABLE.reference)
  );
  const companionClocks = new Set<number>();
  for (const vessel of world.getEntities(["MOUNTABLE", "MOVABLE"]))
    if (vessel.MOUNTABLE.passenger !== undefined) companionClocks.add(vessel.MOVABLE.reference);
  for (const pet of world.getEntities(["TAMEABLE", "MOVABLE"]))
    if (pet.TAMEABLE.owner !== undefined) companionClocks.add(pet.MOVABLE.reference);
  const omitted = new Set<number>();
  const cosmeticFrames = new Set<number>();
  const authoritativeFrames = new Set<number>();
  for (const entity of world.getEntities([SEQUENCABLE_ACTIVE, SEQUENCABLE])) {
    const states = entity[SEQUENCABLE].states;
    for (const state of Object.values(states)) {
      if (isPresentationSequence(entity, state!)) {
        for (const id of Object.values(state!.particles)) omitted.add(id);
        cosmeticFrames.add(state!.reference);
      } else authoritativeFrames.add(state!.reference);
    }
  }
  return { omitted, cosmeticFrames, authoritativeFrames, playerClocks, companionClocks };
};

// Only ordinary records need the fast path. The graph copy below also
// handles arrays, other realms and records with inherited fields.
const isLocalRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && Object.getPrototypeOf(value) === Object.prototype;

const sameScalars = (value: unknown, previous: unknown): boolean => {
  if (!isLocalRecord(value) || !isLocalRecord(previous)) return false;
  let count = 0;
  for (const key in value) {
    const member = value[key];
    if ((member !== null && typeof member === "object") || !Object.hasOwn(previous, key) || !Object.is(member, previous[key]))
      return false;
    count++;
  }
  return count === Object.keys(previous).length;
};

type CopyRecord = {
  epoch: number;
  value: Record<string, unknown> | undefined;
  keys?: string[];
};
type CopyCache = {
  epoch: number;
  records: WeakMap<object, CopyRecord>;
  previousRecords?: WeakMap<object, CopyRecord>;
  ownObjectKeys: boolean;
  ownArrayKeys: boolean;
};
type SnapshotRow = WorldSnapshot["entities"][number];
type SnapshotRecords = {
  copies: CopyCache;
  common: Map<number, SnapshotRow>;
};

const enumerableKeys = (value: object, prototype: object | null, cache: CopyCache) => {
  if (!prototype || (prototype === Object.prototype && cache.ownObjectKeys) ||
      (prototype === Array.prototype && cache.ownArrayKeys)) return Object.keys(value);
  const keys: string[] = [];
  for (const key in value) keys.push(key);
  return keys;
};

const copyNetworkValue = (
  value: unknown, replace: (value: object) => EntityToken | undefined,
  cache: CopyCache
): unknown => {
  if (!value || typeof value !== "object") return value;
  const { epoch, records, previousRecords } = cache;
  let entry = records.get(value);
  if (entry?.epoch === epoch) {
    // A back edge must see the new graph, not the earlier capture.
    return entry.value ||= (Array.isArray(value) ? [] : {}) as Record<string, unknown>;
  }
  const array = Array.isArray(value), prototype = Object.getPrototypeOf(value);
  if (!array && prototype && prototype !== Object.prototype && Object.getPrototypeOf(prototype)) return value;
  const source = value as Record<string, unknown>;
  // A record can outlive a view. Re-entry, deletion and aliases are still
  // checked against the live object before a detached value is reused.
  const previous = entry ?? previousRecords?.get(value);
  const old = previous?.value;
  const oldKeys = previous?.keys;
  if (!previous && isAuthoredSignContent(value)) return value;
  if (!entry) {
    entry = { epoch, value: undefined };
    records.set(value, entry);
  }
  entry.epoch = epoch;
  const token = previous?.keys ? undefined : replace(value);
  if (token) {
    entry.keys = undefined;
    return entry.value = old?.$entity === token.$entity ? old : token;
  }
  entry.value = undefined;
  const keys = enumerableKeys(value, prototype, cache);
  if (!old) {
    const next = entry.value = (array ? [] : {}) as Record<string, unknown>;
    for (const key of keys) {
      const child = source[key];
      next[key] = child && typeof child === "object" ? copyNetworkValue(child, replace, cache) : child;
    }
  } else {
    let unchanged = oldKeys?.length === keys.length;
    for (let index = 0; index < keys.length; index++) {
      const key = keys[index], value = source[key];
      const child = value && typeof value === "object" ? copyNetworkValue(value, replace, cache) : value;
      if (unchanged && (key !== oldKeys![index] || !Object.is(child, old[key]))) unchanged = false;
    }
    if (!entry.value && unchanged) {
      entry.keys = oldKeys;
      return entry.value = old;
    }
    const next = entry.value ||= (array ? [] : {}) as Record<string, unknown>;
    // The exact traversal above already materialized any changed children.
    for (const key of keys) {
      const child = source[key];
      const projected = child && typeof child === "object" ? records.get(child) : undefined;
      next[key] = projected?.epoch === epoch ? projected.value : child;
    }
  }
  entry.keys = keys;
  return entry.value;
};

const projectPresentation = (state: SequenceState<unknown>) => {
  if (state.name !== "weatherStorm") {
    // A message queue mixes public and private lines. Only send the filtered
    // schedule below, never a second copy from the start of the sequence.
    return {
      ...state,
      initialArgs: state.name === "transientMessage" ? undefined : state.initialArgs,
      elapsed: state.started === undefined ? state.elapsed : 0,
      particles: {},
    };
  }
  const { position, end, local, drops } = state.args as WeatherSequence;
  return {
    ...state,
    elapsed: 0,
    args: { ...(state.initialArgs as object), position, end, ...(local && { drops }) },
    particles: {},
  };
};

// Let go of cached copies of terrain that is still in the world but has left
// every view. The old table is consulted only on the boundary capture.
const memoEpochs = 64;

/** Use only for scoped network views in one synchronous host publication. */
export const createSnapshotCapture = (world: World, previous?: SnapshotRecords) => {
  const epoch = (previous?.copies.epoch ?? 0) + 1;
  const rotate = epoch % memoEpochs === 0;
  const ownObjectKeys = !Object.keys(Object.prototype).length;
  return {
    presentation: findPresentationRecords(world),
    copies: {
      epoch,
      records: (!rotate && previous?.copies.records) || new WeakMap<object, CopyRecord>(),
      previousRecords: rotate ? previous?.copies.records : undefined,
      ownObjectKeys,
      ownArrayKeys: ownObjectKeys && !Object.keys(Array.prototype).length,
    },
    common: new Map<number, SnapshotRow>(),
    previous,
  };
};

// Terrain and item rows often contain only scalar components. Reuse an
// exact match without walking the graph. Nested objects use the normal copy.
const matchesRow = (entity: TypedEntity, previous: Record<string, unknown>) => {
  let count = 0;
  for (const key in entity) {
    if (key === SEQUENCABLE) {
      // Harvestable terrain usually has an empty sequence table.
      const before = previous[key] as Sequencable | undefined;
      if (!before || hasStates(before) || hasStates(entity[SEQUENCABLE]!)) return false;
    } else if (!sameScalars(entity[key as keyof Entity], previous[key])) return false;
    count++;
  }
  return count === Object.keys(previous).length;
};

// A captured row is immutable. Reuse its projected versions across viewers
// and publications so unchanged terrain still takes the identity fast path.
const maskedTargets = new WeakMap<SnapshotRow[1], SnapshotRow>();
const fogRows = new WeakMap<SnapshotRow, Partial<Record<Fog["visibility"], SnapshotRow>>>();

export function projectFog(world: World, snapshot: WorldSnapshot, player: TypedEntity) {
  const entities: SnapshotRow[] = [];
  const playerId = world.getEntityId(player);
  const claimed = player.PLAYER?.questDrops?.[world.metadata.gameEntity.LEVEL.name];
  for (let row of snapshot.entities) {
    const entity = row[1] as TypedEntity;
    if (entity.LEVEL && player.PLAYER?.admin) {
      const { serverPlayers } = world.metadata.gameEntity.LEVEL;
      row = [row[0], { ...row[1], LEVEL: { ...entity.LEVEL, serverPlayers } }];
    }
    const targeting = entity.BEHAVIOUR?.targeting;
    if (targeting) {
      const known = (id: number | null | undefined) => {
        if (id == null) return id;
        const p = world.getEntityById(id)?.POSITION;
        return p && player.PLAYER?.sight?.[p.x * world.metadata.gameEntity.LEVEL.size + p.y] ? id : null;
      };
      const position = entity.POSITION;
      const seen = position && player.PLAYER?.sight?.[position.x * world.metadata.gameEntity.LEVEL.size + position.y];
      if (!seen) {
        if (targeting.active !== null || targeting.pending !== undefined) {
          // All observers outside sight receive the same anonymous target.
          const data = row[1];
          let masked = maskedTargets.get(data);
          if (!masked) {
            masked = [row[0], { ...data, BEHAVIOUR: { ...entity.BEHAVIOUR, targeting: { active: null } } }];
            maskedTargets.set(data, masked);
          }
          row = masked;
        }
      } else {
        const active = known(targeting.active) ?? null;
        const pending = known(targeting.pending);
        if (active !== targeting.active || pending !== targeting.pending)
          row = [row[0], { ...row[1], BEHAVIOUR: { ...entity.BEHAVIOUR, targeting: { ...targeting, active, pending } } }];
      }
    }
    // Ownership is private to the viewer, not the shared broadcast window.
    if (entity.ITEM?.brewer !== undefined) {
      const { brewer, ...item } = entity.ITEM;
      const bound = brewer !== player.PLAYER?.accountId;
      if (bound) continue;
      row = [row[0], { ...row[1], ITEM: { ...item, bound } }];
    }
    if (entity.BREWABLE && entity.INVENTORY?.items.length) {
      const items = entity.INVENTORY.items.filter(id => {
        const brewer = world.getEntityById(id)?.ITEM?.brewer;
        return brewer === undefined || brewer === player.PLAYER?.accountId;
      });
      row = [row[0], { ...row[1], INVENTORY: { ...entity.INVENTORY, items } }];
    }
    if (entity.LOOTABLE?.personal) {
      if (claimed?.[row[0]]) continue;
    }
    if (entity.POPUP && !entity.POPUP.source && (entity.POPUP.questId || entity.POPUP.previousQuests)) {
      const offer = playerPopup(entity.POPUP, player);
      const { POPUP, ...data } = entity;
      if (offer) {
        const { previousQuests, owner, ...popup } = offer;
        row = [row[0], { ...data, POPUP: { ...popup, active: false } }];
      } else {
        const sequences = data.SEQUENCABLE;
        if (sequences) {
          const { npc, discovery, ...states } = sequences.states;
          data.SEQUENCABLE = { states };
        }
        row = [row[0], data];
      }
    }
    if (entity.LIGHT?.viewers) {
      const { viewers, ...light } = entity.LIGHT;
      const active = viewers.includes(playerId);
      if (!active) light.brightness = light.visibility = 0;
      row = [row[0], { ...row[1], LIGHT: light }];
    }
    const states = (row[1] as TypedEntity).SEQUENCABLE?.states;
    const label = states?.dialog?.args;
    if (entity.POSITION && states && label && !label.overridden && !label.isIdle && !label.isDialog) {
      const nearby = row[0] !== playerId && player.PLAYER?.interact?.active !== row[0] && !player.PLAYER?.popup && !player.PLAYER?.ghost &&
        player.POSITION && getDistance(player.POSITION, entity.POSITION, world.metadata.gameEntity.LEVEL.size, 1, false) <= 1;
      if (!nearby) {
        const { dialog, ...rest } = states;
        row = [row[0], { ...row[1], SEQUENCABLE: { states: rest } }];
      }
    }
    const fog = entity.FOG;
    if (!fog || fog.fixed || !entity.POSITION) {
      entities.push(row);
      continue;
    }
    const visibility = fogVisibility(world, entity, player)!;
    if (fog.type === "air" && visibility !== "hidden") continue;
    // Once visited, the cover no longer exists in this player's simulation.
    // Otherwise the next local sight pass can reveal the wall again.
    if (visibility === "hidden" && entity.IDENTIFIABLE?.name.endsWith(":float")) continue;
    if (fog.visibility === visibility) {
      entities.push(row);
      continue;
    }
    let variantsByFog = fogRows.get(row);
    if (!variantsByFog) fogRows.set(row, variantsByFog = {});
    entities.push(variantsByFog[visibility] ??= [row[0], { ...row[1], FOG: { ...fog, visibility } }]);
  }
  return { ...snapshot, entities };
}

export const createSnapshot = (
  world: World,
  view?: { viewer?: number; entities: Set<number>; cells?: Set<number>; distantPopups?: Set<number> },
  capture = view && createSnapshotCapture(world),
  changed?: ReadonlySet<number>
): WorldSnapshot => {
  const viewer = view?.viewer;
  const ecs = world.metadata.ecs;
  const copies = new Map<unknown, unknown>();
  const replace = (value: object) => {
    const entityId = ecs.entityIds.get(value);
    if (entityId) return { $entity: entityId } as EntityToken;
  };
  // Built-in signs are identical on both ends. Preserve their keys through
  // server restarts so opening the release history never exceeds a delta.
  const hostedValue = (value: object) => signKeys.get(value) ?? replace(value);
  const presentation = capture?.presentation;
  const copyComponent = (value: unknown) => {
    if (capture) return copyNetworkValue(value, replace, capture.copies);
    return copyValue(value, world.metadata.warpPlayer ? hostedValue : replace, copies);
  };
  const entities: WorldSnapshot["entities"] = [];
  const ownerClock = viewer === undefined ? undefined : world.getEntityById(viewer)?.MOVABLE?.reference;
  for (const member of changed ?? view?.entities ?? ecs.entities) {
    const entity = typeof member === "number" ? world.getEntityById(member) : member;
    if (!entity) continue;
    const id = typeof member === "number" ? member : world.getEntityId(entity);
    const data = entity as TypedEntity;
    if (ecs.deferredRemovals.entities.has(entity) ||
        presentation?.omitted.has(id)) continue;
    const owner = view && getPrivateOwner(world, data, id);
    if (owner !== undefined && owner !== viewer) continue;

    let row = capture?.common.get(id);
    if (!row && capture?.previous && !data.REFERENCE && !data.PLAYER && !data.SEQUENCABLE_ACTIVE) {
      const last = capture.previous.common.get(id);
      if (last && matchesRow(data, last[1])) {
        capture.common.set(id, last);
        entities.push(last);
        continue;
      }
    }
    if (!row) {
      const components: Record<string, unknown> = {};
      const last = capture?.previous?.common.get(id);
      const previous = last?.[1];
      const cosmetic = presentation?.cosmeticFrames.has(id) && !presentation.authoritativeFrames.has(id);
      let same = !!previous;
      let count = 0;
      for (const componentName in entity) {
        if (componentName === SEQUENCABLE_ACTIVE || componentName === BURNABLE_COMBUSTED ||
            componentName === DROPPABLE_PENDING) continue;
        let value: unknown = entity[componentName as keyof Entity];
        // Preload registers every position and rebuilds both spatial indexes.
        if (changed && componentName === LEVEL)
          value = { ...data.LEVEL, map: {}, walkable: [], initialized: [], cells: [], objects: [], biomes: [] };
        else if (!capture && componentName === LEVEL && world.metadata.warpPlayer)
          value = { ...data.LEVEL, map: {}, walkable: [] };
        if (capture) {
          // Predict bubbles and breakage. Only the host can reveal the reward.
          if (componentName === "FISHABLE" && data.FISHABLE)
            value = { population: Number(data.FISHABLE.population > 0) };
          if (componentName === "INVENTORY" && data.INVENTORY?.sealed)
            value = { items: [] };
          // Other players animate from positions, without the owner's input queue or tick progress.
          if (componentName === "MOVABLE" && data.PLAYER && data.MOVABLE)
            value = { ...data.MOVABLE, orientations: [], pendingOrientation: undefined, lastInteraction: 0 };
          if (componentName === "INVENTORY" && data.PLAYER && data.INVENTORY)
            value = { items: data.INVENTORY.items.filter(item => wornItems(data).includes(item)) };
          if (componentName === "PLAYER" && data.PLAYER) {
            const { accountId, visitedLevels, sight, explored, questDrops, completedQuests, ...player } = data.PLAYER;
            value = {
              ...player, popup: undefined, interface: undefined, interact: undefined,
              quickItems: {}, chatHistory: [], naming: undefined, nameError: undefined,
            };
          }
          if (componentName === "BEHAVIOUR" && data.BEHAVIOUR?.challenger) {
            const { challenger, ...behaviour } = data.BEHAVIOUR;
            value = behaviour;
          }
          if (componentName === "BREWABLE" && data.BREWABLE?.queue.length) {
            value = { queue: data.BREWABLE.queue.map(({ item: { brewer, ...item }, ...entry }) =>
              ({ ...entry, item })) };
          }
          if (componentName === "POPUP" && data.POPUP?.viewers) {
            const { viewers, ...popup } = data.POPUP;
            value = popup;
          }
          if (componentName === LEVEL) {
            const level = data.LEVEL!;
            value = {
              ...level, serverPlayers: undefined,
              map: {},
              walkable: [],
              initialized: [],
              cells: [], objects: [], biomes: [], cellPositions: {},
            };
          }
          if (componentName === SEQUENCABLE) {
            const entries = Object.entries((value as Sequencable).states);
            const before = previous?.[SEQUENCABLE] as { states: object } | undefined;
            if (!entries.length && before && !Object.keys(before.states).length) {
              components[componentName] = before;
              count++;
              continue;
            }
            value = {
              states: Object.fromEntries(
                entries.map(([key, state]) => [
                  key,
                  isPresentationSequence(data, state!)
                    ? projectPresentation(state!)
                    : { ...state, elapsed: 0,
                        started: Math.round((world.metadata.elapsed - state!.elapsed) * 1000) / 1000 },
                ])
              ),
            };
          }
          if (componentName === LIQUID && data.SEQUENCABLE?.states.splash?.name === "bubbleSplash")
            value = { ...(value as object), amount: 0 };
          if (componentName === RENDERABLE && cosmetic) value = { generation: 0 };
          if (componentName === REFERENCE && presentation?.playerClocks.has(id))
            value = { ...(value as object), delta: 0, suspended: true, suspensionCounter: 0 };
          else if (componentName === REFERENCE && cosmetic)
            value = { ...(value as object), delta: 0 };
        }
        const old = previous?.[componentName];
        const copy = old !== undefined && value !== entity[componentName as keyof Entity] && sameScalars(value, old)
          ? old : copyComponent(value);
        components[componentName] = copy;
        same &&= Object.is(copy, old);
        count++;
      }
      row = same && last && count === Object.keys(last[1]).length
        ? last : [id, components];
      capture?.common.set(id, row);
    }
    let components = row[1];
    if (data.POPUP && view?.distantPopups?.has(id)) {
      const { POPUP, ...landmark } = components;
      // A missing offer means completion to the story. The client only
      // knows the landmark until it receives the offer itself.
      const sequences = landmark[SEQUENCABLE] as Sequencable | undefined;
      if (sequences?.states.npc) {
        const { npc, ...states } = sequences.states;
        landmark[SEQUENCABLE] = { states };
      }
      components = landmark;
    }
    // Replay needs both the shared world clock for speed changes and the
    // exact progress of the player, ridden vessels and pets through the current stride.
    if (data.REFERENCE && (id === ownerClock || presentation?.companionClocks.has(id)))
      components = { ...components, REFERENCE: { ...data.REFERENCE } };
    let sequences = components[SEQUENCABLE] as Sequencable | undefined;
    // Ambient rain has one shared anchor even for players on opposite sides of the island.
    const weather = sequences?.states.weather;
    const cells = view?.cells;
    if (view && sequences && weather?.args.type === "rain" && !weather.args.local && sharesWeatherDrops(weather.args)) {
      const { batches: active = [], drops } = data.SEQUENCABLE!.states.weather!.args;
      const size = world.metadata.gameEntity[LEVEL].size;
      let offset = 0;
      const batches = cells ? active.filter(([, , count]) => {
        // Launches and their landings expire together in the same order.
        const start = offset;
        offset += count;
        for (let i = start; i < offset; i++) {
          const { x, y } = drops[i].position;
          if (cells.has(x * size + y)) return true;
        }
        return false;
      }) : active;
      const storm = { ...weather, args: { ...weather.args, batches } };
      sequences = { states: { ...sequences.states, weather: storm } };
      components = { ...components, [SEQUENCABLE]: sequences };
    }
    if (view && viewer !== id && data.PLAYER && sequences?.states.portal) {
      // Only the traveler sees the loading dialog and destination.
      const { portal, dialog, ...states } = sequences.states;
      sequences = { states };
      components = {
        ...components,
        [SEQUENCABLE]: sequences,
        TOOLTIP: { dialogs: [], nextDialog: 0, persistent: false },
      };
    }
    if (view && viewer !== id && data.PLAYER && sequences &&
        (sequences.states.quest || sequences.states.pointer)) {
      const { quest, pointer, ...states } = sequences.states;
      sequences = { states };
      components = { ...components, [SEQUENCABLE]: sequences };
    }
    // Filter the captured messages even if the live queue changed between viewers.
    if (view && viewer !== id && data.PLAYER && sequences?.states.message) {
      const { message, ...others } = sequences.states;
      const messages = message.args.messages.filter(line => line.shared);
      const states = messages.length
        ? { ...others, message: { ...message, args: { ...message.args, messages } } }
        : others;
      components = { ...components, [SEQUENCABLE]: { states } };
    }
    if (capture && viewer === id && data.PLAYER) {
      const { accountId, visitedLevels, sight, explored, questDrops, completedQuests, ...player } = data.PLAYER;
      if (data.INVENTORY) components = { ...components, INVENTORY: copyComponent(data.INVENTORY) };
      if (data.MOVABLE) components = { ...components, MOVABLE: copyComponent(data.MOVABLE) };
      components = { ...components, PLAYER: copyComponent({
        ...player, accountId, interact: player.interact ?? (accountId ? undefined : world.metadata.interact),
      }) };
    }
    entities.push(components === row[1] ? row : [id, components]);
  }

  // Hosted saves already have a single point covering all realms. Peer
  // views use their own presentation clock, even on a full repair.
  const snapshot = {
    ...(!view && !world.metadata.warpPlayer && !world.metadata.network
      ? { progress: startSimulation(world.metadata) }
      : {}),
    nextId: ecs.nextId,
    playtime: world.metadata.playtime,
    game: world.getEntityId(world.metadata.gameEntity),
    sequence: world.getEntityId(world.metadata.sequenceEntity),
    render: world.getEntityId(world.metadata.renderEntity),
    entities,
  };
  const observer = world.metadata.warpPlayer && world.getEntityById(viewer);
  return observer ? projectFog(world, snapshot, observer) : snapshot;
};

/** Create a world with identical entities and IDs, but without systems. */
export const restoreSnapshot = (
  snapshot: WorldSnapshot,
  readValue?: (value: object) => unknown,
  target?: World,
  removed?: number[],
  removedComponents: [number, string[]][] = []
) => {
  const world = target ?? createWorld();
  if (removed) {
    for (const id of removed) {
      const entity = world.getEntityById(id);
      if (entity) world.removeEntity(entity, false);
    }
  } else if (world.metadata.ecs.entities.length) {
    const records = new Map(snapshot.entities);
    for (const entity of [...world.metadata.ecs.entities] as TypedEntity[]) {
      const id = world.getEntityId(entity);
      const components = records.get(id);
      if (!components) {
        if (id >= 0) world.removeEntity(entity, false);
        continue;
      }
      for (const name in entity)
        if (!(name in components))
          world.removeComponentFromEntity(entity, name as never, false);
    }
  }
  // New components derive this marker in addComponentToEntity. Patches
  // can also replace the states in place or remove the whole component.
  const refreshSequences = (entity: TypedEntity) => {
    if (entity[SEQUENCABLE] && hasStates(entity[SEQUENCABLE])) {
      if (!entity[SEQUENCABLE_ACTIVE]) world.addComponentToEntity(entity, SEQUENCABLE_ACTIVE, true);
    } else if (hasComponent(entity, SEQUENCABLE_ACTIVE)) {
      world.removeComponentFromEntity(entity, SEQUENCABLE_ACTIVE, false);
    }
  };
  for (const [id, names] of removedComponents) {
    const entity = world.getEntityById(id);
    if (entity)
      for (const name of names) {
        world.removeComponentFromEntity(entity, name as never, false);
        if (name === SEQUENCABLE) refreshSequences(entity);
      }
  }
  const copies = new Map<unknown, unknown>();
  const restored = snapshot.entities.map(
    ([entityId]) =>
      world.getEntityById(entityId) || world.restoreEntity(entityId)
  );
  const replace = (value: object) => {
    if ("$entity" in value) {
      // keep detached entities as placeholders, same as removed entities
      return world.getEntityById((value as EntityToken).$entity) || {};
    }
    return readValue?.(value);
  };

  snapshot.entities.forEach(([, components], index) => {
    for (const componentName in components) {
      const entity = restored[index];
      const data = copyValue(components[componentName], replace, copies);
      if (componentName === "POPUP") {
        const popup = data as { dialogs?: unknown };
        if (popup.dialogs === "updates_sign" || popup.dialogs === "help_sign")
          popup.dialogs = getSignContent(popup.dialogs);
      }
      if (removed !== undefined && componentName === LEVEL && entity[LEVEL]) {
        // Network snapshots omit spatial grids. A metadata delta must keep
        // the replica's populated grids, including known empty cells.
        const level = entity[LEVEL];
        const { map, initialized, walkable, cells, biomes, objects } = level;
        // Optional fields such as the admin roster disappear from JSON on revocation.
        for (const key in level)
          if (!(key in (data as object))) Reflect.deleteProperty(level, key);
        Object.assign(level, data, { map, initialized, walkable, cells, biomes, objects });
      } else if (componentName in entity) {
        Object.assign(entity, { [componentName]: data });
        if (componentName === SEQUENCABLE) refreshSequences(entity);
      } else
        world.addComponentToEntity(
          entity,
          componentName as never,
          data as never
        );
    }
  });

  world.metadata.ecs.nextId = snapshot.nextId;
  world.metadata.playtime = snapshot.playtime;
  // Installing a scene into an existing replica never seeks its local clock.
  if (!target && snapshot.progress) {
    const { epoch, commit, elapsed } = startSimulation(snapshot.progress);
    Object.assign(world.metadata, { epoch, commit, elapsed, renderTime: elapsed });
  }
  world.metadata.gameEntity = world.assertById(
    snapshot.game
  ) as World["metadata"]["gameEntity"];
  world.metadata.sequenceEntity = world.assertById(
    snapshot.sequence
  ) as World["metadata"]["sequenceEntity"];
  world.metadata.renderEntity = world.assertById(
    snapshot.render
  ) as World["metadata"]["renderEntity"];

  return world;
};
