import { spriteRef } from "../game/assets/spriteIds";
import { createRng } from "../game/math/rng";
import { createTestWorld, assertHero } from "../testing/harness";
import { populateInventory } from "../bindings/creation";
import { LEVEL, LevelName } from "../engine/components/level";
import { getIdentifierAndComponents } from "../engine/utils";
import { getClassData } from "../game/balancing/classes";
import { getLevelStats } from "../engine/systems/leveling";
import { getEntityVision } from "../engine/systems/visibility";
import { disposeEntity, moveEntity } from "../engine/systems/map";
import { findAdjacentDroppable } from "../engine/systems/drop";
import { initializeCell } from "../engine/systems/initialize";
import { preloadLevel } from "../engine/ecs";
import { normalize } from "../game/math/std";
import { up4Center } from "../game/levels/tutorial/areas";
import { builtInKits } from "../game/balancing/kits";
import { rollKit, setKitStat } from "../game/assets/kitItems";
import { Item } from "../engine/components/item";
import { slots } from "../engine/components/equippable";

export const presets = {
  menu: {
    title: "Menu",
    description: "Start or continue.",
    level: "LEVEL_MENU",
  },
  dungeon: {
    title: "Dungeon",
    description: "Begin the tutorial.",
    level: "LEVEL_TUTORIAL",
  },
  bandit: {
    title: "Bandit Boss",
    description: "Fight at the final gate.",
    level: "LEVEL_TUTORIAL",
  },
  island: {
    title: "Island",
    description: "Continue after the Dungeon.",
    level: "LEVEL_ISLAND",
  },
  earth: {
    title: "Earth Town",
    description: "Visit Earth Town.",
    level: "LEVEL_ISLAND",
    target: "earth_town",
  },
  ilex: {
    title: "Ilex Boss",
    description: "Fight in the forest.",
    level: "LEVEL_ISLAND",
    cell: "ilex_elite",
  },
  oak: {
    title: "Oak Boss",
    description: "Fight after the town quests.",
    level: "LEVEL_ISLAND",
    cell: "oak_boss",
  },
  haven: {
    title: "Fire Haven",
    description: "Visit Fire Haven.",
    level: "LEVEL_ISLAND",
    target: "fire_haven",
  },
  nomad: {
    title: "Nomad",
    description: "Visit the nomad's house.",
    level: "LEVEL_ISLAND",
    target: "nomad_house",
  },
  worm: {
    title: "Worm Boss",
    description: "Attack the bait worm.",
    level: "LEVEL_ISLAND",
    cell: "worm_bait",
  },
  giant: {
    title: "Giant",
    description: "Enter the Giant’s room.",
    level: "LEVEL_GLACIER",
    target: "giant_entry",
  },
} as const;
export type PresetName = keyof typeof presets;

export const islandPreviewSeed = 2026;

const presetKits: Partial<Record<PresetName, keyof typeof builtInKits>> = {
  bandit: "bandit_boss", island: "island_spawn", earth: "island_spawn",
  ilex: "ilex_boss", oak: "oak_boss", haven: "fire_nomad", nomad: "fire_nomad",
  worm: "worm_boss",
};

export function getPresetLoadout(name: PresetName) {
  const kit = presetKits[name];
  const rolled = kit ? rollKit(builtInKits[kit], createRng(islandPreviewSeed)) : [];
  if (typeof rolled === "string") throw new Error(`${kit}: ${rolled}`);
  const equipment: Item[] = [];
  const items: Item[] = [];
  const stats: Item[] = [];
  let level = name === "menu" ? undefined : 1;
  for (const item of rolled) {
    if (item.stat === "level") level = item.amount;
    else if (item.stat && !item.consume) stats.push(item);
    else if (slots.some(slot => item[slot])) equipment.push(item);
    else items.push(item);
  }
  if (name === "giant") {
    level = 7;
    const equip = (item: Partial<Item>) =>
      equipment.push({ ...item, amount: 1, bound: false });
    const potion = (
      stat: "hp" | "mp",
      material: Item["material"],
      amount: number
    ) => items.push({ consume: "potion", stat, material, amount });
    equip({ weapon: "sword", material: "gold" });
    equip({ offhand: "shield", material: "gold" });
    equip({ spell: "wave", material: "iron", element: "fire" });
    equip({ skill: "slash", material: "iron" });
    items.push({ stackable: "charge", amount: 20 });
    potion("hp", "iron", 20);
    potion("mp", "iron", 10);
  }
  return { kit, level, equipment, items, stats };
}

export function createPresetWorld(name: PresetName) {
  const preset = presets[name];
  const nativeRandom = Math.random;
  let world: ReturnType<typeof createTestWorld>;
  try {
    Math.random = createRng(islandPreviewSeed);
    world = createTestWorld({ level: preset.level as LevelName });
  } finally {
    Math.random = nativeRandom;
  }
  return preparePreset(world, name);
}

export function preparePreset(
  world: ReturnType<typeof createTestWorld>,
  name: PresetName
) {
  const preset = presets[name];
  if (name === "menu") return world;
  const hero = world.assertComponents(assertHero(world), [
    "INVENTORY",
    "POSITION",
    "STATS",
    "SPAWNABLE",
    "LIGHT",
  ]);
  for (const item of world.getEntities(["ITEM"]))
    if (item.ITEM.carrier === world.getEntityId(hero))
      disposeEntity(world, item, false);
  hero.INVENTORY.items = [];
  hero.EQUIPPABLE = {};
  const classData = getClassData("rogue", hero.SPAWNABLE.hairColor);
  hero.SPAWNABLE.classKey = "rogue";
  hero.SPRITE = spriteRef(classData.sprite);
  if (hero.SWIMMABLE) hero.SWIMMABLE.sprite = classData.swimming;
  const { level: levelNumber, items, equipment, stats: kitStats } = getPresetLoadout(name);
  const stats = getLevelStats("rogue", levelNumber!);
  Object.assign(hero.STATS, stats, {
    level: levelNumber,
    xp: 0,
    hp: stats.maxHp,
    mp: stats.maxMp,
  });
  for (const item of kitStats) setKitStat(hero.STATS, item.stat!, item.amount);
  populateInventory(world, hero, items, equipment);
  hero.LIGHT = getEntityVision(world, hero);
  const level = world.metadata.gameEntity[LEVEL];
  let target =
    name === "bandit"
      ? {
          x: normalize(up4Center.x, level.size),
          y: normalize(up4Center.y + 4, level.size),
        }
      : undefined;
  if ("target" in preset)
    target = getIdentifierAndComponents(world, preset.target, [
      "POSITION",
    ])?.POSITION;
  if ("cell" in preset) {
    for (let x = 0; x < level.size && !target; x++)
      for (let y = 0; y < level.size; y++)
        if (String(level.cells[x][y]) === preset.cell) {
          target = { x, y };
          break;
        }
  }
  if ((name === "bandit" || "target" in preset || "cell" in preset) && !target)
    throw new Error(`No start position for ${preset.title}`);
  if (target) {
    for (let dx = -4; dx <= 4; dx++)
      for (let dy = -4; dy <= 4; dy++)
        initializeCell(
          world,
          normalize(target.x + dx, level.size),
          normalize(target.y + dy, level.size)
        );
    const position = name === "giant" ? { x: target.x, y: target.y - 1 } : findAdjacentDroppable(world, target);
    moveEntity(world, hero, position);
    if (hero.SPAWNABLE) hero.SPAWNABLE.position = { ...position };
  }
  preloadLevel(world);
  return world;
}
