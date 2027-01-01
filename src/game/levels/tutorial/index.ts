import { levelConfig } from "..";
import { worldLoading } from "../../assets/loading";
import { entities, World } from "../../../engine";
import { Position, POSITION } from "../../../engine/components/position";
import { BiomeName, LEVEL, LevelName } from "../../../engine/components/level";
import { createMatrix, iterateMatrix, setMatrix } from "../../math/matrix";
import { leverPosition, roomSize, tutorialRooms, up4Center } from "./areas";
import { VIEWABLE } from "../../../engine/components/viewable";
import {
  assignBuilding,
  CellType,
  createCell,
  createNpc,
  insertArea,
  smoothenBeaches,
  smoothenWater,
} from "../../../bindings/creation";
import {
  assertIdentifierAndComponents,
  setIdentifier,
} from "../../../engine/utils";
import { npcSequence } from "../../assets/utils";
import { registerEntity } from "../../../engine/systems/map";
import { add, copy } from "../../math/std";
import { getItemBuyPrice } from "../../balancing/trading";
import { createPopup } from "../../../engine/systems/popup";
import { RENDERABLE } from "../../../engine/components/renderable";
import { SEQUENCABLE } from "../../../engine/components/sequencable";
import { FOG } from "../../../engine/components/fog";
import { SPRITE } from "../../../engine/components/sprite";
import { Item } from "../../../engine/components/item";
import { chairLeft, table } from "../../assets/sprites";
import { LAYER } from "../../../engine/components/layer";
import { COLLIDABLE } from "../../../engine/components/collidable";

export const tutorialSize = 72;
export const tutorialName: LevelName = "LEVEL_TUTORIAL";

export function* generateTutorial(world: World) {
  yield worldLoading(levelConfig.LEVEL_TUTORIAL.name);
  const size = world.metadata.gameEntity[LEVEL].size;
  const worldMap = createMatrix<CellType>(size, size, "mountain");
  world.metadata.gameEntity[LEVEL].cells = worldMap;
  world.metadata.gameEntity[LEVEL].objects = createMatrix(
    size,
    size,
    undefined
  );
  world.metadata.gameEntity[LEVEL].initialized = createMatrix(size, size, true);

  // insert rooms
  tutorialRooms.forEach((room, roomIndex) => {
    insertArea(world, room.area, room.offsetX, room.offsetY, true);

    // create door to previous room
    const isLast = roomIndex === tutorialRooms.length - 1;
    const vertical = room.offsetX === 0;
    const doorPosition = vertical
      ? { x: room.offsetX, y: room.offsetY - roomSize.y / 2 }
      : { x: room.offsetX - roomSize.x / 2, y: room.offsetY };

    const doorEntity = createCell(
      world,
      doorPosition,
      isLast ? "entry" : vertical ? "iron_entry" : "gold_entry",
      "fog"
    ).cell;
    setIdentifier(world, doorEntity, `${room.name}:door`);

    if (roomIndex === 0) return;

    // cover room until it is revealed
    for (let x = 1 - roomSize.x / 2; x < roomSize.x / 2; x += 1) {
      for (let y = 1 - roomSize.y / 2; y < roomSize.y / 2; y += 1) {
        const floatEntity = createCell(
          world,
          { x: x + room.offsetX, y: y + room.offsetY },
          "float",
          "fog"
        ).cell;
        setIdentifier(world, floatEntity!, `${room.name}:float`);
      }
    }
  });

  // replace fish with water to smoothen surroundings
  const fishPositions: Position[] = [];
  iterateMatrix(worldMap, (x, y, cell) => {
    if (cell !== "water_fish") return;

    fishPositions.push({ x, y });
    setMatrix(worldMap, x, y, "water_deep");
  });

  const smoothenedMatrix = smoothenBeaches(smoothenWater(worldMap));

  // mark sand as desert to allow tumbleweeds to sweep
  const biomeMatrix = createMatrix<BiomeName>(size, size, "jungle");
  world.metadata.gameEntity[LEVEL].biomes = biomeMatrix;

  let waveKey: number | undefined;
  iterateMatrix(smoothenedMatrix, (x, y, cell) => {
    if (cell === "sand" || cell === "beach" || cell.startsWith("desert_")) {
      setMatrix(biomeMatrix, x, y, "desert");
    }

    const { cell: placed } = createCell(
      world,
      { x, y },
      cell,
      cell === "mountain" ? "fog" : "hidden",
      false
    );
    if (cell === "iron_key") waveKey = placed.ITEM!.carrier;
  });

  fishPositions.forEach((position) => {
    createCell(world, position, "fish", "hidden", false);
  });

  const viewpointEntity = entities.createWorld(world, {
    [POSITION]: { x: 0, y: 0 },
    [RENDERABLE]: { generation: 0 },
    [SEQUENCABLE]: { states: {} },
    [VIEWABLE]: { active: true, priority: 30, spring: { duration: 0 } },
  });
  const boss = createCell(world, up4Center, "tutorialBoss", "hidden", false).cell;
  boss.BEHAVIOUR!.patterns.unshift({ name: "bandit_camp", memory: {} });
  npcSequence(world, viewpointEntity, "tutorialNpc", { waveKey, boss: world.getEntityId(boss) });

  // register all entities to allow post-processing
  const registerableEntites = world.getEntities([POSITION]);
  registerableEntites.forEach((registerableEntity) => {
    registerEntity(world, registerableEntity);
  });

  // post process buildings
  const guideDoor = assertIdentifierAndComponents(world, "guide_door", [
    POSITION,
  ]);
  const guideHouse = add(guideDoor[POSITION], { x: 1, y: -2 });
  assignBuilding(world, guideHouse);
  entities.createFurniture(world, {
    [FOG]: { visibility: "hidden", type: "terrain" },
    [LAYER]: {},
    [POSITION]: copy(guideHouse),
    [SPRITE]: table,
    [RENDERABLE]: { generation: 0 },
    [COLLIDABLE]: {},
  });
  entities.createFloor(world, {
    [FOG]: { visibility: "hidden", type: "terrain" },
    [LAYER]: {},
    [POSITION]: add(guideHouse, { x: -1, y: 0 }),
    [SPRITE]: chairLeft,
    [RENDERABLE]: { generation: 0 },
  });

  // create guide with shop
  const guideItems: Omit<Item, "carrier" | "bound">[] = [
    {
      consume: "key",
      material: "iron",
      amount: 1,
    },
    {
      stackable: "apple",
      amount: 1,
    },
    {
      stackable: "banana",
      amount: 1,
    },
  ];

  const guidePosition = add(guideHouse, { x: 2, y: 0 });
  const guideEntity = createNpc(world, "guide", guidePosition);
  createPopup(world, guideEntity, {
    deals: guideItems.map((item) => ({
      item,
      stock: item.consume ? 1 : Infinity,
      prices: item.consume
        ? [{ stackable: "coin", amount: 1 }]
        : getItemBuyPrice(item),
    })),
    tabs: ["buy"],
  });

  // add lever to cycle back to fountain room
  const unlockLever = createCell(world, leverPosition, "lever", "hidden").cell;
  setIdentifier(world, unlockLever, "unlock_lever");
}
