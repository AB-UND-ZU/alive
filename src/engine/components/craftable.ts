import type { TypedEntity } from "../entities";
import { World } from "../ecs";

export type Craftable = {};

export const CRAFTABLE = "CRAFTABLE";

export default function addCraftable(
  world: World,
  entity: TypedEntity,
  craftable: Craftable
) {
  world.addComponentToEntity(entity, CRAFTABLE, craftable);
}
