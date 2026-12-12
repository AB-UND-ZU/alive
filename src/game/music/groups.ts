import type { Item, Material, Stackable } from "../../engine/components/item";
import type { NpcType } from "../../engine/components/npc";

export const itemGroups = {
  fruit: "Fruit",
  plantItems: "Plant items",
  gold: "Gold",
  mining: "Mining",
  gems: "Gems",
  fishing: "Fishing",
  brewing: "Food & brew",
  elements: "Elements",
  potions: "Potions",
  gear: "Gear & quests",
};

type ItemGroup = keyof typeof itemGroups;
const stackGroups: Record<Exclude<Stackable, "resource">, ItemGroup> = {
  apple: "fruit",
  berry: "fruit",
  fruit: "fruit",
  banana: "fruit",
  coconut: "fruit",
  flower: "plantItems",
  leaf: "plantItems",
  stick: "plantItems",
  sapling: "plantItems",
  plank: "plantItems",
  steel: "mining",
  thorn: "plantItems",
  spore: "plantItems",
  coin: "gold",
  nugget: "gold",
  ingot: "gold",
  ore: "mining",
  mineral: "mining",
  crystal: "mining",
  sand: "mining",
  gravel: "mining",
  gem: "gems",
  salmon: "fishing",
  tuna: "fishing",
  pike: "fishing",
  cod: "fishing",
  algae: "fishing",
  eel: "fishing",
  seastar: "fishing",
  pearl: "fishing",
  worm: "fishing",
  soup: "brewing",
  curry: "brewing",
  tea: "brewing",
  toast: "brewing",
  juice: "brewing",
  granola: "brewing",
  bread: "brewing",
  raw: "brewing",
  meat: "brewing",
  egg: "brewing",
  grain: "brewing",
  wheat: "brewing",
  shroom: "brewing",
  herb: "brewing",
  golem: "gear",
  book: "gear",
  letter: "gear",
  schema: "gear",
  arrow: "gear",
  bomb: "gear",
  charge: "gear",
};

const materials: Record<Material, ItemGroup> = {
  wood: "plantItems",
  iron: "mining",
  gold: "gold",
  diamond: "gems",
  ruby: "gems",
};

export function itemMusicGroup(item: Item): ItemGroup {
  if (item.consume === "potion") return "potions";
  if (item.stackable === "resource")
    return item.element ? "elements" : materials[item.material ?? "wood"];
  if (item.stackable) return stackGroups[item.stackable];
  if (
    item.consume ||
    item.weapon ||
    item.offhand ||
    item.skill ||
    item.spell ||
    item.accessory ||
    item.tool
  )
    return "gear";
  if (item.element) return "elements";
  return item.stat ? "potions" : "gear";
}

export const sceneBackings = {
  tutorial: "Tutorial",
  oakBoss: "Oak Boss",
  wormBoss: "Worm Boss",
  glacier: "Glacier",
  giant: "Giant",
};
type SceneBacking = keyof typeof sceneBackings;
export type Backing = "normal" | "silent" | SceneBacking;
export const isSceneBacking = (name: string): name is SceneBacking =>
  Object.prototype.hasOwnProperty.call(sceneBackings, name);

export const buildingLayers = ["houses", "buildings", "igloos"] as const;
export const bossLayers = ["bossD3", "bossD4", "bossD5", "bossD6"] as const;
export const heartbeatLayers = [
  "heartbeat",
  "heartbeatFrequent",
  "heartbeatCritical",
] as const;

export const mobGroups = {
  eyes: "Eyes",
  prisms: "Prisms",
  orbs: "Orbs",
  bandits: "Bandits",
  towers: "Towers",
  plantMobs: "Plant mobs",
  golem: "Golems",
  fairy: "Fairies",
  villagers: "Villagers",
  chickens: "Chickens",
  pet: "Pet",
  chests: "Chests",
};

export const weightedLayerLimit = 2;
export const weightedLayerGroups = [
  [
    "water",
    "ice",
    "trees",
    "plants",
    "sand",
    "stone",
    "rubble",
    "path",
    "snare",
    "frameDrum",
    "rim",
    "seedShaker",
  ],
  Object.keys(mobGroups) as (keyof typeof mobGroups)[],
  Object.keys(itemGroups) as ItemGroup[],
] as const;

export const mobMusicGroups: Record<
  NpcType,
  keyof typeof mobGroups | undefined
> = {
  dummy: undefined,
  guide: "villagers",
  earthSmith: "villagers",
  earthTrader: "villagers",
  earthDruid: "villagers",
  earthChief: "villagers",
  earthGuard: "villagers",
  fireSmith: "villagers",
  fireTrader: "villagers",
  fireDruid: "villagers",
  fireChief: "villagers",
  fireGuard: "villagers",
  fireGateGuard: "villagers",
  fireJettyGuard: "villagers",
  waterSmith: "villagers",
  waterTrader: "villagers",
  waterDruid: "villagers",
  waterChief: "villagers",
  waterGuard: "villagers",
  fireNomad: "villagers",
  banditPriest: "bandits",
  banditMage: "bandits",
  banditKnight: "bandits",
  banditRogue: "bandits",
  tutorialBoss: "fairy",
  giantBoss: "bandits",
  prism: "prisms",
  goldPrism: "prisms",
  diamondPrism: "prisms",
  eye: "eyes",
  goldEye: "eyes",
  diamondEye: "eyes",
  orb: "orbs",
  goldOrb: "orbs",
  diamondOrb: "orbs",
  chick: "chickens",
  hen: "chickens",
  rooster: "chickens",
  evilRooster: "chickens",
  pet: "pet",
  evilPet: "pet",
  fairy: "fairy",
  rose: "plantMobs",
  violet: "plantMobs",
  clover: "plantMobs",
  ilexElite: "plantMobs",
  ilexTulip: "plantMobs",
  oakBoss: "plantMobs",
  oakLily: "plantMobs",
  glacierTulip: "plantMobs",
  glacierViolet: "plantMobs",
  glacierClover: "plantMobs",
  glacierLily: "plantMobs",
  oakTower: "towers",
  giantTower: "towers",
  glacierTower: "towers",
  discTower: "towers",
  wormTower: "towers",
  waveTower: "towers",
  golem: "golem",
  goldGolem: "golem",
  golemLimb: "golem",
  wormBoss: undefined,
  chestBoss: "chests",
  woodChest: "chests",
  ironChest: "chests",
  goldChest: "chests",
  diamondChest: "chests",
  rubyChest: "chests",
  ilexChest: "chests",
  oakChest: "chests",
  wormChest: "chests",
  nomadChest: "chests",
};
