import { SEQUENCABLE_ACTIVE } from "./components/sequencable";
import { BURNABLE_COMBUSTED } from "./components/burnable";
import { DROPPABLE_PENDING } from "./components/droppable";
import type {
  DiscoverySequence,
  InteractSequence,
  Sequencable,
  SequenceState,
} from "./components/sequencable";
import { isPresentationSequence } from "./presentation";
import { SEQUENCABLE } from "./components/sequencable";
import { LIQUID } from "./components/liquid";
import { RENDERABLE } from "./components/renderable";
import { REFERENCE } from "./components/reference";
import createWorld, { World } from "./ecs";
import type { Entity, TypedEntity } from "./entities";
import { LEVEL } from "./components/level";
import { isAuthoredSignContent } from "../game/assets/signContent";

/**
 * Plain copy of all entities of a world. Shared objects stay shared within a
 * snapshot, so it must be stored with structured cloning (e.g. IndexedDB) to
 * keep that sharing and values like Infinity intact.
 */
export type WorldSnapshot = {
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
  const omitted = new Set<number>();
  const cosmeticFrames = new Set<number>();
  const authoritativeFrames = new Set<number>();
  for (const entity of world.metadata.ecs.entities as TypedEntity[]) {
    const states = entity[SEQUENCABLE]?.states;
    if (!states) continue;
    for (const state of Object.values(states)) {
      if (isPresentationSequence(entity, state!)) {
        for (const id of Object.values(state!.particles)) omitted.add(id);
        cosmeticFrames.add(state!.reference);
      } else authoritativeFrames.add(state!.reference);
    }
  }
  return { omitted, cosmeticFrames, authoritativeFrames };
};

const sameScalars = (value: unknown, previous: unknown): boolean => {
  if (!isPlainObject(value) || !isPlainObject(previous) || Array.isArray(value) || Array.isArray(previous)) return false;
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
type PresentationRecord = {
  args: Record<string, unknown>;
  particles: Record<string, never>;
};
type CopyCache = {
  epoch: number;
  records: WeakMap<object, CopyRecord>;
  previousRecords?: WeakMap<object, CopyRecord>;
  presentations: WeakMap<object, Map<string, PresentationRecord>>;
  ownObjectKeys: boolean;
  ownArrayKeys: boolean;
};
type SnapshotRecords = {
  copies: CopyCache;
  common: Map<number, Record<string, unknown>>;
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
  if (isAuthoredSignContent(value)) return value;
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
  if (!entry) {
    entry = { epoch, value: undefined };
    records.set(value, entry);
  }
  entry.epoch = epoch;
  const token = replace(value);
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

const projectPresentation = (
  entity: TypedEntity,
  key: string,
  state: SequenceState<unknown>,
  cache?: CopyCache
) => {
  // Messages can be appended after the sequence starts. Keep the live queue.
  if (state.name === "transientMessage")
    return { ...state, initialArgs: undefined, elapsed: 0, particles: {} };
  let slots = cache?.presentations.get(entity);
  if (cache && !slots) cache.presentations.set(entity, slots = new Map());
  const previous = slots?.get(key);
  const args: Record<string, unknown> = {
    ...(state.initialArgs as object),
    ...(state.name === "discoveryIdle" ? { force: (state.args as DiscoverySequence).force } : {}),
    ...(state.name === "popupInteract" ? { active: (state.args as InteractSequence).active } : {}),
  };
  // These two containers are synthesized for this slot, never live state.
  // Reusing the shell still sends every nested value through the exact copy.
  if (previous) {
    const fields = Object.keys(previous.args), keys = Object.keys(args);
    if (keys.length === fields.length &&
        keys.every((field, index) => field === fields[index] && Object.is(args[field], previous.args[field])))
      return { ...state, started: state.started, elapsed: 0, ...previous };
  }
  const projection = { args, particles: previous?.particles ?? {} };
  slots?.set(key, projection);
  return { ...state, started: state.started, elapsed: 0, ...projection };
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
      presentations: (!rotate && previous?.copies.presentations) || new WeakMap<object, Map<string, PresentationRecord>>(),
      ownObjectKeys,
      ownArrayKeys: ownObjectKeys && !Object.keys(Array.prototype).length,
    },
    common: new Map<number, Record<string, unknown>>(),
    previous,
  };
};

export const createSnapshot = (
  world: World,
  network = false,
  selected?: Set<number>,
  viewer?: number,
  capture?: ReturnType<typeof createSnapshotCapture>
): WorldSnapshot => {
  const ecs = world.metadata.ecs;
  const copies = new Map<unknown, unknown>();
  const replace = (value: object) => {
    const entityId = ecs.entityIds.get(value);
    if (entityId) return { $entity: entityId } as EntityToken;
  };
  const presentation = capture?.presentation ?? (network ? findPresentationRecords(world) : undefined);
  const copyComponent = (value: unknown) => capture
    ? copyNetworkValue(value, replace, capture.copies)
    : copyValue(value, replace, copies);
  const entities: WorldSnapshot["entities"] = [];
  const ownerClock = viewer === undefined ? undefined : world.getEntityById(viewer)?.MOVABLE?.reference;
  for (const entity of ecs.entities) {
    const id = world.getEntityId(entity as TypedEntity);
    const data = entity as TypedEntity;
    const owner = data.POPUP?.owner;
    const privatePopup = owner !== undefined && (data.POPUP?.source !== undefined ||
      (data.VIEWABLE?.owner === owner && !data.POPUP?.viewers));
    if (
      (selected && !selected.has(id)) ||
      ecs.deferredRemovals.entities.has(entity) ||
      presentation?.omitted.has(id) ||
      (viewer !== undefined && privatePopup && owner !== viewer)
    )
      continue;

    let components = capture?.common.get(id);
    if (!components) {
      components = {};
      const previous = capture?.previous?.common.get(id);
      let same = !!previous;
      let count = 0;
      for (const componentName in entity) {
      if (componentName === SEQUENCABLE_ACTIVE || componentName === BURNABLE_COMBUSTED ||
          componentName === DROPPABLE_PENDING) continue;
      let value: unknown = entity[componentName as keyof Entity];
      if (network) {
        if (viewer !== undefined && componentName === "PLAYER" && data.PLAYER) {
          const { accountId, ...player } = data.PLAYER;
          value = !capture && viewer === id ? player : {
            ...player, popup: undefined, interface: undefined, interact: undefined,
            quickItems: {}, chatHistory: [], naming: undefined, nameError: undefined,
          };
        }
        if (viewer !== undefined && componentName === "POPUP" && data.POPUP?.viewers) {
          const { viewers, ...popup } = data.POPUP;
          value = popup;
        }
        if (componentName === LEVEL)
          value = {
            ...(value as object),
            map: {},
            walkable: [],
            initialized: [],
            ...(selected
              ? { cells: [], objects: [], biomes: [], cellPositions: {} }
              : {}),
          };
        if (componentName === SEQUENCABLE) {
          const states = (
            value as import("./components/sequencable").Sequencable
          ).states;
          const entries = Object.entries(states);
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
                isPresentationSequence(entity as TypedEntity, state!)
                  ? projectPresentation(data, key, state!, capture?.copies)
                  : state,
              ])
            ),
          };
        }
        if (
          componentName === LIQUID &&
          (
            entity[SEQUENCABLE] as
              | import("./components/sequencable").Sequencable
              | undefined
          )?.states.splash?.name === "bubbleSplash"
        )
          value = { ...(value as object), amount: 0 };
        if (presentation?.cosmeticFrames.has(id) && !presentation.authoritativeFrames.has(id)) {
          if (componentName === RENDERABLE) value = { generation: 0 };
        }
        if (componentName === REFERENCE && ((viewer !== undefined && entity !== world.metadata.gameEntity) ||
            (presentation?.cosmeticFrames.has(id) && !presentation.authoritativeFrames.has(id))))
          value = { ...(value as object), delta: 0 };
      }
      const old = previous?.[componentName];
      const copy = old !== undefined && value !== entity[componentName as keyof Entity] && sameScalars(value, old)
        ? old : copyComponent(value);
      components[componentName] = copy;
      same &&= Object.is(copy, old);
      count++;
      }
      if (same && previous && count === Object.keys(previous).length) components = previous;
      capture?.common.set(id, components);
    }
    // Replay needs both the shared world clock for speed changes and the
    // controlling player's exact progress through the current stride.
    if (id === ownerClock && data.REFERENCE)
      components = { ...components, REFERENCE: { ...data.REFERENCE } };
    // A turn's shared capture can outlive the live queue between publications.
    const sequences = components[SEQUENCABLE] as Sequencable | undefined;
    if (viewer !== undefined && viewer !== id && data.PLAYER && sequences?.states.message) {
      const { message, ...others } = sequences.states;
      const messages = message.args.messages.filter(line => line.shared);
      const states = messages.length
        ? { ...others, message: { ...message, args: { ...message.args, messages } } }
        : others;
      components = { ...components, [SEQUENCABLE]: { states } };
    }
    if (capture && viewer === id && data.PLAYER) {
      const { accountId, ...player } = data.PLAYER;
      components = { ...components, PLAYER: copyComponent({
        ...player, interact: player.interact ?? (accountId ? undefined : world.metadata.interact),
      }) };
    }
    entities.push([world.getEntityId(entity), components]);
  }

  return {
    nextId: ecs.nextId,
    playtime: world.metadata.playtime,
    game: world.getEntityId(world.metadata.gameEntity),
    sequence: world.getEntityId(world.metadata.sequenceEntity),
    render: world.getEntityId(world.metadata.renderEntity),
    entities,
  };
};

/** Create a world with identical entities and IDs, but without systems. */
export const restoreSnapshot = (
  snapshot: WorldSnapshot,
  readValue?: (value: object) => unknown,
  world = createWorld(),
  removed?: number[],
  removedComponents: [number, string[]][] = []
) => {
  const records = new Map(snapshot.entities);
  const current = (world.metadata.ecs as unknown as { entities: TypedEntity[] })
    .entities;
  for (const id of removed || []) {
    const entity = world.getEntityById(id);
    if (entity) world.removeEntity(entity, false);
  }
  for (const entity of removed
    ? snapshot.entities.flatMap(([id]) => {
        const entity = world.getEntityById(id);
        return entity ? [entity] : [];
      })
    : [...current]) {
    const components = records.get(world.getEntityId(entity));
    if (!components) {
      if (world.getEntityId(entity) < 0) continue;
      world.removeEntity(entity, false);
      continue;
    }
    for (const name in entity) {
      if (removed === undefined && !(name in components))
        world.removeComponentFromEntity(entity, name as never, false);
    }
  }
  for (const [id, names] of removedComponents) {
    const entity = world.getEntityById(id);
    if (entity)
      for (const name of names)
        world.removeComponentFromEntity(entity, name as never, false);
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
      if (removed !== undefined && componentName === LEVEL && entity[LEVEL]) {
        // Network snapshots omit spatial grids. A metadata delta must keep
        // the replica's populated grids, including known empty cells.
        const { map, initialized, walkable } = entity[LEVEL];
        Object.assign(entity[LEVEL], data, { map, initialized, walkable });
      } else if (componentName in entity)
        Object.assign(entity, { [componentName]: data });
      else
        world.addComponentToEntity(
          entity,
          componentName as never,
          data as never
        );
    }
  });

  world.metadata.ecs.nextId = snapshot.nextId;
  world.metadata.playtime = snapshot.playtime;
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
