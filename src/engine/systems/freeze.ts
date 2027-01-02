import { writing } from "../changes";
import { spriteRef } from "../../game/assets/spriteIds";
import { World } from "../ecs";
import { Position, POSITION } from "../components/position";
import { RENDERABLE } from "../components/renderable";
import { REFERENCE } from "../components/reference";
import { FreezeSequence, SEQUENCABLE } from "../components/sequencable";
import { disposeEntity, getCellEntities, updateWalkable } from "./map";
import { createSequence } from "./sequence";
import { getSequence } from "./sequence";
import { ACTIONABLE } from "../components/actionable";
import { AFFECTABLE } from "../components/affectable";
import { Sprite, SPRITE } from "../components/sprite";
import { FREEZABLE } from "../components/freezable";
import { rerenderEntity } from "./renderer";
import { MOVABLE } from "../components/movable";
import addImmersible, {
  Immersible,
  IMMERSIBLE,
} from "../components/immersible";
import { requireComponent, hasComponent, TypedEntity } from "../entities";
import { TEMPO } from "../components/tempo";
import { getTempo, isWalkable } from "./movement";
import { Orientation, orientationPoints } from "../components/orientable";
import { add } from "../../game/math/std";
import { PLAYER } from "../components/player";
import { isDead } from "./damage";
import { getSwimmables } from "./immersion";
import { extinguishEntity } from "./burn";
import { queueMessage } from "../../game/assets/utils";
import { ice, jetty, snow, snowCover, waterDeep } from "../../game/assets/sprites";
import { colors } from "../../game/assets/colors";
import { getLockable } from "./action";
import { LOCKABLE } from "../components/lockable";
import { CLICKABLE } from "../components/clickable";
import { getFragment, isOpaque } from "./enter";
import { entities } from "..";
import { FOG } from "../components/fog";
import { getLiquids, updateShoreline } from "./water";
import { matrixFactory } from "../../game/math/matrix";
import { LEVEL } from "../components/level";
import { HARVESTABLE } from "../components/harvestable";
import { COVERABLE } from "../components/coverable";
import { isInPopup, isShowingPopup } from "./popup";
import { isMounting } from "./vessel";
import { play } from "../../game/sound";
import { DISPLACABLE } from "../components/displacable";
import { createText } from "../../game/assets/ui";
import { REFILLABLE } from "../components/refillable";
import { NPC } from "../components/npc";
import { BURNABLE } from "../components/burnable";
import { aspectRatio } from "../../renderers/interface/dimensions";

export const blocksIce = (world: World, position: Position) =>
  getCellEntities(world, position).some(
    (entity) =>
      hasComponent(entity, NPC) || hasComponent(entity, PLAYER) || isOpaque(world, entity)
  );

export const isFreezable = (world: World, entity: TypedEntity): entity is TypedEntity<"FREEZABLE"> =>
  hasComponent(entity, FREEZABLE);

export const getFreezables = (world: World, position: Position) =>
  getCellEntities(world, position).filter((entity) =>
    isFreezable(world, entity)
  ) as TypedEntity<"POSITION" | "FREEZABLE">[];

export const isFrozen = (world: World, entity: TypedEntity) =>
  entity[FREEZABLE]?.frozen || (entity[AFFECTABLE]?.freeze ?? 0) > 0;

export const getFrozen = (world: World, position: Position) =>
  getCellEntities(world, position).filter(
    (entity) => isFreezable(world, entity) && isFrozen(world, entity)
  ) as TypedEntity<"POSITION" | "FREEZABLE">[];

export const getUnfrozen = (world: World, position: Position) =>
  getCellEntities(world, position).filter(
    (entity) => isFreezable(world, entity) && !isFrozen(world, entity)
  ) as TypedEntity<"POSITION" | "FREEZABLE">[];

export const isSliding = (world: World, entity: TypedEntity) =>
  !!entity[MOVABLE]?.momentum;

export const isActionable = (world: World, entity: TypedEntity) =>
  hasComponent(entity, MOVABLE) &&
  entity[PLAYER]?.connected !== false &&
  !isDead(world, entity) &&
  !isFrozen(world, entity) &&
  !isSliding(world, entity);

export const isControllable = (world: World, entity: TypedEntity) =>
  isActionable(world, entity) &&
  !(isInPopup(world, entity) || isShowingPopup(world, entity));

export const isInteractable = (world: World, entity: TypedEntity) =>
  isControllable(world, entity) && !isMounting(world, entity);

const frozenSprites: Record<Immersible["type"], Sprite> = {
  water: ice,
};

// swap sprites when freezing
export const freezeTerrain = (world: World, entity: TypedEntity) => {
  if (isFrozen(world, entity))
    return entity;

  writing(requireComponent(entity, FREEZABLE)).frozen = true;
  writing(entity);
  entity[SPRITE] = spriteRef(
    frozenSprites[(entity[IMMERSIBLE] as Immersible).type]
  );

  // replace water with ice terrain
  if (entity[IMMERSIBLE] && entity[TEMPO]) {
    writing(entity[TEMPO]).amount = 0;

    world.removeComponentFromEntity(
      entity as TypedEntity<"IMMERSIBLE">,
      IMMERSIBLE,
      false
    );
    const position = requireComponent(entity, POSITION);
    const { x, y } = position;
    writing(world.metadata.gameEntity[LEVEL].cells[x])[y] = "ice";
    updateWalkable(world, position);
    updateShoreline(world, position);

    // delete any liquids
    const liquids = getLiquids(world, position);
    for (const liquidEntity of liquids) {
      disposeEntity(world, liquidEntity);
    }

    // Refresh immersion and the unit sprite after the terrain changes.
    const swimmables = getSwimmables(world, position);
    for (const swimmableEntity of swimmables) {
      rerenderEntity(world, swimmableEntity);
    }
  }

  rerenderEntity(world, entity);
  return entity;
};

// swap sprites when thawing
export const thawTerrain = (world: World, entity: TypedEntity) => {
  if (!isFrozen(world, entity)) return entity;

  writing(requireComponent(entity, FREEZABLE)).frozen = false;
  writing(entity);
  entity[SPRITE] = spriteRef(waterDeep);

  // replace ice with water terrain
  if (entity[TEMPO]) {
    writing(entity[TEMPO]).amount = -4;

    addImmersible(world, entity, { type: "water", deep: true });
    if (!entity[REFILLABLE]) world.addComponentToEntity(entity, REFILLABLE, { element: "water" });
    const position = requireComponent(entity, POSITION);
    const { x, y } = position;
    writing(world.metadata.gameEntity[LEVEL].cells[x])[y] = "water_deep";
    updateWalkable(world, position);
    updateShoreline(world, position);

    // Refresh immersion and the unit sprite after the terrain changes.
    const swimmables = getSwimmables(world, position);
    for (const swimmableEntity of swimmables) {
      rerenderEntity(world, swimmableEntity);
    }
  }

  // create smoke
  extinguishEntity(world, entity);

  rerenderEntity(world, entity);
};

export const getSlide = (
  world: World,
  entity: TypedEntity<"MOVABLE" | "POSITION">,
  position: Position,
  orientation?: Orientation
) => {
  const freezable = getFreezables(world, position)[0];
  const frozen = !entity[MOVABLE].flying && freezable && isFrozen(world, freezable);
  const lockable = getLockable(world, position);
  const walkthrough = lockable && lockable[LOCKABLE].type !== "gate";
  const sliding = frozen || walkthrough;

  const momentumOrientation =
    orientation || (entity[MOVABLE].momentum as Orientation | undefined);
  const targetMovable =
    sliding && momentumOrientation &&
    isWalkable(world, add(position, orientationPoints[momentumOrientation]));

  return { frozen, sliding, targetMovable };
};

export const freezeMomentum = (
  world: World,
  entity: TypedEntity<"MOVABLE" | "POSITION">,
  orientation?: Orientation
) => {
  const { frozen, sliding, targetMovable } = getSlide(world, entity, entity[POSITION], orientation);

  if (sliding && !entity[MOVABLE].momentum && targetMovable && orientation) {
    // let units slide
    writing(entity[MOVABLE]).momentum = orientation;
  } else if (
    (!sliding || !targetMovable) &&
    (entity[MOVABLE].momentum || !orientation)
  ) {
    // stop sliding
    writing(entity[MOVABLE]).momentum = undefined;
  }

  // freeze on ice
  if (frozen && entity[AFFECTABLE] && targetMovable) {
    if (entity[AFFECTABLE].freeze === 1 && entity[SEQUENCABLE]?.states.freeze) {
      // extend sequence rather than retriggering
      writing(entity[SEQUENCABLE].states.freeze).elapsed = 0;
    }
    writing(entity[AFFECTABLE]).freeze = Math.max(entity[AFFECTABLE].freeze, 1);
  }

  // ensure suspendable references keep on sliding
  const movableReference = world.assertByIdAndComponents(
    entity[MOVABLE].reference,
    [REFERENCE, RENDERABLE]
  );

  if (movableReference === world.metadata.gameEntity) return;

  if (
    entity[MOVABLE].momentum &&
    movableReference[REFERENCE].suspensionCounter === 0 &&
    (entity[PLAYER] || entity[DISPLACABLE])
  ) {
    writing(movableReference[REFERENCE]).suspensionCounter = -1;
  } else if (
    (entity[PLAYER] || entity[DISPLACABLE]) &&
    !entity[MOVABLE].momentum &&
    entity[MOVABLE].orientations.length === 0
  ) {
    writing(movableReference[REFERENCE]).suspensionCounter = 0;
  }
};

export const isSnowy = (world: World, position: Position) =>
  getCellEntities(world, position).some(
    (entity) => entity[COVERABLE]?.type === "snow"
  );

// Visit cell centers nearest the fire first, using the displayed character proportions.
const heatOffsets: Position[] = [];
const heatHalfWidths = [5, 5, 3, 1];
const distance = ({ x, y }: Position) => Math.hypot(x * aspectRatio, y);
for (let y = 1 - heatHalfWidths.length; y < heatHalfWidths.length; y++) {
  const halfWidth = heatHalfWidths[Math.abs(y)];
  for (let x = -halfWidth; x <= halfWidth; x++) heatOffsets.push({ x, y });
}
heatOffsets.sort((a, b) => distance(a) - distance(b));

export const isCampfireWarm = (world: World, position: Position) =>
  heatOffsets.some((offset) =>
    getCellEntities(world, add(position, offset)).some(
      (entity) =>
        entity[BURNABLE]?.eternal &&
        entity[BURNABLE].burning &&
        !entity[BURNABLE].simmer
    )
  );

export const meltCell = (world: World, position: Position) => {
  let melted = false;
  const cell = getCellEntities(world, position);
  for (const entity of cell) {
    if (entity[COVERABLE]?.type === "snow") {
      // Thawing the ice beneath snow already emits smoke.
      if (!melted && !cell.some((terrain) => terrain[FREEZABLE]?.frozen)) {
        extinguishEntity(world, entity);
      }
      disposeEntity(world, entity);
    } else if (entity[FREEZABLE]?.frozen) thawTerrain(world, entity);
    else continue;
    melted = true;
  }
  return melted;
};

export const meltNearCampfire = (world: World, position: Position) =>
  heatOffsets.some((offset) => meltCell(world, add(position, offset)));

export const snowFill = 0.4;
export const coverSnow = (
  world: World,
  position: Position,
  creation = false
) => {
  // check odds and don't repeat snow
  const willFreeze = getUnfrozen(world, position).length > 0;
  if (
    isSnowy(world, position) ||
    (getTempo(world, position) !== 0 && !willFreeze) ||
    blocksIce(world, position) ||
    isCampfireWarm(world, position) ||
    getLockable(world, position) ||
    getFragment(world, position)
  )
    return;

  if (!willFreeze && !creation) {
    // ensure distributed snow fill
    let fill = 0;
    for (let offsetX = -1; offsetX <= 1; offsetX += 1) {
      for (let offsetY = -1; offsetY <= 1; offsetY += 1) {
        const delta = { x: offsetX, y: offsetY };
        const targetPosition = add(position, delta);
        if (isSnowy(world, targetPosition)) {
          fill += 1;
        }
        if (fill / 9 > snowFill) return;
      }
    }
  }

  const covered = !creation || willFreeze || Math.random() <= snowFill
    ? applySnow(world, position)
    : undefined;

  if (creation && willFreeze && Math.random() <= snowFill) {
    applySnow(world, position);
  }
  return covered;
};

export const applySnow = (world: World, position: Position) => {
  const unfrozen = getUnfrozen(world, position);
  if (unfrozen.length > 0) {
    return unfrozen.map((entity) => freezeTerrain(world, entity))[0];
  }
  const overlay = getCellEntities(world, position).some(
    (entity) =>
      entity[FREEZABLE]?.frozen ||
      entity[SPRITE]?.id === jetty.id ||
      entity[HARVESTABLE]?.resource === "rubble"
  );

  return entities.createSnow(world, {
    [CLICKABLE]: { clicked: false, player: false },
    [FOG]: {
      visibility: "hidden",
      type: overlay ? "object" : "terrain",
    },
    [COVERABLE]: { type: "snow" },
    [POSITION]: position,
    [RENDERABLE]: { generation: 0 },
    [SPRITE]: overlay ? snowCover : snow,
  });
};

export const applySnowMap = (world: World) => {
  const size = world.metadata.gameEntity[LEVEL].size;
  matrixFactory(size, size, (x, y) => {
    coverSnow(world, { x, y });
  });
};

export default function setupFreeze(world: World) {
  let referenceGenerations = -1;
  if (world.metadata.regional) world.metadata.restoreClocks.push(() => { referenceGenerations = -1; });

  const onUpdate = (delta: number) => {
    const generation = world
      .getEntities([RENDERABLE, REFERENCE])
      .reduce((total, entity) => entity[RENDERABLE].generation + total, 0);

    if (referenceGenerations === generation) return;

    referenceGenerations = generation;

    for (const entity of world.getEntities([
      POSITION,
      AFFECTABLE,
      RENDERABLE,
      SEQUENCABLE,
    ])) {
      if (entity[AFFECTABLE].freeze === 0) continue;

      // freeze units
      if (!getSequence(world, entity, "freeze")) {
        createSequence<"freeze", FreezeSequence>(
          world,
          entity,
          "freeze",
          "unitFreeze",
          { total: entity[AFFECTABLE].freeze }
        );

        if (!entity[MOVABLE]?.momentum) {
          queueMessage(world, entity, {
            line: createText("FROZEN", colors.aqua),
            orientation: "up",
            fast: false,
            delay: 0,
          });
        }
      }

      if (entity[ACTIONABLE]) {
        writing(entity[ACTIONABLE]).spellTriggered = false;
        writing(entity[ACTIONABLE]).skillTriggered = false;
        writing(entity[ACTIONABLE]).interactTriggered = false;
      }

      if (entity[PLAYER]?.actionTriggered) {
        writing(entity[PLAYER]).actionTriggered = undefined;
        writing(entity[PLAYER]).tabTriggered = undefined;
        writing(entity[PLAYER]).contentTriggered = undefined;
        writing(entity[PLAYER]).offsetTriggered = undefined;
      }

      // prevent movements
      if (entity[MOVABLE]) {
        const entityReference = world.assertByIdAndComponents(
          entity[MOVABLE].reference,
          [RENDERABLE]
        )[RENDERABLE].generation;

        writing(entity[MOVABLE]).lastInteraction = entityReference;
        writing(entity[MOVABLE]).pendingOrientation = undefined;
      }
    }

    // remove snow
    for (const entity of world.getEntities([CLICKABLE, COVERABLE, POSITION])) {
      if (entity[COVERABLE].type === "snow" && entity[CLICKABLE].clicked) {
        play(world, entity, "snow");
        disposeEntity(world, entity);
      }
    }
  };

  return { onUpdate };
}
