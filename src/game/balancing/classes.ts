import {
  rogue,
  knight,
  mage,
  swimmingRogue,
  alien,
  rogueBackdrop,
  swimmingRogueBackdrop,
  alienBackdrop,
  scout,
  swimmingAlienBackdrop,
} from "../assets/sprites";
import { Sprite } from "../../engine/components/sprite";
import { Stackable } from "../../engine/components/item";
import { Equipment } from "../../engine/components/equippable";
import { UnitStats } from "../../engine/components/stats";
import { getInitialXp } from "../../engine/systems/leveling";
import { colors } from "../assets/colors";
import { recolorSprite } from "../assets/ui";
import { hairColors } from "../assets/pixels";

export const classes = ["scout", "rogue", "knight", "mage", "???"] as const;

export type ClassKey = (typeof classes)[number];

export type ClassDefinition = {
  sprite: Sprite;
  backdrop?: Sprite;
  swimming?: Sprite;
  swimmingBackdrop?: Sprite;
  items: ({ slot: Equipment } | { stackable: Stackable })[];

  stats: Omit<UnitStats, "hp" | "mp" | "xp">;
};

export const classDefinitions: Record<ClassKey, ClassDefinition> = {
  scout: {
    sprite: scout,
    items: [],

    stats: {
      maxHp: 1,
      maxHpCap: 99,

      maxMp: 0,
      maxMpCap: 99,

      maxXp: getInitialXp("scout"),
      maxXpCap: 99,

      level: 1,

      power: 0,
      bless: 0,
      wisdom: 0,
      armor: 0,
      resist: 0,
      haste: 0,
      vision: 0,
      damp: 0,
      thaw: 0,
      spike: 0,
    },
  },
  rogue: {
    sprite: rogue,
    backdrop: rogueBackdrop,
    swimming: swimmingRogue,
    swimmingBackdrop: swimmingRogueBackdrop,
    items: [],

    stats: {
      maxHp: 25,
      maxHpCap: 50,

      maxMp: 10,
      maxMpCap: 25,

      maxXp: getInitialXp("rogue"),
      maxXpCap: 99,

      level: 1,

      power: 1,
      bless: 0,
      wisdom: 0,
      armor: 0,
      resist: 0,
      haste: 1,
      vision: 0,
      damp: 0,
      thaw: 0,
      spike: 0,
    },
  },
  knight: {
    sprite: knight,
    items: [],

    stats: {
      maxHp: 30,
      maxHpCap: 60,

      maxMp: 5,
      maxMpCap: 15,

      maxXp: getInitialXp("knight"),
      maxXpCap: 99,

      level: 1,

      power: 0,
      bless: 0,
      wisdom: 0,
      armor: 1,
      resist: 1,
      haste: 0,
      vision: 0,
      damp: 0,
      thaw: 0,
      spike: 0,
    },
  },
  mage: {
    sprite: mage,
    items: [],

    stats: {
      maxHp: 20,
      maxHpCap: 40,

      maxMp: 15,
      maxMpCap: 35,

      maxXp: getInitialXp("mage"),
      maxXpCap: 99,

      level: 1,

      power: 0,
      bless: 0,
      wisdom: 1,
      armor: 0,
      resist: 0,
      haste: 0,
      vision: 1,
      damp: 0,
      thaw: 0,
      spike: 0,
    },
  },
  "???": {
    sprite: alien,
    backdrop: alienBackdrop,
    swimmingBackdrop: swimmingAlienBackdrop,
    items: [],

    stats: {
      maxHp: 15,
      maxHpCap: 75,

      maxMp: 0,
      maxMpCap: 0,

      maxXp: getInitialXp("???"),
      maxXpCap: 99,

      level: 1,

      power: 0,
      bless: 0,
      wisdom: 0,
      armor: 0,
      resist: 0,
      haste: 0,
      vision: 0,
      damp: 2,
      thaw: 4,
      spike: 1,
    },
  },
};

const classArtwork = Object.fromEntries(classes.map(key => {
  const { sprite, swimming } = classDefinitions[key];
  return [key, Object.fromEntries(hairColors.map(({ name, color }) => {
    const variant = name.toLowerCase();
    const palette = { [colors.white]: color };
    return [color, {
      sprite: recolorSprite(sprite, palette, `${sprite.id}_hair_${variant}`),
      swimming: swimming && recolorSprite(swimming, palette, `${swimming.id}_hair_${variant}`),
    }];
  }))];
})) as Record<ClassKey, Record<string, { sprite: Sprite; swimming?: Sprite }>>;

export const getClassData = (
  classKey: ClassKey,
  hairColor: string = colors.white
) => {
  const { stats, sprite, swimming, ...definition } = classDefinitions[classKey];

  const classData = {
    ...definition,
    ...(classArtwork[classKey][hairColor] ?? {
      sprite: recolorSprite(sprite, { [colors.white]: hairColor }),
      swimming: swimming && recolorSprite(swimming, { [colors.white]: hairColor }),
    }),
    stats: { ...stats },
  };

  return classData;
};
