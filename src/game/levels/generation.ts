import { getEntityEquipmentStats } from "../../engine/systems/damage";
import { spriteRef } from "../assets/spriteIds";
import { createRng } from "../math/rng";
import createWorld, { createLevel, World } from "../../engine/ecs";
import {
  createSnapshot,
  restoreSnapshot,
  WorldSnapshot,
} from "../../engine/snapshot";
import { ClassKey, getClassData } from "../balancing/classes";
import { LevelName, LEVEL } from "../../engine/components/level";
import { iterateMatrixFromCenter } from "../math/matrix";
import { isWalkable } from "../../engine/systems/movement";
import { openDoor } from "../../engine/systems/trigger";
import { add } from "../math/std";
import { worldLoading } from "../assets/loading";
import { landPets } from "../../engine/systems/vessel";
import { refreshOwnedPetStats } from "../../engine/systems/petCare";
import { TAMEABLE } from "../../engine/components/tameable";
import { BEHAVIOUR } from "../../engine/components/behaviour";
import { MOVABLE } from "../../engine/components/movable";
import { REFERENCE } from "../../engine/components/reference";
import { INVENTORY } from "../../engine/components/inventory";
import {
  SEQUENCABLE,
  SEQUENCABLE_ACTIVE,
  Sequencable,
  VisionSequence,
} from "../../engine/components/sequencable";
import { POSITION } from "../../engine/components/position";
import { VIEWABLE } from "../../engine/components/viewable";
import { SPAWNABLE } from "../../engine/components/spawnable";
import { ORIENTABLE } from "../../engine/components/orientable";
import { SPRITE, Sprite } from "../../engine/components/sprite";
import { STATS } from "../../engine/components/stats";
import { SWIMMABLE } from "../../engine/components/swimmable";
import { TypedEntity } from "../../engine/entities";
import {
  assertIdentifier,
  assertIdentifierAndComponents,
  getIdentifierAndComponents,
  TEST_MODE,
} from "../../engine/utils";
import {
  disposeEntity,
  getCell,
  unregisterEntity,
  disposeSequence,
  removeSequenceState,
  registerEntity,
} from "../../engine/systems/map";
import {
  getParticles,
  replaceSequence,
} from "../../engine/systems/sequence";
import { rerenderEntity } from "../../engine/systems/renderer";
import { getChangedClassStats } from "../../engine/systems/leveling";
import { calculateVision } from "../../engine/systems/visibility";
import { levelConfig } from ".";

export type LevelDestination = {
  level: LevelName;
  classKey?: ClassKey;
  hairColor?: string;
};
export type Destination = LevelDestination | { saveId: string };
export type GenerationRequest = LevelDestination & {
  source?: WorldSnapshot;
  seed?: number;
};
export type GenerationMessage =
  | { line: Sprite[] }
  | { snapshot: WorldSnapshot };

function* generateArrival(
  world: World,
  { level: levelName, classKey, hairColor }: LevelDestination
) {
  const entity = assertIdentifierAndComponents(world, "hero", [
    MOVABLE,
    SEQUENCABLE,
    VIEWABLE,
    POSITION,
    SPAWNABLE,
    ORIENTABLE,
    STATS,
    SPRITE,
    SWIMMABLE,
    "PLAYER",
  ]);
  const reference = world.assertByIdAndComponents(entity[MOVABLE].reference, [
    REFERENCE,
  ]);
  // tag hero and related entities to new world
  const { size, vision } = levelConfig[levelName];
  const light = calculateVision(vision);

  const inspectEntity = assertIdentifier(world, "inspect");
  const useEntity = assertIdentifier(world, "use");
  const spawnEntity = assertIdentifierAndComponents(world, "spawn", [POSITION]);
  const focusEntity = assertIdentifierAndComponents(world, "focus", [
    MOVABLE,
    SEQUENCABLE,
    POSITION,
  ]);
  const previous = world.metadata.gameEntity[LEVEL];
  const saved = world.getEntity([LEVEL, REFERENCE, "RENDERABLE"], levelName);
  if (previous.name === "LEVEL_MENU") {
    disposeSequence(world, entity, "quest");
  } else {
    previous.departure = {
      sequence: world.getEntityId(world.metadata.sequenceEntity),
      render: world.getEntityId(world.metadata.renderEntity),
      defeatedUnits: entity.PLAYER.defeatedUnits,
      quest: entity[SEQUENCABLE].states.quest,
      focus: focusEntity.FOCUSABLE,
      spawn: { ...entity[SPAWNABLE].position },
    };
    removeSequenceState(world, entity, "quest");
    for (const portal of world.getEntities([SEQUENCABLE, "TOOLTIP"])) {
      if (!portal[SEQUENCABLE].states.portal) continue;
      // The worker receives its snapshot before the departure sequence finishes.
      disposeSequence(world, portal, "portal");
      portal.TOOLTIP.dialogs = [];
      delete portal.TOOLTIP.override;
      portal.TOOLTIP.changed = true;
    }
  }
  if (focusEntity.FOCUSABLE) focusEntity.FOCUSABLE = {};
  const inventory = (entity[INVENTORY]?.items || []).map((id: number) =>
    world.assertById(id)
  );
  const entityFrames = Object.values(
    (entity[SEQUENCABLE].states || {}) as Sequencable["states"]
  ).map((state) => world.assertById(state.reference));
  const focusFrames = Object.values(
    (focusEntity[SEQUENCABLE].states || {}) as Sequencable["states"]
  ).map((state) => world.assertById(state.reference));
  if (entity.PLAYER?.mount) landPets(world, entity, entity[POSITION]);
  const pets = world
    .getEntities([TAMEABLE, POSITION, MOVABLE, SEQUENCABLE, BEHAVIOUR, INVENTORY])
    .filter((pet) => pet[TAMEABLE].owner === world.getEntityId(entity));
  const petBelongings = pets.flatMap((pet) => {
    for (const name of Object.keys(pet[SEQUENCABLE].states)) {
      disposeSequence(world, pet, name as keyof Sequencable["states"]);
    }
    pet[MOVABLE].orientations = [];
    delete pet[MOVABLE].pendingOrientation;
    return [pet[MOVABLE].reference, ...pet[INVENTORY].items].map((id) =>
      world.assertById(id)
    );
  });
  const transferredEntities = [
    entity,
    ...inventory,
    ...pets,
    ...petBelongings,
    inspectEntity,
    useEntity,
    spawnEntity,
    focusEntity,
    reference,
    ...getParticles(world, entity),
    ...entityFrames,
    ...getParticles(world, focusEntity),
    ...focusFrames,
  ];
  const unregisterTraveler = (target: TypedEntity) => {
    if (target[POSITION] && getCell(world, target[POSITION])[world.getEntityId(target)] === target)
      unregisterEntity(world, target);
  };
  transferredEntities.forEach((target) => {
    unregisterTraveler(target);
    world.addComponentToEntity(target, levelName, {});
    world.removeComponentFromEntity(
      target as TypedEntity<LevelName>,
      previous.name,
      false
    );
  });

  if (previous.name === "LEVEL_MENU")
    world.getEntities([]).forEach(target => disposeEntity(world, target));

  const departure = saved?.[LEVEL].departure;
  let level: World["metadata"]["gameEntity"];
  if (saved && departure) {
    yield worldLoading(levelConfig[levelName].name);
    level = world.metadata.gameEntity = saved;
    world.metadata.sequenceEntity = world.assertByIdAndComponents(departure.sequence, [REFERENCE, "RENDERABLE"]);
    world.metadata.renderEntity = world.assertByIdAndComponents(departure.render, ["RENDERABLE"]);
    entity.PLAYER.defeatedUnits = departure.defeatedUnits;
    if (departure.quest) {
      entity[SEQUENCABLE].states.quest = departure.quest;
      world.addComponentToEntity(entity, SEQUENCABLE_ACTIVE, true);
    }
    if (departure.focus) focusEntity.FOCUSABLE = departure.focus;
    delete saved[LEVEL].departure;
  } else {
    level = createLevel(world, levelName, size);
    yield* levelConfig[levelName].generator(world);
  }

  const portal = levelName === "LEVEL_GLACIER"
    ? getIdentifierAndComponents(world, "island_portal", [POSITION])
    : levelName === "LEVEL_ISLAND" && (departure || previous.name === "LEVEL_GLACIER")
    ? getIdentifierAndComponents(world, "glacier_portal", [POSITION])
    : levelName === "LEVEL_TUTORIAL" && previous.name !== "LEVEL_MENU"
    ? world.getEntity(["WARPABLE", POSITION])
    : undefined;
  if (portal) {
    if (levelName === "LEVEL_ISLAND") {
      const port = getIdentifierAndComponents(world, "glacier_port", ["LOCKABLE"]);
      if (port?.LOCKABLE.locked) openDoor(world, port);
    }
    if (levelName === "LEVEL_TUTORIAL" && !departure) {
      const lever = assertIdentifierAndComponents(world, "unlock_lever", ["CLICKABLE"]);
      lever.CLICKABLE.clicked = true;
    }
    const offset = levelName === "LEVEL_TUTORIAL"
      ? { x: 0, y: 1 } : { x: -1, y: 0 };
    const landing = add(portal[POSITION], offset);
    unregisterTraveler(entity);
    entity[POSITION] = landing;
    unregisterTraveler(spawnEntity);
    spawnEntity[POSITION] = departure?.spawn ?? { ...landing };
  }

  // Register the travelers on the new level. Pets follow through the portal a few ticks later.
  transferredEntities.forEach((target) => {
    if (!target[POSITION]) return;

    if (target[TAMEABLE] && target[BEHAVIOUR]) {
      unregisterTraveler(target);
      if (portal) {
        target[POSITION] = { ...portal[POSITION] };
        target[BEHAVIOUR].patterns = [
          { name: "wait", memory: { ticks: 2 } },
          { name: "pet", memory: { portal: { ...portal[POSITION] } } },
        ];
      } else {
        const spawn = entity[POSITION];
        target[POSITION] = iterateMatrixFromCenter(level[LEVEL].cells, spawn, (x, y) =>
          (x !== spawn.x || y !== spawn.y) && isWalkable(world, { x, y })
        ) ?? { ...spawn };
        target[BEHAVIOUR].patterns = [{ name: "pet", memory: {} }];
      }
    }
    registerEntity(world, target);
    rerenderEntity(world, target);
  });

  // reset hero
  const spawn = entity[POSITION];
  rerenderEntity(world, entity);
  focusEntity[MOVABLE].reference = world.getEntityId(level);
  entity[VIEWABLE].active = true;
  entity[SPAWNABLE].position = departure?.spawn ?? { ...spawn };
  entity[SPAWNABLE].light = light;
  entity[ORIENTABLE].facing = undefined;

  const { stats, sprite, swimming } = getClassData(
    classKey ?? entity[SPAWNABLE].classKey,
    hairColor ?? entity[SPAWNABLE].hairColor
  );

  if (hairColor) {
    entity[SPAWNABLE].hairColor = hairColor;
  }

  if (classKey) {
    entity[STATS] = TEST_MODE
      ? getChangedClassStats(entity[STATS], entity[SPAWNABLE].classKey, classKey, getEntityEquipmentStats(world, entity))
      : { ...stats, hp: stats.maxHp, mp: 0, xp: 0 };
    entity[SPAWNABLE].classKey = classKey;
    refreshOwnedPetStats(world, entity);
  }

  if (hairColor || classKey) {
    entity[SPRITE] = spriteRef(sprite);
    entity[SWIMMABLE] = { swimming: false, sprite: swimming };
  }

  replaceSequence<"vision", VisionSequence>(
    world,
    entity,
    "vision",
    "changeRadius",
    { light, fast: false }
  );
}

export function* generateLevel(
  request: GenerationRequest
): Generator<Sprite[], WorldSnapshot> {
  const world = request.source
    ? restoreSnapshot(request.source)
    : createWorld();
  if (request.source) {
    yield* generateArrival(world, request);
  } else {
    createLevel(world, request.level, levelConfig[request.level].size);
    yield* levelConfig[request.level].generator(world);
  }
  world.cleanup();
  return createSnapshot(world);
}

export const runGeneration = (
  request: GenerationRequest,
  send: (message: GenerationMessage) => void
) => {
  const random = Math.random;
  try {
    if (request.seed !== undefined) Math.random = createRng(request.seed);
    const steps = generateLevel(request);
    let step = steps.next();
    while (!step.done) {
      send({ line: step.value });
      step = steps.next();
    }
    send({ snapshot: step.value });
  } finally {
    Math.random = random;
  }
};
