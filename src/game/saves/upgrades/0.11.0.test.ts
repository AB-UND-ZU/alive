import {
  createAreaWorld,
  assertHero,
  giveItems,
  countItems,
} from "../../../testing/harness";
import { addCell } from "../../../features/world/helpers";
import { addNpc } from "../../../features/story/helpers";
import { createPopup } from "../../../engine/systems/popup";
import { getCellEntities } from "../../../engine/systems/map";
import { createSave } from "..";
import { restoreSnapshot } from "../../../engine/snapshot";
import { getTraderDeal } from "../../balancing/trading";
import { populateInventory } from "../../../bindings/creation";
import { getIdentifierAndComponents } from "../../../engine/utils";
import { getSequence } from "../../../engine/systems/sequence";
import { spriteRef } from "../../assets/spriteIds";
import { spirit } from "../../assets/templates/items";
import { campfire, letter } from "../../assets/sprites";
import {
  banditCampLine,
  breadRequestLines,
  waterWelcomeLine,
} from "../../levels/island/quests";
import { createText } from "../../assets/ui";
import upgrade from "./0.11.0";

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

it.each(["sapling", "bread"] as const)("converts an outstanding five-%s Earth Chief request and retains the selected reward on reload", (stackable) => {
  const world = createAreaWorld("| ♀  |");
  const chief = addNpc(world, "earthChief", { x: 3, y: 0 });
  createPopup(world, chief, {
    tabs: ["quest"],
    deals: [
      {
        item: { stat: "xp", amount: 5 },
        stock: 1,
        prices: [{ stackable, amount: 5 }],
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
        prices: [{ stackable: "bread", amount: 20 }],
      },
    ],
    choices: chief.POPUP.choices,
    selections: [[0]],
    verticalIndezes: [1],
  });
  expect(POPUP.lines[0]).toEqual(breadRequestLines());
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
    expect(POPUP.choices).toEqual(
      walls ? [spell, { offhand: "shield", material: "wood", amount: 1 }] : []
    );
    expect(POPUP.lines).toEqual(
      walls ? chief.POPUP.lines : [[createText("Old text"), expectedLine]]
    );
  }
);
