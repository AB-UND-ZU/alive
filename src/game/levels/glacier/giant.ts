import { Position } from "../../../engine/components/position";
import {
  assignBuilding,
  CellType,
  createCell,
  createNpc,
} from "../../../bindings/creation";
import { World } from "../../../engine";
import { LEVEL } from "../../../engine/components/level";
import { orientations } from "../../../engine/components/orientable";
import { getLockable } from "../../../engine/systems/action";
import { initializeArea } from "../../../engine/systems/initialize";
import { customSprite, spriteRef } from "../../assets/spriteIds";
import { unitDefinitions } from "../../balancing/units";
import { getCellEntities, registerEntity } from "../../../engine/systems/map";
import { setIdentifier } from "../../../engine/utils";
import { iterateMatrix } from "../../math/matrix";
import { add, combine, Point, random } from "../../math/std";
import { pixelCircle } from "../../math/tracing";
import { giantRatio, giantRingRadii } from "./rooms";
import { roomSize } from "../tutorial/areas";
import { generateIgloo } from "../island/igloos";

export const giantRingSites = (center: Point, radius: number) =>
  Array.from({ length: 8 }, (_, index) => {
    const angle = index * Math.PI / 4;
    return add(center, {
      x: Math.round(Math.sin(angle) * radius / giantRatio),
      y: Math.round(-Math.cos(angle) * radius),
    });
  });

export function giantRingCells(center: Point, radius: number) {
  const circle = pixelCircle(center, radius, giantRatio);
  return circle.concat(giantRingSites(center, radius).filter(site =>
    !circle.some(point => point.x === site.x && point.y === site.y)
  ));
}

export const giantFountainSites = (center: Point) =>
  [-16, 16].flatMap(x => [-9, 9].map(y => add(center, { x, y })));

export const giantWallRockSites = (center: Point, entry: Point, size: number) => [
  ...[-1, 1].flatMap(side => [-11, 3, 11].map(x => ({ x, y: side * (roomSize.y - 1) }))),
  ...[-1, 1].flatMap(side => [-5, 0, 5].map(y => ({ x: side * (roomSize.x - 1), y }))),
].filter(offset => {
  const wall = combine(size, center, {
    x: offset.x + (Math.abs(offset.x) === roomSize.x - 1 ? Math.sign(offset.x) : 0),
    y: offset.y + (Math.abs(offset.y) === roomSize.y - 1 ? Math.sign(offset.y) : 0),
  });
  return wall.x !== entry.x || wall.y !== entry.y;
}).map(offset => combine(size, center, offset));

export const giantRingTerrain = (center: Point) =>
  giantRingRadii.flatMap((radius, ring) => {
    const spawners = giantRingSites(center, radius);
    return pixelCircle(center, radius, giantRatio).map(position => ({
      position,
      cell: (spawners.some(p => p.x === position.x && p.y === position.y) ? "air" :
        ring === 1 && random(1, 4) === 1 ? "fossil_tree" : "rubble") as CellType,
    }));
  });

export function placeGiantSpawners(world: World, center: Point) {
  const place = (point: Point, name: string) => {
    const spawner = createCell(world, point, "spawner", "hidden", false).cell;
    setIdentifier(world, spawner, name);
    const entity = world.assertComponents(spawner, ["POSITION", "IDENTIFIABLE"]);
    registerEntity(world, entity);
    return entity;
  };
  const rings = giantRingRadii.flatMap((radius, ring) => {
    return giantRingSites(center, radius).map((point, index) => {
      const outerTower = ring === giantRingRadii.length - 1 && index % 2 === 0;
      return place(point, outerTower
        ? `giant_spawner_${orientations[index / 2]}`
        : `giant_ring_${ring}_${index}`);
    });
  });
  return [...rings, place(center, "giant_spawner_center")];
}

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
      level.cells[x][y] = entry ? "water_frame" : wall ? "glacier_granite" : "air";
      level.objects[x][y] = [];
      level.biomes[x][y] = "glacier";
    }
  }
  for (const { position: { x, y }, cell } of giantRingTerrain(center))
    level.cells[x][y] = cell;
  for (const { x, y } of giantFountainSites(center))
    level.objects[x][y] = ["fountain"];

  for (const { x, y } of giantWallRockSites(center, entryPosition, level.size))
    level.cells[x][y] = "rock";

  iterateMatrix(generateIgloo(5, 3, 1), (x, y, cell) => {
    level.cells[center.x + x - 2][center.y + y - 1] =
      cell === "wood_frame" ? "air_frame" : cell;
  });
  const reward = add(center, { x: -1, y: 0 });
  level.objects[reward.x][reward.y] = ["diamondChest"];
  initializeArea(
    world,
    { x: center.x - half.x, y: center.y - half.y },
    { x: center.x + half.x, y: center.y + half.y }
  );

  const chest = getCellEntities(world, reward).find(entity => entity.SPRITE?.id === unitDefinitions.diamondChest.sprite.id);
  if (chest) setIdentifier(world, chest, "giant_chest");
  const { door } = assignBuilding(world, center);
  setIdentifier(world, door!, "giant_door");
  const entry = getLockable(world, entryPosition)!;
  world.addComponentToEntity(entry, "TOOLTIP", {
    dialogs: [],
    persistent: false,
    nextDialog: 0,
  });
  setIdentifier(world, entry, "giant_entry");

  placeGiantSpawners(world, center);
  const boss = createNpc(world, "giantBoss", add(center, { x: 1, y: 0 }));
  boss.SPRITE = spriteRef(customSprite({ ...unitDefinitions.giantBoss.sprite, name: "" }));
  registerEntity(world, boss);
}
