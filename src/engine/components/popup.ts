import type { workstationSprites } from "../../game/balancing/building";
import type { TypedEntity } from "../entities";
import { World } from "../ecs";
import { Item } from "./item";
import { Sprite } from "./sprite";
import { UnitKey } from "../../game/balancing/units";
import { Position } from "./position";
import { Focusable } from "./focusable";

export type Deal = {
  item: Omit<Item, "carrier" | "bound">;
  stock: number;
  prices: Omit<Item, "carrier" | "bound">[];
  carrier?: number;
};

export type Ingredients = {
  item: Omit<Item, "carrier" | "bound">;
  parts: Omit<Item, "carrier" | "bound">[];
};

export type Recipe = {
  item: Omit<Item, "carrier" | "bound">;
  options: Omit<Item, "carrier" | "bound">[][];
  duration: number;
};

export type Target = {
  unit: UnitKey;
  identifier?: string;
  amount: number;
};

export type Focus = {
  identifier?: string;
  targetId?: number;
  position?: Position;
  highlight: NonNullable<Focusable["highlight"]>;
  quadrant?: Position;
};

export const shops = ["buy", "sell"] as const;

export type Dialog = {
  title: string;
  icon?: Sprite;
  description?: Sprite[];
  content: Sprite[][];
};

const popups = [
  ...shops,
  "craft",
  "brew",
  "forge",
  "quest",
  "info",
  "talk",
  "inspect",
  "stats",
  "gear",
  "equip",
  "use",
  "map",
  "class",
  "style",
  "warp",
  "chat",
  "server",
  "plant",
  "build",
  "credits",
  "dialog",
  "load",
  "pack",
  "sprite",
  "layer",
] as const;

export type QuestId =
  | "guideKey"
  | "compass" | "wood" | "plants" | "ilex" | "oak" | "haven"
  | "earthDruid" | "earthSmith" | "fireGateGuard"
  | "golem" | "nomad" | "worm" | "boat" | "fireSmith" | "fireDruid"
  | "farm" | "schema" | "welcome" | "books" | "walls" | "giant"
  | "waterTrader" | "waterSmith" | "waterDruid";

export type Popup = {
  questId?: QuestId;
  previousQuests?: (Pick<Popup,
    "lines" | "builds" | "deals" | "targets" | "focuses" | "choices" | "revision"
  > & { questId: QuestId })[];
  server?: { adding?: boolean; address?: string };
  source?: number;
  revision?: number;
  sourceRevision?: number;
  viewers?: Record<number, number>;
  owner?: number;
  active: boolean;
  verticalIndezes: number[];
  horizontalIndex: number;
  selections: number[][];
  chatSuggestion?: number;
  dialogs?: Dialog[];
  sprite?: {
    sprites: Sprite[];
    selected: number;
    color: number;
    colorMode: boolean;
    layer?: number;
    moving?: boolean;
  };
  deals: Deal[];
  ingredients: Ingredients[];
  recipes: Recipe[];
  lines: Sprite[][][];
  builds?: { component: keyof typeof workstationSprites; topLeft: Position; bottomRight: Position };
  targets: Target[];
  focuses: Focus[];
  choices: Omit<Item, "carrier" | "bound">[];
  viewpoint: number;
  tabs: (typeof popups)[number][];
};

export const POPUP = "POPUP";

// A shared source can have an active reader. Only its private view belongs
// to one player, along with their personal windows.
export const isPrivatePopup = (entity: TypedEntity) =>
  entity.POPUP?.source !== undefined ||
  (entity.VIEWABLE?.owner !== undefined && !entity.POPUP?.viewers);

export default function addPopup(world: World, entity: TypedEntity, popup: Popup) {
  world.addComponentToEntity(entity, POPUP, popup);
}
