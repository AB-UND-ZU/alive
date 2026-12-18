import {
  createAreaWorld,
  assertHero,
  countItems,
  getItems,
} from "../../testing/harness";
import { getLevelStats } from "../../engine/systems/leveling";
import { submitChat } from "../../engine/systems/popup";
import { completeCommand } from "../../game/assets/commands";
import { kitVariants } from "../../game/assets/kitItems";
import { builtInKits } from "../../game/balancing/kits";
import {
  elements,
  materials,
  skills,
  spells,
  tools,
  weapons,
} from "../../engine/components/item";
import { accessories } from "../../engine/components/equippable";
import { getSequence } from "../../engine/systems/sequence";
import { getDrops, say } from "./helpers";

jest.mock("../../engine/utils", () => ({
  ...jest.requireActual("../../engine/utils"),
  TEST_MODE: true,
}));

function setup() {
  const world = createAreaWorld("| ♀ |");
  const hero = assertHero(world);
  const chat = (line: string) => submitChat(world, hero, "/kit " + line);
  return { world, hero, chat };
}
beforeEach(() => localStorage.clear());

it("persists edits across worlds and lists the original entries", () => {
  const { chat } = setup();
  expect(chat("create camp")).toBeUndefined();
  expect(chat("create camp")).toBe("Kit already exists!");
  chat("edit camp add sword");
  chat("edit camp add banana");
  chat("edit camp add banana");
  chat("edit camp remove banana");
  const { world, hero, chat: use } = setup();
  use("list camp");
  const lines = getSequence(world, hero, "message")!.args.messages.map(
    (message) => message.line.map((sprite) => sprite.layers[0].char).join("")
  );
  expect(lines).toEqual(["sword", "banana"]);
  expect(use("camp")).toContain("/kit");
  expect(use("use camp")).toContain("/kit");
  use("give camp");
  use("give camp");
  expect(countItems(world, hero, { stackable: "banana" })).toBe(20);
  expect(
    getItems(world, hero).filter((i) => i.stackable === "banana")
  ).toHaveLength(1);
  expect(getItems(world, hero)).toContainEqual(
    expect.objectContaining({ weapon: "sword", material: "wood", amount: 1 })
  );
  expect(getDrops(world)).toEqual([]);
  use("delete camp");
  expect(setup().chat("give camp")).toBe('No kit "camp"!');
});

it("overwrites hero stats including zero and handles potions and equipment through inventory factories", () => {
  const { world, hero, chat } = setup();
  chat("create stats");
  for (const entry of [
    "level 3",
    "xp 0",
    "hp 21",
    "mp 1",
    "haste 4",
    "compass",
    "potion 3 iron mp",
  ])
    expect(chat("edit stats add " + entry)).toBeUndefined();
  hero.STATS!.xp = 2;
  hero.STATS!.maxHp = 25;
  hero.STATS!.maxMp = 10;
  chat("give stats");
  chat("give stats");
  expect(hero.STATS).toMatchObject({
    level: 3,
    xp: 0,
    hp: 21,
    mp: 1,
    haste: 4,
  });
  expect(
    countItems(world, hero, { consume: "potion", material: "iron", stat: "mp" })
  ).toBe(6);
  expect(
    world
      .getEntities(["ITEM", "TRACKABLE"])
      .some((i) => i.ITEM.accessory === "compass")
  ).toBe(true);
});

it.each([
  ["wood", undefined],
  ["wood default", undefined],
  ["wood fire", "fire"],
  ["wood random", "random"],
  ["random", undefined],
  ["random fire", "fire"],
  ["random random", "random"],
  ["default random", "random"],
] as const)("resolves sword 1 %s on application", (args, element) => {
  const { world, hero, chat } = setup();
  chat("create roll");
  expect(chat("edit roll add sword 1 " + args)).toBeUndefined();
  chat("give roll");
  const sword = getItems(world, hero).find((i) => i.weapon === "sword")!;
  const mat = args.split(" ")[0];
  expect(
    mat === "random"
      ? materials.includes(sword.material!)
      : sword.material === (mat === "default" ? undefined : mat)
  ).toBe(true);
  expect(
    element === "random"
      ? elements.includes(sword.element!)
      : sword.element === element
  ).toBe(true);
});

it.each([
  ["weapon", weapons, "weapon"],
  ["skill", skills, "skill"],
  ["spell", spells, "spell"],
  ["offhand", ["shield"], "offhand"],
  ["tool", tools, "tool"],
  ["accessory", accessories, "accessory"],
  ["jewelry", ["ring", "amulet"], "accessory"],
] as const)("rolls an equipment item for %s", (group, choices, slot) => {
  const { world, hero, chat } = setup();
  chat("create roll");
  expect(chat("edit roll add " + group)).toBeUndefined();
  chat("give roll");
  expect(choices).toContain(getItems(world, hero).find((i) => i[slot])?.[slot]);
});

it("stores and grants gear with additional infusions", () => {
  const { world, hero, chat } = setup();
  expect(chat("create elemental")).toBeUndefined();
  expect(completeCommand(world, "/kit edit elemental add sword 1 iron earth earth ea")).toBe("rth ");
  expect(chat("edit elemental add sword 1 iron earth earth earth")).toBeUndefined();
  expect(chat("give elemental")).toBeUndefined();
  expect(getItems(world, hero)).toContainEqual(expect.objectContaining({
    weapon: "sword",
    material: "iron",
    element: "earth",
    element2: "earth",
    element3: "earth",
  }));
  expect(chat("edit elemental remove sword 1 iron earth earth earth")).toBeUndefined();
});

it("copies recipes into independent, editable kits and protects built-ins", () => {
  const { world, chat } = setup();
  localStorage.setItem(
    "alive.kits",
    JSON.stringify({ bandit_boss: null, worm_boss: ["banana"] })
  );
  expect(chat("copy bandit_boss camp")).toBeUndefined();
  expect(chat("copy camp saved")).toBeUndefined();
  expect(chat("copy saved camp")).toBe("Kit already exists!");
  expect(chat("copy camp worm_boss")).toBe("Kit already exists!");
  expect(chat("copy camp a|b")).toBe("Invalid kit name!");
  expect(chat("copy absent other")).toBe('No kit "absent"!');
  expect(chat("edit bandit_boss remove sword")).toContain("/kit copy");
  expect(chat("delete bandit_boss")).toContain("/kit copy");
  expect(chat("edit camp remove sword")).toBeUndefined();
  expect(chat("edit camp remove sword")).toBe("No such kit entry!");
  expect(chat("edit saved remove sword")).toBeUndefined();
  expect(chat("delete camp")).toBeUndefined();
  expect(setup().chat("give camp")).toBe('No kit "camp"!');
  expect(completeCommand(world, "/kit copy band")).toBe("it_boss ");
  expect(completeCommand(world, "/kit edit band")).toBe("");
  expect(completeCommand(world, "/kit edit saved add axe|sho")).toBe("vel ");
  expect(completeCommand(world, "/kit edit saved add sword 1 wood|ir")).toBe(
    "on "
  );
  expect(
    completeCommand(world, "/kit edit saved add sword 1 wood default|fi")
  ).toBe("re ");
  for (const entry of [
    "axe|",
    "banana|bad",
    "sword 1 wood|paper",
    "sword 1 wood fire|",
    "apple 5|lots",
  ])
    expect(chat("edit saved add " + entry)).toEqual(expect.any(String));
});

it.each([
  ["bandit_boss", 1, 6],
  ["island_spawn", 2, 10],
  ["ilex_boss", 3, 30],
  ["oak_boss", 4, 100],
  ["fire_nomad", 5, 250],
  ["worm_boss", 6, 500],
  ["giant_boss", 7, 0],
  ["glacier_igloo", 8, 1000],
] as const)("applies the built-in %s kit", (name, level, coins) => {
  const { world, hero, chat } = setup();
  hero.STATS!.maxXp = 10;
  hero.STATS!.maxMp = 13;
  expect(chat("give " + name)).toBeUndefined();
  expect(hero.STATS?.level).toBe(level);
  expect(countItems(world, hero, { stackable: "coin" })).toBe(coins);
  const roasts = ["fire_nomad", "worm_boss", "glacier_igloo"].includes(name) ? 10 : 0;
  expect(countItems(world, hero, { stackable: "meat" })).toBe(roasts);
  expect(countItems(world, hero, { stackable: "raw" })).toBe(0);
  expect(getDrops(world)).toHaveLength(0);
});

it("preserves the requested stock counts and caps the Ilex mana refill", () => {
  const { world, hero, chat } = setup();
  hero.STATS!.maxXp = 10;
  hero.STATS!.maxMp = 13;
  chat("give bandit_boss");
  expect(hero.STATS!.xp).toBe(7);
  chat("wipe");
  chat("give island_spawn");
  expect(hero.STATS!.xp).toBe(0);
  expect(countItems(world, hero, { stackable: "banana" })).toBe(2);
  chat("give ilex_boss");
  expect(hero.STATS!.mp).toBe(13);
  chat("give worm_boss");
  expect(countItems(world, hero, { tool: "pickaxe", material: "iron" })).toBe(1);
  chat("wipe");
  chat("give glacier_igloo");
  expect(countItems(world, hero, { tool: "pickaxe", material: "iron" })).toBe(2);
  expect(countItems(world, hero, { tool: "axe", material: "iron" })).toBe(1);
});

it("keeps random recipes intact and rolls a new variant for each grant", () => {
  const { world, hero, chat } = setup();
  chat("create roll");
  chat("edit roll add sword 1 random random");
  const roll = jest.spyOn(Math, "random");
  try {
    roll.mockReturnValue(0);
    chat("give roll");
    roll.mockReturnValue(0.999);
    chat("give roll");
    const swords = getItems(world, hero).filter(
      (item) => item.weapon === "sword"
    );
    expect(new Set(swords.map((item) => item.material)).size).toBe(2);
    expect(new Set(swords.map((item) => item.element)).size).toBe(2);
  } finally {
    roll.mockRestore();
  }
  expect(chat("edit roll remove sword 1 random random")).toBeUndefined();
  expect(chat("give roll")).toBe("Kit is empty!");
});

it("lists built-ins and custom names and resolves omitted stats after setting the level", () => {
  const { world, hero, chat } = setup();
  chat("create health");
  chat("list");
  const lines = getSequence(world, hero, "message")!.args.messages.map(
    (message) => message.line.map((sprite) => sprite.layers[0].char).join("")
  );
  expect(lines).toEqual([...Object.keys(builtInKits), "health"].sort());
  chat("edit health add level 3");
  chat("edit health add hp");
  hero.STATS!.hp = 1;
  chat("give health");
  expect(hero.STATS!.hp).toBe(
    Math.min(
      hero.STATS!.maxHp,
      getLevelStats(hero.SPAWNABLE!.classKey, 3).maxHp
    )
  );
});

it("accepts a full random equipment recipe from the chat keyboard", () => {
  const { world, hero } = setup();
  say(world, "/kit create travel");
  say(world, "/kit edit travel add sword|wand 1 random fire|earth");
  say(world, "/kit give travel");
  const weapon = getItems(world, hero).find((item) => item.weapon)!;
  expect(weapons).toContain(weapon.weapon);
  expect(materials).toContain(weapon.material);
  expect(elements).toContain(weapon.element);
});

it("adds the requested stock directly, even for sticks and potions with no material", () => {
  const { chat, world, hero } = setup();
  chat("create stock");
  for (const entry of ["stick", "potion 2 default hp", "banana 0"])
    expect(chat("edit stock add " + entry)).toBeUndefined();
  chat("give stock");
  expect(countItems(world, hero, { stackable: "stick" })).toBe(10);
  expect(countItems(world, hero, { consume: "potion", stat: "hp" })).toBe(2);
  expect(
    getItems(world, hero).some((item) => item.stackable === "banana")
  ).toBe(false);
});

it("wipes stacked and equipped items, including bound gear, without changing stats or kits", () => {
  const { world, hero, chat } = setup();
  chat("copy worm_boss camp");
  chat("give camp");
  const ids = [...hero.INVENTORY!.items];
  expect(ids.length).toBeGreaterThan(10);
  world.assertByIdAndComponents(hero.EQUIPPABLE!.weapon!, ["ITEM"]).ITEM.bound =
    true;
  const stats = { ...hero.STATS };
  expect(chat("wipe extra")).toContain("/kit");
  expect(hero.INVENTORY!.items).toEqual(ids);
  expect(chat("wipe")).toBeUndefined();
  expect(hero.INVENTORY!.items).toEqual([]);
  expect(Object.values(hero.EQUIPPABLE!).filter(Boolean)).toEqual([]);
  world.cleanup();
  expect(ids.every((id) => !world.getEntityById(id))).toBe(true);
  expect(hero.STATS).toEqual(stats);
  expect(chat("wipe")).toBeUndefined();
  expect(chat("give camp")).toBeUndefined();
});

it("expands slots and pipe choices in every argument, including omitted item defaults", () => {
  expect(kitVariants(["jewelry"])).toEqual(kitVariants(["ring|amulet"]));
  expect(kitVariants(["jewelry", "1", "iron", "air"])).toEqual(
    kitVariants(["ring|amulet", "1", "iron", "air"])
  );
  expect(kitVariants(["banana|apple|map"])).toMatchObject([
    { stackable: "banana", amount: 10 },
    { stackable: "apple", amount: 10 },
    { accessory: "map", amount: 1 },
  ]);
  const variants = kitVariants([
    "sword",
    "5|10|15",
    "wood|iron",
    "default|fire",
  ]);
  expect(variants).toHaveLength(12);
  expect(variants).toContainEqual({
    weapon: "sword",
    amount: 15,
    material: "iron",
    element: "fire",
  });
  expect(variants).toContainEqual({
    weapon: "sword",
    amount: 5,
    material: "wood",
  });
});
