import * as simulation from "../../engine/simulation";
import { saveAndLoad } from "../../testing/saves";
import { TAMEABLE } from "../../engine/components/tameable";
import { BELONGABLE } from "../../engine/components/belongable";
import {
  act,
  advanceUntil,
  assertHero,
  countItems,
  getItems,
  holdMove,
  step,
} from "../../testing/harness";
import { getBumpMotion, sampleMotion } from "../../engine/motion";
import { playedSounds } from "../../testing/env";
import { World } from "../../engine";
import { BAITABLE } from "../../engine/components/baitable";
import { CONDITIONABLE } from "../../engine/components/conditionable";
import { HOOKABLE } from "../../engine/components/hookable";
import { POSITION } from "../../engine/components/position";
import { registerEntity } from "../../engine/systems/map";
import { createCell } from "../../bindings/creation";
import { applySnow, isSnowy } from "../../engine/systems/freeze";
import { fishingDistributionLevels } from "../../game/balancing/fishing";
import { getEquipmentStats } from "../../game/balancing/equipment";
import { collectLoot, holdUntil, setupTools } from "./helpers";

const woodHook = { tool: "hook", material: "wood", amount: 1 } as const;
const worms = { stackable: "worm", amount: 2 } as const;

// ♀ hero on the shore of a deep lake, █ mountain
const lake = `
|≈≈≈≈≈≈≈≈≈≈≈≈|
|≈≈≈≈≈≈≈≈≈≈≈≈|
|≈≈≈≈≈≈≈≈≈≈≈≈|
|≈≈≈≈≈≈≈≈≈≈≈≈|
|≈≈≈≈≈≈≈≈≈≈≈≈|
|♀ ≈≈≈≈≈≈≈≈≈≈|
|≈≈≈≈≈≈≈≈≈≈≈≈|
|≈≈≈≈≈≈≈≈≈≈≈≈|
|≈≈≈≈≈≈≈≈≈≈≈≈|
|≈≈≈≈≈≈≈≈≈≈≈≈|
|≈≈≈≈≈≈≈≈≈≈≈≈|
|≈≈≈≈≈≈≈≈≈≈≈≈|
`;

const getBait = (world: World) => world.getEntities([BAITABLE, POSITION])[0];

/** Fish only spawn from habitats below the water surface. */
const addHabitat = (world: World, position: { x: number; y: number }) =>
  createCell(world, position, "habitat", "hidden", false).all.forEach(
    (entity) => registerEntity(world, entity)
  );

const cast = (world: World) => {
  const hero = world.assertComponents(assertHero(world), [CONDITIONABLE]);
  act(world, "skill");
  holdUntil(world, "right", () => !!hero[CONDITIONABLE].hook?.orientation);
  advanceUntil(world, () => !!getBait(world), 2000);
};

describe("hook", () => {
  it("keeps the recovery turn of an empty habitat across a reload", () => {
    const { world } = setupTools(lake, []);
    addHabitat(world, { x: 4, y: 5 });
    const [habitat] = world.getEntities(["FISHABLE"]);
    habitat.FISHABLE.population = 0;
    const roll = jest.spyOn(simulation, "decisionDraw").mockReturnValue(0.012);
    try {
      const generation = world.metadata.gameEntity.RENDERABLE.generation;
      advanceUntil(world, () => world.metadata.gameEntity.RENDERABLE.generation > generation);
      const loaded = saveAndLoad(world);
      const [stock] = loaded.getEntities(["FISHABLE"]);
      roll.mockReturnValue(0);
      const turn = () => loaded.metadata.gameEntity.RENDERABLE.generation;
      advanceUntil(loaded, () => turn() === generation + 2);
      expect(stock.FISHABLE.population).toBe(0);
      advanceUntil(loaded, () => turn() === generation + 3);
      expect(stock.FISHABLE.population).toBeGreaterThan(0);
    } finally {
      roll.mockRestore();
    }
  });

  it.each([[0, 1], [0.8, 2], [0.95, 3]])(
    "starts a habitat at the weighted population %s → %s",
    (roll, population) => {
      const { world } = setupTools(lake, []);
      const rng = jest.spyOn(Math, "random").mockReturnValueOnce(0).mockReturnValueOnce(roll);
      try {
        addHabitat(world, { x: 4, y: 5 });
      } finally {
        rng.mockRestore();
      }
      expect(world.getEntities(["FISHABLE"]).map(habitat => habitat.FISHABLE.population))
        .toContain(population);
    }
  );

  it("clears snow before choosing a fishing direction", () => {
    const { world, hero } = setupTools(lake, [woodHook, worms]);
    const shore = { x: 1, y: 5 };
    applySnow(world, shore);
    step(world);
    expect(isSnowy(world, shore)).toBe(true);
    act(world, "skill");
    holdUntil(world, "right", () => !isSnowy(world, shore));
    expect(hero[CONDITIONABLE].hook?.orientation).toBeUndefined();
  });

  it("needs a worm as bait", () => {
    const { world, hero } = setupTools(lake, [woodHook]);

    act(world, "skill");

    expect(hero[CONDITIONABLE].hook).toBeUndefined();
    expect(playedSounds).toContain("deny");
  });

  it("takes a worm when readying the hook and returns it when stowed", () => {
    const { world, hero } = setupTools(lake, [woodHook, worms]);

    act(world, "skill");

    expect(hero[CONDITIONABLE].hook).toMatchObject({
      modifier: getEquipmentStats(woodHook).range,
    });
    expect(countItems(world, hero, { stackable: "worm" })).toBe(1);

    act(world, "skill");

    expect(hero[CONDITIONABLE].hook).toBeUndefined();
    expect(countItems(world, hero, { stackable: "worm" })).toBe(2);
  });

  it.each(["held", "released"])("waits for a new casting direction after %s movement", (movement) => {
    const { world, hero } = setupTools(lake, [woodHook, worms]);
    holdMove(world, ["right"]);
    if (movement === "released") holdMove(world, []);

    act(world, "skill");
    step(world, 45);
    expect(hero[CONDITIONABLE].hook).toBeDefined();
    expect(hero[CONDITIONABLE].hook?.orientation).toBeUndefined();
    expect(getBait(world)).toBeUndefined();

    holdUntil(world, "up", () => !!hero[CONDITIONABLE].hook?.orientation);
    expect(hero[CONDITIONABLE].hook?.orientation).toBe("up");
  });

  it("casts the bait in the pressed direction up to the hook range", () => {
    const { world, hero } = setupTools(lake, [woodHook, worms]);
    const { range } = getEquipmentStats(woodHook);

    cast(world);

    expect(hero[POSITION]).toEqual({ x: 0, y: 5 });
    expect(getBait(world)[POSITION]).toEqual({ x: range, y: 5 });
  });

  it("stops the line in front of an obstacle", () => {
    const { world } = setupTools(
      `
|        |
|♀  █    |
|        |
`,
      [woodHook, worms]
    );

    cast(world);

    expect(getBait(world)[POSITION]).toEqual({ x: 2, y: 1 });
  });

  it("loses the worm when reeling in without a bite", () => {
    const { world, hero } = setupTools(lake, [woodHook, worms]);

    cast(world);
    step(world, 30);
    act(world, "skill");
    advanceUntil(world, () => !hero[CONDITIONABLE].hook, 3000);

    expect(getBait(world)).toBeUndefined();
    expect(countItems(world, hero, { stackable: "worm" })).toBe(1);
  });

  it("releases a previous reel when a fish takes a new bait", () => {
    const { world, hero } = setupTools(lake, [woodHook, worms]);
    cast(world);
    holdMove(world, []);
    const bait = getBait(world);
    const catchables = createCell(world, bait[POSITION], "water_fish", "visible", false);
    catchables.all.forEach((entity) => registerEntity(world, entity));
    const fish = world.assertComponents(catchables.cell, [HOOKABLE]);
    fish[HOOKABLE].catching = world.getEntityId(hero);

    advanceUntil(world, () => fish[HOOKABLE].hooked === world.getEntityId(bait), 2000);

    expect(fish[HOOKABLE].catching).toBeUndefined();
  });

  it.each([false, true])("reels in a fish from a habitat near the bait (collecting pet nearby: %s)", (withPet) => {
    const { world, hero } = setupTools(lake, [woodHook, worms]);
    addHabitat(world, { x: 7, y: 5 });
    if (withPet) {
      const created = createCell(world, { x: 3, y: 4 }, "pet", "visible", false);
      const pet = world.assertComponents(created.cell, [TAMEABLE, BELONGABLE]);
      pet[TAMEABLE].owner = world.getEntityId(hero);
      pet[TAMEABLE].skills = ["collect"];
      pet[TAMEABLE].attributes = {};
      pet[BELONGABLE].faction = "settler";
      created.all.forEach(entity => registerEntity(world, entity));
    }

    cast(world);
    holdMove(world, []);
    advanceUntil(
      world,
      () =>
        world
          .getEntities([HOOKABLE])
          .some((entity) => entity[HOOKABLE].hooked !== undefined),
      30000
    );
    expect(playedSounds).toContain("fish");
    const bump = getBumpMotion(getBait(world))!;
    expect(bump).toBeDefined();
    expect(sampleMotion(bump, bump.startedAt).y).toBeCloseTo(0.225);

    act(world, "skill");
    advanceUntil(world, () => !hero[CONDITIONABLE].hook, 3000);
    collectLoot(world, "right", { x: 1, y: 5 });

    const catchable = fishingDistributionLevels[
      getEquipmentStats(woodHook).fishing
    ].map(([, fish]) => fish.stackable);
    const caught = getItems(world, hero).filter((item) =>
      catchable.includes(item.stackable)
    );
    expect(caught).toEqual([expect.objectContaining({ amount: 1 })]);
  });
  it("lets a hooked fish escape when not reeled in quickly", () => {
    const { world, hero } = setupTools(lake, [woodHook, worms]);
    addHabitat(world, { x: 7, y: 5 });

    cast(world);
    holdMove(world, []);
    const isHooked = () =>
      world
        .getEntities([HOOKABLE])
        .some((entity) => entity[HOOKABLE].hooked !== undefined);
    advanceUntil(world, isHooked, 30000);
    advanceUntil(world, () => !isHooked(), 3000);
    step(world, 30);

    expect(getBait(world)[BAITABLE].caught).toBeUndefined();
    expect(playedSounds).toContain("escape");

    act(world, "skill");
    advanceUntil(world, () => !hero[CONDITIONABLE].hook, 3000);
    step(world, 30);

    expect(getBait(world)).toBeUndefined();
    expect(countItems(world, hero, { stackable: "worm" })).toBe(1);
    const catchable = fishingDistributionLevels[
      getEquipmentStats(woodHook).fishing
    ].map(([, fish]) => fish.stackable);
    expect(
      getItems(world, hero).filter((item) => catchable.includes(item.stackable))
    ).toEqual([]);
  });
});
