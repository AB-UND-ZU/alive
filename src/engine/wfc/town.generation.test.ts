import "../index";
import { townSize } from "../../game/levels/island/areas";
import { seedRandom } from "../../testing/env";
import generateTown from "./town";
import { WaveFunctionCollapse } from "./wfc";

it.each([
  [2018, 3],
  [2313, 3],
  [7, 4],
])("spaces the houses on the first layout for seed %i", (seed, count) => {
  seedRandom(seed);
  const solve = jest.spyOn(WaveFunctionCollapse.prototype, "generate");
  try {
    const town = generateTown(townSize.x, townSize.y);
    expect(town.houses).toHaveLength(count);
    const buildings = town.houses.map(({ position }) => ({
      ...position,
      width: 7,
      height: 5,
    }));
    buildings.push({ ...town.inn, width: 3, height: 3 });
    for (const [i, a] of buildings.entries()) {
      for (const b of buildings.slice(i + 1)) {
        const gapX = Math.abs(a.x - b.x) - (a.width + b.width) / 2;
        const gapY = Math.abs(a.y - b.y) - (a.height + b.height) / 2;
        expect(Math.max(gapX, gapY)).toBeGreaterThanOrEqual(2);
      }
    }
    expect(solve).toHaveBeenCalledTimes(1);
  } finally {
    solve.mockRestore();
  }
});
