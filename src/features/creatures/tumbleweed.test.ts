import { playedSounds } from "../../testing/env";
import { World } from "../../engine";
import { BEHAVIOUR, Pattern } from "../../engine/components/behaviour";
import { FOG } from "../../engine/components/fog";
import { LEVEL } from "../../engine/components/level";
import { LOCKABLE } from "../../engine/components/lockable";
import { POSITION } from "../../engine/components/position";
import { STATS } from "../../engine/components/stats";
import { TypedEntity } from "../../engine/entities";
import { createMatrix } from "../../game/math/matrix";
import { openDoor } from "../../engine/systems/trigger";
import { advanceUntil, findEntityAt } from "../../testing/harness";
import * as simulation from "../../engine/simulation";
import { saveAndLoad } from "../../testing/saves";
import { advanceTicks, createCreatureWorld, trace } from "./helpers";

const desertWidth = 10;

const setup = (
  area: string,
  legend?: Parameters<typeof createCreatureWorld>[1]
) => {
  const { world } = createCreatureWorld(area, legend);
  const level = world.metadata.gameEntity[LEVEL];
  level.biomes = createMatrix(level.size, level.size, "jungle");
  for (let x = 0; x < desertWidth; x += 1) {
    for (let y = 0; y < level.size; y += 1) level.biomes[x][y] = "desert";
  }
  return world;
};

const getTumbleweeds = (world: World) =>
  world
    .getEntities([BEHAVIOUR, POSITION, STATS, FOG])
    .filter((entity) =>
      entity[BEHAVIOUR].patterns.some(
        (pattern: Pattern) => pattern.name === "tumbleweed"
      )
    ) as TypedEntity<"BEHAVIOUR" | "POSITION" | "STATS" | "FOG">[];

describe("tumbleweed", () => {
  it("rolls east across the desert", () => {
    const world = setup(`
|          |
| ø        |
|          |
|♀         |
`);
    const [tumbleweed] = getTumbleweeds(world);

    const positions = trace(world, 12, () => ({ ...tumbleweed[POSITION] }));

    expect(playedSounds).toContain("tumbleweed");
    expect(positions.every(({ y }) => y === 1)).toBe(true);
    expect(Math.max(...positions.map(({ x }) => x))).toBeGreaterThan(3);
    expect(
      positions.slice(1).every(({ x }, index) => x >= positions[index].x)
    ).toBe(true);
  });

  it("vanishes at the desert edge and rolls back in healed from the west", () => {
    const world = setup(`
|          |
|       ø  |
|          |
|♀         |
`);
    const [tumbleweed] = getTumbleweeds(world);
    tumbleweed[STATS].hp = 1;

    const size = world.metadata.gameEntity[LEVEL].size;

    advanceUntil(world, () => tumbleweed[POSITION].x === desertWidth, 10000);
    expect(tumbleweed[FOG].visibility).toBe("hidden");

    advanceUntil(world, () => tumbleweed[POSITION].x === size - 1, 3000);
    expect(tumbleweed[STATS].hp).toBe(tumbleweed[STATS].maxHp);

    advanceUntil(world, () => tumbleweed[POSITION].x === 0, 5000);
    expect(tumbleweed[POSITION].y).toBe(1);
  });

  it("keeps the chosen reappearance turn after a reload", () => {
    const world = setup("|♀       ø |");
    const [weed] = getTumbleweeds(world);
    advanceUntil(world, () => weed.POSITION.x === desertWidth);
    const roll = jest.spyOn(simulation, "decisionDraw").mockReturnValue(0.5);
    try {
      advanceTicks(world, 1);
      const loaded = saveAndLoad(world);
      const [waiting] = getTumbleweeds(loaded);
      roll.mockReturnValue(0);
      advanceTicks(loaded, 2);
      expect(waiting.FOG.fixed).toBe(true);
      advanceTicks(loaded, 1);
      expect(waiting.FOG.fixed).toBe(false);
    } finally {
      roll.mockRestore();
    }
  });

  it.each(["fence_door", "palisade_door_path"])(
    "rolls again between closed %s gates and passes through an open gate",
    (gate) => {
      const world = setup(
        `
|          |
|D ø    D  |
|          |
|♀         |
`,
        { D: gate }
      );
      const [tumbleweed] = getTumbleweeds(world);
      const eastGate = findEntityAt(world, { x: 7, y: 1 }, [LOCKABLE])!;

      advanceUntil(world, () => tumbleweed[POSITION].x === 7, 10000);
      expect(tumbleweed[FOG].visibility).toBe("hidden");

      advanceUntil(world, () => tumbleweed[POSITION].x === 0, 3000);
      advanceUntil(world, () => tumbleweed[POSITION].x === 1, 5000);
      expect(tumbleweed[POSITION].y).toBe(1);
      expect(eastGate[LOCKABLE].locked).toBe(true);

      openDoor(world, eastGate);
      advanceUntil(world, () => tumbleweed[POSITION].x === 8, 5000);
    }
  );

  it("never rolls into another visible tumbleweed", () => {
    const world = setup(`
|          |
|   øø█    |
|          |
|♀         |
`);
    const [first, second] = getTumbleweeds(world).sort(
      (left, right) => left[POSITION].x - right[POSITION].x
    );

    const overlaps = trace(
      world,
      16,
      () =>
        first[FOG].visibility === "visible" &&
        second[FOG].visibility === "visible" &&
        first[POSITION].x === second[POSITION].x &&
        first[POSITION].y === second[POSITION].y
    );

    expect(overlaps).not.toContain(true);
  });
});
