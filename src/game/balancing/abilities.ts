import {
  Element,
  emptyItemStats,
  Item,
  ItemStats,
  Material,
  materials,
  Spell,
  Skill,
} from "../../engine/components/item";
import { NpcType } from "../../engine/components/npc";

import { addItemStats, elementalWeaponStats, keepsWeaponEnchantment } from "./itemStats";
import { giantSize } from "../levels/glacier/rooms";

const bossDashDuration = 21;
export const beamSpeed = 100;
export const waveSpeed = 350;
export const blastSpeed = 700;
export const beamSpacing = 3;

// A wave moves one cell per ring along the two axes.
const giantWaveRange = (giantSize.x + giantSize.y) / 2;

export const abilityStats: Partial<
  Record<
    NpcType | "default",
    Partial<
      Record<
        Spell | Skill | "default",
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
  orb: {
    beam: {
      iron: { default: { magic: 1 } },
    },
  },

  goldOrb: {
    beam: {
      gold: { default: { magic: 3 } },
    },
  },

  diamondOrb: {
    beam: { diamond: { default: { magic: 5 } } },
  },

  banditPriest: {
    wave: { default: { earth: { heal: 3 } } },
  },
  banditMage: {
    wand: { iron: { default: { magic: 3 } } },
    trap: { iron: { water: { magic: 3, freeze: 3, delay: 10 } } },
  },
  banditRogue: {
    bow: { iron: { default: { melee: 3 } } },
  },

  violet: {
    bolt: {
      wood: { default: { magic: 3 } },
    },
  },

  evilPet: {
    wave: { iron: { default: { magic: 3, knock: 1, retrigger: 2 } } },
    dash: { iron: { default: { duration: bossDashDuration } } },
  },

  tutorialBoss: {
    dash: {
      wood: {
        default: {
          duration: bossDashDuration,
          magic: 1,
        },
      },
    },
    bow: {
      wood: {
        default: { melee: 1 },
      },
    },
  },

  ilexTulip: {
    bolt: {
      iron: { default: { magic: 1 } },
    },
  },

  giantBoss: {
    blast: { diamond: { default: { magic: 5, knock: 2, reproc: 1 } } },
    beam: { diamond: { default: { magic: 3, freeze: 3, retrigger: 1 } } },
    bolt: { diamond: { default: { magic: 4, knock: 2 } } },
    slash: { iron: { default: { melee: 3 } } },
    wave: {
      default: { water: { freeze: 30, retrigger: 1, range: giantWaveRange, duration: giantWaveRange + 2 } },
      iron: {
        default: { magic: 1, knock: 1, retrigger: 1, reproc: 1, range: 18, duration: 18 },
        water: { magic: 2, knock: 0, freeze: 5, range: 7, duration: 9 },
      },
    },
  },
  oakBoss: {
    wave: {
      gold: {
        default: {
          magic: 1,
          knock: 1,
          retrigger: 1,
          reproc: 1,
        },
      },
    },
    blast: {
      gold: {
        default: { magic: 5 },
      },
    },
  },

  giantTower: { beam: { diamond: { default: { magic: 2 } } } },
  glacierViolet: { bolt: { iron: { default: { magic: 4 } } } },
  glacierTower: { wave: { iron: { default: { magic: 2, knock: 1, retrigger: 2 } } } },
  goldGolem: {
    default: { default: { default: { melee: 4, knock: 1, retrigger: 1, reproc: 1 } } },
    wave: { diamond: { default: { magic: 4, range: 4, duration: 4, knock: 1, retrigger: 1, reproc: 1 } } },
    bolt: { diamond: { default: { magic: 8 } } },
  },
  oakTower: {
    wave: {
      iron: {
        default: { magic: 1 },
      },
    },
    bolt: {
      default: {
        earth: {
          heal: 1,
        },
      },
    },
  },

  golem: {
    // fist or standing in limb
    default: {
      default: {
        default: {
          melee: 2,
          knock: 1,
          retrigger: 1,
          reproc: 1,
        },
      },
    },
    wave: {
      gold: {
        default: {
          magic: 2,
          duration: 4,
          range: 4,
          knock: 1,
          retrigger: 1,
          reproc: 1,
        },
      },
    },
    bolt: {
      gold: { default: { magic: 4 } },
    },
  },

  wormTower: {
    slash: { iron: { default: { melee: 1, magic: 0, burn: 0, knock: 3 } } },
  },
  wormBoss: {
    slash: { gold: { fire: { magic: 2, melee: 0, burn: 3, knock: 12 } } },
    blast: {
      gold: { fire: { magic: 5, burn: 0, knock: 2, retrigger: 2, reproc: 1 } },
    },
    wave: {
      gold: {
        fire: { magic: 0, true: 0, burn: 5, range: 16, duration: 17, knock: 0 },
      },
      iron: {
        fire: { magic: 3, true: 0, burn: 2, range: 2, duration: 2, knock: 0 },
      },
    },
    // mouth or standing in limb
    default: {
      default: {
        default: {
          true: 3,
          retrigger: 1,
        },
      },
    },
  },

  chestBoss: {
    wave: {
      wood: {
        default: { magic: 10 },

        earth: { heal: 2 },
        water: {
          magic: 3,
          freeze: 9,
        },
      },
    },
  },

  waveTower: {
    wave: {
      wood: {
        default: { magic: 5 },

        fire: {
          magic: 3,
          burn: 6,
        },
        water: {
          magic: 3,
          freeze: 9,
        },
      },
    },
  },
};

type AbilityKey = Spell | Skill;

const baseAbilities: Partial<Record<AbilityKey, Partial<ItemStats>>> = {
  wave: { range: 7, duration: 7 },
  beam: { duration: 31, range: 12, retrigger: 2 },
  trap: { range: 1, delay: 5, duration: 100 },
  dash: { range: 6, duration: 10 },
  bolt: { range: 6, duration: 6 },
  wand: { range: 6, duration: 6 },
  blast: { range: 10, duration: 10, retrigger: 2 },
  totem: { range: 3, addPower: 1, addWisdom: 1, addArmor: 1, addResist: 1 },
  slash: { knock: 2 },
  zap: { magic: 3, duration: 50 },
  block: { duration: 10 },
};
const materialAbilities: Partial<Record<AbilityKey, (rank: number) => Partial<ItemStats>>> = {
  wave: rank => ({ magic: 3 * rank }),
  beam: rank => ({ magic: 2 * rank }),
  trap: rank => ({ magic: 4 * rank }),
  dash: rank => ({ magic: 3 * rank }),
  wand: rank => ({ magic: rank }),
  totem: rank => ({ duration: 5 * (rank + 1) }),
  bow: rank => ({ melee: 3 * rank }),
  slash: rank => ({ melee: rank }),
  zap: rank => ({ range: rank }),
  block: rank => ({ absorb: rank }),
};

const spellElements = (burn: number, freeze: number, earth: (rank: number) => Partial<ItemStats>) => ({
  air: () => ({ wisdom: 1 }),
  fire: () => ({ burn }),
  water: () => ({ freeze }),
  earth,
});

export const abilityElements: Partial<
  Record<AbilityKey, Record<Element, (rank: number) => Partial<ItemStats>>>
> = {
  wave: spellElements(2, 4, rank => ({ magic: -rank, drain: 1 })),
  beam: spellElements(2, 3, rank => ({ magic: -rank, heal: 1 })),
  trap: spellElements(2, 4, () => ({ magic: -1, heal: 3 })),
  dash: spellElements(2, 4, rank => ({ magic: -rank, drain: 2 })),
  wand: spellElements(3, 3, () => ({ drain: 2 })),
};

export const getAbilityStats = (
  item: Omit<Item, "carrier" | "bound" | "amount">,
  caster: NpcType | "default" = "default"
): ItemStats => {
  const { spell, skill, material, element, element2, element3 } = item;
  const kind = spell || skill;
  const rank = material ? materials.indexOf(material) + 1 : 0;
  const stats: ItemStats = {
    ...emptyItemStats,
    ...(kind && baseAbilities[kind]),
    ...(kind && rank && materialAbilities[kind]?.(rank)),
  };
  const override = abilityStats[caster]?.[kind || "default"]?.[material || "default"]?.[element || "default"];
  if (override) return { ...stats, ...override };
  if (!kind || !rank) return stats;
  const elemental = skill === "wand" ? element3 : undefined;
  for (const [index, enchantment] of [element, element2].entries()) {
    if (!keepsWeaponEnchantment(enchantment, elemental)) continue;
    const bonus = abilityElements[kind]?.[enchantment](rank);
    if (index && element === "earth" && enchantment === "earth" && bonus) delete bonus.magic;
    addItemStats(stats, bonus);
  }
  return elemental
    ? { ...elementalWeaponStats(stats, elemental, rank), range: stats.range }
    : stats;
};
