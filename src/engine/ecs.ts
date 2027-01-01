import { birth } from "./decisions";
import type { SimulationRole } from "./localHost";
import { writing } from "./changes";
import { nextDelay } from "./deadlines";
import { startSimulation } from "./simulation";
import { prepareNativeOrder } from "./nativeOrder";
import { spriteRef } from "../game/assets/spriteIds";
import type { LevelDestination } from "../game/levels/generation";
import { SPRITE, type Sprite, type SpriteRef } from "./components/sprite";
import { POSITION } from "./components/position";
import { registerEntity } from "./systems/map";
import {
  initializeParticleMotion,
  releaseMotion,
  updateParticleMotions,
  updateCameraMotion,
} from "./motion";
import { hasStates, SEQUENCABLE, SEQUENCABLE_ACTIVE } from "./components/sequencable";
import { BURNABLE, BURNABLE_COMBUSTED } from "./components/burnable";
import { DROPPABLE, DROPPABLE_PENDING } from "./components/droppable";
import { HARVESTABLE } from "./components/harvestable";
import { VANISHABLE } from "./components/vanishable";
import { PARTICLE } from "./components/particle";
import type { ListenerType, System } from "ecs";
import ECS from "./vendor/ecs";
import { entities, systems } from ".";
import { RENDERABLE } from "./components/renderable";
import { REFERENCE } from "./components/reference";
import { Entity, EntityId, ReferencedEntity, TypedEntity } from "./entities";
import { LEVEL, LevelName } from "./components/level";
import { getHasteInterval } from "./systems/movement";
import { initialDimensions } from "../renderers/interface/dimensions";
import { ECS_DEBUG, setIdentifier } from "./utils";

export type World = ReturnType<typeof createWorld>;

// The parts of our ECS fork read directly by the game and save serializer.
export type PatchedWorld = {
  ecs: World;
  nextId: number;
  entities: TypedEntity[];
  spatialChange?: (id: number, from: number | undefined, to: number | undefined) => void;
  publication?: (id: number, value: TypedEntity | null) => void;
  membership?: (id: number, value: TypedEntity | null) => void;
  entityIds: { get(entity: object): number | undefined };
  deferredRemovals: { entities: Set<TypedEntity> };
};

export default function createWorld(role: SimulationRole = "solo") {
  const world = ECS.createWorld() as unknown as PatchedWorld;

  let presentationId = -1;
  let provisionalId = -0x40000000;
  const createEntity = (): TypedEntity => {
    if (role !== "speculative" && !world.ecs?.metadata.presentation) return ECS.createEntity(world);
    world.ecs.metadata.region?.allocate();
    const ids = world as unknown as { nextId: number };
    const nextId = ids.nextId;
    ids.nextId = role === "speculative" ? provisionalId-- : presentationId--;
    const entity = ECS.createEntity(world);
    ids.nextId = nextId;
    return entity;
  };
  // recreate an entity with its previous ID, e.g. when loading a saved game
  const restoreEntity = (entityId: number): TypedEntity => {
    const nextId = world.nextId;
    world.nextId = entityId;
    const entity = ECS.createEntity(world);
    world.nextId = Math.max(nextId, entityId + 1);
    return entity;
  };
  const removeEntity = (entity: TypedEntity, deferredRemoval?: boolean) => {
    releaseMotion(ecs, entity);
    ECS.removeEntity(world, entity, deferredRemoval);
  };
  const getEntity = <C extends keyof Entity>(
    componentNames: C[], level?: LevelName
  ): TypedEntity<C> | undefined =>
    ECS.getEntity(world, [
      ...componentNames,
      level ?? world.ecs.metadata.gameEntity[LEVEL].name,
    ]) as TypedEntity<C> | undefined;
  const getEntityById = <I extends number>(entityId?: I) => {
    if (!entityId) return;

    world.ecs.metadata.region?.load(entityId);
    const entity = ECS.getEntityById(world, entityId) as
      | ReferencedEntity<I>
      | undefined;

    if (!entity) {
      if (ECS_DEBUG) {
        const message = `${JSON.stringify(entityId)}: Could not find entity!`;
        console.trace(Date.now(), message, entity);
      }
      return;
    }

    return entity;
  };
  const getEntityId = <E extends TypedEntity>(entity: E) =>
    ECS.getEntityId(world, entity) as EntityId<E>;
  const getEntities = <C extends keyof Entity>(
    componentNames: C[],
    listenerType?: ListenerType,
    listenerEntities?: { count: number; entries: Record<number, TypedEntity> }
  ) =>
    ECS.getEntities(
      world,
      [...componentNames, world.ecs.metadata.gameEntity[LEVEL].name],
      listenerType,
      listenerEntities
    ) as TypedEntity<C>[];

  const getMarkedEntities = <C extends keyof Entity, M extends keyof Entity>(
    components: C[], marker: M
  ) => ECS.getMarkedEntities(
    world, [...components, world.ecs.metadata.gameEntity[LEVEL].name], marker
  ) as Iterable<TypedEntity<C | M>>;

  const getEntityComponents = <C extends keyof Entity, E extends TypedEntity>(
    entity: E,
    componentNames: C[]
  ) => {
    for (const componentName of componentNames) {
      if (!entity[componentName]) {
        if (ECS_DEBUG) {
          const message = `${getEntityId(
            entity
          )}: Missing component "${componentName}"!`;
          console.trace(Date.now(), message, entity);
        }
        return;
      }
    }

    return entity as E & TypedEntity<C>;
  };

  const getEntityByIdAndComponents = <C extends keyof Entity, I extends number>(
    entityId: I | undefined = undefined,
    componentNames: C[]
  ) => {
    if (!entityId) return;

    const entity = getEntityById(entityId);

    if (!entity) return;

    return getEntityComponents(entity, componentNames);
  };

  const assertComponents = <C extends keyof Entity, E extends TypedEntity>(
    entity: E,
    componentNames: C[]
  ) => {
    for (const componentName of componentNames) {
      if (!entity[componentName]) {
        world.ecs.metadata.region?.missing(getEntityId(entity));
        const message = `${getEntityId(
          entity
        )}: Missing component "${componentName}"!`;
        if (ECS_DEBUG) console.info(Date.now(), "ASSERT", message, entity);
        throw new Error(`Assertion failed for entity with ID ${message}`);
      }
    }

    return entity as E & TypedEntity<C>;
  };

  const assertById = <I extends number>(entityId?: I) => {
    const entity = getEntityById(entityId);

    if (!entity) {
      world.ecs.metadata.region?.missing(entityId);
      const message = `${JSON.stringify(entityId)}: Could not find entity!`;
      if (ECS_DEBUG) console.info(Date.now(), "ASSERT", message, entity);
      throw new Error(`Assertion failed for entity with ID ${message}`);
    }

    return entity;
  };

  const assertByIdAndComponents = <C extends keyof Entity, I extends number>(
    entityId: I | undefined = undefined,
    componentNames: C[]
  ) => {
    const entity = getEntityById(entityId);

    if (!entity) {
      world.ecs.metadata.region?.missing(entityId);
      const message = `${JSON.stringify(entityId)}: Could not find entity!`;
      if (ECS_DEBUG) console.info(Date.now(), "ASSERT", message, entity);
      throw new Error(`Assertion failed for entity with ID ${message}`);
    }

    return assertComponents(entity, componentNames);
  };

  const addComponentToEntity = <C extends keyof Entity>(
    entity: TypedEntity,
    componentName: C,
    componentData: Entity[C]
  ) => {
    ECS.addComponentToEntity(
      world,
      entity,
      componentName,
      componentName === SPRITE
        ? spriteRef(componentData as SpriteRef)
        : componentData
    );
    if (componentName === "BEHAVIOUR" && entity.BEHAVIOUR && !entity.BEHAVIOUR.birth) {
      const identity = birth(ecs);
      if (identity) entity.BEHAVIOUR.birth = identity;
    }
    if (componentName === PARTICLE) initializeParticleMotion(ecs, entity);
    if (componentName === "EXERTABLE") ecs.metadata.pendingMagic = true;

    // Derive query markers from populated components, including restored saves.
    if (componentName === SEQUENCABLE && entity[SEQUENCABLE] && hasStates(entity[SEQUENCABLE]))
      ECS.addComponentToEntity(world, entity, SEQUENCABLE_ACTIVE, true);
    if (componentName === BURNABLE && entity[BURNABLE]?.combusted)
      ECS.addComponentToEntity(world, entity, BURNABLE_COMBUSTED, true);
    if (
      (componentName === HARVESTABLE && entity[HARVESTABLE]?.amount === 0) ||
      (componentName === DROPPABLE && entity[DROPPABLE]?.decayed) ||
      (componentName === VANISHABLE && entity[VANISHABLE]?.decayed)
    ) ECS.addComponentToEntity(world, entity, DROPPABLE_PENDING, true);
  };
  const removeComponentFromEntity = <C extends keyof Entity>(
    entity: TypedEntity<C>,
    componentName: C,
    deferredRemoval?: boolean
  ) =>
    ECS.removeComponentFromEntity(
      world,
      entity,
      componentName,
      deferredRemoval
    );

  // pass patched world to systems
  const addSystem: (system: (world: World) => System) => void = (system) =>
    ECS.addSystem(world, () => system(ecs));

  const update = (delta: number) => {
    world.ecs.metadata.elapsed += delta;
    world.ecs.metadata.renderTime = world.ecs.metadata.elapsed;
    if (world.ecs.metadata.gameEntity[LEVEL]?.name !== "LEVEL_MENU") {
      world.ecs.metadata.playtime += delta;
    }
    // Advance existing clocks before input systems inspect or reset them.
    // Sequences created in any phase of this event start at age zero.
    if (ecs.metadata.scheduled && delta > 0) {
      for (const owner of ecs.getMarkedEntities([SEQUENCABLE, RENDERABLE], SEQUENCABLE_ACTIVE))
        for (const state of Object.values(owner.SEQUENCABLE.states))
          if (state) writing(state).elapsed = Math.round((state.elapsed + delta) * 1000) / 1000;
    }
    ECS.update(world, delta);
    updateParticleMotions(ecs);
    updateCameraMotion(ecs);
    if (delta > 0 || world.ecs.metadata.scheduled) world.ecs.metadata.commit++;
  };
  const cleanup = ECS.cleanup.bind(ECS, world);

  const ecs = {
    createEntity,
    restoreEntity,
    removeEntity,
    getEntity,
    getEntityById,
    getEntityId,
    getEntityComponents,
    getEntities,
    getMarkedEntities,
    addComponentToEntity,
    removeComponentFromEntity,
    addSystem,
    nextDelay: (): number => nextDelay(ecs),
    update,
    cleanup,

    getEntityByIdAndComponents,
    assertById,
    assertComponents,
    assertByIdAndComponents,

    metadata: {
      role,
      region: undefined as import("./region").Region | undefined,
      gameEntity: {} as TypedEntity<"LEVEL" | "RENDERABLE" | "REFERENCE">,
      listeners: {} as Record<number, (reset?: boolean) => void>,
      sequenceEntity: {} as TypedEntity<"RENDERABLE" | "REFERENCE">,
      renderEntity: {} as TypedEntity<"RENDERABLE">,
      initial: true,
      // milliseconds spent in levels other than the menu
      playtime: 0,
      headless: false,
      scheduled: false,
      pendingMagic: false,
      dispatchInput: undefined as ((apply: () => void, ref?: import("./components/reference").Reference) => void) | undefined,
      presentation: false,
      ...startSimulation(),
      renderTime: 0,
      cameraTeleport: undefined as TypedEntity | undefined,
      occlusionGeneration: 0,
      visibleCells: new Set<number>(),
      // Client view ownership; undefined retains the single-player default.
      localPlayerId: undefined as number | undefined,
      network: undefined as
        | undefined
        | {
            local?: boolean;
            readonly loading?: LevelName;
            move: (
              orientations: import("./components/orientable").Orientation[]
            ) => void;
            action: (action: import("./network/input").InputAction) => void;
            pause: (paused: boolean) => void;
            render: (delta: number) => void;
            reconnect?: () => void;
          },
      connectServer: undefined as
        | undefined
        | ((address: string, username?: string) => void),
      listServers: () => [] as string[],
      eraseServer: (_address: string) => {},
      hasServerPlayer: (_address: string) => false,
      cancelServerJoin: () => {},
      leaveServer: () => {},
      serverError: "",
      serverAddress: "",
      serverCommand: undefined as
        | undefined
        | ((accountId: string, args: string[]) => string | undefined),
      chooseUsername: undefined as
        | undefined
        | ((accountId: string, username: string) => string | undefined),
      warpPlayer: undefined as
        | undefined
        | ((
            entityId: number,
            level: LevelName,
            classKey: import("../game/balancing/classes").ClassKey,
            hairColor: string,
            classUpdated: boolean
          ) => void),
      // stored game this world was loaded from or saved to
      saveId: undefined as string | undefined,
      readOnlySaves: false,
      loadGame: (saveId: string) => {},
      eraseGame: (saveId: string) => {},
      generateLevel: (destination: LevelDestination) => {},
      setLoading: undefined as ((line: Sprite[]) => void) | undefined,
      setFlipped: (flipped: boolean) => {},
      ecs: world,
      dimensions: initialDimensions,
      interact: {
        position: { x: 0, y: 0 },
        size: { x: 0, y: 0 },
        active: undefined as undefined | number,
        last: undefined as undefined | number,
        origin: { x: 0, y: 0 },
      },
    },
  };

  world.ecs = ecs;

  return ecs;
}

export const createLevel = (world: World, name: LevelName, size: number) => {
  world.metadata.cameraTeleport = undefined;
  world.metadata.visibleCells.clear();
  // create global render counter and reference frame
  world.metadata.gameEntity = entities.createGame(world, {
    [LEVEL]: {
      name,
      movementSeed: world.metadata.epoch >>> 0,
      map: {},
      size,
      walkable: [],
      biomes: [],
      cells: [],
      objects: [],
      cellPositions: {},
      initialized: [],
    },
    [RENDERABLE]: { generation: -1 },
    [REFERENCE]: {
      tick: getHasteInterval(world, 0),
      delta: 0,
      suspended: false,
      suspensionCounter: -1,
    },
  });

  // tag to itself
  world.addComponentToEntity(world.metadata.gameEntity, name, {});

  // to keep track of last generations of removed reference frame
  world.metadata.sequenceEntity = entities.createFrame(world, {
    [RENDERABLE]: { generation: 0 },
    [REFERENCE]: {
      tick: -1,
      delta: 0,
      suspended: false,
      suspensionCounter: -1,
    },
  });

  // keep track of changed terrain to rerender world but not retrigger systems
  world.metadata.renderEntity = entities.createCounter(world, {
    [RENDERABLE]: { generation: 0 },
  });
  setIdentifier(world, world.metadata.renderEntity, "renderer");

  return world.metadata.gameEntity;
};

export const createSystems = (world: World) => {
  // start ordered systems
  world.addSystem(systems.setupInitialize);
  world.addSystem(systems.setupTick);
  world.addSystem(systems.setupFreeze);
  world.addSystem(systems.setupAi);
  world.addSystem(() => ({ onUpdate: () => prepareNativeOrder(world) }));
  world.addSystem(systems.setupTrigger);
  world.addSystem(systems.setupPopup);
  world.addSystem(systems.setupFishing);
  world.addSystem(systems.setupVessel);
  world.addSystem(systems.setupBuild);
  world.addSystem(systems.setupHarvest);
  world.addSystem(systems.setupClick);
  world.addSystem(systems.setupCollect);
  world.addSystem(systems.setupConsume);
  world.addSystem(systems.setupPush);
  world.addSystem(systems.setupSpike);
  world.addSystem(systems.setupDamage);
  world.addSystem(systems.setupBallistics);
  world.addSystem(systems.setupHoming);
  world.addSystem(systems.setupMovement);
  world.addSystem(systems.setupEnter);
  world.addSystem(systems.setupBurn);
  world.addSystem(systems.setupAction);
  world.addSystem(systems.setupInteract);
  world.addSystem(systems.setupText);
  world.addSystem(systems.setupMagic);
  world.addSystem(systems.setupSequence);
  world.addSystem(systems.setupFocus);
  world.addSystem(systems.setupNeedle);
  world.addSystem(systems.setupFate);
  world.addSystem(systems.setupDrop);
  world.addSystem(systems.setupLeveling);
  world.addSystem(systems.setupImmersion);
  world.addSystem(systems.setupVisibility);
  world.addSystem(systems.setupRenderer);
  world.addSystem(systems.setupMap);
};

export const preloadLevel = (world: World) => {
  // Cleanup may have consumed creation events before the level was preloaded.
  const mapSystem = systems.setupMap(world);
  mapSystem.onUpdate(0);
  for (const entity of world.getEntities([POSITION]))
    registerEntity(world, entity);

  // run one full game tick
  world.metadata.ecs.ecs.update(0);
};
