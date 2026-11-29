import { act, findInArea, step } from "../../testing/harness";
import { setupTools, getResource, workUntilDepleted } from "./helpers";
import { getDrops } from "../combat/helpers";
import { getConstruction } from "../../game/balancing/building";
import { getHarvestTarget } from "../../engine/systems/harvest";

it.each([
  ["bench", "axe", 21],
  ["kettle", "pickaxe", 31],
  ["anvil", "pickaxe", 41],
] as const)(
  "dismantles the %s and returns its building materials",
  (cell, tool, effort) => {
    const area = "|       |\n| ♀S    |\n|       |";
    const { world, hero } = setupTools(
      area,
      [{ tool, material: "iron", amount: 1 }],
      { S: cell }
    );
    const target = getResource(world, findInArea(area, "S"))!;
    expect(target.HARVESTABLE.maximum).toBe(effort);
    expect(
      getHarvestTarget(
        world,
        hero,
        {
          ITEM: {
            tool: tool === "axe" ? "pickaxe" : "axe",
            carrier: 0,
            bound: false,
            amount: 1,
          },
        },
        "right"
      )
    ).toBeUndefined();
    act(world, "skill");
    workUntilDepleted(world, "right", target);
    step(world, 120);
    expect(world.getEntities(["HARVESTABLE"])).not.toContain(target);
    const loot = getDrops(world).map(
      ({ item: { bound, carrier, ...item } }) => item
    );
    expect(loot).toHaveLength(getConstruction(cell).parts.length);
    expect(loot).toEqual(expect.arrayContaining(getConstruction(cell).parts));
  }
);
