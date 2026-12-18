import { helpSignSites } from "./helpSign";
import type { CellType } from "../../../bindings/creation";
import { aspectRatio } from "../../../renderers/interface/dimensions";
import { createMatrix, iterateMatrix, matrixFactory } from "../../math/matrix";
import { findPathSimple } from "../../math/path";
import {
  add,
  angledOffset,
  choice,
  distribution,
  Point,
  range,
  shuffle,
} from "../../math/std";
import { iterations, pixelCircle, pointToDegree } from "../../math/tracing";

export const iglooRadius = 9;

// Dimensions include the walls. The door offset starts just inside the left wall.
export function generateIgloo(width: number, height: number, door: number) {
  if (width < 4 || height < 3 || door < 0 || door >= width - 2)
    throw new RangeError("Invalid igloo dimensions or door position");

  const rounded = Math.max(1, Math.ceil(width / 4) - 1);
  return matrixFactory<CellType>(width, height, (x, y) => {
    const edge = Math.min(x, width - 1 - x);
    if (y === 0) {
      if (!edge) return x === 0 ? "igloo_roof_left_up" : "igloo_roof_up_right";
      return edge <= rounded ? "igloo_roof_up" : "igloo_roof";
    }
    if (y === height - 1) {
      if (!edge)
        return x === 0 ? "igloo_basement_left" : "igloo_basement_right";
      return x === door + 1 ? "wood_frame" : "igloo_wall";
    }
    if (!edge) return x === 0 ? "igloo_house_left" : "igloo_house_right";
    return "igloo";
  });
}

const IGLOO_TRIES = 5;

export function generateIglooVillage(
  clearing: ReturnType<typeof createIglooClearing>
) {
  for (let attempt = 0; attempt < IGLOO_TRIES; attempt++) {
    const village = tryIglooVillage(clearing);
    if (village) return village;
  }
  throw new Error("Could not generate igloo village!");
}

export function createIglooClearing(towardGlacier: Point) {
  const center = {
    x: Math.ceil(iglooRadius / aspectRatio) + 1,
    y: iglooRadius + 1,
  };
  const width = center.x * 2 + 1;
  const height = center.y * 2 + 1;
  const matrix = createMatrix<CellType | undefined>(width, height, undefined);
  const objects = createMatrix<CellType | undefined>(width, height, undefined);
  const angle = pointToDegree({
    x: towardGlacier.x * aspectRatio,
    y: towardGlacier.y,
  });
  const idealGate = angledOffset(width, center, angle, iglooRadius);

  for (const { x, y } of pixelCircle(center, iglooRadius, aspectRatio, true))
    matrix[x][y] = "rubble";
  const fence = pixelCircle(center, iglooRadius);
  for (const { x, y } of fence) {
    matrix[x][y] = "sand";
    objects[x][y] = "rock";
  }

  // As in Haven, pick a fence cell that can be crossed in a straight line.
  const distance = (p: Point) =>
    Math.hypot((p.x - idealGate.x) * aspectRatio, p.y - idealGate.y);
  for (const gate of fence.sort((a, b) => distance(a) - distance(b))) {
    for (const { direction } of iterations) {
      const inside = add(gate, direction);
      const outside = { x: gate.x - direction.x, y: gate.y - direction.y };
      if (
        matrix[outside.x]?.[outside.y] ||
        matrix[inside.x]?.[inside.y] !== "rubble"
      )
        continue;

      objects[gate.x][gate.y] = "palisade_door";
      matrix[outside.x][outside.y] = "sand";
      matrix[inside.x][inside.y] = "sand";
      return { matrix, objects, center, gate, inside };
    }
  }
  throw new Error("Could not place the igloo gate!");
}

function tryIglooVillage(clearing: ReturnType<typeof createIglooClearing>) {
  const { center, gate, inside } = clearing;
  const matrix = clearing.matrix.map((column) => column.slice());
  const objects = clearing.objects.map((column) => column.slice());
  const width = matrix.length;
  const height = matrix[0].length;
  const workshops = shuffle<"waterTrader" | "waterSmith" | "waterDruid">([
    "waterTrader",
    "waterSmith",
    "waterDruid",
  ]);
  const halls = shuffle<"waterChief" | "supplies">(["waterChief", "supplies"]);
  const workshopsSouth = choice(true, false);
  const plaza = add(center, {
    x: halls[0] === "waterChief" ? 1 : -1,
    y: workshopsSouth ? 1 : -1,
  });
  const houses = [];
  let signSites: Point[] = [];

  // Keep the plaza between a row of three workshops and the two larger igloos.
  for (const [index, npc] of [...workshops, ...halls].entries()) {
    const workshop = index < workshops.length;
    const south = workshop === workshopsSouth;
    const w = workshop ? 4 : npc === "waterChief" ? 8 : 6;
    const h = workshop ? 1 : 3;
    const door = choice(w / 2 - 1, w / 2);
    const positions = [];
    // Six cells per workshop plus two for spacing and random placement.
    const from = workshop
      ? center.x + (index - 1) * 8 - 3
      : index === workshops.length
      ? 0
      : plaza.x + 1;
    const to = workshop
      ? from + 1
      : index === workshops.length
      ? plaza.x - w - 2
      : width - w - 2;
    for (const x of range(from, to)) {
      for (const y of range(
        south ? plaza.y + 1 : 0,
        south ? height - h - 2 : plaza.y - h - 2
      )) {
        if (matrix[x + door + 1][y + h + 2] !== "rubble") continue;
        if (
          npc === "waterTrader" &&
          matrix[x + (door === 1 ? w + 1 : 0)][y + h + 2] !== "rubble"
        )
          continue;
        if (
          !matrix
            .slice(x, x + w + 2)
            .every((column) =>
              column.slice(y, y + h + 2).every((cell) => cell === "rubble")
            )
        )
          continue;
        const dx = (x + (w + 1) / 2 - center.x) * aspectRatio;
        const dy = y + (h + 1) / 2 - center.y;
        positions.push({ x, y, weight: Math.round(dx * dx + dy * dy) });
      }
    }
    if (!positions.length) return;
    const origin = positions[distribution(...positions.map((p) => p.weight))];
    iterateMatrix(generateIgloo(w + 2, h + 2, door), (x, y, cell) => {
      matrix[origin.x + x][origin.y + y] = cell;
    });
    const left = origin.x + 1;
    const top = origin.y + 1;
    const right = left + w - 1;
    const bottom = top + h - 1;
    const entrance = { x: left + door, y: bottom + 1 };
    if (npc === "waterTrader") {
      const frontage = range(origin.x, right + 1).map((x) => ({
        x,
        y: entrance.y,
      }));
      signSites = helpSignSites(width, entrance, frontage);
    }
    const flipped = choice(true, false);
    const resident = { x: flipped ? right : left, y: top };
    if (npc === "waterChief") {
      const table = flipped ? right - 1 : left + 1;
      objects[table - 1][bottom] = "chair_left";
      objects[table][bottom] = "table";
      objects[table + 1][bottom] = "chair_right";
      for (let y = top; y <= bottom; y++)
        objects[flipped ? left + 1 : right - 1][y] = flipped
          ? "bed_right"
          : "bed_left";
    } else if (npc === "supplies") {
      const spots = [];
      for (let x = left; x <= right; x++) {
        for (let y = top; y <= bottom; y++) {
          if (x !== entrance.x || y !== bottom) spots.push({ x, y });
        }
      }
      const gold = choice(...spots);
      const supplies = [undefined, "pot", "ironChest", "woodChest", "box"] as const;
      for (const spot of spots) {
        objects[spot.x][spot.y] = spot === gold
          ? "goldChest"
          : supplies[distribution(58, 14, 14, 7, 7)];
      }
    } else {
      matrix[left + (door === 1 ? 2 : 1)][entrance.y] = ({
        waterTrader: "igloo_wall_trader",
        waterSmith: "igloo_wall_smith",
        waterDruid: "igloo_wall_druid",
      } as const)[npc];
    }
    houses.push({
      npc,
      resident,
      topLeft: { x: left, y: top },
      bottomRight: { x: right, y: bottom },
      station: { x: flipped ? left : right, y: top },
      entrance,
      center: add(origin, { x: w / 2, y: (h + 1) / 2 }),
    });
  }

  const weights = matrix.map((column) =>
    column.map<number>((cell, y) => {
      if (cell !== "rubble") return 0;
      const above = column[y - 1];
      return above?.startsWith("igloo_wall") || above?.startsWith("igloo_basement")
        ? 1000
        : 20;
    })
  );
  weights[inside.x][inside.y] = 20;
  const targets = [
    ...houses.map((house) => add(house.entrance, { x: 0, y: 1 })),
    inside,
  ];
  const sign = signSites.find(
    (p) =>
      matrix[p.x]?.[p.y] === "rubble" &&
      ![plaza, ...targets].some((t) => t.x === p.x && t.y === p.y)
  );
  if (!sign) return;
  weights[sign.x][sign.y] = 0;
  objects[sign.x][sign.y] = "help_sign";

  for (const target of targets) {
    const path = [plaza, ...findPathSimple(weights, plaza, target)];
    if (path.length === 1 && (target.x !== plaza.x || target.y !== plaza.y))
      return;
    for (const [index, { x, y }] of path.entries()) {
      if (weights[x][y] === 1) continue;
      const next = path[index + 1] || (target === inside ? gate : undefined);
      matrix[x][y] =
        next && next.x !== x ? "jetty_horizontal" : "jetty_vertical";
      weights[x][y] = 1;
    }
  }
  const rubble: Point[] = [];
  iterateMatrix(matrix, (x, y, cell) => {
    if (cell === "rubble") rubble.push({ x, y });
  });
  // Flank the entrance on open ground, leaving every jetty cell free.
  const side = (p: Point) =>
    (p.x - gate.x) * (center.y - gate.y) - (p.y - gate.y) * (center.x - gate.x);
  const distance = (p: Point) => Math.hypot(p.x - gate.x, p.y - gate.y);
  const posts = rubble
    .filter((p) => !objects[p.x][p.y])
    .sort((a, b) => distance(a) - distance(b));
  const postOn = (sign: number) =>
    posts.find(
      (p) =>
        Math.sign(side(p)) === sign &&
        findPathSimple(weights, inside, p).length > 0
    );
  const left = postOn(-1);
  const right = postOn(1);
  if (!left || !right) return;
  const guards = [left, right].sort((a, b) => a.y - b.y || a.x - b.x);

  plantIglooClearing(matrix, rubble, [
    ...guards,
    ...rubble.filter((p) => objects[p.x][p.y]),
  ]);

  return { matrix, objects, center, plaza, houses, gate, guards };
}

export function plantIglooClearing(
  cells: (CellType | undefined)[][],
  rubble: Point[],
  keepClear: Point[] = []
) {
  const plants = Math.round(rubble.length / 12);
  const planted: Point[] = [];
  for (const point of shuffle(rubble.filter((p) => !keepClear.includes(p)))) {
    if (planted.length === plants) break;
    if (
      planted.some(
        (p) => Math.abs(p.x - point.x) <= 1 && Math.abs(p.y - point.y) <= 1
      )
    )
      continue;
    cells[point.x][point.y] =
      Math.random() < 0.3 ? choice("flower", "berry") : choice("grass", "bush");
    planted.push(point);
  }
}
