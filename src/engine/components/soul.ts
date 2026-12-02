import type { TypedEntity } from "../entities";
import { World } from "../ecs";
import { UnitStats } from "./stats";
import type { Equippable } from "./equippable";

export type Soul = {
  stats: Pick<UnitStats, "level" | "maxHp" | "maxMp" | "maxXp">;
  equipment?: Equippable;
  ready: boolean;
  tombstoneId?: number;
};

export const SOUL = "SOUL";

export default function addSoul(
  world: World,
  entity: TypedEntity,
  soul: Soul
) {
  world.addComponentToEntity(entity, SOUL, soul);
}
