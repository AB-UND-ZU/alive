import { createSnapshot, restoreSnapshot } from "../../../engine/snapshot";
import { getIdentifier } from "../../../engine/utils";
import { placeTownSpawn } from "../../levels/island";
import { iglooRadius } from "../../levels/island/igloos";
import { iterateMatrixFromCenter } from "../../math/matrix";
import type { SaveGame } from "..";

export default function upgrade(save: SaveGame): SaveGame {
  const world = restoreSnapshot(save.snapshot);
  const island = world.getEntity(["LEVEL", "REFERENCE", "RENDERABLE"], "LEVEL_ISLAND");
  if (!island) return save;
  const active = world.metadata.gameEntity;
  world.metadata.gameEntity = island;
  if (getIdentifier(world, "water_town")) return save;

  // Find a jetty near the village center, or near the chief if both guards died.
  const guard = getIdentifier(world, "waterGuardNorth") || getIdentifier(world, "waterGuardSouth");
  const center = guard?.BEHAVIOUR?.patterns.find(pattern => pattern.name === "watch")?.memory.center;
  const origin = center || getIdentifier(world, "waterChief")?.POSITION;
  if (!origin) return save;
  const spawn = iterateMatrixFromCenter(
    island.LEVEL.cells,
    origin,
    (x, y, cell) => cell === "jetty_horizontal" || cell === "jetty_vertical",
    iglooRadius
  );
  if (!spawn) return save;
  placeTownSpawn(world, "water_town", center || spawn, spawn, iglooRadius);
  world.metadata.gameEntity = active;
  return { ...save, snapshot: createSnapshot(world) };
}
