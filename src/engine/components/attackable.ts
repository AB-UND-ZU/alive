import type { TypedEntity } from "../entities";
import { World } from "../ecs";

export type Attackable = {
  lastAttacker?: number;
  scratchColor?: string;
};

export const ATTACKABLE = "ATTACKABLE";

export default function addAttackable(
  world: World,
  entity: TypedEntity,
  attackable: Attackable
) {
  world.addComponentToEntity(entity, ATTACKABLE, attackable);
}
