import { assertIdentifierAndComponents } from "../../../engine/utils";
import { seedRandom } from "../../../testing/env";
import { createTestWorld } from "../../../testing/harness";
import { describeIslandSeeds } from "../../../testing/island";

describeIslandSeeds([9, 10]);

it("generates Fire Haven without restarting island seed 23", () => {
  const errors = jest.spyOn(console, "error").mockImplementation(() => {});
  try {
    seedRandom(23);
    const world = createTestWorld({ level: "LEVEL_ISLAND" });
    for (const resident of ["fireTrader", "fireSmith", "fireDruid"]) {
      assertIdentifierAndComponents(world, resident, ["POSITION"]);
    }
    expect(errors.mock.calls.filter(([message]) =>
      String(message).startsWith("Failed island generation")
    )).toEqual([]);
  } finally {
    errors.mockRestore();
  }
}, 120000);
