import {
  countItems,
  createAreaWorld,
  giveItems,
  step,
  walk,
} from "../../testing/harness";
import { playedSounds } from "../../testing/env";
import { STATS } from "../../engine/components/stats";
import { PLAYER } from "../../engine/components/player";
import { EQUIPPABLE } from "../../engine/components/equippable";
import { stackableConsumptions } from "../../engine/systems/consume";
import {
  assignQuickItem,
  getQuickOptions,
  getQuickSlot,
  getTab,
  getTabSelections,
  isInPopup,
} from "../../engine/systems/popup";
import { act, getMenu, pressQuickKey, recordMessages, setupHero } from "./helpers";

const area = `
|     |
| ♀   |
|     |
`;

const setup = () => {
  const world = createAreaWorld(area);
  const hero = setupHero(world);
  hero[STATS].maxHp = 20;
  hero[STATS].hp = 10;
  return { world, hero };
};

describe("quick slot assignment", () => {
  it("keeps shields and accessories out of automatic and manual assignments", () => {
    const { world, hero } = setup();
    const items = giveItems(world, hero, [
      { offhand: "shield", material: "wood", amount: 1 },
      { accessory: "compass", material: "iron", amount: 1 },
      { accessory: "ring", material: "wood", amount: 1 },
      { accessory: "amulet", material: "wood", amount: 1 },
      { accessory: "boots", material: "wood", amount: 1 },
      { accessory: "torch", material: "wood", amount: 1 },
      { accessory: "map", material: "gold", amount: 1 },
      { spell: "wave", material: "wood", amount: 1 },
    ]);
    for (const item of items) assignQuickItem(world, hero, item.ITEM);
    expect(hero[PLAYER].quickItems).toEqual({ 1: { spell: "wave", material: "wood" } });
    expect(getQuickOptions(world, hero)).toEqual([{ item: items.at(-1), drop: false }]);
  });

  it("fills slots from one to nine and then zero", () => {
    const { world, hero } = setup();
    const quickItems = hero[PLAYER].quickItems;
    for (let slot = 1; slot <= 9; slot += 1) {
      quickItems[slot] = { stackable: "coin", material: "wood" };
    }

    assignQuickItem(world, hero, { stackable: "apple", amount: 3 });

    expect(quickItems[0]).toEqual({ stackable: "apple" });
  });

  it("moves an item to a chosen slot without duplicates", () => {
    const { world, hero } = setup();

    assignQuickItem(world, hero, { stackable: "apple" });
    assignQuickItem(world, hero, { stackable: "apple" }, 5);

    expect(hero[PLAYER].quickItems[1]).toBeUndefined();
    expect(hero[PLAYER].quickItems[5]).toEqual({ stackable: "apple" });
  });

  it("keeps an assignment when choosing the slot it already occupies", () => {
    const { world, hero } = setup();
    assignQuickItem(world, hero, { stackable: "apple" }, 3);
    assignQuickItem(world, hero, { stackable: "apple" }, 3);
    expect(hero[PLAYER].quickItems[3]).toEqual({ stackable: "apple" });
  });

  it("keeps an item in its slot when assigned again", () => {
    const { world, hero } = setup();

    assignQuickItem(world, hero, { stackable: "apple" });
    assignQuickItem(world, hero, { stackable: "shroom" });
    assignQuickItem(world, hero, { stackable: "apple" });

    expect(hero[PLAYER].quickItems).toEqual({
      1: { stackable: "apple" },
      2: { stackable: "shroom" },
    });
  });
});

describe("quick slot keys", () => {
  it("assigns Bag drops once and drops one item without consuming it", () => {
    const { world, hero } = setup();
    const apple = { stackable: "apple" } as const;
    giveItems(world, hero, [{ ...apple, amount: 4 }]);
    assignQuickItem(world, hero, apple);
    act(world, "inspect");
    act(world, "left");
    act(world, "left");
    expect(hero[PLAYER].quickItems).toEqual({
      1: apple,
      2: { ...apple, type: "drop" },
    });
    act(world, "close");
    pressQuickKey(world, 2);
    expect(countItems(world, hero, apple)).toBe(1);
    expect(hero[STATS].hp).toBe(10);
    pressQuickKey(world, 1);
    expect(countItems(world, hero, apple)).toBe(0);
    expect(hero[STATS].hp).toBe(10 + stackableConsumptions.apple!.amount);
    expect(getQuickSlot(world, hero, 2).available).toBeUndefined();
    expect(playedSounds).not.toContain("deny");
    pressQuickKey(world, 2);
    expect(playedSounds.filter(sound => sound === "deny")).toHaveLength(1);
  });

  it("distinguishes selected gear from an inactive skill or tool", () => {
    const { world, hero } = setup();
    const bow = { skill: "bow", material: "wood" } as const;
    const axe = { tool: "axe", material: "iron" } as const;
    giveItems(world, hero, [{ ...bow, amount: 1 }, { ...axe, amount: 1 }]);
    assignQuickItem(world, hero, bow, 1);
    assignQuickItem(world, hero, axe, 2);
    pressQuickKey(world, 2);
    expect(getQuickSlot(world, hero, 2).selected).toBe(true);
    expect(getQuickSlot(world, hero, 1).selected).toBe(false);
    pressQuickKey(world, 1);
    expect(getQuickSlot(world, hero, 1).selected).toBe(true);
    expect(getQuickSlot(world, hero, 2).selected).toBe(false);
    pressQuickKey(world, 1);
    expect(hero[EQUIPPABLE].skill).toBeUndefined();
    expect(getQuickSlot(world, hero, 2).selected).toBe(true);
  });

  it("eats the assigned food", () => {
    const { world, hero } = setup();
    giveItems(world, hero, [{ stackable: "apple", amount: 2 }]);
    assignQuickItem(world, hero, { stackable: "apple" });

    pressQuickKey(world, 1);

    expect(hero[STATS].hp).toBe(10 + stackableConsumptions.apple!.amount);
    expect(countItems(world, hero, { stackable: "apple" })).toBe(1);
    expect(isInPopup(world, hero)).toBeFalsy();
  });

  it("explains depleted items, stashes equipped gear and ignores unassigned keys", () => {
    const { world, hero } = setup();
    assignQuickItem(world, hero, { stackable: "apple" });

    const sword = { weapon: "sword", material: "iron" } as const;
    giveItems(world, hero, [{ ...sword, amount: 1 }]);
    assignQuickItem(world, hero, sword);
    const messages = recordMessages();
    pressQuickKey(world, 1);
    pressQuickKey(world, 2);
    pressQuickKey(world, 3);

    expect(playedSounds.filter(sound => sound === "deny")).toHaveLength(1);
    expect(messages).toEqual([
      expect.stringMatching(/^No .Apple left!$/),
      expect.stringMatching(/^Stashed .Sword$/),
    ]);
    jest.restoreAllMocks();
    expect(hero[STATS].hp).toBe(10);
  });

  it("keeps the equipped item on its key and puts displaced gear on the next free key", () => {
    const { world, hero } = setup();
    giveItems(world, hero, [
      { weapon: "sword", material: "wood", amount: 1 },
    ]);
    const [ironSword] = giveItems(world, hero, [
      { weapon: "sword", material: "iron", amount: 1 },
    ]);
    assignQuickItem(world, hero, { weapon: "sword", material: "iron" }, 3);

    assignQuickItem(world, hero, { stackable: "apple" }, 1);
    pressQuickKey(world, 3);

    expect(hero[PLAYER].quickItems[2]).toEqual({ weapon: "sword", material: "wood" });
    expect(hero[EQUIPPABLE].weapon).toBe(world.getEntityId(ironSword));
    expect(hero[PLAYER].quickItems[3]).toEqual({
      weapon: "sword",
      material: "iron",
    });

    pressQuickKey(world, 3);
    expect(hero[EQUIPPABLE].weapon).toBeUndefined();
    pressQuickKey(world, 3);
    expect(hero[EQUIPPABLE].weapon).toBe(world.getEntityId(ironSword));
  });

  it("stashes both slots of a spear from Gear and restores it with its number", () => {
    const { world, hero } = setup();
    const spear = { weapon: "spear", skill: "spear", material: "iron" } as const;
    const [weapon] = giveItems(world, hero, [{ ...spear, amount: 1 }]);
    act(world, "gear");
    act(world, "left");
    expect(hero[EQUIPPABLE].weapon).toBeUndefined();
    expect(hero[EQUIPPABLE].skill).toBeUndefined();
    expect(countItems(world, hero, spear)).toBe(1);
    expect(hero[PLAYER].quickItems[1]).toEqual(spear);
    pressQuickKey(world, 1);
    expect(hero[EQUIPPABLE].weapon).toBe(world.getEntityId(weapon));
    expect(hero[EQUIPPABLE].skill).toBe(world.getEntityId(weapon));
  });

  it("works while the inventory menu is open", () => {
    const { world, hero } = setup();
    giveItems(world, hero, [{ stackable: "apple", amount: 1 }]);
    assignQuickItem(world, hero, { stackable: "apple" });

    act(world, "inspect");
    pressQuickKey(world, 1);

    expect(hero[STATS].hp).toBe(10 + stackableConsumptions.apple!.amount);
  });

  it("ignores keys while reading a sign", () => {
    const world = createAreaWorld(`
|         |
| ♀     ¾ |
|         |
`);
    const hero = setupHero(world);
    hero[STATS].maxHp = 20;
    hero[STATS].hp = 10;
    giveItems(world, hero, [{ stackable: "apple", amount: 1 }]);
    assignQuickItem(world, hero, { stackable: "apple" });
    walk(world, "right", 5);
    step(world, 15);

    act(world, "interact");
    expect(isInPopup(world, hero)).toBeTruthy();
    pressQuickKey(world, 1);

    expect(hero[STATS].hp).toBe(10);
  });
});

describe("editing quick slots in the use tab", () => {
  it("assigns the selected item to a pressed key", () => {
    const { world, hero } = setup();
    giveItems(world, hero, [
      { stackable: "apple", amount: 1 },
      { stackable: "shroom", amount: 1 },
    ]);
    const menu = getMenu(world);

    act(world, "use");
    act(world, "right");
    expect(getTabSelections(world, menu)).toHaveLength(1);

    pressQuickKey(world, 4);
    expect(getTabSelections(world, menu)).toEqual([0, 4]);

    act(world, "down");
    act(world, "right");

    expect(hero[PLAYER].quickItems[4]).toEqual({ stackable: "shroom" });
    expect(getTabSelections(world, menu)).toEqual([]);
    expect(hero[STATS].hp).toBe(10);
  });

  it("assigns a drop-only bag item and drops it from the Use dialog", () => {
    const { world, hero } = setup();
    giveItems(world, hero, [{ stackable: "worm", amount: 2 }]);
    act(world, "use");
    act(world, "right");
    pressQuickKey(world, 2);
    act(world, "right");
    expect(hero[PLAYER].quickItems[2]).toEqual({ stackable: "worm", type: "drop" });
    hero[PLAYER].contentTriggered = 0;
    hero[PLAYER].offsetTriggered = 6;
    act(world, "content");
    expect(countItems(world, hero, { stackable: "worm" })).toBe(1);
    expect(world.getEntities(["LOOTABLE", "BEHAVIOUR"]).some(
      (drop) => drop.BEHAVIOUR.patterns[0]?.name === "worm"
    )).toBe(true);
  });

  it("clears an assigned key while editing", () => {
    const { world, hero } = setup();
    giveItems(world, hero, [{ stackable: "apple", amount: 1 }]);
    assignQuickItem(world, hero, { stackable: "apple" });

    act(world, "use");
    act(world, "right");
    pressQuickKey(world, 1);

    expect(hero[PLAYER].quickItems[1]).toBeUndefined();
    expect(playedSounds).toContain("back");
    expect(countItems(world, hero, { stackable: "apple" })).toBe(1);
  });

  it("goes back from choosing an item", () => {
    const { world } = setup();
    const menu = getMenu(world);

    act(world, "use");
    act(world, "right");
    act(world, "left");

    expect(getTabSelections(world, menu)).toEqual([]);
  });
});

describe("clicking the use tab", () => {
  const click = (
    world: ReturnType<typeof createAreaWorld>,
    content: number,
    offset: number
  ) => {
    const hero = setupHero(world);
    hero[PLAYER].contentTriggered = content;
    hero[PLAYER].offsetTriggered = offset;
    act(world, "content");
  };

  it.each([
    [0, "inspect"],
    [2, "equip"],
    [4, "gear"],
    [6, "stats"],
  ] as const)("opens a tab from the menu row %i", (content, tab) => {
    const { world, hero } = setup();
    const menu = getMenu(world);

    act(world, "use");
    click(world, content, 12);

    expect(isInPopup(world, hero)).toBeTruthy();
    expect(getTab(world, menu)).toBe(tab);
  });

  it("uses the item of a clicked quick slot", () => {
    const { world, hero } = setup();
    giveItems(world, hero, [{ stackable: "apple", amount: 1 }]);
    assignQuickItem(world, hero, { stackable: "apple" }, 4);

    act(world, "use");
    click(world, 2, 6);

    expect(hero[STATS].hp).toBe(10 + stackableConsumptions.apple!.amount);
  });

  it("ignores clicks between slots", () => {
    const { world, hero } = setup();
    giveItems(world, hero, [{ stackable: "apple", amount: 1 }]);
    assignQuickItem(world, hero, { stackable: "apple" }, 1);

    act(world, "use");
    click(world, 1, 2);

    expect(hero[STATS].hp).toBe(10);
    expect(getTab(world, getMenu(world))).toBe("use");
  });
});
