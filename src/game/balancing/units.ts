import { petLevels } from "./pets";
import { createPetSprite } from "../assets/pets";
import { namedSprite } from "../assets/spriteIds";
import { Pattern } from "../../engine/components/behaviour";
import {
  bandit,
  box,
  chief,
  clover,
  woodChest,
  dummy,
  diamondChest,
  fairy,
  ghost,
  halo,
  hedge1,
  hedge2,
  knight,
  rubyChest,
  mage,
  oakBossUnit,
  plantEvaporate,
  pot,
  goldChest,
  rogue,
  rogueBackdrop,
  rose,
  swimmingRogue,
  swimmingRogueBackdrop,
  tumbleweed,
  ironChest,
  violet,
  wormBoss,
  ilex,
  stoneEvaporate,
  golemUnit,
  tulip,
  lily,
  none,
  hedgeDry1,
  hedgeDry2,
  rock1,
  rock2,
  cactus1,
  cactus2,
  emptySlot,
  chick,
  chickFemale,
  hen,
  rooster,
  pet,
} from "../assets/sprites";
import { Sprite } from "../../engine/components/sprite";
import { distribution } from "../math/std";
import { Item } from "../../engine/components/item";
import { Faction } from "../../engine/components/belongable";
import { SpringConfig } from "@react-spring/three";
import { NpcType } from "../../engine/components/npc";
import { barrier, fence, palisade, sign } from "../assets/sprites/structures";
import {
  emptyUnitStats,
  Stats,
  UnitStats,
} from "../../engine/components/stats";
import { classDefinitions, ClassKey } from "./classes";
import { hairColors } from "../assets/pixels";
import { colors, goldGolemColors } from "../assets/colors";
import { Harvestable, Resource } from "../../engine/components/harvestable";
import { Droppable } from "../../engine/components/droppable";
import { Vanishable } from "../../engine/components/vanishable";
import { mergeSprites, recolorSprite } from "../assets/ui";
import { groundShadow, objectShadow, Shadowable, unitSlotShadow } from "../../engine/components/shadowable";
import {
  beamTower,
  eye,
  orb,
  prism,
  waveTower,
} from "../assets/templates/creatures";
import { banner, evaporate } from "../assets/templates/particles";
import { getHarvestConfig } from "./harvesting";
import type { LevelName } from "../../engine/components/level";
import { CellType } from "../../bindings/creation";
import {
  barrierDoorClosed,
  fenceDoorClosed,
  palisadeDoorClosed,
} from "../assets/templates/units";

export type UnitKey =
  | NpcType
  | "woodTotem"
  | "ironTotem"
  | "goldTotem"
  | "diamondTotem"
  | "rubyTotem"
  | "oakHedge1"
  | "oakHedge2"
  | "pot"
  | "box"
  | "dummy"
  | "sign"
  | "fence"
  | "fenceDoor"
  | "palisade"
  | "palisadeDoor"
  | "barrier"
  | "barrierDoor"
  | "cactus1"
  | "cactus2"
  | "rock1"
  | "rock2"
  | "tumbleweed"
  | "hedge1"
  | "hedge2"
  | "rotten";

export type NpcDistribution = Partial<Record<NpcType, number>>;

export type UnitDefinition = {
  faction: Faction;
  dormant?: boolean;
  flying?: boolean;
  scratch: string;
  evaporate?: Droppable["evaporate"];
  harvestable?: Resource;
  stats: Partial<Stats>;
  equipments: Omit<Item, "carrier">[];
  drops: {
    chance: number;
    items: Omit<Item, "carrier" | "bound">[];
  }[];
  patternNames: Pattern["name"][];
  sprite: Sprite;
  backdrop?: Sprite;
  swimming?: Sprite;
  swimmingBackdrop?: Sprite;
  shadow?: Shadowable;
  remains?: CellType;
  vanish?: Omit<Vanishable, "decayed">;
  spring?: SpringConfig;
};

export type UnitData = {
  faction: Faction;
  dormant?: boolean;
  flying: boolean;
  scratch: string;
  evaporate?: Droppable["evaporate"];
  harvestable: Harvestable;
  stats: UnitStats;
  equipments: Omit<Item, "carrier">[];
  items: Omit<Item, "carrier">[];
  patterns: Pattern[];
  sprite: Sprite;
  backdrop?: Sprite;
  swimming?: Sprite;
  swimmingBackdrop?: Sprite;
  shadow?: Shadowable;
  remains?: CellType;
  vanish?: Omit<Vanishable, "decayed">;
  spring?: SpringConfig;
};

export type NpcData = UnitData & {
  type: NpcType;
};

const banditDrops = (stat: "hp" | "mp"): UnitDefinition["drops"] => [
  {
    chance: 100,
    items: [
      { stackable: "coin", amount: 3 },
      { stat: "xp", amount: 3 },
      { consume: "potion", material: "iron", stat, amount: 1 },
    ],
  },
];

const townSmith = (
  faction: "earth" | "fire" | "water",
  color: string
): UnitDefinition => ({
  faction,
  scratch: colors.silver,
  stats: {
    hp: 30,
  },
  equipments: [
    {
      offhand: "shield",
      material: "iron",
      amount: 1,
      bound: true,
    },
  ],
  drops: [],
  patternNames: [],
  sprite: namedSprite(`unit_${faction}_smith`, {
    ...recolorSprite(knight, { [colors.white]: color }),
    name: "Smith",
  }),
  remains: "tombstone1",
  evaporate: { sprite: ghost, fast: false },
});

const townTrader = (
  faction: "earth" | "fire" | "water",
  color: string
): UnitDefinition => ({
  faction,
  scratch: colors.silver,
  stats: {
    hp: 20,
  },
  equipments: [],
  drops: [],
  patternNames: [],
  sprite: namedSprite(`unit_${faction}_trader`, {
    ...recolorSprite(rogue, {
      [colors.white]: color,
    }),
    name: "Trader",
  }),
  swimming: recolorSprite(swimmingRogue, {
    [colors.white]: color,
  }),
  backdrop: recolorSprite(rogueBackdrop, {
    [colors.white]: color,
  }),
  swimmingBackdrop: recolorSprite(swimmingRogueBackdrop, {
    [colors.white]: color,
  }),
  remains: "tombstone1",
  evaporate: { sprite: ghost, fast: false },
});

const townDruid = (
  faction: "earth" | "fire" | "water",
  color: string
): UnitDefinition => ({
  faction,
  scratch: colors.silver,
  stats: {
    hp: 20,
  },
  equipments: [],
  drops: [],
  patternNames: [],
  sprite: namedSprite(`unit_${faction}_druid`, {
    ...recolorSprite(mage, { [colors.white]: color }),
    name: "Druid",
  }),
  remains: "tombstone1",
  evaporate: { sprite: ghost, fast: false },
});

const townChief = (
  faction: "earth" | "fire" | "water",
  color: string
): UnitDefinition => ({
  faction,
  scratch: colors.silver,
  stats: {
    hp: 40,
  },
  equipments: [
    {
      weapon: "sword",
      element: faction,
      amount: 1,
      bound: true,
    },
    {
      amount: Infinity,
      consume: "potion",
      material: "iron",
      stat: "hp",
      bound: true,
    },
  ],
  drops: [],
  patternNames: ["defend"],
  sprite: namedSprite(`unit_${faction}_chief`, {
    ...recolorSprite(bandit, { [colors.white]: color }),
    name: "Chief",
  }),
  remains: "tombstone2",
  evaporate: { sprite: ghost, fast: false },
});

export const henEgg = { stackable: "egg", amount: 1, bound: false } as const;

export const rawDrumstick = { stackable: "raw", amount: 1 } as const;

const chicken = (sprite: Sprite, scratch: string, hp: number): UnitDefinition => ({
  faction: "animal",
  scratch,
  stats: hp === 1 ? { hp } : { hp, armor: 1, resist: 2 },
  equipments: [],
  drops: [{ chance: 100, items: [
    { stat: "xp", amount: 1 }, rawDrumstick, ...(hp > 1 ? [rawDrumstick] : []),
  ] }],
  patternNames: ["chick"],
  sprite: namedSprite("unit_" + sprite.id, { ...sprite, name: "" }),
});

const towerStats = { hp: 100, mp: 1, armor: 2 };

const ironGolem: UnitDefinition = {
  faction: "wild",
  scratch: colors.grey,
  spring: {
    mass: 0.2,
    friction: 50,
    tension: 500,
  },
  stats: {
    hp: 100,
    mp: 1,
    armor: 2,
    offsetY: 1,
  },
  equipments: [
    {
      weapon: "sword",
      material: "gold",
      bound: true,
      amount: 0,
    },
  ],
  drops: [
    {
      chance: 100,
      items: [
        { stackable: "golem", amount: 1 },
        { stackable: "resource", material: "iron", amount: 1 },
        { stackable: "nugget", amount: 1 },
        { stat: "xp", amount: 3 },
      ],
    },
  ],
  patternNames: ["golem", "chase_slow"],
  sprite: golemUnit,
  vanish: {
    cells: [],
    type: "evaporate",
    evaporate: { sprite: stoneEvaporate, fast: true },
  },
};

const glacierFlower = (
  sprite: Sprite, potion: "hp" | "mp", patternNames: UnitDefinition["patternNames"] = [],
  equipments: UnitDefinition["equipments"] = []
): UnitDefinition => ({
  faction: "unit", dormant: true, scratch: colors.grey, stats: { hp: 56, mp: 1 }, patternNames,
  equipments,
  drops: [{
    chance: 100,
    items: [
      { stackable: "nugget", amount: 1 },
      { stat: "xp", amount: 3 },
      { stackable: "sapling", amount: 1 },
      { consume: "potion", material: "gold", stat: potion, amount: 1 },
    ],
  }],
  evaporate: { sprite: plantEvaporate, fast: true },
  sprite: recolorSprite(sprite, { [colors.green]: colors.silver }, `glacier_${sprite.id}`),
});

// Keep the fallback views used when units are initialized and previewed.
const unitArtwork = (id: string, sprite: Sprite) => namedSprite(id, {
  ...sprite,
  facing: sprite.facing ?? {},
  amounts: sprite.amounts ?? {},
});

export const unitDefinitions: Record<UnitKey, UnitDefinition> = {
  guide: {
    faction: "nomad",
    scratch: colors.silver,
    stats: {
      hp: 30,
    },
    equipments: [
      {
        weapon: "sword",
        material: "iron",
        bound: false,
        amount: 1,
      },
      {
        offhand: "shield",
        material: "wood",
        bound: false,
        amount: 1,
      },
      {
        amount: Infinity,
        consume: "potion",
        material: "wood",
        stat: "hp",
        bound: true,
      },
    ],
    drops: [{ chance: 100, items: [{ stat: "xp", amount: 5 }] }],
    patternNames: [],
    sprite: namedSprite("unit_guide", { ...chief, name: "Guide" }),
    remains: "tombstone1",
    evaporate: { sprite: ghost, fast: false },
  },
  earthSmith: townSmith("earth", colors.lime),
  earthTrader: townTrader("earth", colors.lime),
  earthDruid: townDruid("earth", colors.lime),
  earthChief: townChief("earth", colors.lime),
  earthGuard: {
    faction: "earth",
    scratch: colors.silver,
    stats: {
      hp: 30,
    },
    equipments: [
      {
        weapon: "sword",
        material: "iron",
        amount: 1,
        bound: true,
      },
      {
        offhand: "shield",
        material: "wood",
        amount: 1,
        bound: true,
      },
      {
        amount: Infinity,
        consume: "potion",
        material: "iron",
        stat: "hp",
        bound: true,
      },
    ],
    drops: [],
    patternNames: ["defend", "guard"],
    sprite: namedSprite("unit_earth_guard", {
      ...recolorSprite(knight, { [colors.white]: colors.lime }),
      name: "Guard",
    }),
    remains: "tombstone1",
    evaporate: { sprite: ghost, fast: false },
  },
  fireSmith: townSmith("fire", colors.red),
  fireTrader: townTrader("fire", colors.red),
  fireDruid: townDruid("fire", colors.red),
  fireChief: townChief("fire", colors.red),
  fireGuard: {
    faction: "fire",
    scratch: colors.silver,
    stats: {
      hp: 40,
    },
    equipments: [
      {
        weapon: "sword",
        material: "gold",
        amount: 1,
        bound: true,
      },
      {
        offhand: "shield",
        material: "iron",
        amount: 1,
        bound: true,
      },
      {
        amount: Infinity,
        consume: "potion",
        material: "iron",
        stat: "hp",
        bound: true,
      },
    ],
    drops: [],
    patternNames: ["defend"],
    sprite: namedSprite("unit_fire_guard", {
      ...recolorSprite(knight, { [colors.white]: colors.red }),
      name: "Guard",
    }),
    remains: "tombstone1",
    evaporate: { sprite: ghost, fast: false },
  },
  fireGateGuard: {
    faction: "fire",
    scratch: colors.silver,
    stats: {
      hp: 40,
    },
    equipments: [
      {
        weapon: "sword",
        material: "gold",
        amount: 1,
        bound: true,
      },
      {
        offhand: "shield",
        material: "iron",
        amount: 1,
        bound: true,
      },
      {
        amount: Infinity,
        consume: "potion",
        material: "iron",
        stat: "hp",
        bound: true,
      },
    ],
    drops: [],
    patternNames: ["defend"],
    sprite: namedSprite("unit_fire_gate_guard", {
      ...recolorSprite(knight, { [colors.white]: colors.red }),
      name: "Guard",
    }),
    remains: "tombstone1",
    evaporate: { sprite: ghost, fast: false },
  },
  fireJettyGuard: {
    faction: "fire",
    scratch: colors.silver,
    stats: {
      hp: 40,
    },
    equipments: [
      {
        weapon: "sword",
        material: "gold",
        amount: 1,
        bound: true,
      },
      {
        offhand: "shield",
        material: "iron",
        amount: 1,
        bound: true,
      },
      {
        amount: Infinity,
        consume: "potion",
        material: "iron",
        stat: "hp",
        bound: true,
      },
    ],
    drops: [],
    patternNames: ["defend"],
    sprite: namedSprite("unit_fire_jetty_guard", {
      ...recolorSprite(knight, { [colors.white]: colors.red }),
      name: "Guard",
    }),
    remains: "tombstone1",
    evaporate: { sprite: ghost, fast: false },
  },
  waterSmith: townSmith("water", colors.blue),
  waterTrader: townTrader("water", colors.blue),
  waterDruid: townDruid("water", colors.blue),
  waterChief: townChief("water", colors.blue),
  waterGuard: {
    faction: "water",
    scratch: colors.silver,
    stats: { hp: 40 },
    equipments: [
      { weapon: "sword", material: "gold", amount: 1, bound: true },
      { offhand: "shield", material: "diamond", amount: 1, bound: true },
      {
        consume: "potion",
        material: "gold",
        stat: "hp",
        amount: Infinity,
        bound: true,
      },
    ],
    drops: [],
    patternNames: ["defend"],
    sprite: namedSprite("unit_water_guard", {
      ...recolorSprite(knight, { [colors.white]: colors.blue }),
      name: "Guard",
    }),
    remains: "tombstone1",
    evaporate: { sprite: ghost, fast: false },
  },
  fireNomad: {
    faction: "fire",
    scratch: colors.silver,
    stats: {
      hp: 75,
      armor: 1,
      resist: 1,
    },
    equipments: [
      {
        weapon: "sword",
        material: "wood",
        amount: 1,
        bound: true,
      },
      {
        offhand: "shield",
        material: "gold",
        amount: 1,
        bound: true,
      },
    ],
    drops: [
      {
        chance: 100,
        items: [
          { stackable: "nugget", amount: 3 },
          { stat: "xp", amount: 5 },
        ],
      },
    ],
    patternNames: [],
    sprite: namedSprite("unit_fire_nomad", {
      ...recolorSprite(knight, { [colors.white]: colors.red }),
      name: "Nomad",
    }),
    remains: "tombstone2",
    evaporate: { sprite: ghost, fast: false },
  },
  banditPriest: {
    faction: "wild",
    scratch: colors.silver,
    stats: { hp: 50, mp: 1, armor: 1 },
    equipments: [
      { weapon: "sword", element: "earth", amount: 1, bound: true },
      { spell: "wave", element: "earth", amount: 1, bound: true },
      { skill: "block", material: "wood", amount: 1, bound: true },
      { stackable: "charge", amount: Infinity, bound: true },
      {
        amount: 10,
        consume: "potion",
        material: "iron",
        stat: "hp",
        bound: true,
      },
    ],
    drops: banditDrops("mp"),
    patternNames: ["bandit_camp", "bandit_priest"],
    sprite: bandit,
    evaporate: { sprite: ghost, fast: false },
  },
  banditMage: {
    faction: "wild",
    scratch: colors.silver,
    stats: { hp: 50, mp: 1, armor: 1 },
    equipments: [
      {
        weapon: "wand",
        skill: "wand",
        material: "iron",
        amount: 1,
        bound: true,
      },
      {
        spell: "trap",
        material: "iron",
        element: "water",
        amount: 1,
        bound: true,
      },
    ],
    drops: banditDrops("mp"),
    patternNames: ["bandit_camp", "bandit_mage"],
    sprite: bandit,
    evaporate: { sprite: ghost, fast: false },
  },
  banditKnight: {
    faction: "wild",
    scratch: colors.silver,
    stats: { hp: 60, armor: 2 },
    equipments: [
      {
        weapon: "sword",
        material: "wood",
        amount: 1,
        bound: true,
      },
      {
        offhand: "shield",
        material: "gold",
        amount: 1,
        bound: true,
      },
      { skill: "slash", material: "wood", amount: 1, bound: true },
      { stackable: "charge", amount: Infinity, bound: true },
      {
        amount: 10,
        consume: "potion",
        material: "iron",
        stat: "hp",
        bound: true,
      },
    ],
    drops: banditDrops("hp"),
    patternNames: ["bandit_camp", "bandit_knight"],
    sprite: bandit,
    evaporate: { sprite: ghost, fast: false },
  },
  banditRogue: {
    faction: "wild",
    scratch: colors.silver,
    stats: { hp: 40, armor: 1 },
    equipments: [
      {
        weapon: "sword",
        material: "iron",
        element: "water",
        amount: 1,
        bound: true,
      },
      { skill: "bow", material: "iron", amount: 1, bound: true },
      { stackable: "arrow", amount: Infinity, bound: true },
    ],
    drops: banditDrops("hp"),
    patternNames: ["bandit_camp", "bandit_rogue"],
    sprite: bandit,
    evaporate: { sprite: ghost, fast: false },
  },
  tutorialBoss: {
    faction: "wild",
    scratch: colors.silver,
    stats: {
      hp: 30,
      mp: 1,
    },
    equipments: [
      {
        spell: "dash",
        material: "wood",
        amount: 1,
        bound: true,
      },
      {
        skill: "bow",
        material: "wood",
        amount: 1,
        bound: true,
      },
      {
        stackable: "arrow",
        amount: Infinity,
        bound: true,
      },
      {
        amount: 10,
        consume: "potion",
        material: "wood",
        stat: "hp",
        bound: true,
      },
    ],
    drops: [
      {
        chance: 100,
        items: [
          { consume: "key", material: "iron", amount: 1 },
          { stat: "xp", amount: 3 },
          { stackable: "resource", material: "iron", amount: 1 },
        ],
      },
    ],
    patternNames: ["tutorial_boss", "archer"],
    sprite: namedSprite("unit_tutorial_boss", { ...bandit, name: "Bandit" }),
    remains: "tombstone2",
    evaporate: { sprite: ghost, fast: false },
  },
  woodChest: {
    faction: "unit",
    scratch: colors.grey,
    stats: {
      hp: 15,
      armor: 1,
    },
    equipments: [],
    drops: [
      { chance: 9, items: [{ stackable: "nugget", amount: 2 }] },
      {
        chance: 7,
        items: [{ stackable: "resource", material: "wood", amount: 1 }],
      },
      {
        chance: 7,
        items: [{ stackable: "resource", material: "iron", amount: 1 }],
      },

      { chance: 7, items: [{ stackable: "crystal", amount: 1 }] },
      { chance: 7, items: [{ stackable: "mineral", amount: 1 }] },

      { chance: 7, items: [{ stackable: "algae", amount: 1 }] },
      {
        chance: 7,
        items: [
          { stackable: "salmon", amount: 1 },
          { stackable: "tuna", amount: 1 },
        ],
      },
      {
        chance: 7,
        items: [
          { stackable: "pike", amount: 1 },
          { stackable: "cod", amount: 1 },
        ],
      },

      { chance: 7, items: [{ stackable: "granola", amount: 2 }] },
      { chance: 7, items: [{ stackable: "tea", amount: 2 }] },

      {
        chance: 7,
        items: [{ consume: "potion", material: "wood", stat: "hp", amount: 5 }],
      },
      {
        chance: 7,
        items: [{ consume: "potion", material: "wood", stat: "mp", amount: 5 }],
      },
      {
        chance: 7,
        items: [{ consume: "potion", material: "iron", stat: "hp", amount: 2 }],
      },
      {
        chance: 7,
        items: [{ consume: "potion", material: "iron", stat: "mp", amount: 2 }],
      },
    ],
    patternNames: [],
    sprite: unitArtwork("unit_wood_chest", woodChest),
    shadow: objectShadow,
  },
  ironChest: {
    faction: "unit",
    scratch: colors.grey,
    stats: {
      hp: 20,
      armor: 2,
    },
    equipments: [],
    drops: [
      { chance: 20, items: [{ stackable: "nugget", amount: 6 }] },
      {
        chance: 10,
        items: [{ stackable: "resource", material: "wood", amount: 3 }],
      },
      {
        chance: 10,
        items: [{ stackable: "resource", material: "iron", amount: 3 }],
      },

      { chance: 10, items: [{ stackable: "eel", amount: 2 }] },
      { chance: 10, items: [{ stackable: "seastar", amount: 2 }] },

      { chance: 10, items: [{ stackable: "juice", amount: 3 }] },
      { chance: 10, items: [{ stackable: "curry", amount: 3 }] },

      {
        chance: 10,
        items: [{ consume: "potion", material: "iron", stat: "hp", amount: 6 }],
      },
      {
        chance: 10,
        items: [{ consume: "potion", material: "iron", stat: "mp", amount: 6 }],
      },
    ],
    patternNames: [],
    sprite: unitArtwork("unit_iron_chest", ironChest),
    shadow: objectShadow,
  },
  goldChest: {
    faction: "unit",
    scratch: colors.grey,
    stats: {
      hp: 25,
      armor: 3,
    },
    equipments: [],
    drops: [
      { chance: 20, items: [{ stackable: "nugget", amount: 10 }] },
      {
        chance: 10,
        items: [{ stackable: "resource", material: "iron", amount: 5 }],
      },
      {
        chance: 10,
        items: [{ stackable: "resource", material: "gold", amount: 1 }],
      },
      { chance: 10, items: [{ stackable: "pearl", amount: 1 }] },
      { chance: 10, items: [{ stackable: "plank", amount: 1 }] },
      { chance: 10, items: [{ stackable: "toast", amount: 3 }] },
      { chance: 10, items: [{ stackable: "soup", amount: 3 }] },
      {
        chance: 10,
        items: [{ consume: "potion", material: "gold", stat: "hp", amount: 8 }],
      },
      {
        chance: 10,
        items: [{ consume: "potion", material: "gold", stat: "mp", amount: 8 }],
      },
    ],
    patternNames: [],
    sprite: unitArtwork("unit_gold_chest", goldChest),
    shadow: objectShadow,
  },
  diamondChest: {
    faction: "unit",
    scratch: colors.grey,
    stats: {
      hp: 30,
      armor: 4,
    },
    equipments: [],
    drops: [],
    patternNames: [],
    sprite: unitArtwork("unit_diamond_chest", diamondChest),
    shadow: objectShadow,
  },
  rubyChest: {
    faction: "unit",
    scratch: colors.grey,
    stats: {
      hp: 35,
      armor: 5,
    },
    equipments: [],
    drops: [],
    patternNames: [],
    sprite: unitArtwork("unit_ruby_chest", rubyChest),
    shadow: objectShadow,
  },
  pot: {
    faction: "unit",
    scratch: colors.maroon,
    stats: {
      hp: 10,
    },
    equipments: [],
    drops: [
      { chance: 15, items: [{ stackable: "coin", amount: 3 }] },
      { chance: 5, items: [{ stackable: "ore", amount: 2 }] },
      { chance: 5, items: [{ stackable: "stick", amount: 2 }] },

      { chance: 5, items: [{ stackable: "berry", amount: 4 }] },
      { chance: 5, items: [{ stackable: "flower", amount: 4 }] },
      { chance: 5, items: [{ stackable: "leaf", amount: 4 }] },

      { chance: 5, items: [{ stackable: "apple", amount: 1 }] },
      { chance: 5, items: [{ stackable: "shroom", amount: 1 }] },

      { chance: 5, items: [{ stackable: "grain", amount: 4 }] },
      { chance: 5, items: [{ stackable: "spore", amount: 4 }] },
      { chance: 5, items: [{ stackable: "wheat", amount: 1 }] },
      {
        chance: 5,
        items: [
          { stackable: "worm", amount: 1 },
          { stackable: "worm", amount: 1 },
          { stackable: "worm", amount: 1 },
        ],
      },

      { chance: 5, items: [{ stackable: "gravel", amount: 3 }] },
      { chance: 5, items: [{ stackable: "sand", amount: 3 }] },

      {
        chance: 5,
        items: [{ consume: "potion", material: "wood", stat: "hp", amount: 1 }],
      },
      {
        chance: 5,
        items: [{ consume: "potion", material: "wood", stat: "mp", amount: 1 }],
      },

      { chance: 5, items: [{ stat: "hp", amount: 1 }] },
      { chance: 5, items: [{ stat: "mp", amount: 1 }] },
    ],
    patternNames: [],
    sprite: unitArtwork("unit_pot", pot),
    shadow: objectShadow,
  },
  box: {
    faction: "unit",
    scratch: colors.maroon,
    stats: {
      hp: 5,
    },
    equipments: [],
    harvestable: "box",
    drops: [
      { chance: 15, items: [{ stackable: "coin", amount: 8 }] },
      { chance: 5, items: [{ stackable: "ore", amount: 4 }] },
      { chance: 5, items: [{ stackable: "stick", amount: 4 }] },

      { chance: 5, items: [{ stackable: "fruit", amount: 1 }] },
      { chance: 5, items: [{ stackable: "herb", amount: 1 }] },
      { chance: 5, items: [{ stackable: "sapling", amount: 1 }] },

      { chance: 5, items: [{ stackable: "banana", amount: 1 }] },
      { chance: 5, items: [{ stackable: "coconut", amount: 1 }] },

      { chance: 5, items: [{ stackable: "wheat", amount: 3 }] },
      { chance: 5, items: [{ stackable: "bread", amount: 1 }] },

      { chance: 5, items: [{ stackable: "thorn", amount: 4 }] },
      { chance: 5, items: [{ stackable: "arrow", amount: 3 }] },

      { chance: 5, items: [{ stackable: "salmon", amount: 1 }] },
      { chance: 5, items: [{ stackable: "pike", amount: 1 }] },

      {
        chance: 5,
        items: [{ consume: "potion", material: "wood", stat: "hp", amount: 2 }],
      },
      {
        chance: 5,
        items: [{ consume: "potion", material: "wood", stat: "mp", amount: 2 }],
      },
      {
        chance: 5,
        items: [{ consume: "potion", material: "iron", stat: "hp", amount: 1 }],
      },
      {
        chance: 5,
        items: [{ consume: "potion", material: "iron", stat: "mp", amount: 1 }],
      },
    ],
    patternNames: [],
    sprite: unitArtwork("unit_box", box),
    shadow: objectShadow,
  },
  woodTotem: {
    faction: "settler",
    scratch: colors.maroon,
    stats: {},
    equipments: [],
    drops: [],
    patternNames: [],
    sprite: banner.wood.default,
  },
  ironTotem: {
    faction: "settler",
    scratch: colors.silver,
    stats: {},
    equipments: [],
    drops: [],
    patternNames: [],
    sprite: banner.iron.default,
  },
  goldTotem: {
    faction: "settler",
    scratch: colors.yellow,
    stats: {},
    equipments: [],
    drops: [],
    patternNames: [],
    sprite: banner.gold.default,
  },
  diamondTotem: {
    faction: "settler",
    scratch: colors.aqua,
    stats: {},
    equipments: [],
    drops: [],
    patternNames: [],
    sprite: banner.diamond.default,
  },
  rubyTotem: {
    faction: "settler",
    scratch: colors.fuchsia,
    stats: {},
    equipments: [],
    drops: [],
    patternNames: [],
    sprite: banner.ruby.default,
  },
  dummy: {
    faction: "wild",
    scratch: colors.maroon,
    stats: {
      hp: 25,
    },
    equipments: [],
    harvestable: "fence",
    drops: [
      {
        chance: 100,
        items: [
          { stackable: "coin", amount: 1 },
          { stat: "xp", amount: 1 },
        ],
      },
    ],
    patternNames: ["dummy"],
    sprite: unitArtwork("unit_dummy", dummy),
    shadow: unitSlotShadow,
    remains: "stump",
  },
  sign: {
    faction: "unit",
    scratch: colors.maroon,
    stats: {
      hp: 20,
      armor: 2,
    },
    equipments: [],
    harvestable: "sign",
    drops: [
      {
        chance: 100,
        items: [
          { stackable: "stick", amount: 1 },
          { stackable: "ore", amount: 2 },
        ],
      },
    ],
    patternNames: [],
    sprite: unitArtwork("unit_sign", sign),
    shadow: objectShadow,
    remains: "stump",
  },
  fence: {
    faction: "unit",
    scratch: colors.maroon,
    stats: {
      hp: 35,
      armor: 2,
    },
    equipments: [],
    harvestable: "fence",
    drops: [
      {
        chance: 100,
        items: [{ stackable: "stick", amount: 2 }],
      },
    ],
    patternNames: [],
    swimming: namedSprite("unit_fence_swimming", mergeSprites(recolorSprite(emptySlot, colors.navy), fence)),
    sprite: unitArtwork("unit_fence", fence),
    shadow: objectShadow,
    remains: "post",
  },
  fenceDoor: {
    faction: "unit",
    scratch: colors.maroon,
    stats: {
      hp: 50,
      armor: 2,
    },
    equipments: [],
    harvestable: "fence",
    drops: [
      {
        chance: 100,
        items: [
          { stackable: "stick", amount: 1 },
          { stackable: "ore", amount: 1 },
        ],
      },
    ],
    patternNames: [],
    sprite: unitArtwork("unit_fence_door", fenceDoorClosed.wood.default),
    shadow: groundShadow,
    remains: "fence_hinge",
  },
  palisade: {
    faction: "unit",
    scratch: colors.silver,
    stats: {
      hp: 50,
      armor: 3,
    },
    equipments: [],
    harvestable: "palisade",
    drops: [
      {
        chance: 100,
        items: [{ stackable: "ore", amount: 4 }],
      },
    ],
    patternNames: [],
    swimming: namedSprite("unit_palisade_swimming", mergeSprites(recolorSprite(emptySlot, colors.navy), palisade)),
    sprite: unitArtwork("unit_palisade", palisade),
    shadow: objectShadow,
    remains: "footing",
  },
  palisadeDoor: {
    faction: "unit",
    scratch: colors.silver,
    stats: {
      hp: 75,
      armor: 3,
    },
    equipments: [],
    harvestable: "palisade",
    drops: [
      {
        chance: 100,
        items: [
          { stackable: "stick", amount: 3 },
          { stackable: "ore", amount: 3 },
        ],
      },
    ],
    patternNames: [],
    sprite: unitArtwork("unit_palisade_door", palisadeDoorClosed.wood.default),
    shadow: groundShadow,
    remains: "palisade_hinge",
  },
  barrier: {
    faction: "unit",
    scratch: colors.silver,
    stats: {
      hp: 50,
      armor: 3,
      spike: 1,
    },
    equipments: [],
    harvestable: "barrier",
    drops: [
      {
        chance: 100,
        items: [
          { stackable: "ore", amount: 4 },
          { stackable: "thorn", amount: 4 },
        ],
      },
    ],
    patternNames: [],
    swimming: namedSprite("unit_barrier_swimming", mergeSprites(recolorSprite(emptySlot, colors.navy), barrier)),
    sprite: unitArtwork("unit_barrier", barrier),
    shadow: objectShadow,
    remains: "footing",
  },
  barrierDoor: {
    faction: "unit",
    scratch: colors.silver,
    stats: {
      hp: 75,
      armor: 3,
      spike: 1,
    },
    equipments: [],
    harvestable: "barrier",
    drops: [
      {
        chance: 100,
        items: [
          { stackable: "ore", amount: 4 },
          { stackable: "thorn", amount: 10 },
        ],
      },
    ],
    patternNames: [],
    swimming: mergeSprites(
      recolorSprite(emptySlot, colors.navy),
      barrierDoorClosed.default.fire
    ),
    sprite: unitArtwork("unit_barrier_door", barrierDoorClosed.default.fire),
    shadow: objectShadow,
    remains: "footing",
  },
  cactus1: {
    faction: "unit",
    scratch: colors.green,
    stats: {
      hp: 10,
      armor: 1,
      spike: 2,
    },
    equipments: [],
    harvestable: "cactus",
    drops: [{ chance: 100, items: [{ stackable: "thorn", amount: 3 }] }],
    patternNames: [],
    sprite: unitArtwork("unit_cactus1", cactus1),
    shadow: groundShadow,
  },
  cactus2: {
    faction: "unit",
    scratch: colors.green,
    stats: {
      hp: 10,
      spike: 3,
    },
    equipments: [],
    harvestable: "cactus",
    drops: [{ chance: 100, items: [{ stackable: "thorn", amount: 3 }] }],
    patternNames: [],
    sprite: unitArtwork("unit_cactus2", cactus2),
    shadow: groundShadow,
  },
  rock1: {
    faction: "unit",
    scratch: colors.grey,
    stats: {
      hp: 3,
      armor: 3,
    },
    equipments: [],
    harvestable: "rock",
    drops: [
      { chance: 70, items: [{ stackable: "ore", amount: 1 }] },
      { chance: 20, items: [{ stackable: "worm", amount: 1 }] },
      { chance: 10, items: [{ stackable: "mineral", amount: 1 }] },
    ],
    patternNames: [],
    sprite: unitArtwork("unit_rock1", rock1),
    shadow: groundShadow,
  },
  rock2: {
    faction: "unit",
    scratch: colors.grey,
    stats: {
      hp: 5,
      armor: 2,
    },
    equipments: [],
    harvestable: "rock",
    drops: [
      { chance: 70, items: [{ stackable: "ore", amount: 1 }] },
      { chance: 20, items: [{ stackable: "worm", amount: 1 }] },
      { chance: 10, items: [{ stackable: "crystal", amount: 1 }] },
    ],
    patternNames: [],
    sprite: unitArtwork("unit_rock2", rock2),
    shadow: groundShadow,
  },
  tumbleweed: {
    faction: "unit",
    scratch: colors.maroon,
    stats: {
      hp: 5,
    },
    equipments: [],
    drops: [{ chance: 100, items: [{ stackable: "stick", amount: 3 }] }],
    patternNames: ["tumbleweed"],
    sprite: tumbleweed,
    shadow: groundShadow,
  },
  hedge1: {
    faction: "unit",
    scratch: colors.green,
    stats: {
      hp: 10,
    },
    equipments: [],
    harvestable: "hedge",
    drops: [
      { chance: 90, items: [{ stackable: "leaf", amount: 1 }] },
      { chance: 10, items: [{ stackable: "coin", amount: 1 }] },
    ],
    patternNames: [],
    sprite: unitArtwork("unit_hedge1", hedge1),
    shadow: objectShadow,
  },
  hedge2: {
    faction: "unit",
    scratch: colors.green,
    stats: {
      hp: 7,
      armor: 1,
    },
    equipments: [],
    harvestable: "hedge",
    drops: [
      { chance: 90, items: [{ stackable: "leaf", amount: 1 }] },
      { chance: 10, items: [{ stackable: "coin", amount: 1 }] },
    ],
    patternNames: [],
    sprite: unitArtwork("unit_hedge2", hedge2),
    shadow: objectShadow,
  },
  rotten: {
    faction: "unit",
    scratch: colors.maroon,
    stats: {
      hp: 1,
    },
    equipments: [],
    harvestable: "rotten",
    drops: [
      { chance: 70, items: [{ stackable: "worm", amount: 1 }] },
      { chance: 30, items: [] },
    ],
    patternNames: [],
    sprite: none,
  },
  prism: {
    faction: "wild",
    scratch: colors.grey,
    stats: {
      hp: 8,
    },
    equipments: [
      {
        weapon: "sword",
        material: "iron",
        bound: true,
        amount: 0,
      },
    ],
    drops: [
      {
        chance: 50,
        items: [
          { stackable: "coin", amount: 1 },
          { stat: "xp", amount: 1 },
        ],
      },
      {
        chance: 50,
        items: [
          { stackable: "coin", amount: 1 },
          { stat: "mp", amount: 1 },
          { stat: "xp", amount: 1 },
        ],
      },
    ],
    patternNames: ["prism"],
    sprite: prism.iron.default,
    evaporate: { sprite: evaporate.iron.default, fast: true },
  },
  goldPrism: {
    faction: "wild",
    scratch: colors.yellow,
    stats: {
      hp: 16,
      armor: 1,
    },
    equipments: [
      {
        weapon: "sword",
        material: "gold",
        bound: true,
        amount: 0,
      },
    ],
    drops: [
      {
        chance: 100,
        items: [
          { stackable: "coin", amount: 3 },
          { stat: "xp", amount: 2 },
          { stat: "mp", amount: 1 },
        ],
      },
    ],
    patternNames: ["prism"],
    sprite: prism.gold.default,
    evaporate: { sprite: evaporate.gold.default, fast: true },
  },
  diamondPrism: {
    faction: "wild",
    scratch: colors.aqua,
    stats: { hp: 24, armor: 2 },
    equipments: [
      { weapon: "sword", material: "diamond", amount: 0, bound: true },
    ],
    drops: [
      {
        chance: 100,
        items: [
          { stackable: "nugget", amount: 1 },
          { stat: "xp", amount: 3 },
          { stat: "mp", amount: 1 },
        ],
      },
    ],
    patternNames: ["prism"],
    sprite: prism.diamond.default,
    evaporate: { sprite: evaporate.diamond.default, fast: true },
  },
  eye: {
    faction: "wild",
    scratch: colors.grey,
    stats: {
      hp: 1,
    },
    equipments: [
      {
        weapon: "sword",
        material: "iron",
        bound: true,
        amount: 0,
      },
    ],
    drops: [
      {
        chance: 50,
        items: [
          { stackable: "coin", amount: 1 },
          { stat: "xp", amount: 1 },
        ],
      },
      {
        chance: 50,
        items: [
          { stackable: "coin", amount: 1 },
          { stat: "hp", amount: 1 },
          { stat: "xp", amount: 1 },
        ],
      },
    ],
    patternNames: ["eye", "chase"],
    sprite: eye.iron.default,
    evaporate: { sprite: evaporate.iron.default, fast: true },
  },
  goldEye: {
    faction: "wild",
    scratch: colors.yellow,
    stats: {
      hp: 2,
      armor: 1,
    },
    equipments: [
      {
        weapon: "sword",
        material: "gold",
        bound: true,
        amount: 0,
      },
    ],
    drops: [
      {
        chance: 100,
        items: [
          { stackable: "coin", amount: 3 },
          { stat: "xp", amount: 2 },
          { stat: "hp", amount: 1 },
        ],
      },
    ],
    patternNames: ["eye", "chase"],
    sprite: eye.gold.default,
    evaporate: { sprite: evaporate.gold.default, fast: true },
  },
  diamondEye: {
    faction: "wild",
    scratch: colors.aqua,
    stats: { hp: 3, armor: 2 },
    equipments: [
      { weapon: "sword", material: "diamond", amount: 0, bound: true },
    ],
    drops: [
      {
        chance: 100,
        items: [
          { stackable: "nugget", amount: 1 },
          { stat: "xp", amount: 3 },
          { stat: "hp", amount: 1 },
        ],
      },
    ],
    patternNames: ["eye", "chase"],
    sprite: eye.diamond.default,
    evaporate: { sprite: evaporate.diamond.default, fast: true },
  },
  orb: {
    faction: "wild",
    scratch: colors.grey,
    stats: {
      hp: 5,
      mp: 1,
    },
    equipments: [
      {
        spell: "beam",
        material: "iron",
        bound: true,
        amount: 1,
      },
    ],
    drops: [
      {
        chance: 50,
        items: [
          { stackable: "coin", amount: 1 },
          { stat: "xp", amount: 1 },
        ],
      },
      {
        chance: 25,
        items: [
          { stackable: "coin", amount: 1 },
          { stat: "hp", amount: 1 },
          { stat: "xp", amount: 1 },
        ],
      },
      {
        chance: 25,
        items: [
          { stackable: "coin", amount: 1 },
          { stat: "mp", amount: 1 },
          { stat: "xp", amount: 1 },
        ],
      },
    ],
    patternNames: ["orb"],
    sprite: orb.iron.default,
    spring: { duration: 300 },
    evaporate: { sprite: evaporate.iron.default, fast: true },
  },
  goldOrb: {
    faction: "wild",
    scratch: colors.yellow,
    stats: {
      hp: 10,
      mp: 1,
      armor: 1,
    },
    equipments: [
      {
        spell: "beam",
        material: "gold",
        bound: true,
        amount: 1,
      },
    ],
    drops: [
      {
        chance: 50,
        items: [
          { stackable: "coin", amount: 3 },
          { stat: "hp", amount: 1 },
          { stat: "xp", amount: 2 },
        ],
      },
      {
        chance: 50,
        items: [
          { stackable: "coin", amount: 3 },
          { stat: "mp", amount: 1 },
          { stat: "xp", amount: 2 },
        ],
      },
    ],
    patternNames: ["orb"],
    sprite: orb.gold.default,
    spring: { duration: 300 },
    evaporate: { sprite: evaporate.gold.default, fast: true },
  },
  diamondOrb: {
    faction: "wild",
    scratch: colors.aqua,
    stats: {
      hp: 15,
      mp: 1,
      armor: 2,
    },
    equipments: [
      {
        spell: "beam",
        material: "diamond",
        bound: true,
        amount: 1,
      },
    ],
    drops: [
      {
        chance: 50,
        items: [
          { stackable: "nugget", amount: 1 },
          { stat: "hp", amount: 1 },
          { stat: "xp", amount: 3 },
        ],
      },
      {
        chance: 50,
        items: [
          { stackable: "nugget", amount: 1 },
          { stat: "mp", amount: 1 },
          { stat: "xp", amount: 3 },
        ],
      },
    ],
    patternNames: ["orb"],
    sprite: orb.diamond.default,
    spring: { duration: 300 },
    evaporate: { sprite: evaporate.diamond.default, fast: true },
  },
  chick: chicken(chick, colors.yellow, 1),
  hen: chicken(hen, colors.grey, 6),
  rooster: chicken(rooster, colors.white, 10),
  evilRooster: {
    faction: "hostile", scratch: colors.white,
    stats: { hp: 15, armor: 2, resist: 2 },
    equipments: [{ weapon: "sword", material: "wood", bound: true, amount: 0 }],
    drops: [{
      chance: 100,
      items: [
        { consume: "potion", material: "iron", stat: "hp", amount: 1 },
        { stat: "xp", amount: 1 },
      ],
    }],
    patternNames: ["enrage", "chase"],
    sprite: rooster,
  },
  evilPet: {
    faction: "animal",
    scratch: colors.grey,
    stats: { hp: 250, mp: 1, armor: 3, resist: -1 },
    equipments: [{ weapon: "sword", material: "iron", amount: 0, bound: true }],
    drops: [{
      chance: 100,
      items: [
        { consume: "key", material: "iron", amount: 1 },
        { consume: "key", element: "water", amount: 1 },
        { stackable: "salmon", amount: 5 },
        { stackable: "pike", amount: 5 },
        { consume: "potion", stat: "hp", material: "iron", amount: 5 },
      ],
    }],
    patternNames: ["evil_pet"],
    sprite: pet,
    remains: "tombstone2",
    evaporate: { sprite: mergeSprites(recolorSprite(pet, colors.grey), halo), fast: false },
  },
  pet: {
    faction: "animal",
    scratch: colors.grey,
    stats: { ...petLevels[0], mp: 5 },
    equipments: [],
    drops: [],
    patternNames: ["pet"],
    sprite: pet,
  },
  fairy: {
    faction: "wild",
    scratch: colors.grey,
    stats: {
      hp: 10,
      armor: 2,
    },
    equipments: [],
    drops: [
      {
        chance: 100,
        items: [
          {
            stackable: "resource",
            amount: 1,
            material: "wood",
            element: "air",
          },
          { stat: "xp", amount: 3 },
        ],
      },
    ],
    patternNames: ["fairy"],
    sprite: fairy,
    evaporate: { sprite: evaporate.iron.default, fast: true },
  },
  rose: {
    faction: "unit",
    scratch: colors.green,
    dormant: true,
    harvestable: "plant",
    stats: {
      hp: 30,
      spike: 1,
      armor: -1,
    },
    equipments: [],
    drops: [
      {
        chance: 100,
        items: [
          {
            stackable: "sapling",
            amount: 1,
          },
          {
            stackable: "coin",
            amount: 2,
          },
          { stat: "xp", amount: 2 },
          {
            amount: 1,
            consume: "potion",
            material: "wood",
            stat: "hp",
          },
        ],
      },
    ],
    patternNames: ["rose"],
    sprite: rose,
    evaporate: { sprite: plantEvaporate, fast: true },
  },
  violet: {
    faction: "unit",
    scratch: colors.green,
    dormant: true,
    harvestable: "plant",
    stats: {
      hp: 30,
      mp: 1,
      armor: 0,
    },
    equipments: [
      {
        spell: "bolt",
        material: "wood",
        bound: true,
        amount: 1,
      },
    ],
    drops: [
      {
        chance: 100,
        items: [
          {
            stackable: "sapling",
            amount: 1,
          },
          {
            stackable: "coin",
            amount: 2,
          },
          { stat: "xp", amount: 2 },
          {
            amount: 1,
            consume: "potion",
            material: "wood",
            stat: "mp",
          },
        ],
      },
    ],
    patternNames: ["violet"],
    sprite: violet,
    evaporate: { sprite: plantEvaporate, fast: true },
  },
  clover: {
    faction: "unit",
    scratch: colors.green,
    dormant: true,
    harvestable: "plant",
    stats: {
      hp: 30,
      armor: 0,
    },
    equipments: [
      {
        weapon: "sword",
        material: "wood",
        bound: true,
        amount: 0,
      },
    ],
    drops: [
      {
        chance: 50,
        items: [
          {
            stackable: "sapling",
            amount: 1,
          },
          {
            stackable: "coin",
            amount: 2,
          },
          { stat: "xp", amount: 2 },
          {
            amount: 1,
            consume: "potion",
            material: "wood",
            stat: "hp",
          },
        ],
      },
      {
        chance: 50,
        items: [
          {
            stackable: "sapling",
            amount: 1,
          },
          {
            stackable: "coin",
            amount: 2,
          },
          { stat: "xp", amount: 2 },
          {
            amount: 1,
            consume: "potion",
            material: "wood",
            stat: "mp",
          },
        ],
      },
    ],
    patternNames: ["clover", "chase_slow"],
    sprite: clover,
    evaporate: { sprite: plantEvaporate, fast: true },
  },
  waveTower: {
    faction: "wild",
    scratch: colors.silver,
    stats: {
      hp: 20,
      mp: 1,
      armor: 3,
    },
    equipments: [
      {
        spell: "wave",
        material: "wood",
        bound: true,
        amount: 1,
      },
    ],
    drops: [
      {
        chance: 100,
        items: [{ stackable: "resource", amount: 1, material: "iron" }],
      },
    ],
    patternNames: [],
    sprite: waveTower.iron.default,
    evaporate: { sprite: evaporate.iron.default, fast: true },
  },
  ilexElite: {
    faction: "unit",
    scratch: colors.green,
    dormant: true,
    stats: {
      hp: 400,
      mp: 1,
      scale: 3,
      offsetY: 2,
    },
    equipments: [],
    drops: [
      {
        chance: 100,
        items: [{ stat: "xp", amount: 5 }],
      },
    ],
    patternNames: ["ilex"],
    sprite: ilex,
    vanish: {
      cells: [],
      type: "evaporate",
      evaporate: { sprite: plantEvaporate, fast: true },
    },
    remains: "bush",
  },
  ilexTulip: {
    faction: "wild",
    scratch: colors.green,
    stats: {
      hp: 10,
      mp: 1,
    },
    equipments: [
      {
        spell: "bolt",
        material: "iron",
        bound: true,
        amount: 1,
      },
    ],
    drops: [
      {
        chance: 100,
        items: [{ stat: "hp", amount: 1 }],
      },
    ],
    patternNames: ["tulip"],
    sprite: namedSprite("unit_ilex_tulip", { ...tulip, name: "" }),
  },
  ilexChest: {
    faction: "unit",
    scratch: colors.grey,
    stats: {
      hp: 20,
      armor: 2,
    },
    equipments: [],
    drops: [
      {
        chance: 100,
        items: [
          {
            consume: "potion",
            material: "wood",
            stat: "hp",
            amount: 5,
          },
          {
            stackable: "nugget",
            amount: 2,
          },
          {
            stackable: "sapling",
            amount: 1,
          },
        ],
      },
    ],
    patternNames: [],
    sprite: unitArtwork("unit_ilex_chest", ironChest),
    shadow: objectShadow,
  },
  giantBoss: {
    faction: "wild",
    scratch: colors.aqua,
    stats: { ...towerStats, hp: 200, resist: -2 },
    equipments: [{ weapon: "sword", material: "iron", amount: 0, bound: true }],
    drops: [{ chance: 100, items: [{ consume: "key", element: "air", amount: 1 }] }],
    remains: "tombstone2",
    patternNames: ["invincible", "giant_boss"],
    sprite: namedSprite("unit_giant", {
      ...recolorSprite(bandit, { [colors.white]: colors.aqua }),
      name: "Giant",
    }),
  },
  oakBoss: {
    faction: "unit",
    scratch: colors.maroon,
    dormant: true,
    stats: {
      hp: 500,
      mp: 1,
      armor: 1,
      resist: -1,
      scale: 3,
      offsetY: 3,
    },
    equipments: [],
    drops: [
      {
        chance: 100,
        items: [{ stat: "xp", amount: 5 }],
      },
    ],
    patternNames: ["oak_boss"],
    sprite: oakBossUnit,
    vanish: {
      cells: [{ cell: "oakChest", delta: { x: 0, y: 1 } }],
      type: "plant",
      evaporate: { sprite: plantEvaporate, fast: true },
    },
  },
  oakTower: {
    faction: "wild",
    scratch: colors.silver,
    stats: towerStats,
    equipments: [
      {
        spell: "wave",
        material: "iron",
        bound: true,
        amount: 1,
      },
    ],
    drops: [],
    patternNames: [],
    sprite: namedSprite("unit_oak_tower", {
      ...waveTower.iron.default,
      name: "",
    }),
    evaporate: { sprite: evaporate.iron.default, fast: true },
  },
  glacierTulip: glacierFlower(tulip, "hp"),
  glacierViolet: glacierFlower(violet, "mp", ["violet"], [
    { spell: "bolt", material: "iron", amount: 1, bound: true },
  ]),
  glacierClover: glacierFlower(clover, "hp", ["clover", "chase_slow"], [
    { weapon: "sword", material: "wood", amount: 0, bound: true },
  ]),
  glacierLily: glacierFlower(lily, "mp", ["rose"], [
    { weapon: "sword", element: "earth", amount: 0, bound: true },
  ]),
  glacierTower: {
    faction: "wild",
    scratch: colors.aqua,
    stats: { ...towerStats, resist: -2 },
    equipments: [],
    drops: [],
    patternNames: [],
    sprite: namedSprite("unit_glacier_tower", { ...waveTower.diamond.default, name: "" }),
    evaporate: { sprite: evaporate.diamond.default, fast: true },
  },
  discTower: {
    faction: "hostile",
    scratch: colors.yellow,
    stats: { ...towerStats, hp: 150, resist: -2 },
    equipments: [],
    drops: [],
    patternNames: [],
    sprite: namedSprite("unit_disc_tower", {
      ...beamTower.iron.fire,
      name: "",
    }),
    evaporate: { sprite: evaporate.gold.default, fast: true },
  },
  giantTower: {
    faction: "wild",
    scratch: colors.silver,
    stats: towerStats,
    equipments: [],
    drops: [],
    patternNames: ["giant_tower"],
    sprite: namedSprite("unit_giant_tower", { ...waveTower.iron.default, name: "" }),
    evaporate: { sprite: evaporate.iron.water, fast: true },
  },
  oakLily: {
    faction: "wild",
    scratch: colors.green,
    stats: {
      hp: 15,
    },
    equipments: [
      {
        weapon: "sword",
        element: "earth",
        bound: true,
        amount: 0,
      },
    ],
    drops: [
      {
        chance: 100,
        items: [{ stat: "hp", amount: 1 }],
      },
    ],
    patternNames: ["oak_lily"],
    sprite: namedSprite("unit_oak_lily", { ...lily, name: "" }),
  },
  oakHedge1: {
    faction: "unit",
    scratch: colors.green,
    stats: {
      hp: 25,
    },
    equipments: [],
    harvestable: "hedge",
    drops: [],
    patternNames: [],
    sprite: hedgeDry1,
    shadow: groundShadow,
  },
  oakHedge2: {
    faction: "unit",
    scratch: colors.green,
    stats: {
      hp: 25,
    },
    equipments: [],
    harvestable: "hedge",
    drops: [],
    patternNames: [],
    sprite: hedgeDry2,
    shadow: groundShadow,
  },
  oakChest: {
    faction: "unit",
    scratch: colors.grey,
    stats: {
      hp: 25,
      armor: 3,
    },
    equipments: [],
    drops: [
      {
        chance: 100,
        items: [
          {
            stackable: "resource",
            material: "wood",
            element: "earth",
            amount: 1,
          },
          {
            stackable: "resource",
            material: "wood",
            amount: 5,
          },
          {
            stackable: "resource",
            material: "iron",
            amount: 5,
          },
          {
            stackable: "nugget",
            amount: 1,
          },
        ],
      },
    ],
    patternNames: [],
    sprite: unitArtwork("unit_oak_chest", goldChest),
    shadow: objectShadow,
  },
  nomadChest: {
    faction: "unit",
    scratch: colors.grey,
    stats: {
      hp: 25,
      armor: 3,
    },
    equipments: [],
    drops: [
      {
        chance: 100,
        items: [
          {
            stackable: "schema",
            amount: 1,
          },
          {
            stackable: "apple",
            amount: 5,
          },
          {
            stackable: "shroom",
            amount: 5,
          },
        ],
      },
    ],
    patternNames: [],
    sprite: unitArtwork("unit_nomad_chest", goldChest),
    shadow: objectShadow,
  },
  golem: ironGolem,
  goldGolem: {
    ...ironGolem, sprite: recolorSprite(golemUnit, goldGolemColors, "unit_gold_golem"),
    stats: { ...ironGolem.stats, hp: 300, armor: 4 },
    drops: [{
      chance: 100,
      items: [
        { consume: "key", material: "gold", amount: 1 },
        { stackable: "resource", material: "gold", amount: 2 },
        { stat: "xp", amount: 3 },
        { consume: "potion", material: "gold", stat: "hp", amount: 3 },
      ],
    }],
  },
  golemLimb: {
    faction: "wild",
    scratch: colors.grey,
    spring: {
      mass: 0.2,
      friction: 50,
      tension: 500,
    },
    stats: {
      hp: 20,
      mp: 1,
      armor: 2,
      scale: 0,
    },
    equipments: [],
    drops: [],
    patternNames: [],
    sprite: golemUnit,
    evaporate: { sprite: stoneEvaporate, fast: true },
  },
  wormTower: {
    faction: "wild",
    scratch: colors.red,
    stats: { hp: 40, mp: 1, armor: 2, damp: 99 },
    equipments: [],
    drops: [
      {
        chance: 100,
        items: [{ stat: "hp", amount: 1 }],
      },
    ],
    patternNames: ["worm_tower"],
    sprite: namedSprite("unit_worm_tower", {
      ...beamTower.iron.fire,
      name: "",
    }),
    evaporate: { sprite: evaporate.iron.fire, fast: true },
  },
  wormBoss: {
    faction: "unit",
    flying: true,
    scratch: colors.silver,
    spring: { duration: 350 },
    stats: {
      hp: 750,
      mp: 1,
      armor: 3,
      resist: -2,
      damp: 99,
    },
    equipments: [],
    drops: [{ chance: 100, items: [{ stat: "xp", amount: 10 }] }],
    vanish: {
      cells: [],
      type: "plant",
      color: colors.red,
      evaporate: { sprite: evaporate.default.fire, fast: true },
    },
    patternNames: ["worm_boss"],
    sprite: wormBoss,
  },
  wormChest: {
    faction: "unit",
    scratch: colors.grey,
    stats: { hp: 25, armor: 3 },
    equipments: [],
    drops: [
      {
        chance: 100,
        items: [
          {
            stackable: "resource",
            material: "wood",
            element: "fire",
            amount: 1,
          },
          { stackable: "resource", material: "gold", amount: 5 },
          { consume: "potion", material: "iron", stat: "hp", amount: 10 },
        ],
      },
    ],
    patternNames: [],
    sprite: unitArtwork("unit_worm_chest", goldChest),
    shadow: objectShadow,
  },
  chestBoss: {
    faction: "unit",
    scratch: colors.grey,
    dormant: true,
    stats: {
      hp: 200,
      mp: 1,
      armor: 1,
    },
    equipments: [
      {
        weapon: "sword",
        material: "ruby",
        bound: true,
        amount: 0,
      },
      {
        spell: "wave",
        material: "wood",
        bound: true,
        amount: 1,
      },
      {
        skill: "slash",
        bound: true,
        amount: 1,
      },
      {
        stackable: "charge",
        bound: true,
        amount: 1,
      },
    ],
    drops: [
      {
        chance: 100,
        items: [
          { consume: "key", amount: 1, material: "iron" },
          { stackable: "resource", amount: 3, material: "gold" },
          {
            weapon: "sword",
            amount: 1,
            material: "gold",
          },
          {
            offhand: "shield",
            amount: 1,
            material: "gold",
          },
        ],
      },
    ],
    patternNames: [],
    sprite: woodChest,
  },
};

export const generateNpcKey = (npcDistribution: NpcDistribution) => {
  const unitKeys = Object.keys(npcDistribution) as NpcType[];
  return unitKeys[distribution(...Object.values(npcDistribution))];
};

export const generateUnitData = (unitKey: UnitKey): UnitData => {
  const { drops, stats, patternNames, harvestable, ...unitDefinition } =
    unitDefinitions[unitKey];
  const items =
    drops.length > 0
      ? drops
          .map((drop) => drop.items)
          [distribution(...drops.map((drop) => drop.chance))].map((item) => ({
            ...item,
            bound: false,
          }))
      : [];

  return {
    items,
    stats: {
      ...emptyUnitStats,
      maxHp: stats.hp || emptyUnitStats.hp,
      maxMp: stats.mp || emptyUnitStats.mp,
      ...stats,
    },
    patterns: patternNames.map((name) => ({ name, memory: {} })),
    harvestable: getHarvestConfig(harvestable).harvestable,
    flying: false,
    ...unitDefinition,
    sprite: unitKey === "pet" ? createPetSprite() : unitDefinition.sprite,
  };
};

export const getChickSprite = () => Math.random() < 0.5 ? chickFemale : unitDefinitions.chick.sprite;

const nativeGlacierDrops = new Set<NpcType>([
  "diamondEye", "diamondOrb", "diamondPrism",
  "banditKnight", "banditRogue", "banditPriest", "banditMage",
  "golem", "goldGolem", "evilRooster",
  "glacierViolet", "glacierLily", "glacierClover", "glacierTulip",
]);

export const generateNpcData = (npcKey: NpcType, level?: LevelName): NpcData => {
  const unit = generateUnitData(npcKey);
  if (
    level === "LEVEL_GLACIER" && !nativeGlacierDrops.has(npcKey) &&
    (unit.dormant || unit.faction === "wild" || unit.faction === "hostile")
  ) {
    unit.items = unit.items.filter(item => item.consume === "key");
    unit.items.push({ consume: "potion", stat: "hp", material: "wood", amount: 1, bound: false });
  }
  return {
    type: npcKey,
    ...unit,
    ...(npcKey === "chick" ? { sprite: getChickSprite() } : {}),
  };
};

export const unitBackdrops: Partial<
  Record<UnitKey | ClassKey, Record<string, Sprite>>
> = {};
export const unitSwimmingBackdrops: Partial<
  Record<UnitKey | ClassKey, Record<string, Sprite>>
> = {};

[
  ...Object.entries(unitDefinitions),
  ...Object.entries(classDefinitions),
].forEach(([key, definition]) => {
  const unitKey = key as UnitKey | ClassKey;
  const unitBackdrop = unitBackdrops[unitKey] || {};
  const swimmingBackdrop = unitSwimmingBackdrops[unitKey] || {};

  hairColors.forEach(({ color }) => {
    if (definition.backdrop) {
      unitBackdrop[color] = recolorSprite(definition.backdrop, {
        [colors.white]: color,
      });
    }
    if (definition.swimmingBackdrop) {
      swimmingBackdrop[color] = recolorSprite(definition.swimmingBackdrop, {
        [colors.white]: color,
      });
    }

    unitBackdrops[unitKey] = unitBackdrop;
    unitSwimmingBackdrops[unitKey] = swimmingBackdrop;
  });
});
