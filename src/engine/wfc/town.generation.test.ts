import "../index";
import { townSize } from "../../game/levels/island/areas";
import { seedRandom } from "../../testing/env";
import generateTown from "./town";
import { WaveFunctionCollapse } from "./wfc";

it.each([2018, 2313])("builds all three resident houses on the first layout for seed %i", (seed) => {
  seedRandom(seed);
  const solve = jest.spyOn(WaveFunctionCollapse.prototype, "generate");
  try {
    const town = generateTown(townSize.x, townSize.y);
    expect(town.houses.length).toBeGreaterThanOrEqual(3);
    expect(solve).toHaveBeenCalledTimes(1);
  } finally {
    solve.mockRestore();
  }
});
