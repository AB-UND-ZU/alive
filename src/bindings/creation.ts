import { customSprite, namedSprite, spriteRef } from "../game/assets/spriteIds";
import { isTouch } from "../renderers/interface/platform";
import { menuVersion } from "../game/assets/version";
import { getUpdates } from "../game/assets/updates";
import { entities, World } from "../engine";
import { ACTIONABLE } from "../engine/components/actionable";
import {
  AFFECTABLE,
  getEmptyAffectable,
} from "../engine/components/affectable";
import { ATTACKABLE } from "../engine/components/attackable";
import { BEHAVIOUR } from "../engine/components/behaviour";
import { BELONGABLE } from "../engine/components/belongable";
import addBurnable, { BURNABLE } from "../engine/components/burnable";
import { COLLECTABLE } from "../engine/components/collectable";
import { COLLIDABLE } from "../engine/components/collidable";
import { CONDITIONABLE } from "../engine/components/conditionable";
import { DISPLACABLE } from "../engine/components/displacable";
import { DROPPABLE } from "../engine/components/droppable";
import { ENTERABLE } from "../engine/components/enterable";
import { EQUIPPABLE } from "../engine/components/equippable";
import { FOCUSABLE } from "../engine/components/focusable";
import { Fog, FOG } from "../engine/components/fog";
import { FRAGMENT } from "../engine/components/fragment";
import { FREEZABLE } from "../engine/components/freezable";
import { IMMERSIBLE } from "../engine/components/immersible";
import { INVENTORY } from "../engine/components/inventory";
import { ITEM, Item, Material } from "../engine/components/item";
import { LAYER } from "../engine/components/layer";
import { BiomeName, LEVEL } from "../engine/components/level";
import { LIGHT } from "../engine/components/light";
import { LOCKABLE } from "../engine/components/lockable";
import { LOOTABLE } from "../engine/components/lootable";
import { MELEE } from "../engine/components/melee";
import { MOVABLE } from "../engine/components/movable";
import { IDENTIFIABLE } from "../engine/components/identifiable";
import { initializePet } from "../engine/systems/petCare";
import { NPC, NpcType, npcTypes } from "../engine/components/npc";
import {
  ORIENTABLE,
  Orientation,
  orientationPoints,
  orientations,
} from "../engine/components/orientable";
import { Position, POSITION } from "../engine/components/position";
import { RECHARGABLE } from "../engine/components/rechargable";
import { REFERENCE } from "../engine/components/reference";
import { RENDERABLE } from "../engine/components/renderable";
import {
  FocusSequence,
  FountainSequence,
  SEQUENCABLE,
  VortexSequence,
  LimbSequence,
} from "../engine/components/sequencable";
import { SPAWNABLE } from "../engine/components/spawnable";
import { SPIKABLE } from "../engine/components/spikable";
import { Sprite, SPRITE } from "../engine/components/sprite";
import { STATS } from "../engine/components/stats";
import { STRUCTURABLE } from "../engine/components/structurable";
import { SWIMMABLE } from "../engine/components/swimmable";
import { TEMPO } from "../engine/components/tempo";
import { TOOLTIP } from "../engine/components/tooltip";
import { TRACKABLE } from "../engine/components/trackable";
import { VIEWABLE } from "../engine/components/viewable";
import { WARPABLE } from "../engine/components/warpable";
import { requireComponent, TypedEntity } from "../engine/entities";
import { getLockable } from "../engine/systems/action";
import { defaultLight, roomLight, spawnLight } from "../engine/systems/consume";
import {
  createItemAsDrop,
  createItemInInventory,
} from "../engine/systems/drop";
import { getEnterable } from "../engine/systems/enter";
import { createHero } from "../engine/systems/fate";
import { blocksIce, applySnow } from "../engine/systems/freeze";
import { boatHaste, getHasteInterval } from "../engine/systems/movement";
import { createPopup, removePopup } from "../engine/systems/popup";
import { createSequence } from "../engine/systems/sequence";
import {
  assertIdentifier,
  getIdentifierAndComponents,
  setIdentifier,
  setPoi,
} from "../engine/utils";
import { colors, goldGolemColors } from "../game/assets/colors";
import {
  apple,
  banana,
  bandit,
  birch,
  blockDown,
  blockUp,
  bush,
  campfire,
  coconut,
  delay,
  diamondChest,
  enemySpawner,
  fire,
  fog,
  fountain,
  fountainCorner,
  fountainSide,
  fruit,
  granite,
  glacierGranite,
  grass,
  heart,
  herb,
  ice,
  ironMine,
  leaves,
  leverOn,
  mana,
  none,
  oakBurnt,
  palm1,
  palm2,
  palmBurnt1,
  palmBurnt2,
  path,
  portal,
  portalVortex,
  rock1,
  rock2,
  sand,
  shroom,
  stem,
  swirl,
  tree1,
  tree2,
  treeBurnt1,
  treeBurnt2,
  wall,
  waterShallow,
  leverOff,
  waterDeep,
  desertPalmBurnt1,
  desertPalmBurnt2,
  mapDiscovery,
  scout,
  oakStem,
  oakLeaves,
  oakMouth,
  wormMouthBody,
  ilex,
  interactBar,
  times,
  emptyFlask,
  oakBossUnit,
  healHit,
  stemRottenRight,
  branchRottenRight,
  leavesRottenRight,
  stemRottenLeft,
  leavesRottenLeft,
  branchRottenLeft,
  gravel1,
  goldMine,
  jetty,
  gravel2,
  beach,
  boat,
  mapBoat,
  tombstone1,
  tombstone2,
  soilWet,
  soil,
  chickFemale,
} from "../game/assets/sprites";
import {
  anvil,
  basementLeftInside,
  basementRightInside,
  fenceBurnt1,
  fenceBurnt2,
  house,
  houseDruid,
  houseSmith,
  houseLeft,
  houseRight,
  houseTrader,
  roof,
  roofDown,
  roofDownLeft,
  roofLeft,
  roofLeftUp,
  roofLeftUpInside,
  roofRight,
  roofRightDown,
  roofUp,
  roofUpInside,
  roofUpRight,
  roofUpRightInside,
  sign,
  wallInside,
  window,
  windowInside,
  fortressHouseRight,
  fortressHouseLeft,
  fortressBasementLeftInside,
  fortressBasementRightInside,
  fortressWallInside,
  fortressHouse,
  fortressWindowInside,
  fortressWindow,
  fortressRoof,
  fortressRoofLeft,
  fortressRoofRight,
  fortressRoofLeftUpInside,
  fortressRoofLeftUp,
  fortressRoofUpInside,
  fortressRoofUp,
  fortressRoofUpRightInside,
  fortressRoofUpRight,
  fortressRoofDownLeft,
  fortressRoofDown,
  fortressRoofRightDown,
  fortressHouseLeftInside,
  fortressHouseRightInside,
  bench,
  kettle,
  brokenPalisade1,
  brokenPalisade2,
  bedHeadLeft,
  bedHeadRight,
  bedEndRight,
  bedEndLeft,
  bedCenter,
  chairLeft,
  chairRight,
  table,
  fenceDoorBurnt,
  palisadeDoorBroken,
  iglooWall,
  iglooLeftInside,
  iglooRightInside,
  iglooDownInside,
  iglooUpInside,
  iglooRoofUp,
  iglooLeftUpInside,
  iglooRoofLeftUp,
  iglooUpRightInside,
  iglooRoofUpRight,
  iglooDownLeftInside,
  iglooRightDownInside,
} from "../game/assets/sprites/structures";
import {
  createItemName,
  createUnitName,
  frameWidth,
  getItemSprite,
  getItemBaseSprite,
  npcSequence,
} from "../game/assets/utils";
import { groundShadow, objectShadow, SHADOWABLE } from "../engine/components/shadowable";
import { getOrientedSprite, sleep1 } from "../game/assets/ui";
import {
  generateNpcData,
  generateUnitData,
  unitDefinitions,
  UnitKey,
} from "../game/balancing/units";
import {
  getOverlappingCell,
  iterateMatrix,
  mapMatrix,
  Matrix,
  setMatrix,
} from "../game/math/matrix";
import {
  add,
  angledOffset,
  choice,
  combine,
  copy,
  distribution,
  getDistance,
  normalize,
  Point,
  random,
  repeat,
  reversed,
  shuffle,
  signedDistance,
} from "../game/math/std";
import { iterations } from "../game/math/tracing";
import { CLICKABLE } from "../engine/components/clickable";
import { centerLayer, centerSprites } from "../game/assets/pixels";
import { getHelpTopics } from "../game/assets/help";
import { levelConfig } from "../game/levels";
import { CRAFTABLE } from "../engine/components/craftable";
import { banditCampBook } from "../game/levels/island/units";
import { Popup, POPUP } from "../engine/components/popup";
import { openDoor } from "../engine/systems/trigger";
import { craftingIngredients } from "../game/balancing/crafting";
import addHarvestable, { HARVESTABLE } from "../engine/components/harvestable";
import { getHarvestConfig } from "../game/balancing/harvesting";
import { SHOOTABLE } from "../engine/components/shootable";
import { VANISHABLE } from "../engine/components/vanishable";
import {
  addBackground,
  createButton,
  createDialog,
  createSpriteButton,
  createText,
  info,
  maxCountable,
  mergeSprites,
  minCountable,
  parseSprite,
  recolorSprite,
} from "../game/assets/ui";
import {
  barrierDoorOpen,
  entryClosed,
  fenceDoorOpen,
  palisadeDoorOpen,
} from "../game/assets/templates/units";
import { compass } from "../game/assets/templates/equipments";
import { flask, key } from "../game/assets/templates/items";
import { CASTABLE, getEmptyCastable } from "../engine/components/castable";
import { EXERTABLE } from "../engine/components/exertable";
import { getAbilityStats } from "../game/balancing/abilities";
import { BUMPABLE } from "../engine/components/bumpable";
import { PLAYER } from "../engine/components/player";
import { HOOKABLE } from "../engine/components/hookable";
import { FISHABLE } from "../engine/components/fishable";
import { disposeEntity, disposeSequence, getCellEntities, registerEntity } from "../engine/systems/map";
import { getSaveSummaries } from "../game/saves";
import { REFILLABLE } from "../engine/components/refillable";
import { brewingRecipes } from "../game/balancing/brewing";
import { BREWABLE } from "../engine/components/brewable";
import { FORGABLE } from "../engine/components/forgable";
import { MOUNTABLE } from "../engine/components/mountable";
import { habitatDistribution, habitatPopulationWeights, swimmingFish } from "../game/balancing/fishing";
import { REMAINABLE } from "../engine/components/remainable";
import { FARMABLE } from "../engine/components/farmable";
import { invertOrientation } from "../game/math/path";
import { isSubmerged } from "../engine/systems/immersion";

export const cellNames = [
  "air",
  "player",
  "water",
  "water_shallow",
  "water_deep",
  "sand",
  "beach",
  "path",
  "campfire",
  "bandit_camp",
  "full_bandit_camp",
  "jetty_horizontal",
  "jetty_vertical",
  "wood_frame",
  "air_frame",
  "iron_frame",
  "gold_frame",
  "water_frame",
  "diamond_frame",
  "iron_entry",
  "gold_entry",
  "water_entry",
  "granite",
  "glacier_granite",
  "portal",
  "iron_key",
  "igloo",
  "igloo_wall",
  "igloo_house_left",
  "igloo_house_right",
  "igloo_basement_left",
  "igloo_basement_right",
  "igloo_roof_left_up",
  "igloo_roof_up",
  "igloo_roof",
  "igloo_roof_up_right",
  "kettle",
  "help_sign",
  "bench",
  "anvil",
  "bed",
  "bed_left",
  "bed_right",
  "chair_left",
  "chair_right",
  "table",
  "house_left",
  "basement_left",
  "house_right",
  "basement_right",
  "wall",
  "wall_window",
  "house",
  "house_window",
  "roof",
  "roof_left",
  "roof_right",
  "roof_left_up",
  "roof_up",
  "roof_up_right",
  "roof_down_left",
  "roof_down",
  "roof_right_down",
  "fountain",
  "mountain",
  "ore",
  "iron",
  "gold",
  "stone",
  "rock",
  "tree",
  "glacier_tree",
  "fossil_tree",
  "fossil_stump",
  "birch",
  "apple",
  "leaves",
  "stem",
  "rotten_stem_left",
  "rotten_stem_right",
  "rotten_branch_left",
  "rotten_branch_right",
  "rotten_leaves_left",
  "rotten_leaves_right",
  "hedge",
  "bush",
  "grass",
  "cactus",
  "ice",
  "snow",
  "palm",
  "palm_fruit",
  "fence",
  "fence_door",
  "fence_door_path",
  "palisade_door",
  "palisade_door_path",
  "palisade",
  "barrier",
  "fire_entrance",
  "fruit",
  "wood",
  "berry",
  "flower",
  "leaf",
  "tumbleweed",
  "fish",
  "water_fish",
  "banana",
  "coconut",
  "pot",
  "pot_empty",
  "box",
  "box_empty",
  "habitat",
  "boat",
  "soil",
  "soil_wet",
  "stump",
  "glacier_stump",
  "post",
  "husk",
  "desert_husk",
  "fence_hinge",
  "palisade_hinge",
  "root",
  "rubble",
  "footing",
  "tombstone1",
  "tombstone2",
  "chicken",
  "chick_male",
  "chick_female",
  ...npcTypes,
] as const;
export type CellType = (typeof cellNames)[number];

const rottenTiles = new Map([
  stemRottenLeft, branchRottenLeft, leavesRottenLeft,
  stemRottenRight, branchRottenRight, leavesRottenRight,
].map(sprite => [sprite, namedSprite(`unit_${sprite.id}`, { ...sprite, name: "" })]));

const goldRock = recolorSprite(rock2, goldGolemColors, "gold_golem_rock");
const goldLimbRock = recolorSprite(rock1, goldGolemColors, "gold_golem_limb_rock");
const glacierBark = { [colors.maroon]: colors.silver };
const trees = [tree1, tree2];
export const glacierTrees = trees.map((tree) =>
  recolorSprite(tree, glacierBark, `glacier_${tree.id}`)
);

const fossilTrees = trees.map((tree) => recolorSprite(
  { ...tree, name: "Fossilized Tree" },
  { [colors.maroon]: colors.grey, [colors.green]: colors.white },
  `fossil_${tree.id}`
));

const stumps = [treeBurnt1, treeBurnt2];
export const glacierStumps = stumps.map((stump) =>
  recolorSprite(stump, glacierBark, `glacier_${stump.id}`)
);

const fossilStumps = stumps.map(stump => recolorSprite(
  { ...stump, name: "Fossilized Stump" },
  { [colors.maroon]: colors.grey, [colors.grey]: colors.white },
  `fossil_${stump.id}`
));

export function stumpFossilTree(world: World, position: Position) {
  const tree = getCellEntities(world, position).find(entity =>
    fossilTrees.some(sprite => sprite.id === entity.SPRITE?.id));
  if (!tree) return;
  const level = world.metadata.gameEntity[LEVEL];
  if (level.cells[position.x][position.y] === "fossil_tree")
    level.cells[position.x][position.y] = "fossil_stump";
  const visibility = tree.FOG?.visibility ?? "hidden";
  disposeEntity(world, tree, false);
  const stump = createCell(world, position, "fossil_stump", visibility, false).cell;
  registerEntity(world, world.assertComponents(stump, [POSITION]));
}

export const populateItems = (
  world: World,
  entity: TypedEntity<"INVENTORY" | "POSITION">,
  items: Omit<Item, "carrier">[],
  equip: boolean = true
) => {
  const created = [];
  for (const item of items) {
    if (item.weapon) {
      created.push(
        createItemInInventory(
          world,
          entity,
          entities.createSword,
          {
            [ITEM]: item,
            [ORIENTABLE]: {},
            [SEQUENCABLE]: { states: {} },
            [SPRITE]: getItemBaseSprite(item),
          },
          equip
        )
      );
    } else if (item.accessory === "compass") {
      created.push(
        createItemInInventory(
          world,
          entity,
          entities.createCompass,
          {
            [ITEM]: item,
            [ORIENTABLE]: {},
            [TRACKABLE]: {},
            [SEQUENCABLE]: { states: {} },
            [SPRITE]: getItemBaseSprite(item),
          },
          equip
        )
      );
    } else {
      created.push(
        createItemInInventory(
          world,
          entity,
          entities.createItem,
          {
            [ITEM]: item,
            [SPRITE]: getItemBaseSprite(item, equip ? "resource" : undefined),
          },
          equip
        )
      );
    }
  }

  return created;
};

export const populateInventory = (
  world: World,
  entity: TypedEntity<"INVENTORY" | "POSITION">,
  items: Omit<Item, "carrier" | "bound">[],
  equipments: Omit<Item, "carrier">[] = []
) => {
  populateItems(
    world,
    entity,
    items.map((item) => ({ ...item, bound: false })),
    false
  );
  populateItems(world, entity, equipments);
};

export const getWaterCell = (
  cellMatrix: Matrix<CellType>,
  x: number,
  y: number
): CellType => {
  const cell = cellMatrix[x][y];

  if (cell !== "water_deep") return cell;

  for (let offsetX = -1; offsetX <= 1; offsetX += 1) {
    for (let offsetY = -1; offsetY <= 1; offsetY += 1) {
      const neighbour = getOverlappingCell(
        cellMatrix,
        x + offsetX,
        y + offsetY
      );

      if (neighbour !== "water_deep" && neighbour !== "water_shallow") {
        return "water_shallow";
      }
    }
  }
  return cell;
};

export const smoothenWater = (cellMatrix: Matrix<CellType>): Matrix<CellType> =>
  mapMatrix(cellMatrix, (x, y, cell) => getWaterCell(cellMatrix, x, y));

export const smoothenSandColumn = (
  cellMatrix: Matrix<CellType>,
  biomeMatrix: Matrix<BiomeName>,
  x: number
) => {
  for (let y = 0; y < cellMatrix[x].length; y++) {
    if (!["water_shallow", "water_deep"].includes(cellMatrix[x][y])) continue;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        if (getOverlappingCell(cellMatrix, x + dx, y + dy) === "air")
          cellMatrix[x][y] = biomeMatrix[x][y] === "glacier" ? "ice" : "sand";
      }
    }
  }
};

export const smoothenBeaches = (cellMatrix: Matrix<CellType>, shoreOnAir = false) => {
  iterateMatrix(cellMatrix, (x, y, cell) => {
    if (cell !== "sand" && !(shoreOnAir && cell === "air")) return;

    for (let offsetX = -1; offsetX <= 1; offsetX += 1) {
      for (let offsetY = -1; offsetY <= 1; offsetY += 1) {
        const target = { x: x + offsetX, y: y + offsetY };
        const neighbour = getOverlappingCell(cellMatrix, target.x, target.y);

        if (["water_shallow", "water_deep"].includes(neighbour)) {
          setMatrix(cellMatrix, x, y, "beach");
          return;
        }
      }
    }
  });
  return cellMatrix;
};

export const assignBuilding = (
  world: World,
  position: Point,
  priority: number = 50
) => {
  const size = world.metadata.gameEntity[LEVEL].size;

  const buildingEntity = entities.createBuilding(world, {
    [FOG]: { visibility: "hidden", type: "terrain" },
    [POSITION]: copy(position),
    [RENDERABLE]: { generation: 0 },
    [STRUCTURABLE]: {},
    [VIEWABLE]: { active: false, priority },
  });
  const buildingId = world.getEntityId(buildingEntity);
  let doorEntity: TypedEntity | undefined;

  const fragmentEntities: TypedEntity[] = [];

  // find bottom edge of building
  let downCursor = copy(position);
  while (true) {
    const target = getEnterable(world, add(downCursor, { x: 0, y: 1 }));

    if (!target) break;

    downCursor = target[POSITION];
  }

  // find left edge of building
  let leftCursor = copy(downCursor);
  while (true) {
    const target = getEnterable(world, add(leftCursor, { x: -1, y: 0 }));

    if (!target) break;

    leftCursor = target[POSITION];
  }

  // find right edge of building
  let rightCursor = copy(downCursor);
  while (true) {
    const target = getEnterable(world, add(rightCursor, { x: 1, y: 0 }));

    if (!target) break;

    rightCursor = target[POSITION];
  }

  // fill square area of building
  let upCursor = add(rightCursor, { x: 0, y: 1 });
  while (true) {
    const fillPosition =
      signedDistance(upCursor.x, rightCursor.x, size) === 0
        ? { x: leftCursor.x, y: upCursor.y - 1 }
        : add(upCursor, { x: 1, y: 0 });
    const target = getEnterable(world, fillPosition);

    if (!target) break;

    upCursor = target[POSITION];
    fragmentEntities.push(target);

    // save door for convenience
    const door = getLockable(world, fillPosition);
    if (door) doorEntity = door;
  }

  for (const fragmentEntity of fragmentEntities) {
    world.addComponentToEntity(fragmentEntity, FRAGMENT, {
      structure: buildingId,
    });
  }

  return {
    building: buildingEntity,
    fragments: fragmentEntities,
    door: doorEntity,
  };
};

export const marchLinePredicate = (
  world: World,
  origin: Position,
  angle: number,
  distance: number,
  ratio: number,
  predicate: (x: number, y: number) => boolean
) => {
  const size = world.metadata.gameEntity[LEVEL].size;
  const startPoint = angledOffset(size, origin, angle, distance, ratio);
  let cursorPoint = startPoint;
  let cursorDistance = getDistance(startPoint, origin, size, ratio);
  const cursorStep = ratio;

  while (cursorPoint.x !== origin.x || cursorPoint.y !== origin.y) {
    if (predicate(cursorPoint.x, cursorPoint.y)) {
      return cursorPoint;
    }

    cursorDistance -= cursorStep;
    if (cursorDistance <= cursorStep) break;

    const nextCursor = angledOffset(size, origin, angle, cursorDistance, ratio);
    cursorPoint = combine(size, {
      x: Math.round(nextCursor.x),
      y: Math.round(nextCursor.y),
    });
  }
  return origin;
};

export const createNpc = (
  world: World,
  npcKey: NpcType,
  position: Position,
  identifier: string = npcKey
) => {
  const npcUnit = generateNpcData(npcKey, world.metadata.gameEntity[LEVEL].name);
  const npcEntity = entities.createVillager(world, {
    [ACTIONABLE]: {
      spellTriggered: false,
      skillTriggered: false,
      interactTriggered: false,
      toolEquipped: false,
    },
    [AFFECTABLE]: getEmptyAffectable(),
    [ATTACKABLE]: { scratchColor: npcUnit.scratch },
    [BEHAVIOUR]: { patterns: npcUnit.patterns },
    [BELONGABLE]: { faction: npcUnit.faction },
    [BUMPABLE]: { generation: 0 },
    [COLLECTABLE]: {},
    [DROPPABLE]: {
      decayed: false,
      evaporate: npcUnit.evaporate,
    },
    [EQUIPPABLE]: {},
    [FOG]: { visibility: "hidden", type: "unit" },
    [INVENTORY]: { items: [] },
    [LAYER]: {},
    [MELEE]: { hits: 0 },
    [MOVABLE]: {
      orientations: [],
      reference: world.getEntityId(world.metadata.gameEntity),
      spring: {
        duration: 200,
      },
      lastInteraction: 0,
      flying: false,
      swimming: false,
    },
    [NPC]: { type: npcUnit.type },
    [ORIENTABLE]: {},
    [POSITION]: copy(position),
    [REMAINABLE]: { cell: npcUnit.remains },
    [RENDERABLE]: { generation: 0 },
    [SEQUENCABLE]: { states: {} },
    [SHOOTABLE]: { shots: 0 },
    [SPRITE]: npcUnit.sprite,
    [SHADOWABLE]: npcUnit.shadow,
    [STATS]: npcUnit.stats,
    [SWIMMABLE]: { swimming: false },
    [TOOLTIP]: {
      dialogs: [],
      persistent: true,
      nextDialog: -1,
    },
  });
  populateInventory(world, npcEntity, npcUnit.items, npcUnit.equipments);
  setIdentifier(world, npcEntity, identifier);
  return npcEntity;
};

export const createChest = (
  world: World,
  unitKey: UnitKey,
  position: Position,
  items?: Omit<Item, "carrier" | "bound">[]
) => {
  const chestData = generateUnitData(unitKey);
  const chestEntity = entities.createChest(world, {
    [ATTACKABLE]: { scratchColor: chestData.scratch },
    [BELONGABLE]: { faction: chestData.faction },
    [DROPPABLE]: { decayed: false },
    [INVENTORY]: { items: [] },
    [FOG]: { visibility: "hidden", type: "object" },
    [LAYER]: {},
    [POSITION]: copy(position),
    [REMAINABLE]: { cell: chestData.remains },
    [RENDERABLE]: { generation: 0 },
    [SEQUENCABLE]: { states: {} },
    [SHOOTABLE]: { shots: 0 },
    [SPRITE]: chestData.sprite,
    [SHADOWABLE]: chestData.shadow,
    [STATS]: chestData.stats,
    [TOOLTIP]: { dialogs: [], persistent: false, nextDialog: -1 },
  });
  if (unitKey === "rotten") addBurnable(world, chestEntity);
  populateInventory(world, chestEntity, items || chestData.items);

  if (chestData.harvestable.maximum > 0) {
    world.addComponentToEntity(chestEntity, HARVESTABLE, chestData.harvestable);
  }

  return chestEntity;
};

export const createSign = (
  world: World,
  position: Position,
  lines: Sprite[][][],
  tabs: Popup["tabs"] = repeat("info", lines.length)
) => {
  const signData = generateUnitData("sign");
  const signEntity = entities.createSign(world, {
    [ATTACKABLE]: { scratchColor: signData.scratch },
    [BELONGABLE]: { faction: signData.faction },
    [BURNABLE]: {
      burning: false,
      eternal: false,
      simmer: false,
      decayed: false,
      combusted: false,
    },
    [DROPPABLE]: {
      decayed: false,
    },
    [FOG]: { visibility: "hidden", type: "object" },
    [HARVESTABLE]: signData.harvestable,
    [INVENTORY]: { items: [] },
    [LAYER]: {},
    [POSITION]: copy(position),
    [REMAINABLE]: {
      cell: "stump",
    },
    [RENDERABLE]: { generation: 0 },
    [SEQUENCABLE]: { states: {} },
    [SHOOTABLE]: { shots: 0 },
    [SPRITE]: signData.sprite,
    [SHADOWABLE]: signData.shadow,
    [STATS]: signData.stats,
    [TOOLTIP]: {
      dialogs: [],
      persistent: false,
      nextDialog: -1,
    },
  });
  populateInventory(world, signEntity, signData.items);
  return createPopup(world, signEntity, { lines, tabs });
};

export const flipArea = (
  area: string,
  vertical: boolean,
  horizontal: boolean
) => {
  const lines = area.split("\n");
  return [...(vertical ? reversed(lines) : lines)]
    .map((lineString) => {
      const line = lineString.split("");
      return [...(horizontal ? reversed(line) : line)].join("");
    })
    .join("\n");
};

export const insertArea = (
  world: World,
  area: string,
  xOffset: number,
  yOffset: number,
  override = false
) => {
  const areaRows = area.split("\n");
  const matrix = world.metadata.gameEntity[LEVEL].cells;
  const width = matrix.length;
  const height = matrix[0].length;

  areaRows.forEach((row, rowIndex) => {
    row.split("").forEach((cell, columnIndex) => {
      const x = normalize(columnIndex - (row.length - 1) / 2 + xOffset, width);
      const y = normalize(
        rowIndex - (areaRows.length - 1) / 2 + yOffset,
        height
      );

      if ((!override && cell === " ") || (override && cell === "?")) return;

      let entity = "air";
      if (cell === "█") entity = "mountain";
      else if (cell === "≈") entity = "water_deep";
      else if (cell === "~") entity = "water_shallow";
      else if (cell === "░") entity = "sand";
      else if (cell === "%") entity = "ice";
      else if (cell === "+") entity = "snow";
      else if (cell === "▒") entity = "path";
      else if (cell === "▓") entity = "block";
      else if (cell === "X") entity = "granite";
      else if (cell === "▄") entity = "block_down";
      else if (cell === "▀") entity = "block_up";
      else if (cell === "◙") entity = "iron_entry";
      else if (cell === "◘") entity = "ore_one";
      else if (cell === "∙") entity = "coin_one";
      else if (cell === "o") entity = "intro_pot";
      else if (cell === "φ") entity = "compass";
      else if (cell === "■") entity = "tutorial_box";
      else if (cell === "▬") entity = "boat";
      else if (cell === "#") entity = "tree";
      else if (cell === "¶") entity = "palm";
      else if (cell === "(") entity = "banana";
      else if (cell === "¥") entity = "desert_cactus";
      else if (cell === ">") entity = "rock";
      else if (cell === "^") entity = "desert_rock";
      else if (cell === "≡") entity = "wood_one";
      else if (cell === ".") entity = "apple";
      else if (cell === ";") entity = "mushroom";
      else if (cell === "☼") entity = "soil_wet";
      else if (cell === "ß") entity = "hedge";
      else if (cell === "&") entity = "path_hedge";
      else if (cell === "τ") entity = "bush";
      else if (cell === "ô") entity = "oak_bush";
      else if (cell === "'") entity = "berry_one";
      else if (cell === ",") entity = "grass";
      else if (cell === "·") entity = "flower_one";
      else if (cell === "♀") entity = "player";
      else if (cell === "÷") entity = "spawner";
      else if (cell === "◀") entity = "prism";
      else if (cell === "0") entity = "eye";
      else if (cell === "*") entity = "campfire";
      else if (cell === "!") entity = "iron_key";
      else if (cell === "¡") entity = "spawn_key";
      else if (cell === "x") entity = "fireplace";
      else if (cell === "Ω") entity = "dummy";
      else if (cell === "±") entity = "fence";
      else if (cell === "î") entity = "palisade";
      else if (cell === "ï") entity = "barrier";
      else if (cell === "=") entity = "fence_door";
      else if (cell === "├") entity = "house_left";
      else if (cell === "└") entity = "basement_left";
      else if (cell === "┤") entity = "house_right";
      else if (cell === "┘") entity = "basement_right";
      else if (cell === "┴") entity = "wall";
      else if (cell === "─") entity = "wall_window";
      else if (cell === "┼") entity = "house";
      else if (cell === "┬") entity = "house_window";
      else if (cell === "╬") entity = "roof";
      else if (cell === "╠") entity = "roof_left";
      else if (cell === "╣") entity = "roof_right";
      else if (cell === "╒") entity = "roof_left_up";
      else if (cell === "╦") entity = "roof_up";
      else if (cell === "╕") entity = "roof_up_right";
      else if (cell === "╞") entity = "roof_down_left";
      else if (cell === "╪") entity = "roof_down";
      else if (cell === "╡") entity = "roof_right_down";
      else if (cell === "ø") entity = "desert_tumbleweed";
      else if (cell === "c") entity = "chick";
      else if (cell === "\u03b1") entity = "water_fish";
      else if (cell === "m") entity = "menu_sign";
      else if (cell === "s") entity = "spawn_sign";
      else if (cell === "f") entity = "fruit_sign";
      else if (cell === "F") entity = "fruit_chest";
      else if (cell === "p") entity = "potion_sign";
      else if (cell === "P") entity = "potion_chest";
      else if (cell === "g") entity = "guide_sign";
      else if (cell === "G") entity = "guide_door";
      else if (cell === "N") entity = "nomad_door";
      else if (cell === "Y") entity = "chest_tower";
      else if (cell === "y") entity = "chest_tower_statue";
      else if (cell === "I") entity = "ilex_elite";
      else if (cell === "i") entity = "ilexChest";
      else if (cell === "O") entity = "oak_boss";
      else if (cell === "w") entity = "worm_sign";
      else if (cell === "W") entity = "worm_bait";
      else if (cell === "C") entity = "chest_boss";
      else if (cell === "∩") entity = "portal";
      else if (cell === "Π") entity = "continue_portal";
      else if (cell === "⌠") entity = "fountain";
      else if (cell === "1") entity = "1";
      else if (cell === "⅔") entity = "settings_music";
      else if (cell === "½") entity = "settings_sound";
      else if (cell === "¼") entity = "settings_controls";
      else if (cell === "¾") entity = "credits_sign";
      else if (cell === "⅓") entity = "updates_sign";
      else if (!override) {
        console.error(`Unrecognized cell: "${cell}"!`);
      }

      // TODO: properly type all cells
      matrix[x][y] = entity as CellType;
    });
  });
};

// the continue portal only opens with saved games to load
export const setContinuePortal = (
  world: World,
  portalEntity: TypedEntity,
  active: boolean
) => {
  const tooltip = requireComponent(portalEntity, TOOLTIP);
  tooltip.override = active ? undefined : "hidden";
  tooltip.changed = true;

  if (active === !!portalEntity[POPUP]) return;

  if (active) {
    createSequence<"vortex", VortexSequence>(
      world,
      portalEntity,
      "vortex",
      "vortexDots",
      { generation: 0 }
    );
    createPopup(world, portalEntity, { tabs: ["load"] });
  } else {
    disposeSequence(world, portalEntity, "vortex");
    removePopup(world, portalEntity);
  }
};

export const createWormBait = (
  world: World,
  position: Position,
  visibility: Fog["visibility"] = "hidden"
) => {
  const wormEntity = createCell(world, position, "dummy", visibility, false)
    .cell as TypedEntity<
    "STATS" | "SPRITE" | "BEHAVIOUR" | "BELONGABLE" | "POSITION"
  >;
  wormEntity[SPRITE] = spriteRef(getItemBaseSprite({ stackable: "worm" }));
  wormEntity[STATS].hp = 1;
  wormEntity[STATS].maxHp = 1;
  wormEntity[STATS].armor = 0;
  wormEntity[STATS].scale = 0;
  wormEntity[BEHAVIOUR].patterns = [{ name: "worm", memory: {} }];
  world.assertComponents(wormEntity, [MOVABLE])[MOVABLE].spring = {
    duration: 350,
  };
  world.assertComponents(wormEntity, [ORIENTABLE])[ORIENTABLE].facing =
    undefined;
  wormEntity[BELONGABLE].faction = "wild";
  world.assertComponents(wormEntity, [IDENTIFIABLE])[IDENTIFIABLE].name =
    "worm_bait";
  world.removeComponentFromEntity(
    wormEntity as TypedEntity<"HARVESTABLE">,
    HARVESTABLE
  );
  wormEntity[REMAINABLE] = {};
  for (const item of wormEntity[INVENTORY]?.items || []) {
    const drop = world.getEntityById(item);
    if (drop) world.removeEntity(drop);
  }
  if (wormEntity[INVENTORY]) wormEntity[INVENTORY].items = [];
  return wormEntity;
};

export const getPortalMapLines = () => [
  [],
  [],
  [],
  centerSprites(createText("ALIVE", colors.maroon), frameWidth - 2),
  centerSprites(
    [
      ...createText(`${"─".repeat(3)}-`, colors.grey),
      mergeSprites(portalVortex, portal),
    ],
    frameWidth - 2
  ),
  centerSprites(createText("─".repeat(5), colors.grey), frameWidth - 2),
  [],
  [],
  [...repeat(none, 16), sand],
  [
    none,
    getOrientedSprite(fountainCorner, "left"),
    getOrientedSprite(fountainSide, "up"),
    getOrientedSprite(fountainCorner, "up"),
    none,
    mergeSprites(portalVortex, portal),
    ...repeat(none, 9),
    ...repeat(sand, 2),
  ],
  [
    none,
    getOrientedSprite(fountainSide, "left"),
    mergeSprites(fountainCorner, fountain),
    getOrientedSprite(fountainSide, "right"),
    ...repeat(none, 4),
    mergeSprites(campfire, maxCountable(fire)),
    ...repeat(none, 3),
    ...repeat(sand, 5),
  ],
  [
    none,
    getOrientedSprite(fountainCorner, "down"),
    getOrientedSprite(fountainSide, "down"),
    getOrientedSprite(fountainCorner, "right"),
    ...repeat(none, 6),
    ...repeat(sand, 4),
    ...repeat(waterDeep, 3),
  ],
  [...repeat(none, 5), ...repeat(sand, 6), ...repeat(waterDeep, 6)],
  [...repeat(sand, 6), ...repeat(waterDeep, 11)],
  repeat(waterDeep, 17),
  [...repeat(waterDeep, 10), ...repeat(sand, 6), waterDeep],
  [
    ...repeat(waterDeep, 7),
    ...repeat(sand, 4),
    none,
    mergeSprites(portalVortex, portal),
    grass,
    tree1,
    sand,
    waterDeep,
  ],
  [
    ...repeat(waterDeep, 7),
    sand,
    palm1,
    palm2,
    sand,
    ...repeat(none, 2),
    bush,
    tree2,
    sand,
    waterDeep,
  ],
  [ice, ...repeat(waterDeep, 6), ...repeat(sand, 9), waterDeep],
  [...repeat(ice, 2), ...repeat(waterDeep, 11), ...repeat(sand, 3), waterDeep],
  [ice, ...repeat(glacierGranite, 11), ice, ...repeat(waterDeep, 4)],
  [
    ice,
    glacierGranite,
    gravel2,
    mergeSprites(gravel1, fossilTrees[0]),
    gravel2,
    gravel1,
    gravel2,
    gravel1,
    gravel2,
    mergeSprites(gravel1, fossilTrees[1]),
    gravel2,
    glacierGranite,
    ...repeat(ice, 2),
    ...repeat(waterDeep, 3),
  ],
  [
    ice,
    glacierGranite,
    gravel1,
    gravel2,
    gravel1,
    mergeSprites(gravel2, portalVortex, portal),
    gravel1,
    gravel2,
    mergeSprites(gravel1, bandit),
    mergeSprites(gravel2, diamondChest),
    gravel1,
    glacierGranite,
    ...repeat(ice, 3),
    ...repeat(waterDeep, 2),
  ],
  [
    ice,
    glacierGranite,
    gravel2,
    gravel1,
    mergeSprites(gravel2, fossilTrees[1]),
    gravel1,
    gravel2,
    gravel1,
    gravel2,
    gravel1,
    gravel2,
    glacierGranite,
    ...repeat(ice, 5),
  ],
  [ice, ...repeat(glacierGranite, 11), ...repeat(ice, 5)],
  repeat(ice, 17),
  repeat(ice, 17),
  repeat(ice, 17),
  repeat(ice, 17),
];

export const createCell = (
  world: World,
  position: Position,
  cell: string,
  visibility: Fog["visibility"],
  air = true,
  mobLoot?: { drops: Omit<Item, "carrier" | "bound">[]; weapon?: Material | false }
): { cell: TypedEntity; all: TypedEntity[] } => {
  const size = world.metadata.gameEntity[LEVEL].size;
  const x = normalize(position.x, size);
  const y = normalize(position.y, size);
  const all: TypedEntity[] = [];

  // track distribution of cell types
  world.metadata.gameEntity[LEVEL].cellPositions[cell] = (
    world.metadata.gameEntity[LEVEL].cellPositions[cell] || []
  ).concat([{ x, y }]);

  if (cell !== "" && air) {
    all.push(
      entities.createGround(world, {
        [FOG]: { visibility, type: "air" },
        [POSITION]: { x, y },
        [RENDERABLE]: { generation: 0 },
        [SPRITE]: fog,
      })
    );
  }

  if (!cell) {
    return { cell: all[0], all };
  } else if (cell === "player") {
    const hero = getIdentifierAndComponents(world, "hero", [
      POSITION,
      SPAWNABLE,
      PLAYER,
    ]);
    if (hero) {
      all.push(hero);
      hero[POSITION] = { x, y };
      hero[SPAWNABLE].position = { x, y };
      hero[PLAYER].defeatedUnits = {};
      const spawnEntity = assertIdentifier(world, "spawn");
      all.push(spawnEntity);
      spawnEntity[POSITION] = { x, y };
      return { cell: hero, all };
    }

    // create viewpoint for inspecting
    const inspectEntity = entities.createViewpoint(world, {
      [POSITION]: { x: 0, y: 0 },
      [RENDERABLE]: { generation: 0 },
      [VIEWABLE]: { active: false, priority: 90 },
    });
    all.push(inspectEntity);
    setIdentifier(world, inspectEntity, "inspect");

    // create viewpoint for use
    const useEntity = entities.createUse(world, {
      [FOG]: { type: "terrain", visibility: "visible", fixed: true },
      [POSITION]: { x: 0, y: 0 },
      [RENDERABLE]: { generation: 0 },
      [VIEWABLE]: { active: false, priority: 90 },
      [POPUP]: {
        active: false,
        verticalIndezes: [0, 0, 0, 0, 0, 0, 0, 0, 0],
        horizontalIndex: 0,
        selections: [[], [], [], [], [], [], [], [], []],
        viewpoint: world.getEntityId(inspectEntity),
        deals: [],
        ingredients: [],
        recipes: [],
        lines: [],
        targets: [],
        focuses: [],
        choices: [],
        tabs: [
          "use",
          "inspect",
          "gear",
          "equip",
          "stats",
          "map",
          "chat",
          "plant",
          "build",
        ],
      },
      [SEQUENCABLE]: { states: {} },
      [SPRITE]: none,
    });
    all.push(useEntity);
    setIdentifier(world, useEntity, "use");

    // set initial focus on hero
    const highlightEntity = entities.createHighlight(world, {
      [FOCUSABLE]: {},
      [MOVABLE]: {
        orientations: [],
        reference: world.getEntityId(world.metadata.gameEntity),
        spring: {
          duration: 500,
        },
        lastInteraction: 0,
        flying: false,
        swimming: false,
      },
      [ORIENTABLE]: {},
      [POSITION]: { x, y },
      [RENDERABLE]: { generation: 0 },
      [SEQUENCABLE]: { states: {} },
      [SPRITE]: none,
      [TRACKABLE]: {},
    });
    all.push(highlightEntity);
    createSequence<"focus", FocusSequence>(
      world,
      highlightEntity,
      "focus",
      "focusCircle",
      {}
    );
    setIdentifier(world, highlightEntity, "focus");

    // create spawn dummy to set needle target
    const spawnEntity = entities.createViewpoint(world, {
      [POSITION]: { x, y },
      [RENDERABLE]: { generation: 0 },
      [VIEWABLE]: { active: false, priority: 30 },
    });
    all.push(spawnEntity);
    setIdentifier(world, spawnEntity, "spawn");
    const heroEntity = createHero(world, {
      [POSITION]: copy(spawnEntity[POSITION]),
      [BELONGABLE]: { faction: "settler" },
      [SPAWNABLE]: {
        classKey: "scout",
        hairColor: colors.white,
        position: copy(spawnEntity[POSITION]),
        viewable: { active: true, priority: 10 },
        light: {
          ...(world.metadata.gameEntity[LEVEL].name === "LEVEL_MENU"
            ? spawnLight
            : ["LEVEL_TUTORIAL", "LEVEL_GLACIER"].includes(world.metadata.gameEntity[LEVEL].name)
            ? roomLight
            : defaultLight),
        },
      },
    });
    all.push(heroEntity);
    return { cell: heroEntity, all };
  } else if (cell === "mountain") {
    const { harvestable } = getHarvestConfig("mountain");
    const mountainEntity = entities.createMountain(world, {
      [COLLIDABLE]: {},
      [DROPPABLE]: { decayed: false },
      [FOG]: { visibility, type: "terrain" },
      [HARVESTABLE]: harvestable,
      [POSITION]: { x, y },
      [SPRITE]: wall,
      [LIGHT]: { brightness: 0, darkness: 1, visibility: 0 },
      [REMAINABLE]: { cell: "rubble" },
      [RENDERABLE]: { generation: 0 },
      [SEQUENCABLE]: { states: {} },
    });
    all.push(mountainEntity);
    return { cell: mountainEntity, all };
  } else if (cell === "fossil_tree") {
    const tree = entities.createTerrain(world, {
      [COLLIDABLE]: {},
      [FOG]: { visibility, type: "object" },
      [POSITION]: { x, y },
      [RENDERABLE]: { generation: 0 },
      [SPRITE]: choice(...fossilTrees),
    });
    all.push(tree);
    return { cell: tree, all };
  } else if (cell === "granite" || cell === "glacier_granite") {
    const mountainEntity = entities.createGranite(world, {
      [COLLIDABLE]: {},
      [FOG]: { visibility, type: "terrain" },
      [POSITION]: { x, y },
      [SPRITE]: cell === "granite" ? granite : glacierGranite,
      [LIGHT]: { brightness: 0, darkness: 1, visibility: 0 },
      [RENDERABLE]: { generation: 0 },
    });
    all.push(mountainEntity);
    return { cell: mountainEntity, all };
  } else if (cell === "rock" || cell === "desert_rock") {
    if (cell === "desert_rock") {
      const { harvestable: sandHarvestable } = getHarvestConfig("sand");
      all.push(
        entities.createPaving(world, {
          [DROPPABLE]: { decayed: false },
          [HARVESTABLE]: sandHarvestable,
          [FOG]: { visibility, type: "terrain" },
          [POSITION]: { x, y },
          [RENDERABLE]: { generation: 0 },
          [SEQUENCABLE]: { states: {} },
          [SPRITE]: sand,
          [TEMPO]: { amount: -2 },
        })
      );
    }

    const rock = (["rock1", "rock2"] as const)[random(0, 1)];
    const { items, sprite, stats, faction, scratch, harvestable } =
      generateUnitData(rock);
    const rockEntity = entities.createDeposit(world, {
      [ATTACKABLE]: { scratchColor: scratch },
      [BELONGABLE]: { faction },
      [BUMPABLE]: { generation: 0 },
      [COLLIDABLE]: {},
      [DROPPABLE]: {
        decayed: false,
      },
      [FOG]: { visibility, type: "object" },
      [HARVESTABLE]: harvestable,
      [INVENTORY]: { items: [] },
      [POSITION]: { x, y },
      [RENDERABLE]: { generation: 0 },
      [SEQUENCABLE]: { states: {} },
      [SPRITE]: sprite,
      [SHADOWABLE]: groundShadow,
      [STATS]: stats,
    });
    all.push(rockEntity);
    populateInventory(world, rockEntity, items);
    return { cell: rockEntity, all };
  } else if (cell === "iron") {
    const { harvestable } = getHarvestConfig("iron");
    const mineEntity = entities.createMine(world, {
      [COLLIDABLE]: {},
      [DROPPABLE]: { decayed: false },
      [FOG]: { visibility, type: "terrain" },
      [HARVESTABLE]: harvestable,
      [LIGHT]: { brightness: 0, darkness: 1, visibility: 0 },
      [POSITION]: { x, y },
      [REMAINABLE]: { cell: "rubble" },
      [RENDERABLE]: { generation: 0 },
      [SEQUENCABLE]: { states: {} },
      [SPRITE]: ironMine,
    });
    all.push(mineEntity);
    return { cell: mineEntity, all };
  } else if (cell === "gold") {
    const { harvestable } = getHarvestConfig("gold");
    const mineEntity = entities.createMine(world, {
      [COLLIDABLE]: {},
      [DROPPABLE]: { decayed: false },
      [FOG]: { visibility, type: "terrain" },
      [HARVESTABLE]: harvestable,
      [LIGHT]: { brightness: 0, darkness: 1, visibility: 0 },
      [POSITION]: { x, y },
      [REMAINABLE]: { cell: "rubble" },
      [RENDERABLE]: { generation: 0 },
      [SEQUENCABLE]: { states: {} },
      [SPRITE]: goldMine,
    });
    all.push(mineEntity);
    return { cell: mineEntity, all };
  } else if (cell === "ore" || cell === "ore_one") {
    const { harvestable } = getHarvestConfig("mountain");
    const oreEntity = entities.createOre(world, {
      [COLLIDABLE]: {},
      [DROPPABLE]: { decayed: false },
      [FOG]: { visibility, type: "terrain" },
      [HARVESTABLE]: harvestable,
      [INVENTORY]: { items: [] },
      [LIGHT]: { brightness: 0, darkness: 1, visibility: 0 },
      [LOOTABLE]: { disposable: false },
      [POSITION]: { x, y },
      [REMAINABLE]: { cell: "rubble" },
      [RENDERABLE]: { generation: 0 },
      [SEQUENCABLE]: { states: {} },
      [SPRITE]: wall,
    });
    all.push(oreEntity);
    populateInventory(
      world,
      oreEntity,
      [],
      [
        {
          amount: cell === "ore" ? distribution(80, 15, 5) + 1 : 1,
          stackable: "ore",
          bound: false,
        },
      ]
    );
    return { cell: oreEntity, all };
  } else if (cell === "stone") {
    const stoneEntity = createItemAsDrop(world, { x, y }, entities.createItem, {
      [ITEM]: {
        stackable: "ore",
        amount: 1,
        bound: false,
      },
      [SPRITE]: getItemBaseSprite({ stackable: "ore" }),
    });
    all.push(stoneEntity);
    return { cell: stoneEntity, all };
  } else if (["block", "block_down", "block_up"].includes(cell)) {
    if (cell === "block" || cell === "block_down") {
      all.push(
        entities.createBlock(world, {
          [CLICKABLE]: { clicked: false, player: true },
          [COLLIDABLE]: {},
          [FOG]: { visibility, type: "object" },
          [POSITION]: { x, y },
          [SPRITE]: blockDown,
          [RENDERABLE]: { generation: 0 },
        })
      );
    }
    if (cell === "block" || cell === "block_up") {
      all.push(
        entities.createBlock(world, {
          [CLICKABLE]: { clicked: false, player: true },
          [COLLIDABLE]: {},
          [FOG]: { visibility, type: "object" },
          [POSITION]: { x, y },
          [SPRITE]: blockUp,
          [RENDERABLE]: { generation: 0 },
        })
      );
    }
    return { cell: all[0], all };
  } else if (cell === "beach" || cell === "desert" || cell === "sand") {
    const { harvestable } = getHarvestConfig(
      cell === "beach" ? "beach" : "sand"
    );
    const tileEntity = entities.createPaving(world, {
      [DROPPABLE]: { decayed: false },
      [HARVESTABLE]: harvestable,
      [FOG]: { visibility, type: "terrain" },
      [POSITION]: { x, y },
      [RENDERABLE]: { generation: 0 },
      [SEQUENCABLE]: { states: {} },
      [SPRITE]: cell === "beach" ? beach : sand,
      [TEMPO]: { amount: -2 },
    });
    all.push(tileEntity);
    return { cell: tileEntity, all };
  } else if (cell === "soil" || cell === "soil_wet") {
    const soilEntity = entities.createSoil(world, {
      [FARMABLE]: { watered: cell === "soil_wet" },
      [POSITION]: copy(position),
      [RENDERABLE]: { generation: 0 },
      [SEQUENCABLE]: { states: {} },
      [SPRITE]: cell === "soil_wet" ? soilWet : soil,
    });
    all.push(soilEntity);
    return { cell: soilEntity, all };
  } else if (cell === "path") {
    const { harvestable } = getHarvestConfig("path");
    const pavingEntity = entities.createPaving(world, {
      [DROPPABLE]: { decayed: false },
      [HARVESTABLE]: harvestable,
      [FOG]: { visibility, type: "terrain" },
      [POSITION]: { x, y },
      [RENDERABLE]: { generation: 0 },
      [SEQUENCABLE]: { states: {} },
      [SPRITE]: path,
      [TEMPO]: { amount: 3 },
    });
    all.push(pavingEntity);
    return { cell: pavingEntity, all };
  } else if (cell === "jetty_horizontal" || cell === "jetty_vertical") {
    const tileEntity = entities.createDecoration(world, {
      [FOG]: { visibility, type: "terrain" },
      [ORIENTABLE]: { facing: cell === "jetty_vertical" ? "up" : "right" },
      [POSITION]: { x, y },
      [RENDERABLE]: { generation: 0 },
      [SPRITE]: jetty,
    });
    all.push(tileEntity);
    return { cell: tileEntity, all };
  } else if (
    cell === "water_shallow" ||
    cell === "water_deep" ||
    cell === "water"
  ) {
    const deep =
      cell === "water_deep" ||
      (cell === "water" && isSubmerged(world, { x, y }));
    const waterEntity = entities.createWater(world, {
      [FOG]: { visibility, type: "terrain" },
      [FREEZABLE]: { frozen: false },
      [IMMERSIBLE]: { type: "water", deep },
      [POSITION]: { x, y },
      [REFILLABLE]: { element: "water" },
      [RENDERABLE]: { generation: 0 },
      [SPRITE]: deep ? waterDeep : waterShallow,
      [TEMPO]: { amount: -4 },
    });
    all.push(waterEntity);
    return { cell: waterEntity, all };
  } else if (
    (cell === "ice" || cell === "snow") &&
    blocksIce(world, position)
  ) {
    return { cell: all[0], all };
  } else if (cell === "ice") {
    const iceEntity = entities.createIce(world, {
      [FOG]: { visibility, type: "terrain" },
      [FREEZABLE]: { frozen: true },
      [POSITION]: { x, y },
      [RENDERABLE]: { generation: 0 },
      [SPRITE]: ice,
      [TEMPO]: { amount: 0 },
    });
    all.push(iceEntity);
    return { cell: iceEntity, all };
  } else if (cell === "snow") {
    const snowEntity = applySnow(world, { x, y });
    all.push(snowEntity);
    return { cell: snowEntity, all };
  } else if (cell === "wood" || cell === "wood_one") {
    const woodEntity = createItemAsDrop(world, { x, y }, entities.createItem, {
      [ITEM]: {
        stackable: "stick",
        amount: cell === "wood_one" ? 1 : distribution(80, 15, 5) + 1,
        bound: false,
      },
      [SPRITE]: getItemBaseSprite({ stackable: "stick" }, "resource"),
    });
    all.push(woodEntity);
    if (cell === "wood_one")
      setIdentifier(world, world.assertById(woodEntity[ITEM].carrier), cell);
    return { cell: woodEntity, all };
  } else if (cell === "fruit" || cell === "apple") {
    if (random(0, 1) === 0 || cell === "apple") {
      const { harvestable } = getHarvestConfig("tree");
      const treeEntity = entities.createOrganic(world, {
        [BUMPABLE]: { generation: 0 },
        [BURNABLE]: {
          burning: false,
          eternal: false,
          simmer: false,
          combusted: false,
          decayed: false,
        },
        [COLLIDABLE]: {},
        [DROPPABLE]: { decayed: false },
        [FOG]: { visibility, type: "object" },
        [HARVESTABLE]: harvestable,
        [POSITION]: { x, y },
        [SPRITE]: tree2,
        [REMAINABLE]: { cell: "stump" },
        [RENDERABLE]: { generation: 0 },
        [SEQUENCABLE]: { states: {} },
      });
      all.push(treeEntity);

      const fruitEntity = entities.createLoot(world, {
        [FOG]: { visibility, type: "object" },
        [INVENTORY]: { items: [] },
        [LAYER]: {},
        [LOOTABLE]: { disposable: true },
        [POSITION]: { x, y },
        [SEQUENCABLE]: { states: {} },
        [SPRITE]: tree2,
        [SWIMMABLE]: { swimming: false },
        [RENDERABLE]: { generation: 0 },
      });
      all.push(fruitEntity);
      populateInventory(
        world,
        fruitEntity,
        [],
        [
          {
            amount: 1,
            stackable: "apple",
            bound: false,
          },
        ]
      );
      return { cell: fruitEntity, all };
    }

    const fruitEntity = createItemAsDrop(
      world,
      { x, y },
      entities.createItem,
      {
        [ITEM]: {
          amount: 1,
          stackable: "shroom",
          bound: false,
        },
        [SPRITE]: getItemBaseSprite({ stackable: "shroom" }),
      },
      false
    );
    all.push(fruitEntity);
    return { cell: fruitEntity, all };
  } else if (cell === "mushroom") {
    const mushroomEntity = createItemAsDrop(
      world,
      { x, y },
      entities.createItem,
      {
        [ITEM]: {
          stackable: "shroom",
          amount: 1,
          bound: false,
        },
        [SPRITE]: getItemBaseSprite({ stackable: "shroom" }, "resource"),
      }
    );
    all.push(mushroomEntity);
    return { cell: mushroomEntity, all };
  } else if (cell === "stem" || cell === "leaves") {
    const existingCell = getCellEntities(world, { x, y })[0];
    if (existingCell) {
      return { cell: existingCell, all: [] };
    }

    const { harvestable } = getHarvestConfig("oak");
    const leavesY = cell === "stem" ? normalize(y - 1, size) : y;
    const rootY = cell === "stem" ? y : normalize(y + 1, size);
    const rootEntity = entities.createRoot(world, {
      [BUMPABLE]: { generation: 0 },
      [BURNABLE]: {
        burning: false,
        eternal: false,
        simmer: false,
        combusted: false,
        decayed: false,
      },
      [COLLIDABLE]: {},
      [DROPPABLE]: { decayed: false },
      [FOG]: { visibility, type: "object" },
      [FRAGMENT]: { structure: -1 },
      [HARVESTABLE]: harvestable,
      [POSITION]: { x, y: rootY },
      [REMAINABLE]: { cell: "root" },
      [RENDERABLE]: { generation: 0 },
      [SEQUENCABLE]: { states: {} },
      [SPRITE]: stem,
      [STRUCTURABLE]: {},
    });
    all.push(rootEntity);
    const rootId = world.getEntityId(rootEntity);
    rootEntity[FRAGMENT].structure = rootId;

    const leavesEntity = entities.createLeaves(world, {
      [BUMPABLE]: { generation: 0 },
      [BURNABLE]: {
        burning: false,
        eternal: false,
        simmer: false,
        combusted: false,
        decayed: false,
      },
      [FOG]: { visibility, type: "object" },
      [FRAGMENT]: { structure: rootId },
      [COLLIDABLE]: {},
      [POSITION]: { x, y: leavesY },
      [SEQUENCABLE]: { states: {} },
      [SPRITE]: leaves,
      [RENDERABLE]: { generation: 0 },
    });
    all.push(leavesEntity);

    return { cell: leavesEntity, all };
  } else if (
    [
      "rotten_stem_left",
      "rotten_stem_right",
      "rotten_branch_left",
      "rotten_branch_right",
      "rotten_leaves_left",
      "rotten_leaves_right",
    ].includes(cell)
  ) {
    const existingCell = getCellEntities(world, { x, y })[0];
    if (existingCell) {
      return { cell: existingCell, all: [] };
    }
    const rottenX = ["rotten_stem_right", "rotten_leaves_left"].includes(cell)
      ? 0
      : ["rotten_branch_left", "rotten_branch_right"].includes(cell)
      ? -1
      : -2;
    const rottenSprites = [
      "rotten_stem_right",
      "rotten_branch_right",
      "rotten_leaves_right",
    ].includes(cell)
      ? [stemRottenRight, branchRottenRight, leavesRottenRight]
      : [leavesRottenLeft, branchRottenLeft, stemRottenLeft];

    rottenSprites.forEach((sprite, offsetX) => {
      const rottenEntity = createChest(world, "rotten", {
        x: normalize(x + offsetX + rottenX, size),
        y,
      });
      rottenEntity[SPRITE] = spriteRef(rottenTiles.get(sprite)!);
      all.push(rottenEntity);
    });
    return { cell: all[0], all };
  } else if (cell === "tree" || cell === "glacier_tree" || cell === "birch") {
    const variants = cell === "glacier_tree" ? glacierTrees : trees;
    const { harvestable } = getHarvestConfig(cell);
    const treeEntity = entities.createOrganic(world, {
      [BUMPABLE]: { generation: 0 },
      [BURNABLE]: {
        burning: false,
        eternal: false,
        simmer: false,
        combusted: false,
        decayed: false,
      },
      [COLLIDABLE]: {},
      [DROPPABLE]: { decayed: false },
      [FOG]: { visibility, type: "object" },
      [HARVESTABLE]: harvestable,
      [POSITION]: { x, y },
      [SPRITE]: cell === "birch" ? birch : variants[distribution(50, 50)],
      [REMAINABLE]: { cell: cell === "tree" ? "stump" : "glacier_stump" },
      [RENDERABLE]: { generation: 0 },
      [SEQUENCABLE]: { states: {} },
    });
    all.push(treeEntity);
    return { cell: treeEntity, all };
  } else if (
    cell === "palm" ||
    cell === "palm_fruit" ||
    cell === "banana" ||
    cell === "coconut"
  ) {
    const [stack, palm] = (
      [
        ["coconut", palm1],
        ["banana", palm2],
      ] as const
    )[cell === "banana" ? 1 : cell === "coconut" ? 0 : random(0, 1)];

    const { harvestable } = getHarvestConfig("palm");
    const palmEntity = entities.createOrganic(world, {
      [BUMPABLE]: { generation: 0 },
      [BURNABLE]: {
        burning: false,
        eternal: false,
        simmer: false,
        combusted: false,
        decayed: false,
      },
      [COLLIDABLE]: {},
      [DROPPABLE]: { decayed: false },
      [FOG]: { visibility, type: "object" },
      [HARVESTABLE]: harvestable,
      [POSITION]: { x, y },
      [SPRITE]: palm,
      [REMAINABLE]: { cell: cell === "palm" ? "husk" : "desert_husk" },
      [RENDERABLE]: { generation: 0 },
      [SEQUENCABLE]: { states: {} },
    });
    all.push(palmEntity);

    if (cell === "palm_fruit" || cell === "banana" || cell === "coconut") {
      const fruitEntity = entities.createLoot(world, {
        [FOG]: { visibility, type: "object" },
        [INVENTORY]: { items: [] },
        [LAYER]: {},
        [LOOTABLE]: { disposable: true },
        [POSITION]: { x, y },
        [SEQUENCABLE]: { states: {} },
        [SPRITE]: palm,
        [SWIMMABLE]: { swimming: false },
        [RENDERABLE]: { generation: 0 },
      });
      all.push(fruitEntity);
      populateInventory(
        world,
        fruitEntity,
        [],
        [
          {
            amount: 1,
            stackable: stack,
            bound: false,
          },
        ]
      );
    }

    return { cell: palmEntity, all };
  } else if (cell === "hedge" || cell === "path_hedge") {
    const { items, sprite, stats, faction, scratch, harvestable } =
      generateUnitData((["hedge1", "hedge2"] as const)[random(0, 1)]);
    const hedgeEntity = entities.createPlant(world, {
      [ATTACKABLE]: { scratchColor: scratch },
      [BELONGABLE]: { faction },
      [BUMPABLE]: { generation: 0 },
      [BURNABLE]: {
        burning: false,
        eternal: false,
        simmer: false,
        combusted: false,
        decayed: false,
      },
      [DROPPABLE]: { decayed: false },
      [FOG]: { visibility, type: "object" },
      [HARVESTABLE]: harvestable,
      [INVENTORY]: { items: [] },
      [POSITION]: { x, y },
      [RENDERABLE]: { generation: 0 },
      [SEQUENCABLE]: { states: {} },
      [SHOOTABLE]: { shots: 0 },
      [SPRITE]: sprite,
      [SHADOWABLE]: objectShadow,
      [STATS]: stats,
    });
    all.push(hedgeEntity);
    populateInventory(world, hedgeEntity, items);

    if (cell === "path_hedge") {
      const { harvestable } = getHarvestConfig("path");
      all.push(
        entities.createPaving(world, {
          [DROPPABLE]: { decayed: false },
          [HARVESTABLE]: harvestable,
          [FOG]: { visibility, type: "terrain" },
          [POSITION]: { x, y },
          [RENDERABLE]: { generation: 0 },
          [SEQUENCABLE]: { states: {} },
          [SPRITE]: path,
          [TEMPO]: { amount: 3 },
        })
      );
    }
    return { cell: hedgeEntity, all };
  } else if (cell === "tumbleweed" || cell === "desert_tumbleweed") {
    if (cell === "desert_tumbleweed") {
      const { harvestable: sandHarvestable } = getHarvestConfig("sand");
      all.push(
        entities.createPaving(world, {
          [DROPPABLE]: { decayed: false },
          [HARVESTABLE]: sandHarvestable,
          [FOG]: { visibility, type: "terrain" },
          [POSITION]: { x, y },
          [RENDERABLE]: { generation: 0 },
          [SEQUENCABLE]: { states: {} },
          [SPRITE]: sand,
          [TEMPO]: { amount: -2 },
        })
      );
    }

    const { items, sprite, stats, faction, patterns, scratch } =
      generateUnitData("tumbleweed");
    const tumbleweedEntity = entities.createTumbleweed(world, {
      [ATTACKABLE]: { scratchColor: scratch },
      [BEHAVIOUR]: { patterns },
      [BELONGABLE]: { faction },
      [BUMPABLE]: { generation: 0 },
      [BURNABLE]: {
        burning: false,
        eternal: false,
        simmer: false,
        combusted: false,
        decayed: false,
      },
      [DROPPABLE]: { decayed: false },
      [FOG]: { visibility, type: "unit" },
      [INVENTORY]: { items: [] },
      [MOVABLE]: {
        orientations: [],
        reference: world.getEntityId(world.metadata.gameEntity),
        spring: {
          duration: 200,
        },
        lastInteraction: 0,
        flying: true,
        swimming: false,
      },
      [ORIENTABLE]: {},
      [POSITION]: { x, y },
      [RENDERABLE]: { generation: 0 },
      [SEQUENCABLE]: { states: {} },
      [SHOOTABLE]: { shots: 0 },
      [SPRITE]: sprite,
      [SHADOWABLE]: groundShadow,
      [STATS]: stats,
    });
    all.push(tumbleweedEntity);
    populateInventory(world, tumbleweedEntity, items);
    return { cell: tumbleweedEntity, all };
  } else if (
    cell === "bush" ||
    cell === "oak_bush" ||
    cell === "berry" ||
    cell === "berry_one"
  ) {
    const { harvestable } = getHarvestConfig("bush");
    const bushEntity = entities.createWeeds(world, {
      [BURNABLE]: {
        burning: false,
        eternal: false,
        simmer: false,
        combusted: false,
        decayed: false,
      },
      [DROPPABLE]: { decayed: false },
      [FOG]: { visibility, type: "object" },
      [HARVESTABLE]: harvestable,
      [POSITION]: { x, y },
      [SPRITE]: bush,
      [RENDERABLE]: { generation: 0 },
      [SEQUENCABLE]: { states: {} },
    });
    all.push(bushEntity);

    if (cell === "oak_bush") {
      setIdentifier(world, bushEntity, "oak:bush");
    }

    if (cell === "berry" || cell === "berry_one") {
      const berryItem = createItemAsDrop(
        world,
        { x, y },
        entities.createItem,
        {
          [ITEM]: {
            stackable: "berry",
            amount: cell === "berry" ? distribution(80, 15, 5) + 1 : 1,
            bound: false,
          },
          [SPRITE]: getItemBaseSprite({ stackable: "berry" }, "resource"),
        },
        false
      );
      all.push(berryItem);
      return { cell: world.assertById(berryItem[ITEM].carrier), all };
    }
    return { cell: bushEntity, all };
  } else if (cell === "grass" || cell === "flower" || cell === "flower_one") {
    const { harvestable } = getHarvestConfig("grass");
    const grassEntity = entities.createWeeds(world, {
      [BURNABLE]: {
        burning: false,
        eternal: false,
        simmer: false,
        combusted: false,
        decayed: false,
      },
      [DROPPABLE]: { decayed: false },
      [FOG]: { visibility, type: "object" },
      [HARVESTABLE]: harvestable,
      [POSITION]: { x, y },
      [SPRITE]: grass,
      [RENDERABLE]: { generation: 0 },
      [SEQUENCABLE]: { states: {} },
    });
    all.push(grassEntity);
    if (cell === "flower" || cell === "flower_one") {
      const flowerItem = createItemAsDrop(
        world,
        { x, y },
        entities.createItem,
        {
          [ITEM]: {
            stackable: "flower",
            amount: cell === "flower" ? distribution(80, 15, 5) + 1 : 1,
            bound: false,
          },
          [SPRITE]: getItemBaseSprite({ stackable: "flower" }, "resource"),
        },
        false
      );
      all.push(flowerItem);
      return { cell: world.assertById(flowerItem[ITEM].carrier), all };
    }
    return { cell: grassEntity, all };
  } else if (cell === "tombstone1" || cell === "tombstone2") {
    const remainsSprite: Record<typeof cell, Sprite> = {
      tombstone1,
      tombstone2,
    };
    const remainsEntity = entities.createGround(world, {
      [FOG]: { visibility, type: "object" },
      [POSITION]: { x, y },
      [SPRITE]: remainsSprite[cell],
      [RENDERABLE]: { generation: 0 },
    });
    all.push(remainsEntity);
    return { cell: remainsEntity, all };
  } else if (
    cell === "stump" ||
    cell === "glacier_stump" ||
    cell === "fossil_stump" ||
    cell === "husk" ||
    cell === "desert_husk" ||
    cell === "post" ||
    cell === "root" ||
    cell === "footing" ||
    cell === "rubble" ||
    cell === "fence_hinge" ||
    cell === "palisade_hinge"
  ) {
    const kind = cell === "glacier_stump" || cell === "fossil_stump" ? "stump" : cell;
    const { harvestable } = getHarvestConfig(
      kind === "fence_hinge" || kind === "palisade_hinge" ? "hinge" : kind
    );
    const remainsSprite: Record<typeof kind, Sprite> = {
      stump: choice(...(cell === "fossil_stump" ? fossilStumps : cell === "glacier_stump" ? glacierStumps : stumps)),
      husk: choice(palmBurnt1, palmBurnt2),
      desert_husk: choice(desertPalmBurnt1, desertPalmBurnt2),
      post: choice(fenceBurnt1, fenceBurnt2),
      root: oakBurnt,
      footing: choice(brokenPalisade1, brokenPalisade2),
      fence_hinge: fenceDoorBurnt,
      palisade_hinge: palisadeDoorBroken,
      rubble: [gravel1, gravel2][(x + y) % 2],
    };
    const remainsEntity = entities.createRemains(world, {
      [DROPPABLE]: { decayed: false },
      [FOG]: { visibility, type: cell === "rubble" ? "terrain" : "object" },
      [HARVESTABLE]: harvestable,
      [POSITION]: { x, y },
      [SPRITE]: remainsSprite[kind],
      [SHADOWABLE]: objectShadow,
      [RENDERABLE]: { generation: 0 },
      [SEQUENCABLE]: { states: {} },
    });
    all.push(remainsEntity);
    return { cell: remainsEntity, all };
  } else if (cell === "leaf") {
    const leafItem = createItemAsDrop(world, { x, y }, entities.createItem, {
      [ITEM]: {
        stackable: "leaf",
        amount: distribution(80, 15, 5) + 1,
        bound: false,
      },
      [SPRITE]: getItemBaseSprite({ stackable: "leaf" }, "resource"),
    });
    all.push(leafItem);
    return { cell: world.assertById(leafItem[ITEM].carrier), all };
  } else if (cell === "coin_one") {
    const coinItem = createItemAsDrop(world, { x, y }, entities.createItem, {
      [ITEM]: {
        stackable: "coin",
        amount: 1,
        bound: false,
      },
      [SPRITE]: getItemBaseSprite({ stackable: "coin" }, "resource"),
    });
    all.push(coinItem);
    setIdentifier(world, world.assertById(coinItem[ITEM].carrier), "coin");
    return { cell: coinItem, all };
  } else if (cell === "cactus" || cell === "desert_cactus") {
    if (cell === "desert_cactus") {
      const { harvestable: sandHarvestable } = getHarvestConfig("sand");
      all.push(
        entities.createPaving(world, {
          [DROPPABLE]: { decayed: false },
          [HARVESTABLE]: sandHarvestable,
          [FOG]: { visibility, type: "terrain" },
          [POSITION]: { x, y },
          [RENDERABLE]: { generation: 0 },
          [SEQUENCABLE]: { states: {} },
          [SPRITE]: sand,
          [TEMPO]: { amount: -2 },
        })
      );
    }

    const { sprite, stats, faction, items, scratch, harvestable } =
      generateUnitData((["cactus1", "cactus2"] as const)[random(0, 1)]);
    const cactusEntity = entities.createCactus(world, {
      [ATTACKABLE]: { scratchColor: scratch },
      [BELONGABLE]: { faction },
      [BUMPABLE]: { generation: 0 },
      [BURNABLE]: {
        burning: false,
        eternal: false,
        simmer: false,
        combusted: false,
        decayed: false,
      },
      [DROPPABLE]: { decayed: false },
      [FOG]: { visibility, type: "object" },
      [HARVESTABLE]: harvestable,
      [INVENTORY]: { items: [] },
      [POSITION]: { x, y },
      [REMAINABLE]: {},
      [RENDERABLE]: { generation: 0 },
      [SEQUENCABLE]: { states: {} },
      [SHOOTABLE]: { shots: 0 },
      [SPIKABLE]: { damage: stats.power },
      [SPRITE]: sprite,
      [SHADOWABLE]: groundShadow,
      [STATS]: stats,
    });
    all.push(cactusEntity);
    populateInventory(world, cactusEntity, items);
    return { cell: cactusEntity, all };
  } else if (
    cell === "wood_door" ||
    cell === "guide_door" ||
    cell === "nomad_door" ||
    cell === "earth_door" ||
    cell === "iron_door" ||
    cell === "gold_door"
  ) {
    const material =
      cell === "earth_door"
        ? undefined
        : cell === "iron_door"
        ? "iron"
        : cell === "gold_door"
        ? "gold"
        : "wood";
    const element = cell === "earth_door" ? "earth" : undefined;
    const sprite = getItemSprite(
      { materialized: "door", material, element },
      "resource"
    );

    const doorEntity = entities.createDoor(world, {
      [ENTERABLE]: { sprite },
      [FOG]: { visibility, type: "float" },
      [LIGHT]: { brightness: 0, darkness: 1, visibility: 0 },
      [LOCKABLE]: {
        locked: true,
        material,
        element,
        sprite: getItemSprite({ materialized: "door", material, element }),
        type: "door",
      },
      [POSITION]: { x, y },
      [RENDERABLE]: { generation: 0 },
      [SEQUENCABLE]: { states: {} },
      [SPRITE]: sprite,
      [TOOLTIP]: {
        dialogs: [],
        persistent: false,
        nextDialog: 0,
      },
    });
    all.push(doorEntity);
    if (["guide_door", "nomad_door"].includes(cell)) {
      setIdentifier(world, doorEntity, cell);
    }
    return { cell: doorEntity, all };
  } else if (
    cell === "wood_port" ||
    cell === "fire_port" ||
    cell === "iron_port" ||
    cell === "air_frame" ||
    cell === "iron_frame" ||
    cell === "gold_frame" ||
    cell === "water_frame" ||
    cell === "diamond_frame" ||
    cell === "wood_frame"
  ) {
    const type = cell.endsWith("_frame") ? "frame" : "port";
    const element = cell === "fire_port" ? "fire" :
      cell === "air_frame" ? "air" : cell === "water_frame" ? "water" : undefined;
    const material = element ? undefined :
      cell === "iron_port" || cell === "iron_frame" ? "iron" :
      cell === "diamond_frame" ? "diamond" : cell === "gold_frame" ? "gold" : "wood";
    const sprite = getItemSprite(
      { materialized: type, material, element },
      "resource"
    );
    const doorEntity = entities.createDoor(world, {
      [ENTERABLE]: { sprite },
      [FOG]: { visibility, type: "float" },
      [LIGHT]: { brightness: 0, darkness: 1, visibility: 0 },
      [LOCKABLE]: {
        locked: true,
        material,
        element,
        sprite: getItemSprite({ materialized: type, material, element }),
        type,
      },
      [POSITION]: { x, y },
      [RENDERABLE]: { generation: 0 },
      [SEQUENCABLE]: { states: {} },
      [SPRITE]: sprite,
      [TOOLTIP]: {
        dialogs: [],
        persistent: false,
        nextDialog: 0,
      },
    });
    all.push(doorEntity);
    return { cell: doorEntity, all };
  } else if (
    cell === "entry" ||
    cell === "wood_entry" ||
    cell === "iron_entry" ||
    cell === "gold_entry" ||
    cell === "water_entry"
  ) {
    const element = cell === "water_entry" ? "water" : undefined;
    const material = element ? undefined : cell === "gold_entry" ? "gold" :
      cell === "iron_entry" ? "iron" : "wood";
    const entryEntity = entities.createEntry(world, {
      [FOG]: { visibility, type: "float" },
      [LIGHT]: { brightness: 0, darkness: 1, visibility: 0 },
      [LOCKABLE]: {
        locked: true,
        material,
        element,
        type: "entry",
      },
      [POSITION]: { x, y },
      [RENDERABLE]: { generation: 0 },
      [SEQUENCABLE]: { states: {} },
      [SPRITE]: entryClosed[material || "default"][element || "default"],
    });
    all.push(entryEntity);
    if (cell === "entry") {
      openDoor(world, entryEntity);
    }
    return { cell: entryEntity, all };
  } else if (cell === "compass") {
    const compassEntity = createItemAsDrop(
      world,
      { x, y },
      entities.createCompass,
      {
        [ITEM]: {
          accessory: "compass",
          material: "iron",
          amount: 1,
          bound: false,
        },
        [SPRITE]: compass.iron.default,
        [ORIENTABLE]: {},
        [SEQUENCABLE]: { states: {} },
        [TRACKABLE]: {},
      }
    );
    all.push(compassEntity);
    setIdentifier(world, compassEntity, "compass");
    return { cell: compassEntity, all };
  } else if (cell === "spawn_key" || cell === "iron_key") {
    const spawnKeyEntity = createItemAsDrop(
      world,
      { x, y },
      entities.createItem,
      {
        [ITEM]: {
          consume: "key",
          material: "iron",
          amount: 1,
          bound: false,
        },
        [SPRITE]: key.iron.default,
      }
    );
    all.push(spawnKeyEntity);

    if (cell === "spawn_key") {
      setIdentifier(
        world,
        world.assertById(spawnKeyEntity[ITEM].carrier),
        "spawn_key"
      );
    }
    return { cell: spawnKeyEntity, all };
  } else if (cell === "menu_sign") {
    const scoutSprite = customSprite({
      ...mergeSprites(scout, parseSprite("\x0a_")),
      terminal: scout.terminal,
    });
    const menuSign = createSign(world, { x, y }, [
      [
        repeat(swirl, 17),
        [
          ...createText("Welcome to "),
          ...createText("ALIVE", colors.maroon),
          ...createText("!"),
        ],
        repeat(swirl, 17),
        [],
        [
          ...createText("I am a "),
          sign,
          ...createText("Sign", colors.grey),
          ...createText(" with"),
        ],
        [
          ...createText("helpful "),
          info,
          ...createText("Tips", colors.grey),
          ...createText("."),
        ],
        [],
        createText("You can scroll by"),
        isTouch
          ? [
              ...createText("swiping "),
              ...createText("UP", colors.grey),
              ...createText("/"),
              ...createText("DOWN", colors.grey),
              ...createText("."),
            ]
          : [
              ...createText("pressing "),
              ...createText("\u0117", colors.grey),
              ...createText(" or "),
              ...createText("\u0118", colors.grey),
              ...createText("."),
            ],
        [],
        [
          ...createText("To change "),
          ...addBackground(createText(" TABS "), colors.grey, "▄"),
          ...createText(","),
        ],
        isTouch
          ? [...createText("tap", colors.grey), ...createText(" on them.")]
          : [
              ...createText("press "),
              ...createText("[TAB]", colors.grey),
              ...createText("."),
            ],
        [],
        createText("Try it out..."),
      ],
      [
        createText("Well done!"),
        [],
        createText("Now walk down and"),
        createText("start a new game:"),
        [],
        ...centerLayer(
          [
            [mapDiscovery],
            [none, ...createButton("WARP", 6, false, false, false, "lime")],
            [getOrientedSprite(interactBar, "up")],
            [scoutSprite, mergeSprites(portalVortex, portal)],
          ],
          frameWidth - 2
        ),
        [],
        isTouch
          ? [
              ...createText("Tap", colors.grey),
              ...createText(" the "),
              ...createButton("BUTTON", 8, false, false, false, "lime"),
            ]
          : [
              ...createText("Press "),
              ...createText("[ENTER]", colors.grey),
              ...createText(" key"),
            ],
        [
          ...createText("to "),
          ...createText("interact", colors.lime),
          ...createText("."),
        ],
        [],
        isTouch
          ? [
              ...createText("Tap ", colors.grey),
              ...createSpriteButton(
                [
                  recolorSprite(times, {
                    [colors.white]: colors.black,
                    [colors.black]: colors.red,
                  }),
                ],
                3,
                false,
                false,
                false,
                "red"
              ),
              ...createText(" button"),
            ]
          : [
              ...createText("Press "),
              ...createText("[ESC]", colors.grey),
              ...createText(" key"),
            ],
        [
          ...createText("to "),
          ...createText("close", colors.red),
          ...createText(" dialogs."),
        ],
        [],
        [...createText("Good luck! "), heart],
      ],
    ]);
    all.push(menuSign);
    setIdentifier(world, menuSign, "menu_sign");
    return { cell: menuSign, all };
  } else if (cell === "updates_sign" || cell === "help_sign") {
    if (cell === "help_sign" && world.metadata.gameEntity[LEVEL].cells[x][y] === "rubble") {
      const rubble = getCellEntities(world, { x, y }).find(
        (entity) => entity[HARVESTABLE]?.resource === "rubble"
      );
      if (rubble?.[FOG]) rubble[FOG].type = "terrain";
    }
    const sign = createSign(world, { x, y }, [], ["dialog"]);
    sign[POPUP].dialogs = cell === "help_sign" ? getHelpTopics() : getUpdates();
    if (cell === "updates_sign") setIdentifier(world, sign, cell);
    all.push(sign);
    return { cell: sign, all };
  } else if (cell === "credits_sign") {
    const creditsSign = createSign(world, { x, y }, [], ["credits"]);
    all.push(creditsSign);
    return { cell: creditsSign, all };
  } else if (cell === "spawn_sign") {
    const spawnSign = createSign(world, { x, y }, [
      [
        [
          ...createText("Open the "),
          ...createItemName({ materialized: "entry", material: "iron" }),
        ],
        [
          ...createText("with a "),
          ...createItemName({ consume: "key", material: "iron" }),

          ...createText("."),
        ],
        [],
        createText("Watch out for the"),
        [
          mergeSprites(campfire, maxCountable(fire)),
          ...createText("Fire", colors.grey),
          ...createText("!"),
        ],
        [],
        [
          ...createText("A "),
          fountain,
          ...createText("Fountain", colors.grey),
          ...createText(" can"),
        ],
        [
          ...createText("always "),
          minCountable(healHit),
          ...createText("Heal", colors.lime),
          ...createText(" you."),
        ],
      ],
    ]);
    all.push(spawnSign);
    setIdentifier(world, spawnSign, "spawn_sign");
    return { cell: spawnSign, all };
  } else if (cell === "potion_sign") {
    const { harvestable } = getHarvestConfig("beach");
    all.push(
      entities.createPaving(world, {
        [DROPPABLE]: { decayed: false },
        [HARVESTABLE]: harvestable,
        [FOG]: { visibility, type: "terrain" },
        [POSITION]: { x, y },
        [RENDERABLE]: { generation: 0 },
        [SEQUENCABLE]: { states: {} },
        [SPRITE]: beach,
        [TEMPO]: { amount: -2 },
      })
    );
    const scoutSprite = customSprite({
      ...mergeSprites(scout, parseSprite("\x0a_")),
      terminal: scout.terminal,
    });
    const signEntity = createSign(world, { x, y }, [
      [
        [
          ...createText("A "),
          flask.wood.fire,
          ...createItemName({
            consume: "potion",
            material: "wood",
            stat: "mp",
          }),
          ...createText(" will"),
        ],
        [
          ...createText("restore "),
          heart,
          ...createText("HP", colors.red),
          ...createText("/"),
          mana,
          ...createText("MP", colors.blue),
        ],
        createText("automatically"),
        [
          ...createText("after a "),
          delay,
          ...createText("Delay", colors.olive),
          ...createText("."),
        ],
        [],
        [...repeat(none, 8), flask.wood.fire, ...repeat(none, 3), emptyFlask],
        [
          ...repeat(none, 4),
          flask.wood.fire,
          ...repeat(none, 7),
          heart,
          ...repeat(none, 2),
          ...createText("+2", colors.lime),
        ],
        [
          scoutSprite,
          ...repeat(none, 3),
          scoutSprite,
          ...repeat(none, 3),
          scoutSprite,
          ...repeat(none, 3),
          scoutSprite,
          ...repeat(none, 3),
          scoutSprite,
        ],
      ],
    ]);
    all.push(signEntity);
    setIdentifier(world, signEntity, "potion_sign");
    return { cell: signEntity, all };
  } else if (cell === "fruit_sign") {
    const { harvestable } = getHarvestConfig("sand");
    all.push(
      entities.createPaving(world, {
        [DROPPABLE]: { decayed: false },
        [HARVESTABLE]: harvestable,
        [FOG]: { visibility, type: "terrain" },
        [POSITION]: { x, y },
        [RENDERABLE]: { generation: 0 },
        [SEQUENCABLE]: { states: {} },
        [SPRITE]: sand,
        [TEMPO]: { amount: -2 },
      })
    );
    const signEntity = createSign(world, { x, y }, [
      [
        [
          ...createText("Eat "),
          apple,
          shroom,
          banana,
          coconut,
          fruit,
          herb,
          ...createText("Fruit", colors.grey),
        ],
        [
          ...createText("to heal "),
          heart,
          ...createText("HP", colors.red),
          ...createText("/"),
          mana,
          ...createText("MP", colors.blue),
          ...createText("."),
        ],
        [],
        createText("Open inventory by"),
        isTouch
          ? [
              ...createText("tapping", colors.grey),
              ...createText(" on "),
              ...createButton("USE", 5, false, false, false, "yellow"),
              ...createText("."),
            ]
          : [
              ...createText("pressing "),
              ...createText("[B]", colors.grey),
              ...createText("."),
            ],
        [],
        [
          ...createText("Or you can "),
          minCountable(healHit),
          ...createText("Heal", colors.lime),
        ],
        [
          ...createText("at the "),
          fountain,
          ...createText("Fountain", colors.grey),
          ...createText("."),
        ],
      ],
    ]);
    all.push(signEntity);
    setIdentifier(world, signEntity, "fruit_sign");
    return { cell: signEntity, all };
  } else if (cell === "guide_sign") {
    const guideSign = createSign(world, { x, y }, [
      [
        [
          ...createText("Collect a "),
          ...createItemName({ stackable: "stick" }),
          ...createText("."),
        ],
        createText("It will turn into"),
        [
          ...createText("a "),
          ...createItemName({ weapon: "sword", material: "wood" }),
          ...createText("."),
        ],
        [],
        [...createText("Kill the "), ...createUnitName("dummy")],
        [
          ...createText("and grab a "),
          ...createItemName({ stackable: "coin" }),
          ...createText("."),
        ],
        [],
        [
          ...createText("Buy a "),
          ...createItemName({ consume: "key", material: "iron" }),
          ...createText(" from"),
        ],
        [...createText("the "), ...createUnitName("guide"), ...createText(".")],
      ],
    ]);
    all.push(guideSign);
    setIdentifier(world, guideSign, "guide_sign");
    return { cell: guideSign, all };
  } else if (cell === "worm_sign") {
    const { harvestable: sandHarvestable } = getHarvestConfig("sand");
    all.push(
      entities.createPaving(world, {
        [DROPPABLE]: { decayed: false },
        [HARVESTABLE]: sandHarvestable,
        [FOG]: { visibility, type: "terrain" },
        [POSITION]: { x, y },
        [RENDERABLE]: { generation: 0 },
        [SEQUENCABLE]: { states: {} },
        [SPRITE]: sand,
        [TEMPO]: { amount: -2 },
      })
    );
    const wormSign = createSign(world, { x, y }, [
      [
        centerSprites(createText("Warning"), frameWidth - 2),
        repeat(swirl, 17),
        [],
        [
          ...createText("Dangerous "),
          ...createItemName({ stackable: "worm" }),
          ...createText(","),
        ],
        createText("do not touch it!"),
        [],
        createText("..."),
        [],
        createText("Actually, RUN"),
        createText("WHILE YOU CAN\u0112"),
      ],
    ]);
    all.push(wormSign);
    setIdentifier(world, wormSign, "worm_sign");
    return { cell: wormSign, all };
  } else if (cell === "habitat" || cell === "fish" || cell === "water_fish") {
    if (cell === "water_fish") {
      const waterEntity = entities.createWater(world, {
        [FOG]: { visibility, type: "terrain" },
        [FREEZABLE]: { frozen: false },
        [IMMERSIBLE]: { type: "water", deep: false },
        [POSITION]: { x, y },
        [REFILLABLE]: { element: "water" },
        [RENDERABLE]: { generation: 0 },
        [SPRITE]: waterShallow,
        [TEMPO]: { amount: -4 },
      });
      all.push(waterEntity);
    }
    const habitatCell =
      cell === "fish" || cell === "water_fish"
        ? "fish"
        : habitatDistribution[
            distribution(...habitatDistribution.map((cell) => cell[0]))
          ][1];
    let cellEntity;

    if (habitatCell === "fish") {
      const fishItem = {
        stackable: choice(...swimmingFish),
        amount: 1,
      } as const;
      cellEntity = entities.createMiniature(world, {
        [BEHAVIOUR]: { patterns: [{ name: "fish", memory: {} }] },
        [FOG]: { visibility, type: "unit" },
        [HOOKABLE]: { escaping: false },
        [INVENTORY]: { items: [] },
        [LAYER]: {},
        [LOOTABLE]: { disposable: true },
        [MOVABLE]: {
          orientations: [],
          reference: world.getEntityId(world.metadata.gameEntity),
          spring: {
            duration: 200,
          },
          lastInteraction: 0,
          flying: false,
          swimming: true,
        },
        [ORIENTABLE]: {},
        [POSITION]: { x, y },
        [RENDERABLE]: { generation: 0 },
        [SEQUENCABLE]: { states: {} },
        [SPRITE]: none,
        [SWIMMABLE]: { swimming: false },
      });
      populateInventory(world, cellEntity, [fishItem]);
      all.push(cellEntity);
    } else if (habitatCell === "habitat") {
      const habitatEntity = entities.createHabitat(world, {
        [BEHAVIOUR]: { patterns: [{ name: "habitat", memory: {} }] },
        [FISHABLE]: { population: distribution(...habitatPopulationWeights) + 1 },
        [MOVABLE]: {
          orientations: [],
          reference: world.getEntityId(world.metadata.gameEntity),
          spring: {
            duration: 200,
          },
          lastInteraction: 0,
          flying: false,
          swimming: true,
        },
        [POSITION]: { x, y },
        [RENDERABLE]: { generation: 0 },
        [SEQUENCABLE]: { states: {} },
        [SPRITE]: none,
      });
      cellEntity = habitatEntity;
      all.push(habitatEntity);
    } else {
      const dropEntity = createItemAsDrop(
        world,
        { x, y },
        entities.createItem,
        {
          [ITEM]: {
            stackable: habitatCell,
            amount: 1,
            bound: false,
          },
          [SPRITE]: getItemBaseSprite({ stackable: habitatCell }),
        },
        false
      );
      cellEntity = world.assertById(dropEntity[ITEM].carrier);
      all.push(cellEntity);
    }

    return { cell: cellEntity!, all };
  } else if (
    cell === "campfire" ||
    cell === "fireplace" ||
    cell === "bandit_camp" || cell === "full_bandit_camp"
  ) {
    const fireEntity = entities.createFire(world, {
      [BURNABLE]: {
        burning: cell !== "fireplace",
        eternal: true,
        simmer: false,
        combusted: false,
        decayed: false,
      },
      [FOG]: { visibility, type: "object" },
      [POSITION]: { x, y },
      [RENDERABLE]: { generation: 0 },
      [SEQUENCABLE]: { states: {} },
      [SPRITE]: campfire,
    });
    all.push(fireEntity);
    if (cell === "bandit_camp" || cell === "full_bandit_camp") {
      const positions = shuffle(Object.values(orientationPoints));
      const corners = shuffle(
        iterations.map(({ direction, normal }) => add(direction, normal))
      );
      for (const offset of [...positions, ...corners]) {
        all.push(
          ...createCell(
            world,
            combine(size, position, offset),
            "grass",
            visibility,
            false
          ).all
        );
      }
      const roles = shuffle<NpcType>([
        "banditPriest",
        "banditMage",
        "banditKnight",
        "banditRogue",
      ]).slice(0, cell === "full_bandit_camp" ? 4 : random(2, 3));
      const group = world.getEntityId(fireEntity);
      roles.forEach((role, index) => {
        const member = createCell(
          world,
          combine(size, { x, y }, positions[index]),
          role,
          visibility,
          false
        );
        world.assertComponents(member.cell, [BELONGABLE])[BELONGABLE].group =
          group;
        all.push(...member.all);
      });
      corners.slice(0, random(1, 3)).forEach((corner, index) => {
        const container =
          index === 0
            ? "goldChest"
            : ["box", "pot", "woodChest", "ironChest"][
                distribution(40, 10, 30, 20)
              ];
        const chest = createCell(
          world,
          combine(size, position, corner),
          container,
          visibility,
          false
        );
        if (container === "goldChest") {
          populateInventory(
            world,
            world.assertComponents(chest.cell, [INVENTORY, POSITION]),
            cell === "full_bandit_camp"
              ? [{ consume: "key", material: "iron", amount: 1 }]
              : [banditCampBook]
          );
        }
        all.push(...chest.all);
      });
    }
    return { cell: fireEntity, all };
  } else if (
    cell === "desert_pot" ||
    cell === "pot" ||
    cell === "intro_pot" ||
    cell === "pot_empty"
  ) {
    if (cell === "desert_pot") {
      const { harvestable } = getHarvestConfig("sand");
      all.push(
        entities.createPaving(world, {
          [DROPPABLE]: { decayed: false },
          [HARVESTABLE]: harvestable,
          [FOG]: { visibility, type: "terrain" },
          [POSITION]: { x, y },
          [RENDERABLE]: { generation: 0 },
          [SEQUENCABLE]: { states: {} },
          [SPRITE]: sand,
          [TEMPO]: { amount: -2 },
        })
      );
    }

    const potEntity = createChest(
      world,
      "pot",
      { x, y },
      cell === "pot_empty"
        ? []
        : cell === "intro_pot"
        ? [
            {
              stackable: "grain",
              amount: 1,
            },
            {
              stackable: "apple",
              amount: 1,
            },
          ]
        : undefined
    );
    all.push(potEntity);
    return { cell: potEntity, all };
  } else if (cell === "fence") {
    const {
      sprite,
      stats,
      faction,
      items,
      equipments,
      scratch,
      harvestable,
      swimming,
    } = generateUnitData("fence");
    const fenceEntity = entities.createObject(world, {
      [ATTACKABLE]: { scratchColor: scratch },
      [BELONGABLE]: { faction },
      [BUMPABLE]: { generation: 0 },
      [BURNABLE]: {
        burning: false,
        eternal: false,
        simmer: false,
        decayed: false,
        combusted: false,
      },
      [DROPPABLE]: { decayed: false },
      [FOG]: { visibility, type: "object" },
      [HARVESTABLE]: harvestable,
      [INVENTORY]: { items: [] },
      [LAYER]: {},
      [POSITION]: { x, y },
      [REMAINABLE]: { cell: "post" },
      [RENDERABLE]: { generation: 0 },
      [SEQUENCABLE]: { states: {} },
      [SHOOTABLE]: { shots: 0 },
      [SPRITE]: sprite,
      [SHADOWABLE]: objectShadow,
      [STATS]: stats,
      [SWIMMABLE]: { swimming: false, sprite: swimming },
    });
    all.push(fenceEntity);
    populateInventory(world, fenceEntity, items, equipments);
    return { cell: fenceEntity, all };
  } else if (cell === "palisade" || cell === "barrier") {
    const {
      sprite,
      stats,
      faction,
      items,
      equipments,
      scratch,
      remains,
      harvestable,
      swimming,
    } = generateUnitData(cell);
    const palisadeEntity = entities.createPalisade(world, {
      [ATTACKABLE]: { scratchColor: scratch },
      [BELONGABLE]: { faction },
      [BUMPABLE]: { generation: 0 },
      [COLLIDABLE]: {},
      [DROPPABLE]: { decayed: false },
      [FOG]: { visibility, type: "object" },
      [HARVESTABLE]: harvestable,
      [INVENTORY]: { items: [] },
      [LAYER]: {},
      [POSITION]: { x, y },
      [REMAINABLE]: { cell: remains },
      [RENDERABLE]: { generation: 0 },
      [SEQUENCABLE]: { states: {} },
      [SWIMMABLE]: { swimming: false, sprite: swimming },
      [SPRITE]: sprite,
      [SHADOWABLE]: objectShadow,
      [STATS]: stats,
    });
    all.push(palisadeEntity);
    populateInventory(world, palisadeEntity, items, equipments);
    return { cell: palisadeEntity, all };
  } else if (cell === "palisade_door" || cell === "palisade_door_path") {
    if (cell === "palisade_door_path") {
      const { harvestable: pathHarvestable } = getHarvestConfig("path");
      all.push(
        entities.createPaving(world, {
          [DROPPABLE]: { decayed: false },
          [HARVESTABLE]: pathHarvestable,
          [FOG]: { visibility, type: "terrain" },
          [POSITION]: { x, y },
          [RENDERABLE]: { generation: 0 },
          [SEQUENCABLE]: { states: {} },
          [SPRITE]: path,
          [TEMPO]: { amount: 3 },
        })
      );
    }
    const { sprite, stats, faction, items, equipments, scratch, harvestable } =
      generateUnitData("palisadeDoor");
    const gateEntity = entities.createPort(world, {
      [ATTACKABLE]: { scratchColor: scratch },
      [BELONGABLE]: { faction },
      [BUMPABLE]: { generation: 0 },
      [DROPPABLE]: { decayed: false },
      [FOG]: { visibility, type: "object" },
      [HARVESTABLE]: harvestable,
      [INVENTORY]: { items: [] },
      [LOCKABLE]: {
        material: "wood",
        locked: true,
        sprite: palisadeDoorOpen.wood.default,
        type: "gate",
      },
      [POSITION]: { x, y },
      [REMAINABLE]: { cell: "palisade_hinge" },
      [RENDERABLE]: { generation: 0 },
      [SEQUENCABLE]: { states: {} },
      [STATS]: stats,
      [SPRITE]: sprite,
      [SHADOWABLE]: groundShadow,
    });
    all.push(gateEntity);
    populateInventory(world, gateEntity, items, equipments);
    return { cell: gateEntity, all };
  } else if (cell === "entrance" || cell === "fire_entrance") {
    const { sprite, stats, faction, items, equipments, scratch, harvestable } =
      generateUnitData("barrierDoor");
    const material = cell === "fire_entrance" ? undefined : "wood";
    const element = cell === "fire_entrance" ? "fire" : undefined;
    const gateEntity = entities.createPort(world, {
      [ATTACKABLE]: { scratchColor: scratch },
      [BELONGABLE]: { faction },
      [BUMPABLE]: { generation: 0 },
      [DROPPABLE]: { decayed: false },
      [FOG]: { visibility, type: "object" },
      [HARVESTABLE]: harvestable,
      [INVENTORY]: { items: [] },
      [LOCKABLE]: {
        material,
        element,
        locked: true,
        sprite: barrierDoorOpen[material || "default"][element || "default"],
        type: "gate",
      },
      [POSITION]: { x, y },
      [REMAINABLE]: { cell: "palisade_hinge" },
      [RENDERABLE]: { generation: 0 },
      [SEQUENCABLE]: { states: {} },
      [STATS]: stats,
      [SPRITE]: sprite,
      [SHADOWABLE]: objectShadow,
    });
    all.push(gateEntity);
    populateInventory(world, gateEntity, items, equipments);
    return { cell: gateEntity, all };
  } else if (cell === "fence_door" || cell === "fence_door_path") {
    if (cell === "fence_door_path") {
      const { harvestable: pathHarvestable } = getHarvestConfig("path");
      all.push(
        entities.createPaving(world, {
          [DROPPABLE]: { decayed: false },
          [HARVESTABLE]: pathHarvestable,
          [FOG]: { visibility, type: "terrain" },
          [POSITION]: { x, y },
          [RENDERABLE]: { generation: 0 },
          [SEQUENCABLE]: { states: {} },
          [SPRITE]: path,
          [TEMPO]: { amount: 3 },
        })
      );
    }
    const { sprite, stats, faction, items, equipments, scratch, harvestable } =
      generateUnitData("fenceDoor");
    const gateEntity = entities.createGate(world, {
      [ATTACKABLE]: { scratchColor: scratch },
      [BELONGABLE]: { faction },
      [BURNABLE]: {
        burning: false,
        eternal: false,
        simmer: false,
        decayed: false,
        combusted: false,
      },
      [BUMPABLE]: { generation: 0 },
      [DROPPABLE]: { decayed: false },
      [FOG]: { visibility, type: "object" },
      [HARVESTABLE]: harvestable,
      [INVENTORY]: { items: [] },
      [LOCKABLE]: {
        material: "wood",
        locked: true,
        sprite: fenceDoorOpen.wood.default,
        type: "gate",
      },
      [POSITION]: { x, y },
      [REMAINABLE]: { cell: "fence_hinge" },
      [RENDERABLE]: { generation: 0 },
      [SEQUENCABLE]: { states: {} },
      [STATS]: stats,
      [SPRITE]: sprite,
      [SHADOWABLE]: groundShadow,
      [TOOLTIP]: {
        dialogs: [],
        persistent: false,
        nextDialog: 0,
      },
    });
    populateInventory(world, gateEntity, items, equipments);
    all.push(gateEntity);
    return { cell: gateEntity, all };
  } else if (
    cell === "box" ||
    cell === "tutorial_box" ||
    cell === "box_empty"
  ) {
    const { items, equipments, sprite, stats, faction, scratch, harvestable } =
      generateUnitData("box");
    const frameEntity = entities.createFrame(world, {
      [REFERENCE]: {
        tick: getHasteInterval(world, 0),
        delta: 0,
        suspended: true,
        suspensionCounter: -1,
      },
      [RENDERABLE]: { generation: 0 },
    });
    const boxEntity = entities.createBox(world, {
      [AFFECTABLE]: getEmptyAffectable(),
      [ATTACKABLE]: { scratchColor: scratch },
      [BELONGABLE]: { faction },
      [BUMPABLE]: { generation: 0 },
      [DROPPABLE]: { decayed: false },
      [DISPLACABLE]: {},
      [FOG]: { visibility, type: "object" },
      [HARVESTABLE]: harvestable,
      [INVENTORY]: { items: [] },
      [LAYER]: {},
      [MOVABLE]: {
        orientations: [],
        reference: world.getEntityId(frameEntity),
        spring: {
          duration: frameEntity[REFERENCE].tick / 2,
        },
        lastInteraction: 0,
        flying: false,
        swimming: false,
      },
      [POSITION]: { x, y },
      [RENDERABLE]: { generation: 0 },
      [SEQUENCABLE]: { states: {} },
      [SHOOTABLE]: { shots: 0 },
      [SPRITE]: sprite,
      [SHADOWABLE]: objectShadow,
      [SWIMMABLE]: { swimming: false },
      [TOOLTIP]: { dialogs: [], persistent: false, nextDialog: -1 },
      [STATS]: stats,
    });
    all.push(boxEntity);
    if (cell !== "box_empty") {
      populateInventory(
        world,
        boxEntity,
        cell === "tutorial_box"
          ? [
              {
                consume: "potion",
                material: "wood",
                stat: "mp",
                amount: 10,
                bound: false,
              },
            ]
          : items,
        equipments
      );
    }
    return { cell: boxEntity, all };
  } else if (cell === "fruit_chest") {
    const chestEntity = createChest(world, "woodChest", { x, y }, [
      {
        stackable: "banana",
        amount: 1,
      },
      {
        consume: "key",
        material: "gold",
        amount: 1,
      },
    ]);
    all.push(chestEntity);
    setIdentifier(world, chestEntity, "fruit_chest");
    const { harvestable } = getHarvestConfig("sand");
    all.push(
      entities.createPaving(world, {
        [DROPPABLE]: { decayed: false },
        [HARVESTABLE]: harvestable,
        [FOG]: { visibility, type: "terrain" },
        [POSITION]: { x, y },
        [RENDERABLE]: { generation: 0 },
        [SEQUENCABLE]: { states: {} },
        [SPRITE]: sand,
        [TEMPO]: { amount: -2 },
      })
    );
    return { cell: chestEntity, all };
  } else if (cell === "potion_chest") {
    const { harvestable } = getHarvestConfig("beach");
    all.push(
      entities.createPaving(world, {
        [DROPPABLE]: { decayed: false },
        [HARVESTABLE]: harvestable,
        [FOG]: { visibility, type: "terrain" },
        [POSITION]: { x, y },
        [RENDERABLE]: { generation: 0 },
        [SEQUENCABLE]: { states: {} },
        [SPRITE]: beach,
        [TEMPO]: { amount: -2 },
      })
    );
    const chestEntity = createChest(world, "woodChest", { x, y }, [
      {
        consume: "key",
        material: "iron",
        amount: 1,
      },
      {
        consume: "potion",
        material: "wood",
        stat: "hp",
        amount: 10,
      },
    ]);
    all.push(chestEntity);
    setIdentifier(world, chestEntity, "potion_chest");
    return { cell: chestEntity, all };
  } else if (
    cell === "desert_wood_chest" ||
    cell === "woodChest" ||
    cell === "ironChest" ||
    cell === "goldChest" ||
    cell === "diamondChest" ||
    cell === "rubyChest" ||
    cell === "ilexChest" ||
    cell === "oakChest" ||
    cell === "wormChest" ||
    cell === "nomadChest"
  ) {
    if (cell === "desert_wood_chest") {
      const { harvestable } = getHarvestConfig("sand");
      all.push(
        entities.createPaving(world, {
          [DROPPABLE]: { decayed: false },
          [HARVESTABLE]: harvestable,
          [FOG]: { visibility, type: "terrain" },
          [POSITION]: { x, y },
          [RENDERABLE]: { generation: 0 },
          [SEQUENCABLE]: { states: {} },
          [SPRITE]: sand,
          [TEMPO]: { amount: -2 },
        })
      );
    }

    const chestEntity = createChest(
      world,
      cell === "desert_wood_chest" ? "woodChest" : cell,
      { x, y }
    );

    if (cell === "nomadChest") {
      setIdentifier(world, chestEntity, cell);
    }
    all.push(chestEntity);
    return { cell: chestEntity, all };
  } else if (cell === "boat") {
    const frameEntity = entities.createFrame(world, {
      [REFERENCE]: {
        tick: getHasteInterval(world, boatHaste),
        delta: 0,
        suspended: true,
        suspensionCounter: -1,
      },
      [RENDERABLE]: { generation: 0 },
    });
    const boatEntity = entities.createBoat(world, {
      [BUMPABLE]: { generation: 0 },
      [COLLIDABLE]: {},
      [DISPLACABLE]: {},
      [FOG]: { visibility, type: "float" },
      [MOUNTABLE]: { medium: "water" },
      [MOVABLE]: {
        orientations: [],
        reference: world.getEntityId(frameEntity),
        spring: {
          duration: frameEntity[REFERENCE].tick,
        },
        lastInteraction: 0,
        flying: false,
        swimming: true,
      },
      [POSITION]: { x, y },
      [RENDERABLE]: { generation: 0 },
      [SEQUENCABLE]: { states: {} },
      [SPRITE]: boat,
    });
    all.push(boatEntity);
    setPoi(world, boatEntity, mapBoat);
    return { cell: boatEntity, all };
  } else if (cell === "spawner") {
    const spawnerEntity = entities.createSpawner(world, {
      [BEHAVIOUR]: { patterns: [] },
      [BELONGABLE]: { faction: "wild" },
      [LAYER]: {},
      [FOG]: { visibility, type: "terrain" },
      [MOVABLE]: {
        orientations: [],
        reference: world.getEntityId(world.metadata.gameEntity),
        spring: {
          duration: 200,
        },
        lastInteraction: 0,
        flying: false,
        swimming: false,
      },
      [POSITION]: { x, y },
      [SPRITE]: enemySpawner,
      [RENDERABLE]: { generation: 0 },
      [SEQUENCABLE]: { states: {} },
    });
    all.push(spawnerEntity);
    return { cell: spawnerEntity, all };
  } else if (cell === "golem" || cell === "goldGolem") {
    const eliteUnit = generateNpcData(cell, world.metadata.gameEntity[LEVEL].name);

    // create unit and base
    const eliteEntity = entities.createRoaming(world, {
      [ACTIONABLE]: {
        spellTriggered: false,
        skillTriggered: false,
        interactTriggered: false,
        toolEquipped: false,
      },
      [AFFECTABLE]: getEmptyAffectable(),
      [ATTACKABLE]: { scratchColor: eliteUnit.scratch },
      [BUMPABLE]: { generation: 0 },
      [BEHAVIOUR]: { patterns: eliteUnit.patterns },
      [BELONGABLE]: { faction: eliteUnit.faction },
      [CASTABLE]: {
        ...getEmptyCastable(world, world.metadata.gameEntity),
        ...getAbilityStats({}, eliteUnit.type),
      },
      [EQUIPPABLE]: {},
      [EXERTABLE]: { castable: -1 },
      [FOG]: { visibility, type: "object" },
      [FRAGMENT]: { structure: -1 },
      [INVENTORY]: { items: [] },
      [LAYER]: {},
      [MELEE]: { hits: 0 },
      [MOVABLE]: {
        orientations: [],
        reference: world.getEntityId(world.metadata.gameEntity),
        spring: eliteUnit.spring || {
          duration: 350,
        },
        lastInteraction: 0,
        flying: eliteUnit.flying,
        swimming: false,
      },
      [NPC]: { type: eliteUnit.type },
      [ORIENTABLE]: {},
      [POSITION]: { x, y },
      [RECHARGABLE]: { hit: false },
      [RENDERABLE]: { generation: 0 },
      [SEQUENCABLE]: { states: {} },
      [SHOOTABLE]: { shots: 0 },
      [SPRITE]: cell === "goldGolem" ? goldRock : rock2,
      [STATS]: eliteUnit.stats,
      [STRUCTURABLE]: { rigid: true },
      [SWIMMABLE]: { swimming: false },
      [TOOLTIP]: {
        dialogs: [],
        persistent: false,
        nextDialog: -1,
      },
      [VANISHABLE]: {
        decayed: false,
        cells: eliteUnit.vanish?.cells || [],
        type: eliteUnit.vanish?.type || "evaporate",
        evaporate: eliteUnit.vanish?.evaporate,
      },
    });
    all.push(eliteEntity);
    populateInventory(
      world,
      eliteEntity,
      eliteUnit.items,
      eliteUnit.equipments
    );
    const eliteId = world.getEntityId(eliteEntity);
    eliteEntity[FRAGMENT].structure = eliteId;
    eliteEntity[CASTABLE].caster = eliteId;
    eliteEntity[EXERTABLE].castable = eliteId;

    // create stem and leaves
    const limbRock = cell === "goldGolem" ? goldLimbRock : rock1;
    const golemLimbs: {
      offset: Position;
      sprite: Sprite;
      orientation?: Orientation;
    }[] = [
      { offset: { x: 0, y: -1 }, sprite: limbRock, orientation: "up" },
      { offset: { x: 0, y: 1 }, sprite: limbRock, orientation: "down" },
      { offset: { x: -1, y: 0 }, sprite: limbRock, orientation: "left" },
      { offset: { x: 1, y: 0 }, sprite: limbRock, orientation: "right" },
    ];

    for (const { offset, sprite, orientation } of golemLimbs) {
      const limbUnit = generateNpcData("golemLimb");
      if (cell === "goldGolem") {
        limbUnit.stats.hp = limbUnit.stats.maxHp *= 3;
        limbUnit.stats.armor *= 2;
      }
      const limbEntity = entities.createSegment(world, {
        [ACTIONABLE]: {
          spellTriggered: false,
          skillTriggered: false,
          interactTriggered: false,
          toolEquipped: false,
        },
        [AFFECTABLE]: getEmptyAffectable(),
        [ATTACKABLE]: {},
        [BELONGABLE]: { faction: limbUnit.faction },
        [BUMPABLE]: { generation: 0 },
        [COLLIDABLE]: {},
        [DROPPABLE]: {
          decayed: false,
          evaporate: limbUnit.evaporate,
        },
        [EXERTABLE]: { castable: eliteId },
        [FOG]: { visibility, type: "object" },
        [FRAGMENT]: { structure: eliteId },
        [LAYER]: {},
        [MOVABLE]: {
          orientations: [],
          reference: world.getEntityId(world.metadata.gameEntity),
          spring: limbUnit.spring || {
            duration: 350,
          },
          lastInteraction: 0,
          flying: limbUnit.flying,
          swimming: false,
        },
        [ORIENTABLE]: { facing: orientation },
        [POSITION]: combine(size, { x, y }, offset),
        [REMAINABLE]: { cell: limbUnit.remains },
        [RENDERABLE]: { generation: 0 },
        [SEQUENCABLE]: { states: {} },
        [SHOOTABLE]: { shots: 0 },
        [STATS]: limbUnit.stats,
        [SPRITE]: sprite,
        [SHADOWABLE]: groundShadow,
      });
      all.push(limbEntity);
    }

    return { cell: eliteEntity, all };
  } else if (cell === "chicken" || cell === "chick_male" || cell === "chick_female" || npcTypes.includes(cell as NpcType)) {
    const type = cell === "chicken" ? choice("hen", "rooster") :
      cell === "chick_male" || cell === "chick_female" ? "chick" : cell as NpcType;
    const mobUnit = generateNpcData(type, world.metadata.gameEntity[LEVEL].name);
    if (cell === "chick_female") mobUnit.sprite = chickFemale;
    if (cell === "chick_male") mobUnit.sprite = unitDefinitions.chick.sprite;

    let mobEntity: TypedEntity<"FOG" | "INVENTORY" | "POSITION" | "TOOLTIP">;

    if (mobUnit.dormant) {
      mobEntity = entities.createDormant(world, {
        [ACTIONABLE]: {
          spellTriggered: false,
          skillTriggered: false,
          interactTriggered: false,
          toolEquipped: false,
        },
        [BEHAVIOUR]: {
          patterns: [{ name: "passive", memory: {} }, ...mobUnit.patterns],
        },
        [BELONGABLE]: { faction: mobUnit.faction },
        [BUMPABLE]: { generation: 0 },
        [CLICKABLE]: { clicked: false, player: true },
        [COLLIDABLE]: {},
        [DROPPABLE]: {
          decayed: false,
          evaporate: mobUnit.evaporate,
        },
        [EQUIPPABLE]: {},
        [FOG]: { visibility, type: "unit" },
        [HOOKABLE]: { escaping: false },
        [INVENTORY]: { items: [] },
        [LAYER]: {},
        [MELEE]: { hits: 0 },
        [MOVABLE]: {
          orientations: [],
          reference: world.getEntityId(world.metadata.gameEntity),
          spring: mobUnit.spring || {
            duration: 200,
          },
          lastInteraction: 0,
          flying: mobUnit.flying,
          swimming: false,
        },
        [NPC]: { type: mobUnit.type },
        [ORIENTABLE]: {
          facing: mobUnit.sprite.facing ? choice(...orientations) : undefined,
        },
        [POSITION]: { x, y },
        [RECHARGABLE]: { hit: false },
        [REMAINABLE]: { cell: mobUnit.remains },
        [RENDERABLE]: { generation: 0 },
        [SEQUENCABLE]: { states: {} },
        [SPRITE]: mobUnit.sprite,
        [SHADOWABLE]: mobUnit.shadow,
        [STATS]: mobUnit.stats,
        [SWIMMABLE]: { swimming: false, sprite: mobUnit.swimming },
        [TOOLTIP]: { dialogs: [], persistent: true, nextDialog: -1 },
      });
    } else {
      mobEntity = entities.createMob(world, {
        [ACTIONABLE]: {
          spellTriggered: false,
          skillTriggered: false,
          interactTriggered: false,
          toolEquipped: false,
        },
        [AFFECTABLE]: getEmptyAffectable(),
        [ATTACKABLE]: { scratchColor: mobUnit.scratch },
        [BEHAVIOUR]: {
          patterns: [
            { name: "wait", memory: { ticks: 1 } },
            ...mobUnit.patterns,
          ],
        },
        [BELONGABLE]: { faction: mobUnit.faction },
        [BUMPABLE]: { generation: 0 },
        [DROPPABLE]: {
          decayed: false,
          evaporate: mobUnit.evaporate,
        },
        [EQUIPPABLE]: {},
        [FOG]: { visibility, type: "unit" },
        [HOOKABLE]: { escaping: false },
        [INVENTORY]: { items: [] },
        [LAYER]: {},
        [MELEE]: { hits: 0 },
        [MOVABLE]: {
          orientations: [],
          reference: world.getEntityId(world.metadata.gameEntity),
          spring: mobUnit.spring || {
            duration: 200,
          },
          lastInteraction: 0,
          flying: mobUnit.flying,
          swimming: false,
        },
        [NPC]: { type: mobUnit.type },
        [ORIENTABLE]: {
          facing: mobUnit.sprite.facing ? choice(...orientations) : undefined,
        },
        [POSITION]: { x, y },
        [RECHARGABLE]: { hit: false },
        [REMAINABLE]: { cell: mobUnit.remains },
        [RENDERABLE]: { generation: 0 },
        [SEQUENCABLE]: { states: {} },
        [SHOOTABLE]: { shots: 0 },
        [SPRITE]: mobUnit.sprite,
        [SHADOWABLE]: mobUnit.shadow,
        [STATS]: mobUnit.stats,
        [SWIMMABLE]: { swimming: false, sprite: mobUnit.swimming },
        [TOOLTIP]: { dialogs: [], persistent: true, nextDialog: -1 },
      });
    }
    all.push(mobEntity);
    if (type === "discTower") world.removeComponentFromEntity(mobEntity, TOOLTIP, false);
    if (mobUnit.harvestable.resource === "plant") addBurnable(world, mobEntity);
    const equipment = mobLoot?.weapon === false
      ? mobUnit.equipments.filter(item => item.weapon !== "sword")
      : mobLoot?.weapon
      ? mobUnit.equipments.map(item => item.weapon === "sword" ? { ...item, material: mobLoot.weapon || undefined } : item)
      : mobUnit.equipments;
    populateInventory(world, mobEntity, mobLoot?.drops ?? mobUnit.items, equipment);

    if (mobUnit.harvestable.maximum > 0) {
      addHarvestable(world, mobEntity, mobUnit.harvestable);
    }

    if (mobUnit.faction === "unit") {
      mobEntity[FOG].type = "object";
    }
    if (cell === "banditPriest" || cell === "evilPet") {
      world.addComponentToEntity(mobEntity, CONDITIONABLE, {});
    }
    if (cell === "evilPet") {
      mobEntity.TOOLTIP.idle = sleep1;
      mobEntity.TOOLTIP.override = "idle";
    }
    if (cell === "pet") initializePet(world, mobEntity);
    if (cell === "dummy" || cell === "ilexTulip") {
      setIdentifier(world, mobEntity, cell);
    } else if (type === "chick" || type === "hen" || type === "rooster") {
      world.addComponentToEntity(mobEntity, COLLECTABLE, {});
    }

    return { cell: mobEntity, all };
  } else if (
    [
      "house_left",
      "house_right",
      "basement_left",
      "basement_right",
      "fortress_house_left",
      "fortress_house_right",
      "fortress_basement_left",
      "fortress_basement_right",
      "igloo_house_left",
      "igloo_house_right",
      "igloo_basement_left",
      "igloo_basement_right",
    ].includes(cell)
  ) {
    const wallEntity = entities.createWall(world, {
      [COLLIDABLE]: {},
      [ENTERABLE]: {
        sprite:
          {
            house_left: houseRight,
            house_right: houseLeft,
            basement_left: basementLeftInside,
            basement_right: basementRightInside,
            fortress_house_left: fortressHouseLeftInside,
            fortress_house_right: fortressHouseRightInside,
            fortress_basement_left: fortressBasementLeftInside,
            fortress_basement_right: fortressBasementRightInside,
            igloo_house_left: iglooLeftInside,
            igloo_house_right: iglooRightInside,
            igloo_basement_left: iglooDownLeftInside,
            igloo_basement_right: iglooRightDownInside,
          }[cell] || none,
        orientation: [
          "house_left",
          "basement_left",
          "fortress_house_left",
          "fortress_basement_left",
          "igloo_house_left",
          "igloo_basement_left",
        ].includes(cell)
          ? "right"
          : "left",
      },
      [FOG]: { visibility, type: "terrain" },
      [LAYER]: {},
      [LIGHT]: {
        brightness: 0,
        darkness: 1,
        visibility: 0,
        orientation: [
          "house_left",
          "basement_left",
          "fortress_house_left",
          "fortress_basement_left",
          "igloo_house_left",
          "igloo_basement_left",
        ].includes(cell)
          ? "right"
          : "left",
      },
      [POSITION]: { x, y },
      [SPRITE]:
        {
          house_left: houseLeft,
          house_right: houseRight,
          basement_left: houseLeft,
          basement_right: houseRight,
          fortress_house_left: fortressHouseLeft,
          fortress_house_right: fortressHouseRight,
          fortress_basement_left: fortressHouseLeft,
          fortress_basement_right: fortressHouseRight,
          igloo_house_left: iglooWall,
          igloo_house_right: iglooWall,
          igloo_basement_left: iglooWall,
          igloo_basement_right: iglooWall,
        }[cell] || none,
      [RENDERABLE]: { generation: 0 },
    });
    all.push(wallEntity);
    return { cell: wallEntity, all };
  } else if (
    cell === "wall" ||
    cell === "fortress_wall" ||
    cell === "igloo_wall"
  ) {
    const wallEntity = entities.createWall(world, {
      [COLLIDABLE]: {},
      [ENTERABLE]: {
        sprite:
          cell === "wall"
            ? wallInside
            : cell === "fortress_wall"
            ? fortressWallInside
            : iglooDownInside,
        orientation: "down",
      },
      [FOG]: { visibility, type: "terrain" },
      [LAYER]: {},
      [LIGHT]: { brightness: 0, darkness: 1, visibility: 0 },
      [POSITION]: { x, y },
      [SPRITE]:
        cell === "wall"
          ? house
          : cell === "fortress_wall"
          ? fortressHouse
          : iglooWall,
      [RENDERABLE]: { generation: 0 },
    });
    all.push(wallEntity);
    return { cell: wallEntity, all };
  } else if (cell === "wall_window" || cell === "fortress_wall_window") {
    const wallEntity = entities.createWall(world, {
      [COLLIDABLE]: {},
      [ENTERABLE]: {
        sprite: cell === "wall_window" ? windowInside : fortressWindowInside,
        orientation: "down",
      },
      [FOG]: { visibility, type: "terrain" },
      [LAYER]: {},
      [LIGHT]: { brightness: 0, darkness: 1, visibility: 0 },
      [POSITION]: { x, y },
      [SPRITE]: cell === "wall_window" ? window : fortressWindow,
      [RENDERABLE]: { generation: 0 },
    });
    all.push(wallEntity);
    return { cell: wallEntity, all };
  } else if (cell === "float") {
    const floatEntity = entities.createFloat(world, {
      [FOG]: { visibility, type: "float" },
      [ORIENTABLE]: {},
      [POSITION]: { x, y },
      [SPRITE]: wall,
      [RENDERABLE]: { generation: 0 },
    });
    all.push(floatEntity);
    return { cell: floatEntity, all };
  } else if (
    cell === "house" ||
    cell === "fortress_house" ||
    cell === "igloo"
  ) {
    const facadeEntity = entities.createFacade(world, {
      [ENTERABLE]: { sprite: none },
      [FOG]: { visibility, type: "float" },
      [LAYER]: {},
      [POSITION]: { x, y },
      [SPRITE]:
        cell === "house"
          ? house
          : cell === "fortress_house"
          ? fortressHouse
          : iglooWall,
      [RENDERABLE]: { generation: 0 },
    });
    all.push(facadeEntity);
    return { cell: facadeEntity, all };
  } else if (cell === "roof" || cell === "fortress_roof") {
    const facadeEntity = entities.createFacade(world, {
      [ENTERABLE]: { sprite: none },
      [FOG]: { visibility, type: "float" },
      [LAYER]: {},
      [POSITION]: { x, y },
      [SPRITE]: cell === "roof" ? roof : fortressRoof,
      [RENDERABLE]: { generation: 0 },
    });
    all.push(facadeEntity);
    return { cell: facadeEntity, all };
  } else if (cell === "igloo_roof") {
    const wallEntity = entities.createWall(world, {
      [COLLIDABLE]: {},
      [ENTERABLE]: {
        sprite: iglooUpInside,
      },
      [FOG]: { visibility, type: "float" },
      [LAYER]: {},
      [LIGHT]: {
        brightness: 0,
        darkness: 1,
        visibility: 0,
        orientation: "down",
      },
      [POSITION]: { x, y },
      [SPRITE]: iglooWall,
      [RENDERABLE]: { generation: 0 },
    });
    all.push(wallEntity);
    return { cell: wallEntity, all };
  } else if (cell === "roof_left" || cell === "fortress_roof_left") {
    const wallEntity = entities.createWall(world, {
      [COLLIDABLE]: {},
      [ENTERABLE]: {
        sprite: cell === "roof_left" ? houseRight : fortressHouseLeftInside,
      },
      [FOG]: { visibility, type: "terrain" },
      [LAYER]: {},
      [LIGHT]: {
        brightness: 0,
        darkness: 1,
        visibility: 0,
        orientation: "right",
      },
      [POSITION]: { x, y },
      [SPRITE]: cell === "roof_left" ? roofLeft : fortressRoofLeft,
      [RENDERABLE]: { generation: 0 },
    });
    all.push(wallEntity);
    return { cell: wallEntity, all };
  } else if (cell === "roof_right" || cell === "fortress_roof_right") {
    const wallEntity = entities.createWall(world, {
      [COLLIDABLE]: {},
      [ENTERABLE]: {
        sprite: cell === "roof_right" ? houseLeft : fortressHouseRightInside,
      },
      [FOG]: { visibility, type: "terrain" },
      [LAYER]: {},
      [LIGHT]: {
        brightness: 0,
        darkness: 1,
        visibility: 0,
        orientation: "left",
      },
      [POSITION]: { x, y },
      [SPRITE]: cell === "roof_right" ? roofRight : fortressRoofRight,
      [RENDERABLE]: { generation: 0 },
    });
    all.push(wallEntity);
    return { cell: wallEntity, all };
  } else if (
    cell === "roof_left_up" ||
    cell === "fortress_roof_left_up" ||
    cell === "igloo_roof_left_up"
  ) {
    const wallEntity = entities.createWall(world, {
      [COLLIDABLE]: {},
      [ENTERABLE]: {
        sprite:
          cell === "roof_left_up"
            ? roofLeftUpInside
            : cell === "fortress_roof_left_up"
            ? fortressRoofLeftUpInside
            : iglooLeftUpInside,
      },
      [FOG]: { visibility, type: "float" },
      [LAYER]: {},
      [LIGHT]: { brightness: 0, darkness: 0, visibility: 0 },
      [POSITION]: { x, y },
      [SPRITE]:
        cell === "roof_left_up"
          ? roofLeftUp
          : cell === "fortress_roof_left_up"
          ? fortressRoofLeftUp
          : iglooRoofLeftUp,
      [RENDERABLE]: { generation: 0 },
    });
    all.push(wallEntity);
    return { cell: wallEntity, all };
  } else if (
    cell === "roof_up" ||
    cell === "fortress_roof_up" ||
    cell === "igloo_roof_up"
  ) {
    const wallEntity = entities.createWall(world, {
      [COLLIDABLE]: {},
      [ENTERABLE]: {
        sprite:
          cell === "roof_up"
            ? roofUpInside
            : cell === "fortress_roof_up"
            ? fortressRoofUpInside
            : iglooUpInside,
      },
      [FOG]: { visibility, type: "float" },
      [LAYER]: {},
      [LIGHT]: {
        brightness: 0,
        darkness: 1,
        visibility: 0,
        orientation: "down",
      },
      [POSITION]: { x, y },
      [SPRITE]:
        cell === "roof_up"
          ? roofUp
          : cell === "fortress_roof_up"
          ? fortressRoofUp
          : iglooRoofUp,
      [RENDERABLE]: { generation: 0 },
    });
    all.push(wallEntity);
    return { cell: wallEntity, all };
  } else if (
    cell === "roof_up_right" ||
    cell === "fortress_roof_up_right" ||
    cell === "igloo_roof_up_right"
  ) {
    const wallEntity = entities.createWall(world, {
      [COLLIDABLE]: {},
      [ENTERABLE]: {
        sprite:
          cell === "roof_up_right"
            ? roofUpRightInside
            : cell === "fortress_roof_up_right"
            ? fortressRoofUpRightInside
            : iglooUpRightInside,
      },
      [LAYER]: {},
      [LIGHT]: { brightness: 0, darkness: 0, visibility: 0 },
      [FOG]: { visibility, type: "float" },
      [POSITION]: { x, y },
      [SPRITE]:
        cell === "roof_up_right"
          ? roofUpRight
          : cell === "fortress_roof_up_right"
          ? fortressRoofUpRight
          : iglooRoofUpRight,
      [RENDERABLE]: { generation: 0 },
    });
    all.push(wallEntity);
    return { cell: wallEntity, all };
  } else if (cell === "roof_down_left" || cell === "fortress_roof_down_left") {
    const wallEntity = entities.createWall(world, {
      [COLLIDABLE]: {},
      [ENTERABLE]: {
        sprite:
          cell === "roof_down_left" ? houseRight : fortressHouseLeftInside,
      },
      [FOG]: { visibility, type: "terrain" },
      [LAYER]: {},
      [LIGHT]: {
        brightness: 0,
        darkness: 1,
        visibility: 0,
        orientation: "right",
      },
      [POSITION]: { x, y },
      [SPRITE]: cell === "roof_down_left" ? roofDownLeft : fortressRoofDownLeft,
      [RENDERABLE]: { generation: 0 },
    });
    all.push(wallEntity);
    return { cell: wallEntity, all };
  } else if (cell === "roof_down" || cell === "fortress_roof_down") {
    const facadeEntity = entities.createFacade(world, {
      [ENTERABLE]: { sprite: none },
      [FOG]: { visibility, type: "float" },
      [LAYER]: {},
      [POSITION]: { x, y },
      [SPRITE]: cell === "roof_down" ? roofDown : fortressRoofDown,
      [RENDERABLE]: { generation: 0 },
    });
    all.push(facadeEntity);
    return { cell: facadeEntity, all };
  } else if (
    cell === "roof_right_down" ||
    cell === "fortress_roof_right_down"
  ) {
    const wallEntity = entities.createWall(world, {
      [COLLIDABLE]: {},
      [ENTERABLE]: {
        sprite:
          cell === "roof_right_down" ? houseLeft : fortressHouseRightInside,
      },
      [FOG]: { visibility, type: "terrain" },
      [LAYER]: {},
      [LIGHT]: {
        brightness: 0,
        darkness: 1,
        visibility: 0,
        orientation: "left",
      },
      [POSITION]: { x, y },
      [SPRITE]:
        cell === "roof_right_down" ? roofRightDown : fortressRoofRightDown,
      [RENDERABLE]: { generation: 0 },
    });
    all.push(wallEntity);
    return { cell: wallEntity, all };
  } else if (cell === "house_window" || cell === "fortress_house_window") {
    const facadeEntity = entities.createFacade(world, {
      [ENTERABLE]: { sprite: none },
      [FOG]: { visibility, type: "float" },
      [LAYER]: {},
      [POSITION]: { x, y },
      [SPRITE]: cell === "house_window" ? window : fortressWindow,
      [RENDERABLE]: { generation: 0 },
    });
    all.push(facadeEntity);
    return { cell: facadeEntity, all };
  } else if (cell === "house_druid" || cell === "fortress_druid") {
    const wallEntity = entities.createWall(world, {
      [COLLIDABLE]: {},
      [ENTERABLE]: {
        sprite: cell === "house_druid" ? wallInside : fortressWallInside,
      },
      [FOG]: { visibility, type: "terrain" },
      [LAYER]: {},
      [LIGHT]: {
        brightness: 0,
        darkness: 1,
        visibility: 0,
        orientation: "down",
      },
      [POSITION]: { x, y },
      [SPRITE]: houseDruid,
      [RENDERABLE]: { generation: 0 },
    });
    all.push(wallEntity);
    return { cell: wallEntity, all };
  } else if (cell === "house_smith" || cell === "fortress_smith") {
    const wallEntity = entities.createWall(world, {
      [COLLIDABLE]: {},
      [ENTERABLE]: {
        sprite: cell === "house_smith" ? wallInside : fortressWallInside,
      },
      [FOG]: { visibility, type: "terrain" },
      [LAYER]: {},
      [LIGHT]: {
        brightness: 0,
        darkness: 1,
        visibility: 0,
        orientation: "down",
      },
      [POSITION]: { x, y },
      [SPRITE]: houseSmith,
      [RENDERABLE]: { generation: 0 },
    });
    all.push(wallEntity);
    return { cell: wallEntity, all };
  } else if (cell === "house_trader" || cell === "fortress_trader") {
    const wallEntity = entities.createWall(world, {
      [COLLIDABLE]: {},
      [ENTERABLE]: {
        sprite: cell === "house_trader" ? wallInside : fortressWallInside,
      },
      [FOG]: { visibility, type: "terrain" },
      [LAYER]: {},
      [LIGHT]: {
        brightness: 0,
        darkness: 1,
        visibility: 0,
        orientation: "down",
      },
      [POSITION]: { x, y },
      [SPRITE]: houseTrader,
      [RENDERABLE]: { generation: 0 },
    });
    all.push(wallEntity);
    return { cell: wallEntity, all };
  } else if (cell === "chest_tower_statue") {
    const towerEntity = entities.createTerrain(world, {
      [COLLIDABLE]: {},
      [FOG]: { visibility, type: "object" },
      [POSITION]: { x, y },
      [SPRITE]: [rock1, rock2][random(0, 1)],
      [RENDERABLE]: { generation: 0 },
    });
    all.push(towerEntity);
    setIdentifier(world, towerEntity, "chest_tower_statue");
    return { cell: towerEntity, all };
  } else if (cell === "chest_tower") {
    const towerUnit = generateNpcData("waveTower");
    const towerEntity = entities.createTower(world, {
      [ACTIONABLE]: {
        spellTriggered: false,
        skillTriggered: false,
        interactTriggered: false,
        toolEquipped: false,
      },
      [AFFECTABLE]: getEmptyAffectable(),
      [ATTACKABLE]: {},
      [BEHAVIOUR]: { patterns: towerUnit.patterns },
      [BELONGABLE]: { faction: towerUnit.faction },
      [BUMPABLE]: { generation: 0 },
      [DROPPABLE]: {
        decayed: false,
        evaporate: towerUnit.evaporate,
      },
      [EQUIPPABLE]: {},
      [FOG]: { visibility, type: "unit" },
      [INVENTORY]: { items: [] },
      [LAYER]: {},
      [MELEE]: { hits: 0 },
      [MOVABLE]: {
        orientations: [],
        reference: world.getEntityId(world.metadata.gameEntity),
        spring: towerUnit.spring || {
          duration: 200,
        },
        lastInteraction: 0,
        flying: false,
        swimming: false,
      },
      [NPC]: { type: towerUnit.type },
      [ORIENTABLE]: {},
      [POSITION]: { x, y },
      [RECHARGABLE]: { hit: false },
      [REMAINABLE]: { cell: towerUnit.remains },
      [RENDERABLE]: { generation: 0 },
      [SEQUENCABLE]: { states: {} },
      [SHOOTABLE]: { shots: 0 },
      [SPRITE]: towerUnit.sprite,
      [SHADOWABLE]: towerUnit.shadow,
      [STATS]: towerUnit.stats,
      [SWIMMABLE]: { swimming: false },
      [TOOLTIP]: {
        dialogs: [],
        persistent: false,
        nextDialog: -1,
      },
    });
    all.push(towerEntity);
    populateInventory(
      world,
      towerEntity,
      towerUnit.items,
      towerUnit.equipments
    );
    setIdentifier(world, towerEntity, "chest_tower");
    return { cell: towerEntity, all };
  } else if (cell === "ilex_elite") {
    const eliteUnit = generateNpcData("ilexElite");

    // create unit and base
    const eliteEntity = entities.createBoss(world, {
      [ACTIONABLE]: {
        spellTriggered: false,
        skillTriggered: false,
        interactTriggered: false,
        toolEquipped: false,
      },
      [BEHAVIOUR]: {
        patterns: [{ name: "passive", memory: {} }, ...eliteUnit.patterns],
      },
      [BELONGABLE]: { faction: eliteUnit.faction },
      [BUMPABLE]: { generation: 0 },
      [CLICKABLE]: { clicked: false, player: true },
      [COLLIDABLE]: {},
      [EQUIPPABLE]: {},
      [FOG]: { visibility, type: "object" },
      [FRAGMENT]: { structure: -1 },
      [INVENTORY]: { items: [] },
      [LAYER]: {},
      [MELEE]: { hits: 0 },
      [MOVABLE]: {
        orientations: [],
        reference: world.getEntityId(world.metadata.gameEntity),
        spring: eliteUnit.spring || {
          duration: 200,
        },
        lastInteraction: 0,
        flying: false,
        swimming: false,
      },
      [NPC]: { type: eliteUnit.type },
      [ORIENTABLE]: {},
      [POSITION]: { x, y },
      [RECHARGABLE]: { hit: false },
      [REMAINABLE]: { cell: eliteUnit.remains },
      [RENDERABLE]: { generation: 0 },
      [SEQUENCABLE]: { states: {} },
      [SPRITE]: eliteUnit.sprite,
      [SHADOWABLE]: eliteUnit.shadow,
      [STATS]: eliteUnit.stats,
      [STRUCTURABLE]: {},
      [SWIMMABLE]: { swimming: false },
      [TOOLTIP]: { dialogs: [], persistent: false, nextDialog: -1 },
      [VANISHABLE]: {
        decayed: false,
        cells: eliteUnit.vanish?.cells || [],
        type: eliteUnit.vanish?.type || "evaporate",
        evaporate: eliteUnit.vanish?.evaporate,
      },
    });
    all.push(eliteEntity);
    populateInventory(
      world,
      eliteEntity,
      eliteUnit.items,
      eliteUnit.equipments
    );
    setIdentifier(world, eliteEntity, "ilex_elite");
    setPoi(world, eliteEntity, addBackground([ilex], colors.black)[0]);
    const eliteId = world.getEntityId(eliteEntity);
    eliteEntity[FRAGMENT].structure = eliteId;

    // create stem and leaves
    const ilexLimbs: {
      offset: Position;
      sprite: Sprite;
      orientation?: Orientation;
    }[] = [
      { offset: { x: 1, y: 0 }, sprite: eliteUnit.sprite },
      { offset: { x: 1, y: 1 }, sprite: eliteUnit.sprite },
      { offset: { x: 1, y: 2 }, sprite: eliteUnit.sprite },
      { offset: { x: 0, y: 2 }, sprite: eliteUnit.sprite },
      { offset: { x: -1, y: 2 }, sprite: eliteUnit.sprite },
      { offset: { x: -1, y: 1 }, sprite: eliteUnit.sprite },
      { offset: { x: -1, y: 0 }, sprite: eliteUnit.sprite },
    ];

    for (const { offset, sprite, orientation } of ilexLimbs) {
      const limbEntity = entities.createLimb(world, {
        [ACTIONABLE]: {
          spellTriggered: false,
          skillTriggered: false,
          interactTriggered: false,
          toolEquipped: false,
        },
        [BUMPABLE]: { generation: 0 },
        [COLLIDABLE]: {},
        [DROPPABLE]: {
          decayed: false,
          evaporate: eliteUnit.vanish?.evaporate,
        },
        [FOG]: { visibility, type: "object" },
        [FRAGMENT]: { structure: eliteId },
        [LAYER]: {},
        [MOVABLE]: {
          orientations: [],
          reference: world.getEntityId(world.metadata.gameEntity),
          spring: eliteUnit.spring || {
            duration: 200,
          },
          lastInteraction: 0,
          flying: false,
          swimming: false,
        },
        [ORIENTABLE]: { facing: orientation },
        [POSITION]: combine(size, { x, y }, offset),
        [REMAINABLE]: { cell: eliteUnit.remains },
        [RENDERABLE]: { generation: 0 },
        [SEQUENCABLE]: { states: {} },
        [SHOOTABLE]: { shots: 0 },
        [SPRITE]: sprite,
      });
      all.push(limbEntity);
    }

    return { cell: eliteEntity, all };
  } else if (cell === "oak_boss") {
    const bossUnit = generateNpcData("oakBoss");

    // create unit and base
    const bossEntity = entities.createBoss(world, {
      [ACTIONABLE]: {
        spellTriggered: false,
        skillTriggered: false,
        interactTriggered: false,
        toolEquipped: false,
      },
      [BEHAVIOUR]: { patterns: bossUnit.patterns },
      [BELONGABLE]: { faction: bossUnit.faction },
      [BUMPABLE]: { generation: 0 },
      [COLLIDABLE]: {},
      [CLICKABLE]: { clicked: false, player: true },
      [EQUIPPABLE]: {},
      [FOG]: { visibility, type: "object" },
      [FRAGMENT]: { structure: -1 },
      [INVENTORY]: { items: [] },
      [LAYER]: {},
      [MELEE]: { hits: 0 },
      [MOVABLE]: {
        orientations: [],
        reference: world.getEntityId(world.metadata.gameEntity),
        spring: bossUnit.spring || {
          duration: 200,
        },
        lastInteraction: 0,
        flying: false,
        swimming: false,
      },
      [NPC]: { type: bossUnit.type },
      [ORIENTABLE]: {},
      [POSITION]: { x, y },
      [RECHARGABLE]: { hit: false },
      [REMAINABLE]: {},
      [RENDERABLE]: { generation: 0 },
      [SEQUENCABLE]: { states: {} },
      [SPRITE]: oakLeaves,
      [STATS]: bossUnit.stats,
      [STRUCTURABLE]: {},
      [SWIMMABLE]: { swimming: false },
      [TOOLTIP]: { dialogs: [], persistent: false, nextDialog: -1 },
      [VANISHABLE]: {
        decayed: false,
        cells: bossUnit.vanish?.cells || [],
        type: bossUnit.vanish?.type || "evaporate",
        evaporate: bossUnit.vanish?.evaporate,
      },
    });
    all.push(bossEntity);
    populateInventory(world, bossEntity, bossUnit.items, bossUnit.equipments);
    setIdentifier(world, bossEntity, "oak_boss");
    setPoi(world, bossEntity, addBackground([oakBossUnit], colors.black)[0]);
    const bossId = world.getEntityId(bossEntity);
    bossEntity[FRAGMENT].structure = bossId;

    // create stem and leaves
    const oakLimbs: {
      offset: Position;
      sprite: Sprite;
      orientation?: Orientation;
    }[] = [
      { offset: { x: 0, y: 3 }, sprite: oakStem, orientation: "down" },
      {
        offset: { x: 0, y: 2 },
        sprite: oakStem,
        orientation: choice("left", "right"),
      },
      { offset: { x: -2, y: 1 }, sprite: oakLeaves, orientation: "down" },
      { offset: { x: -1, y: 1 }, sprite: oakLeaves },
      { offset: { x: 0, y: 1 }, sprite: oakMouth },
      { offset: { x: 1, y: 1 }, sprite: oakLeaves },
      { offset: { x: 2, y: 1 }, sprite: oakLeaves, orientation: "down" },
      { offset: { x: -2, y: 0 }, sprite: oakLeaves, orientation: "left" },
      { offset: { x: -1, y: 0 }, sprite: oakLeaves },
      { offset: { x: 0, y: 0 }, sprite: oakLeaves },
      { offset: { x: 1, y: 0 }, sprite: oakLeaves },
      { offset: { x: 2, y: 0 }, sprite: oakLeaves, orientation: "right" },
      { offset: { x: -1, y: -1 }, sprite: oakLeaves, orientation: "left" },
      { offset: { x: 0, y: -1 }, sprite: oakLeaves },
      { offset: { x: 1, y: -1 }, sprite: oakLeaves, orientation: "right" },
    ];

    for (const { offset, sprite, orientation } of oakLimbs) {
      const limbEntity = entities.createLimb(world, {
        [ACTIONABLE]: {
          spellTriggered: false,
          skillTriggered: false,
          interactTriggered: false,
          toolEquipped: false,
        },
        [BUMPABLE]: { generation: 0 },
        [COLLIDABLE]: {},
        [DROPPABLE]: { decayed: false, evaporate: bossUnit.vanish?.evaporate },
        [FOG]: { visibility, type: "object" },
        [FRAGMENT]: { structure: bossId },
        [LAYER]: {},
        [MOVABLE]: {
          orientations: [],
          reference: world.getEntityId(world.metadata.gameEntity),
          spring: bossUnit.spring || {
            duration: 200,
          },
          lastInteraction: 0,
          flying: false,
          swimming: false,
        },
        [ORIENTABLE]: { facing: orientation },
        [POSITION]: combine(size, { x, y }, offset),
        [REMAINABLE]: {},
        [RENDERABLE]: { generation: 0 },
        [SEQUENCABLE]: { states: {} },
        [SHOOTABLE]: { shots: 0 },
        [SPRITE]: sprite,
      });
      all.push(limbEntity);
    }

    // create room
    const roomEntity = entities.createRoom(world, {
      [LIGHT]: { brightness: 0, darkness: 0, visibility: 0 },
      [POSITION]: { x: 0, y: 0 },
      [RENDERABLE]: { generation: 0 },
      [SEQUENCABLE]: { states: {} },
      [SPRITE]: none,
      [VIEWABLE]: { active: false, priority: 50 },
    });
    all.push(roomEntity);
    npcSequence(world, roomEntity, "oakRoom", {});
    setIdentifier(world, roomEntity, "oakRoom");

    return { cell: bossEntity, all };
  } else if (cell === "worm_boss") {
    const bossUnit = generateNpcData("wormBoss");

    // create unit and base
    const bossEntity = entities.createRoaming(world, {
      [ACTIONABLE]: {
        spellTriggered: false,
        skillTriggered: false,
        interactTriggered: false,
        toolEquipped: false,
      },
      [AFFECTABLE]: getEmptyAffectable(),
      [ATTACKABLE]: { scratchColor: bossUnit.scratch },
      [BEHAVIOUR]: { patterns: bossUnit.patterns },
      [BELONGABLE]: { faction: bossUnit.faction },
      [BUMPABLE]: { generation: 0 },
      [CASTABLE]: {
        ...getEmptyCastable(world, world.metadata.gameEntity),
        ...getAbilityStats({}, bossUnit.type),
      },
      [EQUIPPABLE]: {},
      [EXERTABLE]: { castable: -1 },
      [FOG]: { visibility: "visible", type: "unit", fixed: true },
      [FRAGMENT]: { structure: -1 },
      [INVENTORY]: { items: [] },
      [LAYER]: {},
      [MELEE]: { hits: 0 },
      [MOVABLE]: {
        orientations: [],
        reference: world.getEntityId(world.metadata.gameEntity),
        spring: bossUnit.spring || {
          duration: 350,
        },
        lastInteraction: 0,
        flying: bossUnit.flying,
        swimming: false,
      },
      [NPC]: { type: bossUnit.type },
      [ORIENTABLE]: {},
      [POSITION]: { x, y },
      [RECHARGABLE]: { hit: false },
      [RENDERABLE]: { generation: 0 },
      [SEQUENCABLE]: { states: {} },
      [SHOOTABLE]: { shots: 0 },
      [SPRITE]: wormMouthBody,
      [STATS]: bossUnit.stats,
      [STRUCTURABLE]: {},
      [SWIMMABLE]: { swimming: false },
      [TOOLTIP]: { dialogs: [], persistent: false, nextDialog: -1 },
      [VANISHABLE]: {
        decayed: false,
        cells: bossUnit.vanish?.cells || [],
        type: bossUnit.vanish?.type || "evaporate",
        color: bossUnit.vanish?.color,
        evaporate: bossUnit.vanish?.evaporate,
      },
    });
    all.push(bossEntity);
    populateInventory(world, bossEntity, bossUnit.items, bossUnit.equipments);
    bossEntity[CASTABLE].caster = world.getEntityId(bossEntity);
    bossEntity[EXERTABLE].castable = world.getEntityId(bossEntity);

    bossEntity[BELONGABLE].faction = "wild";
    setIdentifier(world, bossEntity, "worm_boss");
    const bossId = world.getEntityId(bossEntity);
    bossEntity[FRAGMENT].structure = bossId;
    createSequence<"limb", LimbSequence>(
      world,
      bossEntity,
      "limb",
      "unitLimbs",
      {
        type: "wormMouth",
        position: copy(bossEntity[POSITION]),
        areas: [],
        orientation: "up",
      }
    );

    return { cell: bossEntity, all };
  } else if (cell === "worm_bait") {
    const { harvestable: sandHarvestable } = getHarvestConfig("sand");
    all.push(
      entities.createPaving(world, {
        [DROPPABLE]: { decayed: false },
        [HARVESTABLE]: sandHarvestable,
        [FOG]: { visibility, type: "terrain" },
        [POSITION]: { x, y },
        [RENDERABLE]: { generation: 0 },
        [SEQUENCABLE]: { states: {} },
        [SPRITE]: sand,
        [TEMPO]: { amount: -2 },
      })
    );
    const wormEntity = createWormBait(world, { x, y }, visibility);
    all.push(wormEntity);
    const room = entities.createRoom(world, {
      [LIGHT]: { brightness: 0, darkness: 0, visibility: 0 },
      [POSITION]: combine(size, { x, y }, { x: 0, y: 4 }),
      [RENDERABLE]: { generation: 0 },
      [SEQUENCABLE]: { states: {} },
      [SPRITE]: none,
      [VIEWABLE]: { active: false, priority: 50 },
    });
    all.push(room);
    setIdentifier(world, room, "wormRoom");
    npcSequence(world, room, "wormRoom", {});
    const roomPin = entities.createPin(world, {
      [POSITION]: copy(room[POSITION]),
    });
    setIdentifier(world, roomPin, "worm_room");
    all.push(roomPin);
    return { cell: wormEntity, all };
  } else if (cell === "chest_boss") {
    const bossUnit = generateNpcData("chestBoss");

    const bossEntity = entities.createMob(world, {
      [ACTIONABLE]: {
        spellTriggered: false,
        skillTriggered: false,
        interactTriggered: false,
        toolEquipped: false,
      },
      [AFFECTABLE]: getEmptyAffectable(),
      [ATTACKABLE]: {},
      [BEHAVIOUR]: { patterns: bossUnit.patterns },
      [BELONGABLE]: { faction: bossUnit.faction },
      [BUMPABLE]: { generation: 0 },
      [DROPPABLE]: { decayed: false },
      [EQUIPPABLE]: {},
      [FOG]: { visibility, type: "unit" },
      [HOOKABLE]: { escaping: false },
      [INVENTORY]: { items: [] },
      [LAYER]: {},
      [MELEE]: { hits: 0 },
      [MOVABLE]: {
        orientations: [],
        reference: world.getEntityId(world.metadata.gameEntity),
        spring: bossUnit.spring || {
          duration: 200,
        },
        lastInteraction: 0,
        flying: false,
        swimming: false,
      },
      [NPC]: { type: bossUnit.type },
      [ORIENTABLE]: {},
      [POSITION]: { x, y },
      [RECHARGABLE]: { hit: false },
      [REMAINABLE]: {},
      [RENDERABLE]: { generation: 0 },
      [SEQUENCABLE]: { states: {} },
      [SHOOTABLE]: { shots: 0 },
      [SPRITE]: bossUnit.sprite,
      [SHADOWABLE]: bossUnit.shadow,
      [STATS]: bossUnit.stats,
      [SWIMMABLE]: { swimming: false },
      [TOOLTIP]: { dialogs: [], persistent: false, nextDialog: -1 },
    });
    all.push(bossEntity);
    populateInventory(world, bossEntity, bossUnit.items, bossUnit.equipments);

    npcSequence(world, bossEntity, "chestNpc", {});
    setIdentifier(world, bossEntity, "chest_boss");
    return { cell: bossEntity, all };
  } else if (cell === "chest_mob") {
    const mobUnit = generateNpcData(
      (["goldPrism", "goldOrb", "goldEye"] as const)[distribution(33, 33, 33)]
    );
    const mobEntity = entities.createMob(world, {
      [ACTIONABLE]: {
        spellTriggered: false,
        skillTriggered: false,
        interactTriggered: false,
        toolEquipped: false,
      },
      [AFFECTABLE]: getEmptyAffectable(),
      [ATTACKABLE]: {},
      [BEHAVIOUR]: {
        patterns: [{ name: "wait", memory: { ticks: 1 } }, ...mobUnit.patterns],
      },
      [BELONGABLE]: { faction: mobUnit.faction },
      [BUMPABLE]: { generation: 0 },
      [DROPPABLE]: { decayed: false },
      [EQUIPPABLE]: {},
      [FOG]: { visibility: "hidden", type: "unit" },
      [HOOKABLE]: { escaping: false },
      [INVENTORY]: { items: [] },
      [LAYER]: {},
      [MELEE]: { hits: 0 },
      [MOVABLE]: {
        orientations: [],
        reference: world.getEntityId(world.metadata.gameEntity),
        spring: mobUnit.spring || {
          duration: 200,
        },
        lastInteraction: 0,
        flying: false,
        swimming: false,
      },
      [NPC]: { type: mobUnit.type },
      [ORIENTABLE]: {},
      [POSITION]: { x, y },
      [REMAINABLE]: {},
      [RENDERABLE]: { generation: 0 },
      [RECHARGABLE]: { hit: false },
      [SEQUENCABLE]: { states: {} },
      [SHOOTABLE]: { shots: 0 },
      [SPRITE]: mobUnit.sprite,
      [SHADOWABLE]: mobUnit.shadow,
      [STATS]: mobUnit.stats,
      [SWIMMABLE]: { swimming: false },
      [TOOLTIP]: {
        dialogs: [],
        persistent: true,
        nextDialog: -1,
      },
    });
    all.push(mobEntity);
    populateInventory(
      world,
      mobEntity,
      [
        {
          stat: (["hp", "mp"] as const)[distribution(70, 30)],
          amount: 1,
        },
      ],
      mobUnit.equipments
    );
    setIdentifier(world, mobEntity, "chest_mob");
    return { cell: mobEntity, all };
  } else if (cell === "portal" || cell === "continue_portal") {
    const currentLevel = world.metadata.gameEntity[LEVEL].name;
    const inMenu = currentLevel === "LEVEL_MENU";
    const loading = cell === "continue_portal";
    const level = levelConfig[currentLevel];
    const portalEntity = entities.createPortal(world, {
      [COLLIDABLE]: {},
      [FOG]: { visibility, type: "float" },
      [LAYER]: {},
      [POSITION]: { x, y },
      [RENDERABLE]: { generation: 0 },
      [SEQUENCABLE]: { states: {} },
      [SPRITE]: portal,
      [TOOLTIP]: {
        dialogs: [],
        persistent: false,
        nextDialog: -1,
      },
      [WARPABLE]: {
        name: level.warps[0],
      },
    });
    all.push(portalEntity);

    if (loading) {
      setIdentifier(world, portalEntity, "continue_portal");
      setContinuePortal(world, portalEntity, getSaveSummaries().length > 0);
      return { cell: portalEntity, all };
    }

    createSequence<"vortex", VortexSequence>(
      world,
      portalEntity,
      "vortex",
      "vortexDots",
      {
        generation: 0,
      }
    );
    const mapText = getPortalMapLines();
    createPopup(world, portalEntity, {
      tabs: inMenu ? ["class", "style", "warp"] : ["warp"],
      lines: inMenu ? [[], [], mapText] : [mapText],
      verticalIndezes: inMenu ? [0, 0, 0] : [level.mapOffsetY - 2],
    });
    return { cell: portalEntity, all };
  } else if (
    cell === "settings_music" ||
    cell === "settings_sound" ||
    cell === "settings_controls" ||
    cell === "lever"
  ) {
    const leverEntity = entities.createLever(world, {
      [CLICKABLE]: { clicked: false, player: true },
      [COLLIDABLE]: {},
      [FOG]: { visibility, type: "object" },
      [POSITION]: { x, y },
      [RENDERABLE]: { generation: 0 },
      [SEQUENCABLE]: { states: {} },
      [SPRITE]: cell === "lever" ? leverOff : leverOn,
      [TOOLTIP]: {
        dialogs:
          cell === "settings_music"
            ? [createDialog("Music on")]
            : cell === "settings_sound"
            ? [createDialog("Sound on")]
            : cell === "settings_controls"
            ? [createDialog("Left side")]
            : [],

        persistent: false,
        nextDialog: -1,
      },
    });
    all.push(leverEntity);
    if (cell !== "lever") {
      setIdentifier(world, leverEntity, cell);
    }
    return { cell: leverEntity, all };
  } else if (cell === "fountain") {
    const fountainEntity = entities.createFountain(world, {
      [COLLIDABLE]: {},
      [FOG]: { visibility, type: "object" },
      [FRAGMENT]: { structure: -1 },
      [POSITION]: { x, y },
      [RENDERABLE]: { generation: 0 },
      [SEQUENCABLE]: { states: {} },
      [STRUCTURABLE]: {},
      [SPRITE]: fountain,
    });
    all.push(fountainEntity);
    const fountainId = world.getEntityId(fountainEntity);
    fountainEntity[FRAGMENT].structure = fountainId;

    createSequence<"fountain", FountainSequence>(
      world,
      fountainEntity,
      "fountain",
      "fountainSplash",
      {
        generation: 0,
      }
    );
    [-1, 0, 1].forEach((columnOffset) => {
      [-1, 0, 1].forEach((rowOffset) => {
        all.push(
          entities.createPond(world, {
            [FOG]: {
              visibility,
              type: "object",
            },
            [FRAGMENT]: { structure: fountainId },
            [ORIENTABLE]: {
              facing: (
                [
                  "left",
                  "up",
                  "up",
                  "left",
                  undefined,
                  "right",
                  "down",
                  "down",
                  "right",
                ] as const
              )[columnOffset + 1 + (rowOffset + 1) * 3],
            },
            [POSITION]: { x: x + columnOffset, y: y + rowOffset },
            [REFILLABLE]: { element: "water" },
            [RENDERABLE]: { generation: 0 },
            [SPRITE]:
              (columnOffset + rowOffset + 2) % 2 === 0
                ? fountainCorner
                : fountainSide,
          })
        );
      });
    });
    return { cell: fountainEntity, all };
  } else if (cell === "kettle" || cell === "kettle_passive") {
    const isPassive = cell === "kettle_passive";
    const kettleEntity = entities.createBrewing(world, {
      [DROPPABLE]: { decayed: false },
      [HARVESTABLE]: getHarvestConfig("kettle").harvestable,
      [BREWABLE]: { queue: [] },
      [BURNABLE]: {
        burning: !isPassive,
        eternal: !isPassive,
        simmer: !isPassive,
        decayed: false,
        combusted: false,
      },
      [COLLIDABLE]: {},
      [FOG]: { visibility: "hidden", type: "unit" },
      [INVENTORY]: { items: [] },
      [LAYER]: {},
      [LOOTABLE]: { disposable: false },
      [POSITION]: { x, y },
      [RENDERABLE]: { generation: 0 },
      [SEQUENCABLE]: { states: {} },
      [SPRITE]: kettle,
      [TOOLTIP]: {
        dialogs: [],
        persistent: false,
        nextDialog: -1,
      },
    });
    all.push(kettleEntity);
    if (!isPassive) {
      createPopup(world, kettleEntity!, {
        recipes: brewingRecipes,
        tabs: ["brew"],
      });
    }
    return { cell: kettleEntity, all };
  } else if (cell === "bench" || cell === "bench_passive") {
    const isPassive = cell === "bench_passive";
    const benchEntity = entities.createCrafting(world, {
      [DROPPABLE]: { decayed: false },
      [HARVESTABLE]: getHarvestConfig("bench").harvestable,
      [CRAFTABLE]: {},
      [COLLIDABLE]: {},
      [FOG]: { visibility: "hidden", type: "unit" },
      [LAYER]: {},
      [POSITION]: { x, y },
      [RENDERABLE]: { generation: 0 },
      [SEQUENCABLE]: { states: {} },
      [SPRITE]: bench,
      [TOOLTIP]: {
        dialogs: [],
        persistent: false,
        nextDialog: -1,
      },
    });
    all.push(benchEntity);
    if (!isPassive) {
      createPopup(world, benchEntity!, {
        ingredients: craftingIngredients,
        tabs: ["craft"],
      });
    }
    return { cell: benchEntity, all };
  } else if (cell === "anvil" || cell === "anvil_passive") {
    const anvilEntity = entities.createForging(world, {
      [DROPPABLE]: { decayed: false },
      [HARVESTABLE]: getHarvestConfig("anvil").harvestable,
      [COLLIDABLE]: {},
      [FOG]: { visibility: "hidden", type: "unit" },
      [FORGABLE]: { steps: [], progress: 0, lastElapsed: 0 },
      [LAYER]: {},
      [POSITION]: { x, y },
      [RENDERABLE]: { generation: 0 },
      [SEQUENCABLE]: { states: {} },
      [SPRITE]: anvil,
      [TOOLTIP]: {
        dialogs: [],
        persistent: false,
        nextDialog: -1,
      },
    });
    all.push(anvilEntity);
    if (cell !== "anvil_passive") {
      createPopup(world, anvilEntity, {
        tabs: ["forge"],
      });
    }
    return { cell: anvilEntity, all };
  } else if (cell === "bed" || cell === "bed_left" || cell === "bed_right") {
    const furnitureOrientation = (["left", "right"] as const)[
      cell === "bed_left" ? 0 : cell === "bed_right" ? 1 : choice(0, 1)
    ];
    const invertFurniture = invertOrientation(furnitureOrientation) as
      | typeof furnitureOrientation
      | "right";
    const bedHeadSprites = { left: bedHeadLeft, right: bedHeadRight };
    const bedEndSprites = { left: bedEndLeft, right: bedEndRight };
    all.push(
      entities.createFurniture(world, {
        [FOG]: { visibility: "hidden", type: "terrain" },
        [LAYER]: {},
        [POSITION]: combine(size, { x, y }, orientationPoints[invertFurniture]),
        [SPRITE]: bedHeadSprites[invertFurniture],
        [RENDERABLE]: { generation: 0 },
        [COLLIDABLE]: {},
      })
    );
    const bedEntity = entities.createFurniture(world, {
      [FOG]: { visibility: "hidden", type: "terrain" },
      [LAYER]: {},
      [POSITION]: { x, y },
      [SPRITE]: bedCenter,
      [RENDERABLE]: { generation: 0 },
      [COLLIDABLE]: {},
    });
    all.push(bedEntity);
    all.push(
      entities.createFurniture(world, {
        [FOG]: { visibility: "hidden", type: "terrain" },
        [LAYER]: {},
        [POSITION]: combine(
          size,
          { x, y },
          orientationPoints[furnitureOrientation]
        ),
        [SPRITE]: bedEndSprites[furnitureOrientation],
        [RENDERABLE]: { generation: 0 },
        [COLLIDABLE]: {},
      })
    );
    return { cell: bedEntity, all };
  } else if (cell === "chair_left" || cell === "chair_right") {
    const furnitureOrientation = cell === "chair_left" ? "left" : "right";
    const chairSprites = { left: chairLeft, right: chairRight };
    const chairEntity = entities.createFloor(world, {
      [FOG]: { visibility: "hidden", type: "terrain" },
      [LAYER]: {},
      [POSITION]: { x, y },
      [SPRITE]: chairSprites[furnitureOrientation],
      [RENDERABLE]: { generation: 0 },
    });
    all.push(chairEntity);
    return { cell: chairEntity, all };
  } else if (cell === "table") {
    const tableEntity = entities.createFurniture(world, {
      [FOG]: { visibility: "hidden", type: "terrain" },
      [LAYER]: {},
      [POSITION]: { x, y },
      [SPRITE]: table,
      [RENDERABLE]: { generation: 0 },
      [COLLIDABLE]: {},
    });
    all.push(tableEntity);
    return { cell: tableEntity, all };
  } else if (cell === "1") {
    const patterns = [
      [...menuVersion.padStart(17)],
      [],
      [],
      [],
      [..."Tutorial  ", ".\x00:", ..."  ", ".\x00:"],
      [],
      [],
      [..."New Game  ", ".\x00:", ..."  ", ".\x00:"],
      [],
      [],
      [..."Continue  ", ".\x00:", ..."  ", ".\x00:"],
      [],
      [],
      [..."BG Music  ", ".\x00:", ..."  ", ".\x00:"],
      [],
      [],
      [..."Sound FX  ", ".\x00:", ..."  ", ".\x00:"],
      [],
      [],
      [..."Controls  ", ".\x00:", ..."  ", ".\x00:"],
      [],
      [],
      [..."Updates   ", ".\x00:", ..."  ", ".\x00:"],
      [],
      [],
      [..."Credits   ", ".\x00:", ..."  ", ".\x00:"],
    ];

    patterns.forEach((pattern, rowIndex) => {
      pattern.forEach((block, columnIndex) => {
        if (!block.trim()) return;

        const sprite = parseSprite(`\x08${block}`);
        if (!block[0].trim()) {
          all.push(
            entities.createGround(world, {
              [FOG]: {
                visibility,
                type: "terrain",
              },
              [POSITION]: add({ x, y }, { x: columnIndex, y: rowIndex }),
              [RENDERABLE]: { generation: 0 },
              [SPRITE]: sprite,
            })
          );
        } else {
          all.push(
            entities.createTerrain(world, {
              [COLLIDABLE]: {},
              [FOG]: {
                visibility,
                type: "object",
              },
              [POSITION]: add({ x, y }, { x: columnIndex, y: rowIndex }),
              [RENDERABLE]: { generation: 0 },
              [SPRITE]: sprite,
            })
          );
        }
      });
    });
    return { cell: all[0], all };
  } else if (cell !== "air") {
    console.error(`Invalid cell: "${cell}"!`);
  }
  return { cell: all[0], all };
};
