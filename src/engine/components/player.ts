import type { EntityId, TypedEntity } from "../entities";
import { World } from "../ecs";
import { UnitKey } from "../../game/balancing/units";
import { Countable } from "./stats";
import { Castable } from "./castable";
import { Item } from "./item";

export type Player = {
  username?: string;
  ghost: boolean;
  interaction?: World["metadata"]["interact"];
  receivedStats: Record<
    keyof (Pick<Countable, "hp" | "maxHp" | "mp" | "maxMp" | "xp"> &
      Pick<Castable, "melee" | "magic" | "true" | "heal">),
    number
  >;
  defeatedUnits: Partial<Record<UnitKey, number>>;
  // totals of the whole game, unlike defeated units of current level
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
