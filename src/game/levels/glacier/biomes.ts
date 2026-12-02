import type { CellType } from "../../../bindings/creation";
import type { World } from "../../../engine";
import { iterateMatrix, matrixFactory } from "../../math/matrix";
import { simplexNoiseMatrix } from "../../math/noise";
import { findPathSimple } from "../../math/path";
import { choice, Point, random, shuffle } from "../../math/std";
import { treeChance } from "../island/areas";
import { roomSize } from "../tutorial/areas";
import { doorDirection, GlacierRoom } from "./rooms";

const width = roomSize.x - 1;
const height = roomSize.y - 1;
const middle = { x: width >> 1, y: height >> 1 };

export function plantDesert(world: World, room: GlacierRoom) {
  const level = world.metadata.gameEntity.LEVEL;
  const noise = simplexNoiseMatrix(width, height, 1);
  const slopes: (Point & { elevation: number })[] = [];
  const oasis = { x: middle.x + choice(-1, 1) * random(4, 6), y: middle.y + choice(-4, 1) };
  iterateMatrix(noise, (x, y, elevation) => {
    const dx = x - middle.x,
      dy = y - middle.y;
    const position = { x: room.center.x + dx, y: room.center.y + dy };
    level.biomes[position.x][position.y] = "desert";
    level.cells[position.x][position.y] = "sand";
    const ox = x - oasis.x, oy = y - oasis.y;
    if (Math.abs(ox) <= 2 && oy >= 0 && oy <= 3) {
      if (Math.abs(ox) < 2 && (oy === 1 || oy === 2))
        level.cells[position.x][position.y] = "water_deep";
      else
        level.objects[position.x][position.y] = [ox === 0 ? "banana" : "palm"];
      return;
    }
    // Flatten the approaches so every door leads across open sand to the chest.
    const clearance = Math.min(Math.abs(dx), Math.abs(dy));
    if (clearance)
      slopes.push({
        ...position,
        elevation: elevation * Math.min(1, clearance / 3),
      });
  });
  slopes.sort((a, b) => b.elevation - a.elevation);
  for (const { x, y } of slopes.splice(0, random(8, 16)))
    level.cells[x][y] = "mountain";
  const sand = shuffle(slopes);
  for (const kind of ["rock", "cactus", "tumbleweed"] as const) {
    for (const { x, y } of sand.splice(0, random(2, 3)))
      level.objects[x][y] = [kind];
  }
}

export function plantJungle(world: World, room: GlacierRoom) {
  const level = world.metadata.gameEntity.LEVEL;
  const noise = simplexNoiseMatrix(width, height, 1);
  const costs = matrixFactory(
    width,
    height,
    (x, y) => 1 + Math.round(12 * noise[x][y] ** 2)
  );
  const caches = shuffle([-6, 6].flatMap(x => [-3, 3].map(y => ({
    x: middle.x + x, y: middle.y + y,
  })))).slice(0, random(1, 2));
  for (const cache of caches) {
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++) costs[cache.x + dx][cache.y + dy] = 0;
  }
  // Keep the chest's scattered drops inside a clearing with cuttable entrances.
  const distance = (x: number, y: number) =>
    Math.max(Math.abs(x - middle.x), Math.abs(y - middle.y));
  const forest = matrixFactory<CellType>(width, height, (x, y) => {
    if (distance(x, y) < 2) return "air";
    if (distance(x, y) === 2 || noise[x][y] > 0.45) return "tree";
    return noise[x][y] > 0.38 ? "bush" : "grass";
  });
  for (const door of room.doors) {
    const direction = doorDirection(room, door);
    const start = {
      x: middle.x * (1 + direction.x),
      y: middle.y * (1 + direction.y),
    };
    forest[start.x][start.y] = "path";
    for (const { x, y } of findPathSimple(costs, start, middle)) {
      forest[x][y] = "path";
      if (distance(x, y) === 2)
        level.objects[room.center.x + x - middle.x][room.center.y + y - middle.y] = ["hedge"];
    }
  }
  const meadow: Point[] = [];
  iterateMatrix(forest, (x, y, cell) => {
    if (cell === "grass" || cell === "bush") meadow.push({ x, y });
  });
  const clearings = shuffle(meadow);
  for (const kind of ["berry", "flower"] as const)
    for (const { x, y } of clearings.splice(0, random(2, 4)))
      forest[x][y] = kind;
  for (const cache of caches) {
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++)
        forest[cache.x + dx][cache.y + dy] = dx || dy ? "tree" : "air";
    level.objects[room.center.x + cache.x - middle.x][room.center.y + cache.y - middle.y] =
      [choice("pot", "woodChest", "ironChest")];
  }
  iterateMatrix(forest, (x, y, cell) => {
    const gx = room.center.x + x - middle.x,
      gy = room.center.y + y - middle.y;
    level.biomes[gx][gy] = "jungle";
    level.cells[gx][gy] = cell;
  });
}

export function varyRoomTrees(world: World, room: GlacierRoom) {
  const { cells, objects } = world.metadata.gameEntity.LEVEL;
  const trees: Point[] = [];
  for (let x = room.center.x - middle.x; x <= room.center.x + middle.x; x++)
    for (let y = room.center.y - middle.y; y <= room.center.y + middle.y; y++) {
      if (cells[x][y] === "tree" || cells[x][y] === "glacier_tree") trees.push({ x, y });
    }

  let count = trees.length, special = 0;
  for (const { x, y } of shuffle(trees)) {
    const birch = cells[x][y] === "glacier_tree";
    const total = birch ? count : count - 1; // an oak replaces two trees
    if (special + 1 > total * 0.15 || Math.random() >= treeChance) continue;
    if (birch) cells[x][y] = "birch";
    else {
      if (cells[x][y] !== "tree" || cells[x][y - 1] !== "tree") continue;
      // Leave a single cuttable tree on each side of a jungle cache.
      if (room.kind === "jungle" && [-1, 0, 1].some(dx =>
        [-2, -1, 0, 1].some(dy => objects[x + dx]?.[y + dy]?.length))) continue;
      cells[x][y - 1] = "leaves";
      cells[x][y] = "stem";
    }
    special++;
    count = total;
  }
}
