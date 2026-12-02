import { Position } from "../../../engine/components/position";
import {
  assignBuilding,
  createCell,
  createNpc,
} from "../../../bindings/creation";
import { World } from "../../../engine";
import { LEVEL } from "../../../engine/components/level";
import {
  orientations,
  orientationPoints,
} from "../../../engine/components/orientable";
import { getLockable } from "../../../engine/systems/action";
import { initializeArea } from "../../../engine/systems/initialize";
import { registerEntity } from "../../../engine/systems/map";
import { setIdentifier } from "../../../engine/utils";
import { iterateMatrix } from "../../math/matrix";
import { add, combine } from "../../math/std";
import { pixelCircle } from "../../math/tracing";
import {
  giantRatio,
  giantRingRadius,
  giantRingSpacing,
} from "./rooms";
import { roomSize } from "../tutorial/areas";
import { generateIgloo } from "../island/igloos";

export function placeGiantArena(
  world: World,
  center: Position,
  entryPosition: Position
) {
  const level = world.metadata.gameEntity[LEVEL];
  const half = roomSize;
  for (let dx = -half.x; dx <= half.x; dx++) {
    for (let dy = -half.y; dy <= half.y; dy++) {
      const { x, y } = combine(level.size, center, { x: dx, y: dy });
      const entry = x === entryPosition.x && y === entryPosition.y;
      const wall = Math.abs(dx) === half.x || Math.abs(dy) === half.y;
      level.cells[x][y] = entry ? "water_entry" : wall ? "granite" : "air";
      level.objects[x][y] = [];
      level.biomes[x][y] = "glacier";
    }
  }
  for (let ring = 0; ring < 3; ring++) {
    const radius = giantRingRadius + ring * giantRingSpacing;
    for (const { x, y } of pixelCircle(center, radius, giantRatio))
      level.cells[x][y] = "rubble";
  }

  iterateMatrix(generateIgloo(5, 3, 1), (x, y, cell) => {
    level.cells[center.x + x - 2][center.y + y - 1] =
      cell === "wood_frame" ? "air_frame" : cell;
  });
  level.objects[center.x - 1][center.y] = ["diamondChest"];
  initializeArea(
    world,
    { x: center.x - half.x, y: center.y - half.y },
    { x: center.x + half.x, y: center.y + half.y }
  );

  const { door } = assignBuilding(world, center);
  setIdentifier(world, door!, "giant_door");
  const entry = getLockable(world, entryPosition)!;
  world.addComponentToEntity(entry, "TOOLTIP", {
    dialogs: [],
    persistent: false,
    nextDialog: 0,
  });
  setIdentifier(world, entry, "giant_entry");

  for (const side of orientations) {
    const direction = orientationPoints[side];
    const point = add(center, {
      x: direction.x * half.x / 2,
      y: direction.y * half.y / 2,
    });
    const spawner = createCell(world, point, "spawner", "hidden", false).cell;
    setIdentifier(world, spawner, `giant_spawner_${side}`);
    registerEntity(world, world.assertComponents(spawner, ["POSITION"]));
  }
  const boss = createNpc(world, "giantBoss", add(center, { x: 1, y: 0 }));
  registerEntity(world, boss);
}
