import {
  countItems,
  giveItems,
  step,
  advanceUntil,
} from "../../testing/harness";
import { addNpc, getStep, getFocus, press, refresh, revisit } from "./helpers";
import { interact, setup } from "../doors/helpers";
import { addCell } from "../world/helpers";
import { getConstruction } from "../../game/balancing/building";
import { placePlot } from "../../engine/systems/trigger";
import { isQuestCompleted } from "../../engine/systems/popup";
import {
  startWorkshopQuest,
  waterWorkshops,
} from "../../game/levels/island/quests";
import { getItemSellPrice } from "../../game/balancing/trading";
import { saveAndLoad } from "../../testing/saves";
import { setIdentifier } from "../../engine/utils";

const area = "|            |\n|  ♀         |\n|            |";
const resident = { x: 3, y: 1 };

it("delivers the letter and books, then pays the saved wall request for the wooden shield", () => {
  const { world, hero } = setup(area);
  hero.STATS.maxXp = 100;
  const chief = addNpc(world, "waterChief", resident, "waterChiefNpc");
  refresh(world);
  const claim = (row: number) => {
    interact(world, 30);
    press(world, "right");
    for (let i = 0; i < row; i++) press(world, "down");
    press(world, "right");
    press(world, "close");
    step(world, 5);
  };
  expect(isQuestCompleted(world, hero, chief)).toBe(false);
  giveItems(world, hero, [{ stackable: "letter", amount: 1 }]);
  claim(2);
  expect(countItems(world, hero, { accessory: "boots" })).toBe(1);
  expect(countItems(world, hero, { stackable: "letter" })).toBe(0);
  expect(chief.POPUP.choices.map((item) => item.tool)).toEqual([
    "axe",
    "shovel",
    "hook",
  ]);
  giveItems(world, hero, [{ stackable: "book", amount: 3 }]);
  expect(getItemSellPrice({ stackable: "book" })).toEqual([
    { stackable: "coin", amount: 20 },
  ]);
  revisit(world);
  claim(0);
  expect(getStep(world, chief)).toBe("walls");
  expect(countItems(world, hero, { tool: "axe" })).toBe(1);
  expect(countItems(world, hero, { stackable: "book" })).toBe(0);
  const prices = chief.POPUP.deals[0].prices;
  expect(prices.slice(0, 2)).toEqual([
    { stackable: "plank", amount: 2 },
    { stackable: "steel", amount: 2 },
  ]);
  expect(prices.map((p) => p.amount)).toEqual([2, 2, 20, 20, 30]);
  expect(
    saveAndLoad(world).assertByIdAndComponents(world.getEntityId(chief), [
      "POPUP",
    ]).POPUP.deals[0].prices
  ).toEqual(prices);
  expect(
    chief.POPUP.choices.map((i) => i.spell || i.skill || i.offhand)
  ).toEqual([
    "wave",
    "beam",
    "trap",
    "dash",
    "spear",
    "wand",
    "bow",
    "slash",
    "zap",
    "block",
    "totem",
    "shield",
  ]);
  const key = { consume: "key", material: "diamond" } as const;
  expect(countItems(world, hero, key)).toBe(0);
  giveItems(world, hero, prices);
  revisit(world);
  claim(11);
  expect(countItems(world, hero, key)).toBe(1);
  expect(countItems(world, hero, { offhand: "shield", material: "wood" })).toBe(
    1
  );
  expect(
    countItems(world, hero, { stackable: "resource", material: "diamond" })
  ).toBe(2);
  step(world, 300);
  expect(hero.STATS).toMatchObject({ xp: 25 });
  expect(chief.POPUP.targets).toEqual([{ unit: "giantBoss", amount: 1 }]);
  const port = addCell(world, { x: 10, y: 1 }, "diamond_frame")!;
  setIdentifier(world, port, "glacier_port");
  revisit(world);
  interact(world, 30);
  press(world, "right");
  expect(getFocus(world).target).toBe(world.getEntityId(port));
  expect(isQuestCompleted(world, hero, chief)).toBe(false);
  hero.PLAYER.defeatedUnits.giantBoss = 1;
  expect(isQuestCompleted(world, hero, chief)).toBe(true);
});

it.each(["waterTrader", "waterSmith", "waterDruid"] as const)(
  "requires the right finished station inside the %s igloo",
  (npc) => {
    const { world, hero } = setup(area);
    const owner = addNpc(world, npc, resident);
    const station = { x: 7, y: 1 };
    const floor = addCell(world, station, "igloo")!;
    const { cell } = waterWorkshops[npc];
    startWorkshopQuest(
      world,
      owner,
      npc,
      { x: 6, y: 1 },
      { x: 8, y: 2 },
      station
    );
    placePlot(world, getConstruction(cell), station);
    addCell(world, { x: 9, y: 1 }, cell);
    addCell(world, { x: 6, y: 1 }, cell === "bench" ? "kettle" : "bench");
    refresh(world);
    expect(isQuestCompleted(world, hero, owner)).toBe(false);
    interact(world, 30);
    press(world, "right");
    expect(getFocus(world).target).toBe(world.getEntityId(floor));
    addCell(world, { x: 8, y: 2 }, cell);
    expect(isQuestCompleted(world, hero, owner)).toBe(true);
    revisit(world);
    interact(world, 30);
    press(world, "right");
    expect(owner.POPUP.builds).toBeUndefined();
    press(world, "close");
    advanceUntil(world, () => hero.STATS.xp === 3, 3000);
    expect(
      countItems(world, hero, { stackable: "resource", material: "diamond" })
    ).toBe(1);
    expect(owner.POPUP?.tabs).toEqual(
      npc === "waterTrader" ? ["buy", "sell"] : undefined
    );
  }
);
