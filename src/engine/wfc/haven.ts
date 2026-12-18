import type { CellType } from "../../bindings/creation";
import { createMatrix, iterateMatrix, Matrix, matrixFactory } from "../../game/math/matrix";
import { findPathSimple } from "../../game/math/path";
import { add, choice, distribution, Point, range, shuffle } from "../../game/math/std";

type FortShape = "normal" | "one_tower" | "two_towers";

const courtyard = [
  ["fortress_court_left", "fortress_court_top", "fortress_court_right"],
  ["fortress_roof_right", "", "fortress_roof_left"],
  ["fortress_court_bottom_left", "fortress_roof_up", "fortress_court_bottom_right"],
];

export function generateTowerFort(
  width: number,
  height: number,
  shape: FortShape | "circle" = "two_towers",
  door = Math.floor(width / 2)
) {
  const circle = shape === "circle";
  if (width < 7 || height < (circle ? 7 : 4) || door < 1 || door >= width - 1)
    throw new RangeError("Invalid fort dimensions or door position");

  // Both shapes share the same bends. Only the raised part changes.
  const centerWidth = 3 + 2 * Math.ceil((width - 10) / 6);
  const tower = Math.floor((width - centerWidth) / 2);
  const lowerRoof = Math.max(circle ? 5 : 2, height - 3);
  const courtX = Math.floor(width / 2) - 1;
  const courtY = Math.floor((height - 3) / 2);
  return matrixFactory(width, height, (x, y) => {
    const edge = Math.min(x, width - 1 - x);
    const left = x < width / 2;
    if (circle) {
      const tile = courtyard[y - courtY]?.[x - courtX];
      if (tile !== undefined) return tile;
    }
    if (y <= 1) {
      const single = shape === "one_tower";
      if (!circle && shape !== "normal" && edge === tower) {
        const startsTower = single ? left : !left;
        if (y === 0) return startsTower ? "fortress_roof_left_up" : "fortress_roof_up_right";
        return startsTower ? "fortress_bend_right" : "fortress_bend_left";
      }
      const raised = circle || shape === "normal" || (single ? edge > tower : edge < tower);
      if (y === 0 && !raised) return "";
      if (y === (raised ? 0 : 1)) {
        if (edge) return "fortress_roof_up";
        return left ? "fortress_roof_left_up" : "fortress_roof_up_right";
      }
    }
    if (y === height - 1) {
      if (!edge) return left ? "fortress_basement_left" : "fortress_basement_right";
      if (x === door) return "wood_port";
      return edge % 3 === 1 && edge < width / 2 - 2 && Math.abs(x - door) > 1
        ? "fortress_wall_window"
        : "fortress_wall";
    }
    if (y > lowerRoof) {
      if (!edge) return left ? "fortress_house_left" : "fortress_house_right";
      return "fortress_house";
    }
    if (y === lowerRoof) {
      if (!edge) return left ? "fortress_roof_down_left" : "fortress_roof_right_down";
      return "fortress_roof_down";
    }
    if (!edge) return left ? "fortress_roof_left" : "fortress_roof_right";
    return "fortress_roof";
  });
}

const HAVEN_TRIES = 5;
const airWeight = 20;
const shops = [
  { npc: "fireTrader", sign: "fortress_trader", cell: "bench", identifier: "fire_bench" },
  { npc: "fireSmith", sign: "fortress_smith", cell: "anvil", identifier: "fire_anvil" },
  { npc: "fireDruid", sign: "fortress_druid", cell: "kettle", identifier: "fire_kettle" },
] as const;

type Site = Point & { width: number; height: number };

const separate = (a: Site, b: Site) =>
  a.x + a.width < b.x || b.x + b.width < a.x ||
  a.y + a.height < b.y || b.y + b.height < a.y;

// Both tower shapes occupy the same footprint.
function fitForts(sites: Site[]) {
  const towers = sites.filter(site => site.height === 6);
  for (const hall of sites) {
    if (hall.height !== 5) continue;
    const sides = towers.filter(site => separate(hall, site));
    for (const first of sides) {
      const second = sides.find(site => separate(first, site));
      if (second) return [hall, first, second];
    }
  }
}

export default function generateHaven(
  beachMap: Matrix<"sand" | "path" | undefined>,
  innDelta: Point,
  guardDelta: Point,
  jettyDelta: Point
) {
  const width = beachMap.length;
  const height = beachMap[0].length;
  const innPath = add(innDelta, { x: 0, y: 2 });
  const sites: Site[] = [];
  const free = beachMap.map((column, x) =>
    column.map(
      (cell, y) =>
        cell === "sand" &&
        (Math.abs(x - innDelta.x) > 2 || Math.abs(y - innDelta.y) > 2) &&
        (x !== innPath.x || y !== innPath.y + 1) &&
        (Math.abs(x - jettyDelta.x) > 1 || Math.abs(y - jettyDelta.y) > 1)
    )
  );
  // Towers add one row above the three-row hall.
  for (const [w, h] of [
    [9, 6],
    [10, 5],
    [11, 5],
  ]) {
    for (let y = 0; y < height - h; y++) {
      let run = 0;
      for (let x = 0; x < width; x++) {
        run = free[x].slice(y, y + h).every(Boolean) ? run + 1 : 0;
        const left = x - w + 1;
        if (run < w) continue;
        // On narrow beaches the fort must leave a way around to its door.
        if (![left - 1, x + 1].some((side) => beachMap[side]?.slice(y, y + h + 1).every(Boolean)))
          continue;
        if (range(left + 2, x - 2).every((i) => beachMap[i][y + h] === "sand"))
          sites.push({ x: left, y, width: w, height: h });
      }
    }
  }

  for (let attempt = 0; attempt < HAVEN_TRIES; attempt++) {
    const forts = fitForts(shuffle(sites));
    if (!forts) break;
    const matrix = createMatrix<string>(width, height, "");
    const objects = createMatrix<CellType | undefined>(width, height, undefined);
    const weights = beachMap.map((column) => column.map<number>((cell) => (cell ? airWeight : 0)));
    for (const dx of range(-1, 1)) {
      for (const dy of range(-1, 2)) {
        if (dy < 2 || dx) weights[innDelta.x + dx][innDelta.y + dy] = 0;
      }
    }
    matrix[innDelta.x][innDelta.y] = "fountain";

    const residents = shuffle([...shops]);
    const houses = forts.map(({ x, y, width, height }, index) => {
      const shop = residents[index];
      const shape = (["normal", "one_tower", "two_towers"] as const)[index];
      const middle = Math.floor(width / 2);
      const door = choice(3, width - 4);
      const sign = door === 3 ? width - 3 : 2;
      const bottom = y + height - 2;
      iterateMatrix(generateTowerFort(width, height, shape, door), (dx, dy, cell) => {
        matrix[x + dx][y + dy] = cell;
        weights[x + dx][y + dy] = 0;
      });
      matrix[x + sign][bottom + 1] = shop.sign;
      if (shop.npc === "fireTrader" || shop.npc === "fireSmith") {
        if (shop.npc === "fireTrader") objects[x + sign][bottom + 2] = "help_sign";
        else matrix[x + sign][bottom + 2] = "campfire";
        weights[x + sign][bottom + 2] = 0;
      }

      const furnish = (dx: number, row: number) => {
        if (choice(true, false)) objects[x + dx][row] = "bed";
        else {
          objects[x + dx - 1][row] = "chair_left";
          objects[x + dx][row] = "table";
          objects[x + dx + 1][row] = "chair_right";
        }
      };
      const supply = () => (distribution(3, 2) ? "ironChest" : "pot");
      const supplyRow = (row: number, spots: number[]) => {
        const count = Math.random() < 0.25 ? 3 : 2;
        for (const dx of shuffle(spots).slice(0, count))
          objects[x + dx][row] = supply();
      };
      const [resident, station] = shuffle([
        { x: x + 1, y: y + 1 },
        { x: x + width - 2, y: y + 1 },
      ]);
      if (shape === "normal") {
        supplyRow(y + 1, range(3, width - 4));
        furnish(sign, bottom);
      } else if (shape === "one_tower") {
        resident.x = x + middle;
        station.x = x + (sign === 2 ? 1 : width - 2);
        station.y = y + 2;
        furnish(sign, bottom);
        const wall = x + (sign === 2 ? width - 2 : 1);
        for (let row = y + 2; row <= bottom; row++)
          if (Math.random() < 0.85) objects[wall][row] = supply();
      } else {
        furnish(middle, y + 2);
        supplyRow(bottom, range(1, width - 2).filter(dx => Math.abs(dx - door) > 1));
      }
      return {
        ...shop,
        door: { x: x + door, y: bottom + 1 },
        position: { x: x + middle, y: bottom - 2 },
        resident,
        station,
      };
    });

    const targets = houses.map((house) => add(house.door, { x: 0, y: 1 }));
    let connected = true;
    for (const start of [...targets, guardDelta, jettyDelta]) {
      // A distant jetty can have its own stretch of palisade beyond the town.
      if (!beachMap[start.x]?.[start.y]) continue;
      const route = findPathSimple(weights, start, innPath);
      if (!route.length && (start.x !== innPath.x || start.y !== innPath.y)) {
        connected = false;
        break;
      }
      for (const { x, y } of [start, ...route]) {
        matrix[x][y] = "path";
        weights[x][y] = 1;
      }
    }
    if (connected) return { matrix, objects, houses };
  }
  throw new Error("Could not generate haven!");
}
