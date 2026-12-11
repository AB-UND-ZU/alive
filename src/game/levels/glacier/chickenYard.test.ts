import { orientationPoints, orientations } from "../../../engine/components/orientable";
import { createAreaWorld } from "../../../testing/harness";
import { plantChickenYard } from "./chickenYard";

it("gives every chicken-yard path a gate and keeps the approaches clear", () => {
  const world = createAreaWorld("|♀|", { size: 60 });
  const level = world.metadata.gameEntity.LEVEL;
  const center = { x: 30, y: 30 };
  const doorSets = orientations.flatMap((side, i) => [
    [side],
    ...orientations.slice(i + 1).map(other => [side, other]),
    orientations.filter(other => other !== side),
  ]);
  for (const directions of doorSets) {
    const sides = directions.map(side => orientationPoints[side]);
    const doors = sides.map(d => ({ x: center.x + d.x * 10, y: center.y + d.y * 6 }));
    plantChickenYard(world, { kind: "miniboss2", center, doors });
    const cell = (x: number, y: number) => level.cells[center.x + x][center.y + y];
    const yard = level.cells.slice(center.x - 9, center.x + 10)
      .flatMap(column => column.slice(center.y - 5, center.y + 6));
    const count = Math.max(2, sides.length);
    expect(yard.filter(cell => cell === "fence")).toHaveLength(24 - count);
    expect(yard.filter(cell => cell === "fence_door_path")).toHaveLength(count);
    expect(yard.filter(cell => cell === "air").length).toBeGreaterThanOrEqual(20);
    for (const d of sides) {
      const gate = d.x ? 4 : 2;
      const path = Array.from({ length: d.x ? 10 : 6 }, (_, i) => cell(i * d.x, i * d.y));
      expect(path.slice(gate + 1).every(cell => cell === "path")).toBe(true);
    }
    const expectedGates = sides.length === 1
      ? [sides[0], { x: -sides[0].x, y: -sides[0].y }]
      : sides;
    expect(expectedGates.every(d => cell(4 * d.x, 2 * d.y) === "fence_door_path")).toBe(true);
    for (let x = -3; x <= 3; x++)
      for (let y = -1; y <= 1; y++) expect(cell(x, y)).not.toBe("path");
    expect(cell(0, 0)).toBe("air");
    expect(level.objects[center.x][center.y]).toEqual(["iron_key"]);
  }
});
