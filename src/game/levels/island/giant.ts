import { assignBuilding, createChest } from "../../../bindings/creation";
import { World } from "../../../engine";
import { Position } from "../../../engine/components/position";
import { LEVEL } from "../../../engine/components/level";
import {
  initializeArea,
  initializeCell,
} from "../../../engine/systems/initialize";
import { getWarpable } from "../../../engine/systems/action";
import { registerEntity } from "../../../engine/systems/map";
import { openDoor } from "../../../engine/systems/trigger";
import { setIdentifier } from "../../../engine/utils";
import { iterateMatrix } from "../../math/matrix";
import { add } from "../../math/std";
import { pixelCircle } from "../../math/tracing";
import { generateIgloo } from "./igloos";

export const glacierPortalRadius = 5;
export const glacierPortalRatio = 0.5;
export function glacierPortalFloor(center: Position) {
  return pixelCircle(center, glacierPortalRadius, glacierPortalRatio, true);
}

export function placeGlacierChest(world: World, position: Position) {
  const chest = createChest(world, "diamondChest", position, [
    { stackable: "resource", material: "wood", element: "water", amount: 1 },
  ]);
  registerEntity(world, chest);
}

export function placePortalIgloo(
  world: World,
  center: Position,
  island: boolean
) {
  const level = world.metadata.gameEntity[LEVEL];
  iterateMatrix(generateIgloo(5, 3, 1), (x, y, cell) => {
    level.cells[center.x + x - 2][center.y + y - 1] =
      island && cell === "wood_frame" ? "diamond_frame" : cell;
  });
  for (const dx of [-4, 4])
    level.objects[center.x + dx][center.y] = ["campfire"];
  const portalPos = add(center, { x: 1, y: 0 });
  level.objects[portalPos.x][portalPos.y] = ["portal"];
  initializeArea(
    world,
    add(center, { x: -2, y: -1 }),
    add(center, { x: 2, y: 1 })
  );
  const { door } = assignBuilding(world, center, island ? 50 : 20);
  setIdentifier(world, door!, island ? "glacier_port" : "glacier_start_port");
  if (island) placeGlacierChest(world, add(center, { x: -1, y: 0 }));
  else openDoor(world, door!);
  setIdentifier(
    world,
    getWarpable(world, portalPos)!,
    island ? "glacier_portal" : "island_portal"
  );
}

export function placeGlacierPortal(world: World) {
  const level = world.metadata.gameEntity[LEVEL],
    center = { x: level.size / 2, y: level.size / 2 };
  const floor = glacierPortalFloor(center);
  for (const { x, y } of floor) {
    level.cells[x][y] = "air";
    level.objects[x][y] = [];
    level.biomes[x][y] = "glacier";
  }
  for (const { x, y } of pixelCircle(
    center,
    glacierPortalRadius,
    glacierPortalRatio
  ))
    level.cells[x][y] = "rubble";
  placePortalIgloo(world, center, true);
  for (const { x, y } of floor) initializeCell(world, x, y);
}
