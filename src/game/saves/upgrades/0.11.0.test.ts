import {
  createAreaWorld,
  assertHero,
  giveItems,
  countItems,
} from "../../../testing/harness";
import { levelConfig } from "../../levels";
import { colors } from "../../assets/colors";
import { createMatrix } from "../../math/matrix";
import { initializeCell } from "../../../engine/systems/initialize";
import { addCell } from "../../../features/world/helpers";
import { addNpc } from "../../../features/story/helpers";
import { createPopup } from "../../../engine/systems/popup";
import { getCellEntities } from "../../../engine/systems/map";
import { createSave } from "..";
import { restoreSnapshot } from "../../../engine/snapshot";
import { getTraderDeal } from "../../balancing/trading";
import { getPortalMapLines, populateInventory } from "../../../bindings/creation";
import { getIdentifierAndComponents, setIdentifier } from "../../../engine/utils";
import { getSequence } from "../../../engine/systems/sequence";
import { spriteRef } from "../../assets/spriteIds";
import { spirit } from "../../assets/templates/items";
import { campfire, letter } from "../../assets/sprites";
import { banditCampLine, waterWelcomeLine } from "../../levels/island/quests";
import { createText } from "../../assets/ui";
import { setUnlocks, type Unlock } from "../../unlocks";
import upgrade from "./0.11.0";

const giantKey = { consume: "key", material: "diamond", amount: 1 } as const;

it("upgrades a released workshop, shop stock, occupied forge and both intact and looted camps once", () => {
  const world = createAreaWorld("| ♀           |", { size: 32 });
  const level = world.metadata.gameEntity.LEVEL;
  addNpc(world, "waterChief", { x: 10, y: 1 });
  for (const [y, npc, cell] of [
    [2, "waterTrader", "bench"],
    [6, "waterSmith", "anvil"],
    [10, "waterDruid", "kettle"],
  ] as const) {
    for (let x = 3; x <= 8; x++)
      for (let dy = 0; dy < 3; dy++) level.cells[x][y + dy] = "igloo";
    level.objects[8][y] = [cell];
    const station = addCell(world, { x: 8, y }, cell)!;
    world.removeComponentFromEntity(
      world.assertComponents(station, ["HARVESTABLE"]),
      "HARVESTABLE",
      false
    );
    world.removeComponentFromEntity(
      world.assertComponents(station, ["DROPPABLE"]),
      "DROPPABLE",
      false
    );
    if (station.CRAFTABLE)
      world.removeComponentFromEntity(
        world.assertComponents(station, ["CRAFTABLE"]),
        "CRAFTABLE",
        false
      );
    if (station.FORGABLE)
      station.FORGABLE.completed = { tool: "axe", material: "iron" };
    const owner = addNpc(world, npc, { x: 3, y });
    if (npc === "waterTrader")
      createPopup(world, owner, {
        tabs: ["buy", "sell"],
        deals: [getTraderDeal({ stackable: "bread" }, 3)],
      });
  }
  const hero = assertHero(world);
  giveItems(world, hero, [{ stackable: "letter", amount: 1 }]);
  for (const x of [6, 16]) {
    level.objects[x][20] = ["bandit_camp"];
    level.initialized[x][20] = true;
  }
  const chest = world.assertComponents(
    addCell(world, { x: 5, y: 19 }, "goldChest")!,
    ["INVENTORY", "POSITION"]
  );
  populateInventory(world, chest, [{ stackable: "letter", amount: 1 }]);
  const note = world.assertByIdAndComponents(chest.INVENTORY.items.at(-1), [
    "SPRITE",
    "ITEM",
  ]);
  note.SPRITE = spriteRef(letter);
  const loaded = restoreSnapshot(upgrade(createSave(world)).snapshot);
  expect(
    loaded.assertByIdAndComponents(world.getEntityId(note), ["ITEM", "SPRITE"])
  ).toMatchObject({ ITEM: { stackable: "book" }, SPRITE: { id: "book" } });
  expect(countItems(loaded, assertHero(loaded), { stackable: "letter" })).toBe(
    1
  );
  expect(
    loaded.getEntities(["ITEM"]).filter((e) => e.ITEM.stackable === "book")
  ).toHaveLength(2);
  const trader = getIdentifierAndComponents(loaded, "waterTrader", ["POPUP"])!;
  expect(trader.POPUP.builds).toEqual({
    component: "CRAFTABLE",
    topLeft: { x: 3, y: 2 },
    bottomRight: { x: 8, y: 4 },
  });
  expect(
    getSequence(loaded, trader, "npc")?.args.memory.traderDeals[0].stock
  ).toBe(3);
  expect(
    getCellEntities(loaded, { x: 8, y: 2 }).some(
      (e) => e.BUILDABLE?.cell === "bench"
    )
  ).toBe(true);
  expect(getCellEntities(loaded, { x: 8, y: 10 }).some((e) => e.BREWABLE)).toBe(
    false
  );
  expect(
    getCellEntities(loaded, { x: 8, y: 6 }).find((e) => e.FORGABLE)
  ).toMatchObject({
    HARVESTABLE: { maximum: 41 },
    FORGABLE: { completed: { tool: "axe", material: "iron" } },
  });
  expect(upgrade(createSave(loaded)).snapshot.entities.length).toBe(
    loaded.metadata.ecs.entities.length
  );
});

it("preserves an outstanding Earth Chief sapling request and its selected reward on reload", () => {
  const world = createAreaWorld("| ♀  |");
  const chief = addNpc(world, "earthChief", { x: 3, y: 0 });
  createPopup(world, chief, {
    tabs: ["quest"],
    deals: [
      {
        item: { stat: "xp", amount: 5 },
        stock: 1,
        prices: [{ stackable: "sapling", amount: 5 }],
      },
    ],
    choices: [
      { offhand: "shield", material: "wood", amount: 1 },
      { spell: "wave", material: "wood", amount: 1 },
    ],
    lines: [[createText("Bring five")]],
  });
  chief.POPUP.selections = [[0]];
  chief.POPUP.verticalIndezes = [1];
  const loaded = restoreSnapshot(upgrade(createSave(world)).snapshot);
  const { POPUP } = loaded.assertByIdAndComponents(world.getEntityId(chief), [
    "POPUP",
  ]);
  expect(POPUP).toMatchObject({
    deals: [
      {
        item: { stat: "xp", amount: 5 },
        stock: 1,
        prices: [{ stackable: "sapling", amount: 5 }],
      },
    ],
    choices: chief.POPUP.choices,
    selections: [[0]],
    verticalIndezes: [1],
  });
  expect(POPUP.lines).toEqual(chief.POPUP.lines);
});

it.each(["letter", "book", "gravel", "sand"] as const)(
  "updates an existing Water Chief %s request in place",
  (cost) => {
    const world = createAreaWorld("| ♀  |");
    const chief = addNpc(world, "waterChief", { x: 3, y: 0 });
    const walls = cost === "sand" || cost === "gravel";
    const food = { stackable: "herb", amount: 20 } as const;
    const spell = { spell: "beam", material: "wood", amount: 1 } as const;
    createPopup(world, chief, {
      tabs: ["quest"],
      deals: [
        {
          item: { stat: "xp", amount: 10 },
          stock: 1,
          prices: walls
            ? [food, { stackable: cost, amount: 50 }]
            : [{ stackable: cost, amount: cost === "book" ? 3 : 1 }],
        },
      ],
      choices: walls ? [spell] : [],
      lines: [
        [
          createText("Old text"),
          [cost === "book" ? campfire : spirit.wood.water],
        ],
      ],
    });
    const upgraded = upgrade(createSave(world));
    const loaded = restoreSnapshot(upgrade(upgraded).snapshot);
    const { POPUP } = loaded.assertByIdAndComponents(world.getEntityId(chief), [
      "POPUP",
    ]);
    const expectedPrices = walls
      ? [food, { stackable: cost, amount: 30 }]
      : chief.POPUP.deals[0].prices;
    const expectedLine =
      cost === "book" ? banditCampLine() : waterWelcomeLine();
    expect(POPUP.deals[0]).toEqual({
      ...chief.POPUP.deals[0],
      prices: expectedPrices,
    });
    expect(POPUP.deals.slice(1)).toEqual(walls ? [{ item: giantKey, stock: 1, prices: [] }] : []);
    expect(POPUP.choices).toEqual(
      walls ? [spell, { offhand: "shield", material: "wood", amount: 1 }] : []
    );
    expect(POPUP.lines).toEqual(
      walls ? chief.POPUP.lines : [[createText("Old text"), expectedLine]]
    );
  }
);


it("adds the glacier portal to an explored island, preserves belongings and credits a completed wall quest once", () => {
  const size = 64;
  const world = createAreaWorld("| ♀   |", { size, level: "LEVEL_ISLAND" });
  const level = world.metadata.gameEntity.LEVEL;
  level.biomes = createMatrix(size, size, "glacier");
  addNpc(world, "waterChief", { x: 3, y: 0 });
  const site = { x: 33, y: 32 };
  level.cells[site.x][site.y] = "birch";
  initializeCell(world, site.x, site.y);
  const chest = addCell(world, site, "woodChest")!;
  populateInventory(world, world.assertComponents(chest, ["POSITION", "INVENTORY"]), [
    { stackable: "gem", amount: 1 },
  ]);
  const chestId = world.getEntityId(chest);
  const gate = { x: 31, y: 33 };
  const forge = addCell(world, gate, "anvil")!;
  forge.FORGABLE!.completed = { tool: "axe", material: "iron" };
  const forgeId = world.getEntityId(forge);
  const upgraded = restoreSnapshot(upgrade(createSave(world)).snapshot);
  const port = getIdentifierAndComponents(upgraded, "glacier_port", ["LOCKABLE", "POSITION"]);
  expect(port?.LOCKABLE).toMatchObject({ type: "frame", material: "diamond", locked: true });
  expect(port?.POSITION).toEqual(gate);
  expect(getIdentifierAndComponents(upgraded, "glacier_portal", ["POSITION"])?.POSITION).toEqual({ x: 33, y: 32 });
  expect(getCellEntities(upgraded, site).some(e => e.HARVESTABLE?.resource === "birch")).toBe(false);
  const stored = upgraded.assertByIdAndComponents(chestId, ["INVENTORY", "POSITION"]);
  expect(countItems(upgraded, stored, { stackable: "gem" })).toBe(1);
  const movedForge = upgraded.assertByIdAndComponents(forgeId, ["FORGABLE", "POSITION", "POPUP"]);
  expect(movedForge.FORGABLE.completed).toEqual({ tool: "axe", material: "iron" });
  expect(movedForge.POPUP.tabs).toContain("forge");
  expect(movedForge.POSITION).not.toEqual(gate);
  expect(getCellEntities(upgraded, gate).some(e => e.FORGABLE)).toBe(false);
  const again = restoreSnapshot(upgrade(createSave(upgraded)).snapshot);
  expect(again.getEntities(["WARPABLE"])).toHaveLength(1);
  expect(countItems(again, assertHero(again), giantKey)).toBe(1);
  expect(getIdentifierAndComponents(again, "waterChief", ["POPUP"])!.POPUP.targets)
    .toEqual([{ unit: "giantBoss", amount: 1 }]);
});


it("keeps explored rubble under objects when upgrading a save", () => {
  const world = createAreaWorld("|♀  |");
  const position = { x: 2, y: 0 };
  const rubble = addCell(world, position, "rubble")!;
  rubble.FOG = { type: "object", visibility: "fog" };
  const chest = addCell(world, position, "ironChest")!;
  chest.FOG!.visibility = "fog";
  const loaded = restoreSnapshot(upgrade(createSave(world)).snapshot);
  expect(loaded.assertById(world.getEntityId(rubble)).FOG)
    .toEqual({ type: "terrain", visibility: "fog" });
  expect(loaded.assertById(world.getEntityId(chest)).FOG)
    .toEqual({ type: "object", visibility: "fog" });
});

it("updates a saved Dungeon portal map and keeps the selected destination", () => {
  const world = createAreaWorld("|♀  |", { level: "LEVEL_TUTORIAL", size: 12 });
  const portal = addCell(world, { x: 2, y: 0 }, "portal")!;
  const id = world.getEntityId(portal);
  world.removeComponentFromEntity(
    world.assertComponents(portal, ["LAYER"]),
    "LAYER",
    false
  );
  portal.POPUP!.lines[0] = [createText("coming soon", colors.grey)];
  portal.POPUP!.verticalIndezes[0] = levelConfig.LEVEL_ISLAND.mapOffsetY;
  const loaded = restoreSnapshot(upgrade(createSave(world)).snapshot);
  const map = loaded.assertByIdAndComponents(id, ["POPUP", "LAYER"]).POPUP;
  expect(map.lines[0]).toEqual(getPortalMapLines());
  expect(map.verticalIndezes[0]).toBe(levelConfig.LEVEL_ISLAND.mapOffsetY);
});

it.each([
  ["LEVEL_GLACIER", false, true],
  ["LEVEL_ISLAND", false, false],
  ["LEVEL_ISLAND", true, true],
] as const)("recovers Glacier access from a %s save with its gate open: %s", (level, open, expected) => {
  setUnlocks(false);
  const world = createAreaWorld("|♀     |", { size: 16, level });
  if (level === "LEVEL_ISLAND") {
    const gate = world.assertComponents(addCell(world, { x: 4, y: 5 }, "diamond_frame"), ["LOCKABLE"]);
    gate.LOCKABLE.locked = !open;
    setIdentifier(world, gate, "glacier_port");
  }
  const earned = new Set<Unlock>();
  const loaded = restoreSnapshot(upgrade(createSave(world), earned).snapshot);
  expect(loaded.metadata.gameEntity.LEVEL.name).toBe(level);
  expect(earned.has("LEVEL_GLACIER")).toBe(expected);
});
