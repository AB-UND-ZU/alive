import { matrixFactory } from "../../game/math/matrix";
import { findPathSimple } from "../../game/math/path";
import { add, choice, Point, random, shuffle, sum } from "../../game/math/std";
import { getDefinition } from "./utils";
import { WaveFunctionCollapse } from "./wfc";

const definition = getDefinition();
// Favor complete roofs on the unforced houses.
definition.tiles.roofLeft.weight = 3000;
definition.tiles.roofRight.weight = 3000;
definition.tiles.lowerRoof0.weight = 1200;
definition.tiles.upperRoof.weight = 2;

export const townTiles: Readonly<Record<string, string>> = {
  air: "",
  gap: "",
  hedge: "hedge",
  path: "path",

  potLeft: "pot",
  potRight: "pot",
  boxLeft: "box",
  boxRight: "box",

  doorLeft: "wood_door",
  doorCenter: "wood_door",
  doorRight: "wood_door",

  wallLeft4: "wall",
  wallLeft3: "wall",
  wallLeft2: "wall",
  wallLeft1: "wall",

  windowLeft3: "wall_window",
  windowLeft2: "wall_window",
  windowLeft1: "wall_window",

  cornerLeft0: "basement_left",

  wallRight4: "wall",
  wallRight3: "wall",
  wallRight2: "wall",
  wallRight1: "wall",

  windowRight3: "wall_window",
  windowRight2: "wall_window",
  windowRight1: "wall_window",

  cornerRight0: "basement_right",

  houseLeft: "house_left",
  houseRight: "house_right",
  house: "house",
  window: "house_window",

  lowerRoofLeft1: "roof_down_left",
  lowerRoof1: "roof_down",
  lowerRoofRight1: "roof_right_down",
  lowerRoofLeft0: "roof_down_left",
  lowerRoof0: "roof_down",
  lowerRoofRight0: "roof_right_down",

  upperRoofLeft: "roof_left_up",
  upperRoof: "roof_up",
  upperRoofRight: "roof_up_right",

  roofLeft: "roof_left",
  roof: "roof",
  roofRight: "roof_right",
};

const airWeight = 20;
const pathWeight = 1;
const TOWN_TRIES = 5;
const grassChance = 0.3;
const doorOffsets = {
  doorLeft: { x: 2, y: -2 },
  doorCenter: { x: 0, y: -2 },
  doorRight: { x: -2, y: -2 },
};

export default function generateTown(width: number, height: number) {
  const wfc = new WaveFunctionCollapse(definition);
  const innerWidth = width - 2;
  const innerHeight = height - 2;

  for (let attempt = 0; attempt < TOWN_TRIES; attempt += 1) {
    // Reserve two rows with two clear cells between the widest footprints.
    // WFC still chooses the roofs, windows, supplies and other house details.
    const counts = shuffle([2, Math.random() < 0.12 ? 2 : 1]);
    const fountainRow = choice(0, 1);
    const top = random(3, innerHeight - 12);
    let innX = 0,
      innY = 0;
    const innRadius = 2;
    const forced: [number, number, string][] = [];
    for (const [row, count] of counts.entries()) {
      const y = row === 0 ? top : random(top + 7, innerHeight - 5);
      const widths = Array<number>(count).fill(7);
      if (row === fountainRow) widths.push(3);
      // Allow two cells per gap and one at each end of the row.
      let slack = innerWidth - sum(widths) - 2 * widths.length;
      let left = 1;
      const centers: number[] = [];
      for (const w of shuffle(widths)) {
        const offset = random(0, slack);
        slack -= offset;
        left += offset;
        if (w === 3) {
          innX = left + 1;
          innY = y;
        } else {
          centers.push(left + 3);
          if (Math.random() < 0.75) forced.push([left + 3, y - 1, "roof"]);
          const door = choice("doorLeft", "doorCenter", "doorRight");
          forced.push([left + 3 - doorOffsets[door].x, y + 2, door]);
        }
        left += w + 2;
      }
      // Keep unused land open instead of allowing an extra, unspaced house.
      for (let x = 1; x < innerWidth - 1; x++) {
        if (!centers.some((center) => Math.abs(x - center) <= 3)) forced.push([x, y, "air"]);
      }
    }
    for (let x = 1; x < innerWidth - 1; x++) forced.push([x, top + 4, "air"]);
    const exits: Point[] = [
      { x: random(3, width - 4), y: 0 },
      { x: random(3, width - 4), y: height - 1 },
    ];
    const exitAir: Point[] = [
      { x: exits[0].x - 1, y: 0 },
      { x: exits[1].x - 1, y: innerHeight - 1 },
    ];

    for (const { x, y } of exitAir) forced.push([x, y, "air"]);
    const wave = wfc.generate(innerWidth, innerHeight, forced);
    if (!wave) continue;

    const tileMatrix = wave.chosen;
    const paths = [...exitAir];
    const houses: { door: Point; position: Point }[] = [];

    // prefer reusing existing paths
    const walkableMatrix = matrixFactory<number>(innerWidth, innerHeight, (x, y) => {
      if (
        (Math.abs(x - innX) < innRadius && Math.abs(y - innY) < innRadius) ||
        (Math.abs(x - innX) === 1 && y - innY === innRadius)
      )
        return 0;

      const tile = wfc.tileNames[tileMatrix[x][y]];
      if (tile === "doorLeft" || tile === "doorCenter" || tile === "doorRight") {
        paths.push({ x, y });
        const door = { x: x + 1, y: y + 1 };
        houses.push({ door, position: add(door, doorOffsets[tile]) });
        return airWeight;
      }
      return tile === "path" ? pathWeight : tile === "air" ? airWeight : 0;
    });

    if (houses.length !== counts[0] + counts[1]) continue;

    const routes = shuffle(paths);
    const residents = shuffle(houses);

    // draw paths from exits and houses to the fountain
    const innPath = { x: innX, y: innY + innRadius };
    const pathIndex = wfc.tileNames.indexOf("path");
    routes.forEach((path) => {
      const route = findPathSimple(walkableMatrix, path, innPath);

      route.forEach((point) => {
        tileMatrix[point.x][point.y] = pathIndex;
        walkableMatrix[point.x][point.y] = pathWeight;
      });
    });

    // replace free entry air with paths
    exitAir.forEach((point) => {
      tileMatrix[point.x][point.y] = pathIndex;
    });

    // draw fence around town
    const townMatrix = matrixFactory(width, height, (x, y) => {
      const horizontalEdge = x === 0 || x === width - 1;
      const verticalEdge = y === 0 || y === height - 1;

      if (exits.some((exit) => exit.x === x && exit.y === y)) return "fence_door_path";

      if (horizontalEdge || verticalEdge) return "fence";

      const offsetX = innX - x + 1;
      const offsetY = innY - y + 1;
      if (offsetX === 0 && offsetY === 0) return "fountain";

      const cell = townTiles[wfc.tileNames[tileMatrix[x - 1][y - 1]]];

      if (
        !cell &&
        Math.abs(offsetX) >= innRadius &&
        Math.abs(offsetY) >= innRadius &&
        Math.random() < grassChance
      )
        return "grass";

      return cell;
    });

    return {
      matrix: townMatrix,
      houses: residents,
      exits,
      guards: exitAir.map((exit) => add(exit, { x: 1, y: 1 })),
      inn: { x: innX + 1, y: innY + 1 },
    };
  }

  throw new Error("Could not generate town!");
}
