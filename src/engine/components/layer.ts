import type { TypedEntity } from "../entities";
import { World } from "../ecs";

export type Layer = {
  structure?: number;
};

export const LAYER = "LAYER";

// An empty layer means a predicted exit even while the host is still inside.
export const previewLayers = new WeakMap<TypedEntity, Layer>();
export const renderedStructure = (entity?: TypedEntity | null) =>
  entity ? (previewLayers.get(entity) ?? entity[LAYER])?.structure : undefined;

export const isInside = (world: World, entity: TypedEntity) =>
  !!entity[LAYER]?.structure;

export default function addLayer(world: World, entity: TypedEntity, layer: Layer) {
  world.addComponentToEntity(entity, LAYER, layer);
}
