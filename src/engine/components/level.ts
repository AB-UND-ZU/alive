import type { TypedEntity } from "../entities";
import type { Item } from "./item";
import type { UnitKey } from "../../game/balancing/units";
import { World } from "../ecs";
import { Matrix } from "../../game/math/matrix";
import { Position } from "./position";
import type { Player } from "./player";
import type { Sequencable } from "./sequencable";
import type { Focusable } from "./focusable";
import { CellType } from "../../bindings/creation";

export type LevelName = "LEVEL_MENU" | "LEVEL_TUTORIAL" | "LEVEL_ISLAND" | "LEVEL_GLACIER";

export type BiomeName = "jungle" | "desert" | "ocean" | "glacier";

export type Level = {
  name: LevelName;
  departure?: {
    sequence: number;
    render: number;
    defeatedUnits: Player["defeatedUnits"];
    quest?: Sequencable["states"]["quest"];
    focus?: Focusable;
    spawn: Position;
  };
  serverPlayers?: {
    id: string;
    username?: string;
    status: "online" | "offline" | "banned";
    admin: boolean;
  }[];
  cooperativeRewards?: Omit<Item, "carrier" | "bound">[][];
  cooperativeDefeated?: Partial<Record<UnitKey, number>>;
  // map[x][y][entityId] = entity
  map: Record<number, Record<number, Record<string, TypedEntity<"POSITION">>>>;
  walkable: Matrix<0 | 1>;
  biomes: Matrix<BiomeName>;
  cells: Matrix<CellType>;
  objects: Matrix<CellType[] | undefined>;
  cellPositions: Record<string, Position[]>;
  size: number;
  initialized: Matrix<boolean>;
};

export const LEVEL = "LEVEL";

export default function addLevel(world: World, entity: TypedEntity, level: Level) {
  world.addComponentToEntity(entity, LEVEL, level);
}
