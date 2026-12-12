import { World } from "../../engine";
import { Accessory } from "../../engine/components/equippable";
import {
  Element,
  materials,
  emptyItemStats,
  Item,
  ItemStats,
  Material,
  Offhand,
  Tool,
  Weapon,
} from "../../engine/components/item";
import { NpcType } from "../../engine/components/npc";
import { Attributes } from "../../engine/components/stats";
import { addItemStats, elementalWeaponStats, keepsWeaponEnchantment } from "./itemStats";
import { getAbilityStats } from "./abilities";

export const spearRange = 3;

type EquipmentKey = Accessory | Weapon | Offhand | Tool;

const materialEquipmentStats: Partial<Record<EquipmentKey, (rank: number) => Partial<ItemStats>>> = {
  sword: rank => ({ melee: 2 * rank }),
  spear: rank => ({ melee: rank }),
  shield: rank => ({ armor: rank }),
  torch: rank => ({ vision: 1 + rank }),
  boots: rank => ({ haste: rank }),
  ring: rank => ({ maxMp: rank }),
  amulet: rank => ({ maxHp: 2 * rank }),
  axe: rank => ({ logging: Math.min(rank, 2), range: rank < 3 ? 1 : 2 }),
  pickaxe: rank => ({ mining: Math.min(rank, 2), range: rank < 3 ? 1 : 2 }),
  shovel: rank => ({ farming: rank }),
  hook: rank => ({ fishing: rank, range: 5 }),
  hammer: rank => ({ build: rank }),
};
const tierThreeEquipment = new Set<EquipmentKey>(["torch", "boots", "axe", "pickaxe", "shovel", "hook", "hammer"]);
const bladeElements = {
  air: { power: 1 },
  fire: { burn: 3 },
  water: { freeze: 2 },
  earth: { drain: 2 },
};

export const equipmentElements: Partial<Record<EquipmentKey, Record<Element, Partial<ItemStats>>>> = {
  sword: bladeElements,
  spear: bladeElements,
  shield: { air: { resist: 1 }, fire: { damp: 2 }, water: { thaw: 3 }, earth: { spike: 1 } },
  ring: { air: { haste: 1 }, fire: { power: 1 }, water: { wisdom: 1 }, earth: { vision: 1 } },
  amulet: { air: { maxHp: 2 }, fire: { armor: 1 }, water: { resist: 1 }, earth: { bless: 1 } },
};

export const gearStats: Partial<
  Record<
    NpcType | "default",
    Partial<
      Record<
        Accessory | Weapon | Offhand | Tool,
        Partial<
          Record<
            Material | "default",
            Partial<Record<Element | "default", Partial<ItemStats>>>
          >
        >
      >
    >
  >
> = {
  giantBoss: { sword: {
    iron: { default: { melee: 0, true: 1 } },
    diamond: { default: { melee: 4, knock: 2, reproc: 1 } },
  } },
  pet: { sword: { iron: { default: { melee: 1, heal: 1 } } } },
  prism: {
    sword: {
      iron: { default: { melee: 1 } },
    },
  },
  goldPrism: {
    sword: {
      gold: { default: { melee: 2 } },
    },
  },
  diamondPrism: {
    sword: { diamond: { default: { melee: 3 } } },
  },
  eye: {
    sword: {
      iron: { default: { melee: 1 } },
    },
  },
  goldEye: {
    sword: {
      gold: { default: { melee: 4 } },
    },
  },
  diamondEye: {
    sword: { diamond: { default: { melee: 7 } } },
  },
  earthChief: { sword: { default: { earth: { melee: 4, heal: 2 } } } },
  fireChief: { sword: { default: { fire: { melee: 4 } } } },
  waterChief: { sword: { default: { water: { melee: 4 } } } },
  banditPriest: {
    sword: { default: { earth: { heal: 4 } } },
  },
  banditKnight: {
    sword: { wood: { default: { melee: 2 } } },
  },
  banditRogue: {
    sword: { iron: { water: { melee: 3, freeze: 2 } } },
  },
  glacierLily: { sword: { default: { earth: { heal: 4 } } } },
  glacierClover: { sword: { wood: { default: { melee: 4 } } } },
  goldGolem: { sword: { gold: { default: { melee: 8 } } } },
  clover: {
    sword: {
      wood: { default: { melee: 2 } },
    },
  },
  oakLily: {
    sword: {
      default: { earth: { heal: 1 } },
    },
  },
  rooster: { sword: { wood: { default: { melee: 1 } } } },
  evilRooster: { sword: { wood: { default: { melee: 1 } } } },
  golem: {
    sword: {
      gold: { default: { melee: 4 } },
    },
  },
};

export const getEquipmentStats = (
  item: Omit<Item, "carrier" | "bound" | "amount">,
  caster: NpcType | "default" = "default"
): ItemStats => {
  const { material, element, element2, element3 } = item;
  const kind = item.weapon || item.offhand || item.accessory || item.tool;
  if (!kind) return { ...emptyItemStats };

  const rank = material ? materials.indexOf(material) + 1 : 0;
  const stats: ItemStats = {
    ...emptyItemStats,
    ...(item.weapon === "wand" ? { true: 1 } : {}),
    ...(rank && (!tierThreeEquipment.has(kind) || rank <= 3)
      ? materialEquipmentStats[kind]?.(rank)
      : {}),
  };
  const override = gearStats[caster]?.[kind]?.[material || "default"]?.[element || "default"];
  if (override) return { ...stats, ...override };
  if (!rank) {
    if (kind === "sword" && element === "earth") stats.heal = 2;
    return stats;
  }

  const elemental = item.weapon ? element3 : undefined;
  for (const enchantment of [element, element2]) {
    if (keepsWeaponEnchantment(enchantment, elemental))
      addItemStats(stats, equipmentElements[kind]?.[enchantment]);
  }
  return elemental ? elementalWeaponStats(stats, elemental, rank) : stats;
};

export const getItemStats = (
  item: Omit<Item, "carrier" | "bound" | "amount">,
  caster: NpcType | "default" = "default"
): ItemStats => {
  if (item.spell || (item.skill && item.weapon !== "spear")) {
    const stats = getAbilityStats(item, caster);
    return item.weapon === "wand" && item.element3 === "fire" ? { ...stats, range: stats.range + 1 } : stats;
  }
  const stats = getEquipmentStats(item, caster);
  return item.weapon === "spear" && item.element3 === "fire"
    ? { ...stats, range: spearRange + stats.range }
    : stats;
};

export const getItemDiff = (
  world: World,
  baseItem: Omit<Item, "carrier" | "bound" | "amount">,
  resultItem: Omit<Item, "carrier" | "bound" | "amount">
): Omit<ItemStats, "medium"> => {
  const baseStats = getItemStats(baseItem);
  const resultStats = getItemStats(resultItem);

  Object.entries(baseStats).forEach(([key, value]) => {
    resultStats[key as keyof Attributes] -= value;
  });

  return resultStats;
};
