import "../../../engine";
import { seedRandom } from "../../../testing/env";
import { iterateMatrix } from "../../math/matrix";
import * as path from "../../math/path";
import { pixelCircle } from "../../math/tracing";
import { Point } from "../../math/std";
import {
  createIglooClearing,
  generateIgloo,
  generateIglooVillage,
  iglooRadius,
} from "./igloos";

const villageAt = (direction: Point) =>
  generateIglooVillage(createIglooClearing(direction));

it.each([
  [4, 1],
  [7, 1],
  [8, 1],
  [9, 2],
  [12, 2],
  [13, 3],
  [17, 4],
])(
  "rounds both ends of a %i-cell roof and places a wood frame inside the wall",
  (width, rounded) => {
    const igloo = generateIgloo(width, 3, width - 3);
    expect(igloo.map((col) => col[0])).toEqual([
      "igloo_roof_left_up",
      ...Array(rounded).fill("igloo_roof_up"),
      ...Array(width - 2 - rounded * 2).fill("igloo_roof"),
      ...Array(rounded).fill("igloo_roof_up"),
      "igloo_roof_up_right",
    ]);
    expect(igloo[width - 2][2]).toBe("wood_frame");
    expect(generateIgloo(width, 4, 0)[1][3]).toBe("wood_frame");
  }
);

it("connects all five igloos and the glacier-facing opening to the village center", () => {
  let filled = 0,
    pots = 0,
    wood = 0,
    boxes = 0;
  for (let seed = 0; seed < 400; seed++) {
    seedRandom(seed);
    const angle = (seed * Math.PI) / 64;
    const clearing = createIglooClearing({
      x: Math.cos(angle),
      y: Math.sin(angle),
    });
    const { matrix, objects, center, plaza, gate, houses, guards } =
      generateIglooVillage(clearing);
    const boardwalk = matrix.map((col) =>
      col.map((cell) =>
        Number(cell === "jetty_horizontal" || cell === "jetty_vertical")
      )
    );
    expect(boardwalk[plaza.x][plaza.y]).toBe(1);
    const fence = pixelCircle(center, iglooRadius);
    for (const point of fence) {
      const inGate = point.x === gate.x && point.y === gate.y;
      expect(objects[point.x][point.y]).toBe(inGate ? "palisade_door" : "rock");
      expect(matrix[point.x][point.y]).toBe("sand");
    }
    expect(houses.map((house) => house.npc).sort()).toEqual([
      "supplies",
      "waterChief",
      "waterDruid",
      "waterSmith",
      "waterTrader",
    ]);
    const traderDoor = houses.find(
      (house) => house.npc === "waterTrader"
    )!.entrance;
    const signs: Point[] = [];
    iterateMatrix(objects, (x, y, obj) => {
      if (obj === "help_sign") signs.push({ x, y });
    });
    expect(signs).toHaveLength(1);
    const [sign] = signs;
    expect(matrix[sign.x][sign.y]).toBe("rubble");
    expect(sign.y).toBeGreaterThan(traderDoor.y);
    expect(
      Math.max(Math.abs(sign.x - traderDoor.x), sign.y - traderDoor.y)
    ).toBeGreaterThan(2);
    const store = houses.find((house) => house.npc === "supplies")!;
    const supplies = objects
      .slice(store.topLeft.x, store.bottomRight.x + 1)
      .flatMap((col) =>
        col.slice(store.topLeft.y, store.bottomRight.y + 1).filter(Boolean)
      );
    expect(supplies.filter((cell) => cell === "goldChest")).toHaveLength(1);
    filled += supplies.length - 1;
    pots += supplies.filter((cell) => cell === "pot").length;
    wood += supplies.filter((cell) => cell === "woodChest").length;
    boxes += supplies.filter((cell) => cell === "box").length;

    const chief = houses.find((house) => house.npc === "waterChief")!;
    const { x: left, y: top } = chief.topLeft;
    const { x: right, y: bottom } = chief.bottomRight;
    expect([left, right]).toContain(chief.resident.x);
    expect(chief.resident.y).toBe(top);
    expect(objects[chief.resident.x][top]).toBeUndefined();
    const table = chief.resident.x === left ? left + 1 : right - 1;
    expect(
      objects.slice(table - 1, table + 2).map((col) => col[bottom])
    ).toEqual(["chair_left", "table", "chair_right"]);
    const beds = chief.resident.x === left ? right - 1 : left + 1;
    expect(Math.abs(beds - chief.entrance.x)).toBeGreaterThan(1);
    expect(bottom - top + 1).toBe(3);
    const bed = chief.resident.x === left ? "bed_left" : "bed_right";
    expect(objects[beds].slice(top, bottom + 1)).toEqual([bed, bed, bed]);

    for (const house of houses) {
      const { entrance, resident, station, topLeft, bottomRight } = house;
      expect(objects[entrance.x][bottomRight.y]).toBeUndefined();
      const doorstep = { x: entrance.x, y: entrance.y + 1 };
      expect([
        plaza,
        ...path.findPathSimple(boardwalk, plaza, doorstep),
      ]).toContainEqual(doorstep);
      expect(matrix[entrance.x][entrance.y]).toBe("wood_frame");
      if (house === store || house === chief) continue;
      expect(bottomRight).toEqual({ x: topLeft.x + 3, y: topLeft.y });
      expect([topLeft.x + 1, topLeft.x + 2]).toContain(entrance.x);
      expect([resident, station]).toEqual(
        expect.arrayContaining([topLeft, bottomRight])
      );
      expect(objects[resident.x][resident.y]).toBeUndefined();
      expect(objects[station.x][station.y]).toBeUndefined();
    }
    expect(fence).toContainEqual(gate);
    const sides = guards.map((post) => {
      expect(matrix[post.x][post.y]).toBe("rubble");
      expect(objects[post.x][post.y]).toBeUndefined();
      return Math.sign(
        (post.x - gate.x) * (center.y - gate.y) -
          (post.y - gate.y) * (center.x - gate.x)
      );
    });
    expect(sides.sort()).toEqual([-1, 1]);
    expect(
      path.findPathSimple(boardwalk, plaza, clearing.inside)
    ).toContainEqual(clearing.inside);
  }
  // Each store has 16 random spots besides the gold chest and clear entry.
  const spots = 400 * 16;
  expect(Math.abs(filled / spots - 0.42)).toBeLessThan(0.03);
  expect(Math.abs(pots / spots - 0.14)).toBeLessThan(0.02);
  expect(Math.abs(wood / spots - 0.07)).toBeLessThan(0.02);
  expect(Math.abs(boxes / spots - 0.07)).toBeLessThan(0.02);
});

it("fits all five houses beside a diagonal opening in the nine-cell radius", () => {
  seedRandom(33678);
  const angle = (33678 * Math.PI) / 64;
  const village = villageAt({
    x: Math.cos(angle),
    y: Math.sin(angle),
  });
  expect(village.center.y - 1).toBe(9);
  expect(village.houses).toHaveLength(5);
});

it("prefers a gap below the front wall and allows crossing it", () => {
  const crossings = new Set<boolean>();
  for (let seed = 0; seed < 32; seed++) {
    seedRandom(seed);
    const { matrix } = villageAt({ x: 1, y: 0 });
    let crossed = false;
    iterateMatrix(matrix, (x, y, cell) => {
      if (cell?.startsWith("igloo_wall") || cell?.startsWith("igloo_basement")) {
        crossed ||= matrix[x][y + 1]?.startsWith("jetty_") ?? false;
      }
    });
    crossings.add(crossed);
  }
  expect(crossings).toEqual(new Set([false, true]));
});

it("retries a disconnected layout up to five times", () => {
  const route = jest.spyOn(path, "findPathSimple");
  try {
    route.mockReturnValueOnce([]);
    expect(villageAt({ x: 1, y: 0 }).houses).toHaveLength(5);
    route.mockClear().mockReturnValue([]);
    expect(() => villageAt({ x: 1, y: 0 })).toThrow(
      "Could not generate igloo village"
    );
    expect(route).toHaveBeenCalledTimes(5);
  } finally {
    route.mockRestore();
  }
});

it("plants open rubble with isolated grass and bushes, with items on about 30%", () => {
  let items = 0,
    planted = 0;
  for (let seed = 0; seed < 100; seed++) {
    seedRandom(seed);
    const { matrix, objects } = villageAt({ x: 0, y: 1 });
    const plants = matrix.flatMap((column, x) =>
      column.flatMap((cell, y) =>
        cell && ["grass", "bush", "flower", "berry"].includes(cell)
          ? [{ x, y, cell }]
          : []
      )
    );
    const rubble = matrix.flat().filter((cell) => cell === "rubble").length;
    expect(plants).toHaveLength(Math.round((rubble + plants.length) / 12));
    planted += plants.length;
    items += plants.filter(
      (p) => p.cell === "flower" || p.cell === "berry"
    ).length;
    for (const p of plants) {
      expect(objects[p.x][p.y]).toBeUndefined();
      expect(
        plants.filter(
          (q) => Math.abs(p.x - q.x) <= 1 && Math.abs(p.y - q.y) <= 1
        )
      ).toEqual([p]);
    }
  }
  expect(Math.abs(items / planted - 0.3)).toBeLessThan(0.04);
});
