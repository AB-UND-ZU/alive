import type { World } from "../../../engine";
import { getIdentifier } from "../../../engine/utils";
import { initializeCell } from "../../../engine/systems/initialize";
import { disposeEntity, getCellEntities, moveEntity } from "../../../engine/systems/map";
import { isPathable } from "../../../engine/systems/movement";
import { glacierPortalFloor, placeGlacierPortal } from "../../levels/island/giant";
import { iterateMatrixFromCenter } from "../../math/matrix";

export function installGlacierPortal(world: World) {
  const level = world.metadata.gameEntity.LEVEL;
  const center = level.size / 2;
  if (level.name !== "LEVEL_ISLAND" || level.biomes[center]?.[center] !== "glacier" ||
      getIdentifier(world, "glacier_portal")) return false;
  const floor = glacierPortalFloor({ x: center, y: center });
  if (floor.some(({ x, y }) => !level.cells[x]?.[y])) return false;
  const footprint = new Set(floor.map(({ x, y }) => x * level.size + y));
  const outside = (x: number, y: number) => !footprint.has(x * level.size + y);
  const seen = [];

  // The original clearing was empty, but players could store or build things here.
  for (const point of floor) {
    const { x, y } = point;
    const entities = getCellEntities(world, point);
    if (entities.some(e => e.FOG?.type === "air" && e.FOG.visibility !== "hidden"))
      seen.push(point);
    for (const entity of entities) {
      const resource = entity.HARVESTABLE?.resource;
      if (entity.FOG?.type === "air" || entity.COVERABLE || entity.FREEZABLE ||
          (resource && (resource === level.cells[x][y] || resource === "stump" || resource === "rubble"))) {
        disposeEntity(world, entity, false);
      } else if (entity.FOG || entity.BUILDABLE || entity.FARMABLE) {
        const target = iterateMatrixFromCenter(level.cells, point, (tx, ty) =>
          outside(tx, ty) && level.cells[tx][ty] === "air" && level.biomes[tx][ty] === "glacier" &&
          (!level.initialized[tx][ty] || isPathable(world, { x: tx, y: ty }))
        );
        if (target) {
          initializeCell(world, target.x, target.y);
          moveEntity(world, entity, target, false);
        }
      }
    }
    level.initialized[x][y] = false;
  }
  for (const [cell, positions] of Object.entries(level.cellPositions))
    level.cellPositions[cell] = positions.filter(({ x, y }) => outside(x, y));
  placeGlacierPortal(world);
  for (const point of seen)
    for (const entity of getCellEntities(world, point))
      if (entity.FOG && entity.FOG.type !== "unit") entity.FOG.visibility = "fog";
  return true;
}
