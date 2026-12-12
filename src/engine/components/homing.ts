import type { TypedEntity } from "../entities";
import { World } from "../ecs";
import { Position } from "./position";

export type Homing = {
  type:
    | "fireDisc"
    | "fireOrbit"
    | "healDisc"
    | "wormTower"
    | "oakTower"
    | "oakHedge"
    | "giantBlock"
    | "giantFreeze"
    | "oakLily"
    | "ilexTulip"
    | "ironDisc"
    | "goldDisc"
    | "rubyDisc"
    | "ironOrbit";
  target?: number;
  positions: Position[];
  ttl?: number;
  generation: number;
  decayedGeneration?: number;
};

export const HOMING = "HOMING";

export default function addHoming(
  world: World,
  entity: TypedEntity,
  homing: Homing
) {
  world.addComponentToEntity(entity, HOMING, homing);
}
