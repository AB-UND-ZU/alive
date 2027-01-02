import { Position } from "../../../engine/components/position";
import {
  add,
  choice,
  combine,
  normalize,
  range,
  shuffle,
  signedDistance,
} from "../../math/std";
import { roomSize } from "../tutorial/areas";

export const giantSize = { x: 2 * roomSize.x - 1, y: 2 * roomSize.y - 1 };
export const giantRatio = (giantSize.y - 1) / (giantSize.x - 1);
export const giantRingRadii = [4, 7, 10] as const;
export const isInsideGiantArena = (center: Position, point: Position) =>
  Math.abs(point.x - center.x) <= (giantSize.x - 1) / 2 &&
  Math.abs(point.y - center.y) <= (giantSize.y - 1) / 2;

export const combatKinds = [
  "diamonds",
  "flowers",
  "knock",
  "golems",
  "bandits",
  "miniboss",
  "miniboss2",
] as const;
export const biomeRooms = ["desert", "ocean", "jungle"] as const;
export type GlacierRoomKind =
  | (typeof biomeRooms)[number]
  | (typeof combatKinds)[number]
  | "giant"
  | "start"
  | "reward"
  | "workshop"
  | "spikes"
  | "ice"
  | "discs";
export type GlacierRoom = {
  kind: GlacierRoomKind;
  center: Position;
  doors: Position[]; // towards spawn first; the optional gold door is last
  keyChest?: number;
  goldObjective?: "trees" | "lake" | "mountain" | "golem";
  discLanes?: {
    castable: number;
    towers: { id: number; target: Position; phase: number }[];
    lastTick?: number;
  };
  hazards?: {
    caster: number;
    spikes: number[];
    lastTick?: number;
  };
};
export const isInsideGlacierRoom = (room: GlacierRoom, point: Position) => {
  const scale = room.kind === "giant" ? 1 : 0.5;
  return Math.abs(point.x - room.center.x) < roomSize.x * scale &&
    Math.abs(point.y - room.center.y) < roomSize.y * scale;
};

const columns = 3;
const rows = 5;
export const glacierSize = columns * roomSize.x;
// The Giant occupies columns 0–1 of rows 1–2. Its entrance faces row 3.
const cells = range(0, columns * rows - 1).filter(i => ![3, 4, 6, 7].includes(i));
function chooseFromBoth(count: number, first: readonly GlacierRoomKind[], second: readonly GlacierRoomKind[]) {
  const [a, ...restA] = shuffle([...first]);
  const [b, ...restB] = shuffle([...second]);
  return [a, b, ...shuffle([...restA, ...restB]).slice(0, count - 2)];
}

export function doorDirection(room: GlacierRoom, door: Position) {
  const dx = signedDistance(room.center.x, door.x, glacierSize);
  const dy = signedDistance(room.center.y, door.y, glacierSize);
  return Math.abs(dx) / roomSize.x > Math.abs(dy) / roomSize.y
    ? { x: Math.sign(dx), y: 0 }
    : { x: 0, y: Math.sign(dy) };
}

export function doorChest(room: GlacierRoom, door: Position, side = 1) {
  const { x, y } = doorDirection(room, door);
  return combine(glacierSize, door, { x: -x - side * y, y: -y + side * x });
}

const centerOf = (cell: number) => ({
  x: ((cell % columns) + 0.5) * roomSize.x,
  y: (Math.floor(cell / columns) + 0.5) * roomSize.y,
});

function neighbors(cell: number) {
  const x = cell % columns,
    y = Math.floor(cell / columns);
  return [
    y * columns + normalize(x - 1, columns),
    y * columns + normalize(x + 1, columns),
    normalize(y - 1, rows) * columns + x,
    normalize(y + 1, rows) * columns + x,
  ].filter(i => cells.includes(i));
}

function sharedDoor(a: number, b: number) {
  const from = centerOf(a),
    to = centerOf(b);
  return combine(glacierSize, from, {
    x: signedDistance(from.x, to.x, glacierSize) / 2,
    y: signedDistance(from.y, to.y, glacierSize) / 2,
  });
}

function tryRooms(selected: GlacierRoomKind[], fallback = false): GlacierRoom[] | undefined {
  const links: number[][] = Array.from({ length: columns * rows }, () => []);
  const join = (a: number, b: number) => {
    links[a].push(b);
    links[b].push(a);
  };
  if (fallback) {
    const route = [0, 12, 14, 2, 5, 8, 11, 9, 10];
    route.slice(1).forEach((cell, i) => join(route[i], cell));
    join(14, 13);
    join(2, 1);
  } else {
    const grow = (cell: number) => {
      for (const next of shuffle(neighbors(cell))) {
        if (links[next].length || links[cell].length === 3) continue;
        join(cell, next);
        grow(next);
      }
    };
    grow(choice(...cells));
    if (cells.some((i) => !links[i].length)) return;
    if (!cells.some(i => links[i].some(j => sharedDoor(i, j).x === 0)) ||
        !cells.some(i => links[i].some(j => sharedDoor(i, j).y === 0)))
      return;
  }

  const leaves = shuffle(cells.filter((i) => links[i].length === 1));
  for (const start of leaves) {
    const order = [start],
      parent: number[] = [],
      depth: number[] = [];
    depth[start] = 0;
    for (const cell of order) {
      for (const next of links[cell].filter((i) => i !== parent[cell])) {
        order.push(next);
        parent[next] = cell;
        depth[next] = depth[cell] + 1;
      }
    }
    const approach = [9, 10].find(i => depth[i] >= 4 && links[i].length === 1);
    if (approach === undefined) continue;
    const reward = leaves.find(i => i !== start && i !== approach && parent[i] !== start);
    if (reward === undefined) continue;
    const goldDoorRoom = parent[reward];
    const roles = new Map<number, GlacierRoomKind>([
      [start, "start"], [reward, "reward"],
    ]);
    const passages = shuffle(cells.filter(i => links[i].length === 2));
    if (selected.includes("discs")) {
      const straight = passages.find(i => {
        const [a, b] = links[i].map(centerOf);
        return a.x === b.x || a.y === b.y;
      });
      if (straight === undefined) continue;
      roles.set(straight, "discs");
    }
    const puzzles = selected.filter(kind => kind === "ice" || kind === "spikes");
    const freePassages = passages.filter(i => !roles.has(i));
    if (freePassages.length < puzzles.length) continue;
    puzzles.forEach((kind, index) => roles.set(freePassages[index], kind));

    const guardians = selected.filter(kind => ["diamonds", "flowers", "knock", "golems"].includes(kind));
    const eligible = cells.filter(i => !roles.has(i) && i !== goldDoorRoom);
    if (!eligible.length) continue;
    const donor = choice(...eligible);
    const guardian = choice(...guardians);
    roles.set(donor, guardian);
    const pool: GlacierRoomKind[] = ["workshop", ...selected];
    const assigned = new Set(roles.values());
    const others = shuffle(pool.filter(kind => !assigned.has(kind)));
    const entry = add(centerOf(approach), { x: 0, y: -roomSize.y / 2 });
    const rooms: GlacierRoom[] = order.map((i) => {
      const destinations = links[i].filter(
        (j) => j !== parent[i] && j !== reward
      );
      if (parent[i] !== undefined) destinations.unshift(parent[i]);
      if (i === goldDoorRoom) destinations.push(reward);
      return {
        kind: roles.get(i) ?? others.pop()!,
        center: centerOf(i),
        doors: [...destinations.map(j => sharedDoor(i, j)), ...(i === approach ? [entry] : [])],
        ...(i === donor && {
          goldObjective: guardian === "golems" ? "golem" as const : choice<NonNullable<GlacierRoom["goldObjective"]>>(
            "trees",
            "lake",
            "mountain",
            "golem"
          ),
        }),
      };
    });
    rooms.push({ kind: "giant", center: { x: roomSize.x, y: 2 * roomSize.y }, doors: [entry] });
    return rooms;
  }
}

export function generateGlacierRooms(): GlacierRoom[] {
  const selected: GlacierRoomKind[] = [
    choice("miniboss", "miniboss2"),
    ...chooseFromBoth(4, ["ice", "spikes", "discs"], biomeRooms),
    ...chooseFromBoth(3, ["diamonds", "flowers", "bandits"], ["knock", "golems"]),
  ];
  for (let attempt = 0; attempt < 50; attempt++) {
    const rooms = tryRooms(selected);
    if (rooms) return rooms;
  }
  return tryRooms(selected, true)!;
}
