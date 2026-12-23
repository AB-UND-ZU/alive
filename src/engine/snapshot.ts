import { SEQUENCABLE_ACTIVE } from "./components/sequencable";
import { BURNABLE_COMBUSTED } from "./components/burnable";
import { DROPPABLE_PENDING } from "./components/droppable";
import type {
  DiscoverySequence,
  InteractSequence,
} from "./components/sequencable";
import { isPresentationSequence } from "./presentation";
import { SEQUENCABLE } from "./components/sequencable";
import { LIQUID } from "./components/liquid";
import { RENDERABLE } from "./components/renderable";
import { REFERENCE } from "./components/reference";
import createWorld, { World } from "./ecs";
import type { Entity, TypedEntity } from "./entities";
import { LEVEL } from "./components/level";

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

export const createSnapshot = (
  world: World,
  network = false,
  selected?: Set<number>,
  viewer?: number
): WorldSnapshot => {
  const ecs = world.metadata.ecs;
  const copies = new Map<unknown, unknown>();
  const replace = (value: object) => {
    const entityId = ecs.entityIds.get(value);
    if (entityId) return { $entity: entityId } as EntityToken;
  };

  const omitted = new Set<number>();
  const cosmeticFrames = new Set<number>();
  const authoritativeFrames = new Set<number>();
  if (network)
    for (const entity of ecs.entities)
      for (const state of Object.values(
        (
          entity[SEQUENCABLE] as
            | import("./components/sequencable").Sequencable
            | undefined
        )?.states || {}
      )) {
        if (isPresentationSequence(entity as TypedEntity, state!)) {
          for (const id of Object.values(state!.particles)) omitted.add(id);
          cosmeticFrames.add(state!.reference);
        } else authoritativeFrames.add(state!.reference);
      }
  const entities: WorldSnapshot["entities"] = [];
  for (const entity of ecs.entities) {
    const id = world.getEntityId(entity as TypedEntity);
    const data = entity as TypedEntity;
    const owner = data.POPUP?.owner;
    const privatePopup = owner !== undefined && (data.POPUP?.source !== undefined ||
      (data.VIEWABLE?.owner === owner && !data.POPUP?.viewers));
    if (
      (selected && !selected.has(id)) ||
      ecs.deferredRemovals.entities.has(entity) ||
      omitted.has(id) ||
      (viewer !== undefined && privatePopup && owner !== viewer)
    )
      continue;

    const components: Record<string, unknown> = {};
    for (const componentName in entity) {
      if (componentName === SEQUENCABLE_ACTIVE || componentName === BURNABLE_COMBUSTED ||
          componentName === DROPPABLE_PENDING) continue;
      let value: unknown = entity[componentName as keyof Entity];
      if (network) {
        if (viewer !== undefined && componentName === "PLAYER" && data.PLAYER) {
          const { accountId, ...player } = data.PLAYER;
          value = viewer === id ? player : {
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
          value = {
            states: Object.fromEntries(
              Object.entries(states).map(([key, state]) => [
                key,
                isPresentationSequence(entity as TypedEntity, state!)
                  ? {
                      ...state,
                      started: state!.started,
                      elapsed: 0,
                      args: {
                        ...state!.initialArgs!,
                        ...(state!.name === "discoveryIdle"
                          ? { force: (state!.args as DiscoverySequence).force }
                          : {}),
                        ...(state!.name === "popupInteract"
                          ? { active: (state!.args as InteractSequence).active }
                          : {}),
                      },
                      particles: {},
                    }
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
        if (cosmeticFrames.has(id) && !authoritativeFrames.has(id)) {
          if (componentName === RENDERABLE) value = { generation: 0 };
          if (componentName === REFERENCE)
            value = { ...(value as object), delta: 0 };
        }
      }
      components[componentName] = copyValue(value, replace, copies);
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
      if (removed !== undefined && componentName === LEVEL && entity[LEVEL])
        Object.assign(entity[LEVEL], data);
      else if (componentName in entity)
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
