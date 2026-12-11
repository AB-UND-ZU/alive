import {
  Element,
  emptyItemStats,
  Item,
  ItemStats,
  Material,
  Spell,
  Skill,
} from "../../engine/components/item";
import { NpcType } from "../../engine/components/npc";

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
  default: {
    wave: {
      // set default spell attributes
      default: {
        default: {
          range: 7,
          duration: 7,
        },
      },

      wood: {
        default: { magic: 3 },
        air: { wisdom: 1 },
        fire: { burn: 2 },
        water: { freeze: 5 },
        earth: {
          magic: 2,
          drain: 1,
        },
      },
      iron: {
        default: { magic: 6 },
        air: { wisdom: 1 },
        fire: { burn: 2 },
        water: { freeze: 5 },
        earth: {
          magic: 4,
          drain: 1,
        },
      },
      gold: {
        default: { magic: 9 },
        air: { wisdom: 1 },
        fire: { burn: 2 },
        water: { freeze: 5 },
        earth: {
          magic: 6,
          drain: 1,
        },
      },
      diamond: {
        default: { magic: 12 },
        air: { wisdom: 1 },
        fire: { burn: 2 },
        water: { freeze: 5 },
        earth: {
          magic: 8,
          drain: 1,
        },
      },
      ruby: {
        default: { magic: 15 },
        air: { wisdom: 1 },
        fire: { burn: 2 },
        water: { freeze: 5 },
        earth: {
          magic: 10,
          drain: 1,
        },
      },
    },
    beam: {
      // set default spell attributes
      default: {
        default: {
          duration: 31,
          range: 12,
          retrigger: 2,
        },
      },

      wood: {
        default: { magic: 2 },
        air: { wisdom: 1 },
        fire: { burn: 2 },
        water: { freeze: 3 },
        earth: {
          magic: 1,
          heal: 1,
        },
      },
      iron: {
        default: { magic: 4 },
        air: { wisdom: 1 },
        fire: { burn: 2 },
        water: { freeze: 3 },
        earth: {
          magic: 2,
          heal: 1,
        },
      },
      gold: {
        default: { magic: 6 },
        air: { wisdom: 1 },
        fire: { burn: 2 },
        water: { freeze: 3 },
        earth: {
          magic: 3,
          heal: 1,
        },
      },
      diamond: {
        default: { magic: 8 },
        air: { wisdom: 1 },
        fire: { burn: 2 },
        water: { freeze: 3 },
        earth: {
          magic: 4,
          heal: 1,
        },
      },
      ruby: {
        default: { magic: 10 },
        air: { wisdom: 1 },
        fire: { burn: 2 },
        water: { freeze: 3 },
        earth: {
          magic: 5,
          heal: 1,
        },
      },
    },
    trap: {
      // set default spell attributes
      default: {
        default: {
          range: 1,
          delay: 5,
          duration: 100,
        },
      },

      wood: {
        default: { magic: 5 },
        air: { wisdom: 1 },
        fire: { burn: 2 },
        water: { freeze: 5 },
        earth: { magic: 4, heal: 3 },
      },
      iron: {
        default: { magic: 10 },
        air: { wisdom: 1 },
        fire: { burn: 2 },
        water: { freeze: 5 },
        earth: { magic: 8, heal: 3 },
      },
      gold: {
        default: { magic: 15 },
        air: { wisdom: 1 },
        fire: { burn: 2 },
        water: { freeze: 5 },
        earth: { magic: 12, heal: 3 },
      },
      diamond: {
        default: { magic: 20 },
        air: { wisdom: 1 },
        fire: { burn: 2 },
        water: { freeze: 5 },
        earth: { magic: 16, heal: 3 },
      },
      ruby: {
        default: { magic: 25 },
        air: { wisdom: 1 },
        fire: { burn: 2 },
        water: { freeze: 5 },
        earth: { magic: 20, heal: 3 },
      },
    },
    dash: {
      // set default spell attributes
      default: {
        default: {
          range: 6,
          duration: 10,
        },
      },

      wood: {
        default: { magic: 3 },
        air: { wisdom: 1 },
        fire: { burn: 2 },
        water: { freeze: 5 },
        earth: {
          magic: 3,
          drain: 2,
        },
      },
      iron: {
        default: { magic: 6 },
        air: { wisdom: 1 },
        fire: { burn: 2 },
        water: { freeze: 5 },
        earth: { magic: 6, drain: 2 },
      },
      gold: {
        default: { magic: 9 },
        air: { wisdom: 1 },
        fire: { burn: 2 },
        water: { freeze: 5 },
        earth: {
          magic: 9,
          drain: 2,
        },
      },
      diamond: {
        default: { magic: 12 },
        air: { wisdom: 1 },
        fire: { burn: 2 },
        water: { freeze: 5 },
        earth: {
          magic: 12,
          drain: 2,
        },
      },
      ruby: {
        default: { magic: 15 },
        air: { wisdom: 1 },
        fire: { burn: 2 },
        water: { freeze: 5 },
        earth: {
          magic: 15,
          drain: 2,
        },
      },
    },
    bolt: {
      // set default spell attributes
      default: {
        default: {
          duration: 6,
          range: 6,
        },
      },
    },
    wand: {
      // set default spell attributes
      default: {
        default: {
          duration: 6,
          range: 6,
        },
      },

      wood: {
        default: { magic: 1 },
        air: { wisdom: 1 },
        fire: { burn: 3 },
        water: { freeze: 3 },
        earth: { drain: 2 },
      },
      iron: {
        default: { magic: 2 },
        air: { wisdom: 1 },
        fire: { burn: 3 },
        water: { freeze: 3 },
        earth: { drain: 2 },
      },
      gold: {
        default: { magic: 3 },
        air: { wisdom: 1 },
        fire: { burn: 3 },
        water: { freeze: 3 },
        earth: { drain: 2 },
      },
      diamond: {
        default: { magic: 4 },
        air: { wisdom: 1 },
        fire: { burn: 3 },
        water: { freeze: 3 },
        earth: { drain: 2 },
      },
      ruby: {
        default: { magic: 5 },
        air: { wisdom: 1 },
        fire: { burn: 3 },
        water: { freeze: 3 },
        earth: { drain: 2 },
      },
    },
    blast: {
      // set default spell attributes
      default: {
        default: {
          duration: 10,
          range: 10,
          retrigger: 2,
        },
      },
    },
    totem: {
      // set default spell attributes
      default: {
        default: {
          range: 3,
          addPower: 1,
          addWisdom: 1,
          addArmor: 1,
          addResist: 1,
        },
      },

      wood: { default: { duration: 10 } },
      iron: { default: { duration: 15 } },
      gold: { default: { duration: 20 } },
      diamond: { default: { duration: 25 } },
      ruby: { default: { duration: 30 } },
    },
    bow: {
      wood: { default: { melee: 3 } },
      iron: { default: { melee: 6 } },
      gold: { default: { melee: 9 } },
      diamond: { default: { melee: 12 } },
      ruby: { default: { melee: 15 } },
    },
    slash: {
      default: { default: { knock: 2 } },
      wood: { default: { melee: 1 } },
      iron: { default: { melee: 2 } },
      gold: { default: { melee: 3 } },
      diamond: { default: { melee: 4 } },
      ruby: { default: { melee: 5 } },
    },
    zap: {
      default: { default: { magic: 3, duration: 50 } },
      wood: { default: { range: 1 } },
      iron: { default: { range: 2 } },
      gold: { default: { range: 3 } },
      diamond: { default: { range: 4 } },
      ruby: { default: { range: 5 } },
    },
    block: {
      default: { default: { duration: 10 } },
      wood: { default: { absorb: 1 } },
      iron: { default: { absorb: 2 } },
      gold: { default: { absorb: 3 } },
      diamond: { default: { absorb: 4 } },
      ruby: { default: { absorb: 5 } },
    },
  },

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
    beam: { diamond: { default: { magic: 3, retrigger: 1 } } },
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

export const lookupAbilityStats = (
  lookup: (
    casterStats: (typeof abilityStats)[NpcType]
  ) => Partial<ItemStats> | undefined,
  caster: NpcType | "default"
) => lookup(abilityStats[caster]) || lookup(abilityStats.default) || {};

const getDirectAbilityStats = (
  item: Omit<Item, "carrier" | "bound" | "amount">,
  caster: NpcType | "default" = "default"
): Partial<ItemStats> => {
  const { spell, skill, material, element } = item;
  const key = spell || skill;
  const itemStats = lookupAbilityStats(
    (stats) =>
      stats?.[key || "default"]?.[material || "default"]?.[
        element || "default"
      ],
    caster
  );

  return itemStats;
};

export const getAbilityStats = (
  item: Omit<Item, "carrier" | "bound" | "amount">,
  caster: NpcType | "default" = "default"
): ItemStats => {
  const defaultStats = getDirectAbilityStats(
    { ...item, material: undefined, element: undefined },
    "default"
  );
  const materialStats = getDirectAbilityStats(
    { ...item, element: undefined },
    "default"
  );
  const abilityStats = getDirectAbilityStats(item, caster);

  return {
    ...emptyItemStats,
    ...defaultStats,
    ...materialStats,
    ...abilityStats,
  };
};
