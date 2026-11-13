import type { TypedEntity } from "../entities";
import { World } from "../ecs";
import { Point } from "../../game/math/std";

export type Particle = {
  owner?: number;
  offsetX: number;
  offsetY: number;
  offsetZ: number;
  animatedOrigin?: Point;
  amount?: number;
  duration?: number;
};

export const PARTICLE = "PARTICLE";

export default function addParticle(
  world: World,
  entity: TypedEntity,
  particle: Particle
) {
  world.addComponentToEntity(entity, PARTICLE, particle);
}
