import {
  createCell,
  createNpc,
  assignBuilding,
  insertArea,
  populateInventory,
  smoothenBeaches,
  CellType,
} from "../bindings/creation";
import createWorld, { createLevel, createSystems, preloadLevel, World } from "../engine/ecs";
import { createMatrix } from "../game/math/matrix";
import { createRng } from "../game/math/rng";
import { getWalkableMatrix } from "../game/math/path";
import { createPopup } from "../engine/systems/popup";
import { getTraderDeals } from "../game/balancing/trading";
import { moveEntity, registerEntity } from "../engine/systems/map";
import { colors } from "../game/assets/colors";
import { getClassData } from "../game/balancing/classes";
import { spriteRef } from "../game/assets/spriteIds";
import { createEffects } from "./effects";
import { none } from "../game/assets/sprites";

export const roomLevel = "LEVEL_ISLAND";
export const size = 72;
export const spawn = { x: 36, y: 36 };

export function prepareRoom(world: World, known: boolean) {
  world.metadata.initial = false;
  world.metadata.multiplayer = true;
  world.metadata.effects = createEffects();
  createLevel(world, roomLevel, size);
  const level = world.metadata.gameEntity.LEVEL;
  level.cells = createMatrix<CellType>(size, size, "air");
  level.objects = createMatrix(size, size, undefined);
  // Prisms turn at biome boundaries. Keep their route across the seam and
  // out of the spawn and workshop, even when a player is idle.
  level.biomes = createMatrix(size, size, "jungle");
  level.biomes.forEach((column, x) => {
    if (x >= 50 || x < 10) column.fill("desert");
  });
  level.initialized = createMatrix(size, size, known);
  // In the test room a knockout returns the same character to spawn.
  // The full game's halo changes actor identity and belongs to world transfers.
  createSystems(world, () => ({
    onUpdate() {
      for (const hero of world.getEntities(["PLAYER", "STATS", "POSITION", "SPAWNABLE"])) {
        if (hero.STATS.hp > 0) continue;
        hero.STATS.hp = hero.STATS.maxHp;
        moveEntity(world, hero, hero.SPAWNABLE.position, false);
      }
    },
  }));
  return level;
}

export function createRoom() {
  const world = createWorld();
  const level = prepareRoom(world, true);
  const random = Math.random;
  Math.random = createRng(42);
  try {
    const place = (x: number, y: number, rows: string[]) =>
      insertArea(
        world,
        rows.join("\n"),
        x + (rows[0].length - 1) / 2,
        y + (rows.length - 1) / 2,
        true
      );

    place(31, 26, [
      "╒╦╦╦╦╦╦╦╦╦╕",
      "╠╬╬╬╬╬╬╬╬╬╣",
      "╠╬╬╬╬╬╬╬╬╬╣",
      "╠╬╬╬╬╬╬╬╬╬╣",
      "╞╪╪╪╪╪╪╪╪╪╡",
      "└┴┴┴┴ ┴┴┴┴┘",
    ]);
    createCell(world, { x: 36, y: 31 }, "wood_door", "hidden", false);
    place(26, 33, [
      "  ### τ ,",
      " ##,   , ",
      " ß  , τ  ",
      " ß  #    ",
      " ßß  τ,  ",
      " ,  ███  ",
      " τ ,███  ",
    ]);
    place(33, 40, [
      "   ~~~~   ",
      " ~~α≈≈α~~ ",
      "~≈≈≈≈≈≈≈≈~",
      "~≈≈≈≈≈≈≈≈~",
      " ~~α≈≈α~~ ",
      "   ~~~~   ",
    ]);
    place(41, 33, [
      "±±±=±±±±±",
      "±       ±",
      "±  ███  ±",
      "=  █∙█  =",
      "±  █ █  ±",
      "±  !    ±",
      "±±±±±±±=±",
    ]);
    createCell(world, { x: 45, y: 37 }, "iron_door", "hidden", false);
    createCell(world, { x: 36, y: 34 }, "coin_one", "hidden", false);
    level.cells[36][38] = "soil_wet";
    place(51, 31, ["0    ◀  ", "        ", "   0    ", "        ", " ◀     0"]);
    place(15, 32, ["#  τ ,, τ#", ", ,   #   ", "  # ,    #", " τ   τ,  ,", " ,   # , τ"]);
    for (const [x, y, name] of [
      [17, 33, "rose"],
      [20, 35, "violet"],
      [23, 34, "clover"],
      [70, 34, "orb"],
      [1, 38, "prism"],
    ] as const) {
      level.cells[x][y] = name;
    }
    smoothenBeaches(level.cells, true);
    for (let x = 0; x < size; ++x) {
      for (let y = 0; y < size; ++y) {
        const cell = level.cells[x][y];
        if (cell && cell !== "air") createCell(world, { x, y }, cell, "hidden", false);
      }
    }
    // Keep a stocked pond even when random decorations in the room change.
    Math.random = createRng(1);
    for (const x of [35, 37, 39, 41]) {
      createCell(world, { x, y: 42 }, "habitat", "hidden", false);
    }
    const bench = createCell(world, { x: 33, y: 28 }, "bench", "hidden", false).cell;
    // Both stations are permanent fixtures for the lifetime of the room.
    world.removeComponentFromEntity(
      world.assertComponents(bench, ["HARVESTABLE"]),
      "HARVESTABLE",
      false
    );
    const trader = createNpc(world, "guide", { x: 39, y: 28 });
    trader.BEHAVIOUR.patterns = [];
    world.removeComponentFromEntity(trader, "ATTACKABLE", false);
    const deals = getTraderDeals();
    deals[0].stock = 1;
    createPopup(world, trader, { tabs: ["buy", "sell"], deals });
    for (const entity of world.getEntities(["POSITION"])) registerEntity(world, entity);
    assignBuilding(world, { x: 36, y: 28 });
    level.walkable = getWalkableMatrix(world);
    return { world, stations: [bench, trader] };
  } finally {
    Math.random = random;
  }
}

export type Room = ReturnType<typeof createRoom>;

export function joinRoom({ world, stations }: Room, slot: number) {
  const { cell, all } = createCell(
    world,
    { x: spawn.x + slot, y: spawn.y },
    "player",
    "visible",
    false
  );
  const hero = world.assertComponents(cell, [
    "PLAYER",
    "INVENTORY",
    "POSITION",
    "STATS",
    "MOVABLE",
    "SPRITE",
    "SPAWNABLE",
  ]);
  const id = world.getEntityId(hero);
  if (slot) {
    hero.SPAWNABLE.hairColor = colors.aqua;
    hero.SPRITE = spriteRef(getClassData("scout", colors.aqua).sprite);
  }
  hero.SPAWNABLE.position = { ...hero.POSITION };
  hero.STATS.maxHp = hero.STATS.hp = 99;
  hero.STATS.maxMp = hero.STATS.mp = 50;
  populateInventory(
    world,
    hero,
    [
      { tool: "pickaxe", material: "wood", amount: 1 },
      { tool: "shovel", material: "wood", amount: 1 },
      { tool: "hook", material: "wood", amount: 1 },
      { stackable: "worm", amount: 10 },
      { stackable: "coin", amount: 100 },
      { stackable: "stick", amount: 10 },
      { stackable: "leaf", amount: 6 },
      { stackable: "resource", material: "wood", amount: 10 },
      { stackable: "resource", material: "iron", amount: 10 },
    ],
    [
      { weapon: "sword", material: "wood", amount: 1, bound: false },
      { tool: "axe", material: "wood", amount: 1, bound: false },
      { spell: "beam", material: "wood", amount: 1, bound: false },
    ]
  );
  for (const helper of all) {
    if (helper.IDENTIFIABLE) helper.IDENTIFIABLE.owner = id;
  }
  for (const station of stations) {
    const source = world.assertComponents(station, ["POPUP", "POSITION"]);
    const popup = source.POPUP;
    if (!slot) {
      popup.owner = id;
      continue;
    }
    // Each reader owns the selection and animation. Both see the same stock.
    const reader = world.createEntity();
    world.addComponentToEntity(reader, roomLevel, {});
    world.addComponentToEntity(reader, "POSITION", { ...source.POSITION });
    world.addComponentToEntity(reader, "SEQUENCABLE", { states: {} });
    world.addComponentToEntity(reader, "RENDERABLE", { generation: 0 });
    world.addComponentToEntity(reader, "SPRITE", spriteRef(none));
    createPopup(world, reader, {
      tabs: popup.tabs,
      ingredients: popup.ingredients,
      deals: popup.deals,
      owner: id,
    });
  }
  world.metadata.reader = undefined;
  preloadLevel(world);
  world.metadata.reader = undefined;
  return id;
}
