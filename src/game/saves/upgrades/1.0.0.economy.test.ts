import { createNpc } from "../../../bindings/creation";
import { createPopup } from "../../../engine/systems/popup";
import { restoreSnapshot } from "../../../engine/snapshot";
import { createAreaWorld, findEntityAt, findInArea } from "../../../testing/harness";
import { createText } from "../../assets/ui";
import { brewingRecipes } from "../../balancing/brewing";
import { craftingIngredients } from "../../balancing/crafting";
import { nomadSchemaRequest } from "../../levels/island/quests";
import { createSave } from "..";
import upgrade from "./1.0.0";

it("upgrades 0.11 workshop recipes and quest prices without losing stock or progress", () => {
  const area = "|♀BK     |";
  const world = createAreaWorld(area, { legend: { B: "bench", K: "kettle" } });
  const bench = findEntityAt(world, findInArea(area, "B"), ["POPUP"])!;
  const kettle = findEntityAt(world, findInArea(area, "K"), ["POPUP", "BREWABLE"])!;
  bench.POPUP.ingredients = craftingIngredients.filter(({ item }) => item.stackable !== "steel");
  const gem = bench.POPUP.ingredients.findIndex(({ item }) => item.stackable === "gem");
  bench.POPUP.verticalIndezes = [gem];
  kettle.POPUP.recipes = brewingRecipes.filter(({ item }) => !item.element);
  const queued = { item: { stackable: "bread", amount: 1 }, duration: 7 } as const;
  kettle.BREWABLE.queue = [queued];

  const trader = createPopup(world, createNpc(world, "waterTrader", { x: 4, y: 0 }), {
    tabs: ["buy", "sell"],
    deals: [
      {
        item: { stackable: "resource", material: "iron", amount: 1 },
        prices: [{ stackable: "coin", amount: 20 }],
        stock: 2,
      },
      {
        item: { stackable: "worm", amount: 1 },
        prices: [{ stackable: "coin", amount: 1 }],
        stock: 3,
      },
    ],
    verticalIndezes: [1, 0],
  });
  const nomad = createPopup(world, createNpc(world, "fireNomad", { x: 5, y: 0 }), {
    tabs: ["quest"],
    deals: [{
      item: { stackable: "schema", amount: 1 },
      prices: [{ stackable: "resource", material: "iron", amount: 8 }],
      stock: 1,
      carrier: world.getEntityId(bench),
    }],
    lines: [[createText("Only I have the"), createText("How about iron?")]],
  });
  const chief = createPopup(world, createNpc(world, "waterChief", { x: 6, y: 0 }), {
    tabs: ["quest"],
    deals: [{
      item: { stat: "xp", amount: 10 },
      prices: [
        { stackable: "resource", material: "wood", amount: 10 },
        { stackable: "resource", material: "iron", amount: 10 },
        { stackable: "bread", amount: 20 },
        { consume: "potion", stat: "hp", material: "iron", amount: 20 },
        { stackable: "gravel", amount: 30 },
      ],
      stock: 1,
    }],
    selections: [[0]],
  });

  const loaded = restoreSnapshot(upgrade({ ...createSave(world), version: "0.11.0" }).snapshot);
  const popupOf = (entity: typeof bench) =>
    loaded.assertByIdAndComponents(world.getEntityId(entity), ["POPUP"]).POPUP;
  const savedBench = popupOf(bench);
  expect(savedBench.ingredients).toEqual(craftingIngredients);
  expect(savedBench.ingredients[savedBench.verticalIndezes[0]].item.stackable).toBe("gem");
  expect(popupOf(kettle).recipes).toEqual(brewingRecipes);
  expect(loaded.getEntityById(world.getEntityId(kettle))?.BREWABLE?.queue).toEqual([queued]);
  const savedShop = popupOf(trader);
  expect(savedShop.deals[0].stock).toBe(2);
  expect(savedShop.deals[1]).toEqual({
    item: { stackable: "steel", amount: 1 },
    prices: [{ stackable: "coin", amount: 100 }],
    stock: Infinity,
  });
  expect(savedShop.deals[savedShop.verticalIndezes[0]]).toMatchObject({
    item: { stackable: "worm" },
    prices: [{ stackable: "coin", amount: 2 }],
    stock: 3,
  });
  expect(popupOf(nomad).deals[0]).toMatchObject({
    prices: [{ stackable: "steel", amount: 2 }],
    carrier: world.getEntityId(bench),
  });
  expect(popupOf(nomad).lines[0]).toEqual([createText("Only I have the"), ...nomadSchemaRequest()]);
  expect(popupOf(chief).deals[0].prices).toEqual([
    { stackable: "plank", amount: 2 },
    { stackable: "steel", amount: 2 },
    ...chief.POPUP.deals[0].prices.slice(2),
  ]);
  expect(popupOf(chief).selections).toEqual([[0]]);
});
