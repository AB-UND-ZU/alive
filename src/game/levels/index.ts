import type { Sprite } from "../../engine/components/sprite";
import type { TypedEntity } from "../../engine/entities";
import { World } from "../../engine";
import { LevelName } from "../../engine/components/level";
import { islandSize, generateIsland } from "./island";
import { generateGlacier } from "./glacier";
import { glacierSize } from "./glacier/rooms";
import { generateMenu, menuSize } from "./menu";
import { generateTutorial, tutorialSize } from "./tutorial";
import { getVerticalIndex } from "../../engine/systems/popup";

export const getSelectedLevel = (world: World, warpEntity: TypedEntity) => {
  const verticalIndex = getVerticalIndex(world, world.assertComponents(warpEntity, ["POPUP"]));

  for (const key in levelConfig) {
    const levelName = key as LevelName;
    if (verticalIndex <= levelConfig[levelName].mapOffsetY) {
      return levelName;
    }
  }
};

export const levelConfig: Record<
  LevelName,
  {
    name: string;
    warps: LevelName[];
    mapOffsetX: number;
    mapOffsetY: number;
    size: number;
    generator: (world: World) => Generator<Sprite[], void>;
    vision: number;
  }
> = {
  LEVEL_MENU: {
    name: "Menu",
    warps: ["LEVEL_TUTORIAL", "LEVEL_ISLAND", "LEVEL_GLACIER"],
    mapOffsetX: 0,
    mapOffsetY: 2,
    size: menuSize,
    generator: generateMenu,
    vision: 6,
  },
  LEVEL_TUTORIAL: {
    name: "Dungeon",
    warps: ["LEVEL_ISLAND"],
    mapOffsetX: -3,
    mapOffsetY: 8,
    size: tutorialSize,
    generator: generateTutorial,
    vision: 23,
  },
  LEVEL_ISLAND: {
    name: "Island",
    warps: ["LEVEL_GLACIER", "LEVEL_TUTORIAL"],
    mapOffsetX: 3,
    mapOffsetY: 14,
    size: islandSize,
    generator: generateIsland,
    vision: 0,
  },
  LEVEL_GLACIER: {
    name: "Glacier",
    warps: ["LEVEL_ISLAND", "LEVEL_TUTORIAL"],
    mapOffsetX: -2,
    mapOffsetY: 20,
    size: glacierSize,
    generator: generateGlacier,
    vision: 23,
  },
};
