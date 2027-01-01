import type { TypedEntity } from "../entities";
import { World } from "../ecs";

export type Resource =
  | "rotten"
  | "hedge"
  | "plant"
  | "tree"
  | "glacier_tree"
  | "birch"
  | "oak"
  | "palm"
  | "cactus"
  | "bench"
  | "kettle"
  | "anvil"
  | "box"
  | "sign"
  | "fence"
  | "grass"
  | "bush"
  | "flower"
  | "berry"
  | "spore"
  | "leaf"
  | "sapling"
  | "thorn"
  | "banana"
  | "coconut"
  | "plot"
  | "post"
  | "stump"
  | "husk"
  | "desert_husk"
  | "hinge"
  | "root"
  | "sand"
  | "beach"
  | "path"
  | "rubble"
  | "palisade"
  | "barrier"
  | "footing"
  | "rock"
  | "mountain"
  | "iron"
  | "gold";

export type Harvestable = {
  resource: Resource;
  amount: number;
  maximum: number;
  dropFacing?: import("./orientable").Orientation;
};

export type HarvestStats = {
  logging: number;
  mining: number;
  fishing: number;
  farming: number;
  build: number;
};

export const emptyHarvestStats: HarvestStats = {
  logging: 0,
  mining: 0,
  fishing: 0,
  farming: 0,
  build: 0,
};

export const HARVESTABLE = "HARVESTABLE";

export default function addHarvestable(
  world: World,
  entity: TypedEntity,
  harvestable: Harvestable
) {
  world.addComponentToEntity(entity, HARVESTABLE, harvestable);
}
