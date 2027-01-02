import type { QuestId } from "./popup";
import type { EntityId, TypedEntity } from "../entities";
import { World } from "../ecs";
import type { ClassKey } from "../../game/balancing/classes";
import { UnitKey } from "../../game/balancing/units";
import { Countable } from "./stats";
import { Castable } from "./castable";
import { Position } from "./position";
import { LevelName } from "./level";
import { Item } from "./item";

export type Interaction = {
  position: Position;
  size: Position;
  active?: number;
  last?: number;
  origin: Position;
};

export type Player = {
  accountId?: string;
  unlockedClasses?: ClassKey[];
  unlockedLevels?: LevelName[];
  visitedLevels?: LevelName[];
  // Cell indices are local to the level. Only exploration travels between realms.
  sight?: Record<number, true>;
  explored?: Partial<Record<LevelName, {
    cells: Record<number, Record<number, true>>;
    rooms: Record<string, true>;
  }>>;
  username?: string;
  admin?: boolean;
  naming?: boolean;
  nameError?: string;
  questDrops?: Partial<Record<LevelName, Record<number, true>>>;
  completedQuests?: Partial<Record<QuestId, true>>;
  connected?: boolean;
  interface?: {
    use: number;
    inspect: number;
    server?: number;
    camera?: number;
    focus?: number;
    prompts?: Record<number, number>;
    room?: Position & { name: string; actor: number };
    readSigns?: number[];
  };
  interact?: Interaction;
  ghost: boolean;
  appliedStats?: Pick<Countable, "maxHp" | "maxMp"> & {
    haste?: number;
    visibility?: number;
  };
  receivedStats: Record<
    keyof (Pick<Countable, "hp" | "maxHp" | "mp" | "maxMp" | "xp"> &
      Pick<Castable, "melee" | "magic" | "true" | "heal">),
    number
  >;
  defeatedUnits: Partial<Record<UnitKey, number>>;
  // Total kills and deaths across all levels.
  kills: number;
  deaths: number;
  popup?: EntityId<TypedEntity<"POPUP">>;
  mount?: number;
  quickItems: Partial<
    Record<string, Omit<Item, "bound" | "amount" | "carrier"> & { type?: "drop" }>
  >;
  chatHistory: number[][];
  actionTriggered?:
    | "inspect"
    | "use"
    | "map"
    | "gear"
    | "stats"
    | "equip"
    | "chat"
    | "close"
    | "tab"
    | "backtab"
    | "left"
    | "right"
    | "up"
    | "down"
    | "content"
    | "scroll"
    | "type"
    | "build";
  tabTriggered?: number;
  contentTriggered?: number;
  offsetTriggered?: number;
};

export const emptyReceivedStats = {
  hp: 0,
  maxHp: 0,
  mp: 0,
  maxMp: 0,
  xp: 0,
  true: 0,
  melee: 0,
  magic: 0,
  heal: 0,
};

export const PLAYER = "PLAYER";

// Presentation follows the controlled actor even when a peer joined first.
export const localPlayer = (world: World) =>
  world.metadata.controlled
    ? world.getEntityByIdAndComponents(world.metadata.controlled, [PLAYER, "POSITION"])
    : world.getEntity([PLAYER, "POSITION"]);

export default function addPlayer(
  world: World,
  entity: TypedEntity,
  player: Player
) {
  world.addComponentToEntity(entity, PLAYER, player);
}
