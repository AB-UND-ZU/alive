import { createSnapshot, restoreSnapshot } from "../../../engine/snapshot";
import { getCellEntities, moveEntity } from "../../../engine/systems/map";
import { getIdentifierAndComponents } from "../../../engine/utils";
import { placeGlacierChest } from "../../levels/island/giant";
import { add } from "../../math/std";
import type { SaveGame } from "..";

export default function upgrade(save: SaveGame): SaveGame {
  const world = restoreSnapshot(save.snapshot);
  const active = world.metadata.gameEntity;
  let changed = false;

  for (const [name, portalId, doorId] of [
    ["LEVEL_ISLAND", "glacier_portal", "glacier_port"],
    ["LEVEL_GLACIER", "island_portal", "glacier_start_port"],
  ] as const) {
    const level = world.getEntity(["LEVEL", "REFERENCE", "RENDERABLE"], name);
    if (!level) continue;
    world.metadata.gameEntity = level;
    const portal = getIdentifierAndComponents(world, portalId, ["POSITION"]);
    const door = getIdentifierAndComponents(world, doorId, ["POSITION", "FRAGMENT"]);
    if (!portal || !door) continue;
    const west = { ...door.POSITION };
    const center = add(portal.POSITION, { x: -1, y: 1 });
    if (west.x !== center.x - 1 || west.y !== center.y) continue;
    const structure = door.FRAGMENT.structure;
    const wall = getCellEntities(world, center).find(
      entity => entity.COLLIDABLE && entity.FRAGMENT?.structure === structure
    );
    if (!wall) continue;

    const { cells, cellPositions } = level.LEVEL;
    const frame = cells[west.x][west.y], panel = cells[center.x][center.y];
    cells[west.x][west.y] = panel;
    cells[center.x][center.y] = frame;
    for (const [cell, from, to] of [[frame, west, center], [panel, center, west]] as const) {
      const position = cellPositions[cell]?.find(p => p.x === from.x && p.y === from.y);
      if (position) position.x = to.x;
    }
    moveEntity(world, wall, west, false);
    moveEntity(world, door, center, false);

    const reward = add(portal.POSITION, { x: -2, y: 0 });
    if (name === "LEVEL_ISLAND" && getCellEntities(world, reward).every(
      entity => entity.FRAGMENT?.structure === structure || entity.FOG?.type === "air"
    )) placeGlacierChest(world, reward);
    changed = true;
  }

  world.metadata.gameEntity = active;
  return changed ? { ...save, snapshot: createSnapshot(world) } : save;
}
