import type { SpriteRef } from "./sprite";
import type { TypedEntity } from "../entities";
import { World } from "../ecs";

export type Exertable = {
  castable: number;
  revealOnHit?: SpriteRef;
};

export const EXERTABLE = "EXERTABLE";

export default function addExertable(
  world: World,
  entity: TypedEntity,
  exertable: Exertable
) {
  world.addComponentToEntity(entity, EXERTABLE, exertable);
}
