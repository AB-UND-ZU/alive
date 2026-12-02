import {
  orientationPoints,
  orientations,
} from "../../../engine/components/orientable";
import { choice, Point, shuffle } from "../../math/std";
import { roomSize } from "../tutorial/areas";

const width = roomSize.x - 1;
const height = roomSize.y - 1;

export const landings = [
  { x: width >> 1, y: 0 },
  { x: width - 1, y: height >> 1 },
  { x: width >> 1, y: height - 1 },
  { x: 0, y: height >> 1 },
];

// Carve alternating cells and the passages between them into the spike floor.
export function spikeMaze() {
  const floor = Array.from({ length: height }, () =>
    Array<boolean>(width).fill(false)
  );
  function carve(x: number, y: number) {
    floor[y][x] = true;
    for (const side of shuffle([...orientations])) {
      const d = orientationPoints[side];
      const nx = x + 2 * d.x,
        ny = y + 2 * d.y;
      if (floor[ny]?.[nx] !== false) continue;
      floor[y + d.y][x + d.x] = true;
      carve(nx, ny);
    }
  }
  carve(1, 1);
  return floor;
}

// Count moves only from places where the skater can stop and change direction.
export function slideDistances(
  rocks: boolean[][],
  start: Point,
  stops: Point[]
) {
  const distances = new Map<number, number>([[start.y * width + start.x, 0]]);
  const stopsAt = new Set(stops.map(p => p.y * width + p.x));
  const queue = [start];
  for (let i = 0; i < queue.length; i++) {
    const p = queue[i];
    for (const step of Object.values(orientationPoints)) {
      let { x, y } = p;
      while (rocks[y + step.y]?.[x + step.x] === false) {
        x += step.x;
        y += step.y;
        if (stopsAt.has(y * width + x)) break;
      }
      const id = y * width + x;
      if (distances.has(id)) continue;
      distances.set(id, distances.get(p.y * width + p.x)! + 1);
      queue.push({ x, y });
    }
  }
  return distances;
}

// This board also works if the generator exhausts its random layouts.
const fallback = [
  "#...#.##.......#...",
  "......#.#.......#..",
  "#......##........#.",
  ".#.#.....##.......#",
  "....#.#....#......#",
  "..#.#............#.",
  "..#..##........#...",
  "....#.........#...#",
  "...#...#.#.....###.",
  ".......#....##.....",
  "....###...##......#",
];

export function iceCave(doors: Point[]) {
  const corners = [
    { x: choice(0, width - 1), y: choice(0, height - 1) },
  ];
  corners.push({ x: width - 1 - corners[0].x, y: height - 1 - corners[0].y });
  const pads = corners.map(({ x, y }) => {
    const dx = x ? -1 : 1, dy = y ? -1 : 1;
    return [{ x, y }, { x: x + dx, y }, { x, y: y + dy }, { x: x + dx, y: y + dy }];
  });
  const dry = [...landings, ...pads.flat()];
  const stops = [...doors, ...pads.map(pad => pad[3])];
  for (let attempt = 0; attempt < 32; attempt++) {
    const rocks = Array.from({ length: height }, (_, y) =>
      Array.from({ length: width }, (_, x) =>
        !dry.some(p => p.x === x && p.y === y) && Math.random() < 0.20
      )
    );
    for (const p of corners) rocks[p.y][p.x] = true;
    if (stops.every((start, i) => {
      const distances = slideDistances(rocks, start, dry);
      return stops.every((end, j) => i === j ||
        (distances.get(end.y * width + end.x) ?? 0) >= (i < doors.length && j < doors.length ? 4 : 6)
      );
    })) return { rocks, dry, corners };
  }
  const rocks = fallback.map(row => [...row].map(c => c === "#"));
  if (corners[0].x) rocks.forEach(row => row.reverse());
  if (corners[0].y) rocks.reverse();
  return { rocks, dry, corners };
}
