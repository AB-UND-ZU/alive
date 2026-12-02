import {
  act,
  advanceUntil,
  assertHero,
  countItems,
  findEntityAt,
  getEntitiesAt,
  GivenItem,
  step,
} from "../../testing/harness";
import { playedSounds } from "../../testing/env";
import { World } from "../../engine";
import { BUILDABLE } from "../../engine/components/buildable";
import { CONDITIONABLE } from "../../engine/components/conditionable";
import { IMMERSIBLE } from "../../engine/components/immersible";
import { MOUNTABLE } from "../../engine/components/mountable";
import { ORIENTABLE, Orientation } from "../../engine/components/orientable";
import { PLAYER } from "../../engine/components/player";
import { POSITION } from "../../engine/components/position";
import { SPRITE } from "../../engine/components/sprite";
import { STATS } from "../../engine/components/stats";
import { jetty as jettySprite } from "../../game/assets/sprites";
import { placePlot as placeSuppliedPlot } from "../../engine/systems/trigger";
import { canPlot } from "../../engine/systems/build";
import { addCell } from "../world/helpers";
import { getTab } from "../../engine/systems/popup";
import { POPUP } from "../../engine/components/popup";
import { createNpc, createCell } from "../../bindings/creation";
import { registerEntity } from "../../engine/systems/map";
import { npcSequence } from "../../game/assets/utils";
import { getSequence } from "../../engine/systems/sequence";
import { CellType } from "../../bindings/creation";
import { buildConstructions, getConstruction } from "../../game/balancing/building";
import { applySnow, isSnowy } from "../../engine/systems/freeze";
import { getEquipmentStats } from "../../game/balancing/equipment";
import { getResource, holdUntil, setupTools } from "./helpers";

const woodHammer = { tool: "hammer", material: "wood", amount: 1 } as const;
const ironHammer = { tool: "hammer", material: "iron", amount: 1 } as const;

const fence = getConstruction("fence");

// ♀ hero, ~ shallow water
const area = `
|       |
| ♀ ~   |
|       |
`;

const setup = (items: GivenItem[]) => {
  const { world, hero } = setupTools(area, items);
  const target = { x: hero[POSITION].x + 1, y: hero[POSITION].y };
  return { world, hero, target };
};

/** Open the build menu with the hammer and choose a construction. */
const selectPlan = (world: World, cell: CellType) => {
  act(world, "skill");
  step(world, 30);
  const index = buildConstructions.indexOf(getConstruction(cell)) + 1;
  for (let line = 0; line < index; line += 1) act(world, "down");
  act(world, "right");
};

/** Turn without stepping, as pending movement would walk in build mode. */
const turn = (world: World, orientation: Orientation) => {
  world.assertComponents(assertHero(world), [ORIENTABLE])[ORIENTABLE].facing =
    orientation;
  step(world, 30);
};

const placePlot = (world: World) => {
  turn(world, "right");
  act(world, "interact");
  step(world, 5);
};

const getPlot = (world: World, position: { x: number; y: number }) =>
  findEntityAt(world, position, [BUILDABLE, STATS]);

/** Switch to hammering and count hits until the plot is finished. */
const hammerPlot = (world: World, target: { x: number; y: number }) => {
  const plot = getPlot(world, target)!;
  let hits = 0;
  act(world, "skill");
  while (plot[STATS].hp < plot[STATS].maxHp) {
    const hp = plot[STATS].hp;
    holdUntil(world, "right", () => plot[STATS].hp !== hp);
    hits += 1;
  }
  advanceUntil(world, () => !getPlot(world, target), 1000);
  return hits;
};

describe("hammer", () => {
  it("clears snow with an active hammer plan", () => {
    const { world, target } = setup([woodHammer, ...fence.parts]);
    selectPlan(world, "fence");
    applySnow(world, target);
    step(world);
    expect(isSnowy(world, target)).toBe(true);
    holdUntil(world, "right", () => !isSnowy(world, target));
  });

  it.each(["bench", "sand", "path"] as const)("checks %s plots beside a doorway", cell => {
    const { world, hero, target } = setup([woodHammer, ...getConstruction(cell).parts]);
    selectPlan(world, cell);
    addCell(world, { x: target.x + 1, y: target.y }, "wood_door");
    expect(canPlot(world, hero, target)).toBe(cell !== "bench");
  });

  it("opens the build menu", () => {
    const { world, hero } = setup([woodHammer]);

    act(world, "skill");

    const popup = world.assertById(hero[PLAYER].popup!);
    expect(getTab(world, popup)).toBe("build");
  });

  it("scrolls the build menu without completing the chief's boat quest from its preview", () => {
    const { world, hero } = setup([woodHammer]);
    const chief = createNpc(world, "fireChief", { x: 5, y: 2 });
    registerEntity(world, chief);
    npcSequence(world, chief, "fireChiefNpc", {});
    getSequence(world, chief, "npc")!.args.step = "boat";
    step(world, 2);
    act(world, "skill");
    step(world, 30);
    for (let line = 0; line <= buildConstructions.length; line++)
      act(world, "down");
    expect(getSequence(world, chief, "npc")!.args.step).toBe("boat");
    expect(
      world.getEntityByIdAndComponents(world.getEntityId(chief), [POPUP])
    ).toBeDefined();
    expect(getTab(world, world.assertById(hero[PLAYER].popup!))).toBe("build");
  });

  it("refuses a plan without its parts", () => {
    const { world, hero } = setup([woodHammer]);

    selectPlan(world, "fence");

    expect(hero[CONDITIONABLE].build).toBeUndefined();
    expect(hero[PLAYER].popup).toBeDefined();
    expect(playedSounds).toContain("deny");
  });

  it("refuses a plan above the hammer level", () => {
    const jetty = getConstruction("jetty_horizontal");
    const { world, hero } = setup([woodHammer, ...jetty.parts]);

    expect(getEquipmentStats(woodHammer).build).toBeLessThan(jetty.level);

    selectPlan(world, "jetty_horizontal");

    expect(hero[CONDITIONABLE].build).toBeUndefined();
    expect(playedSounds).toContain("deny");
  });

  it.each([["house", true], ["wall", false], ["house_left", false]] as const)(
    "allows an indoor plot only on empty floor (%s)",
    (cell, allowed) => {
      const { world, target } = setup([woodHammer, ...fence.parts]);
      for (const entity of createCell(world, target, cell, "visible").all)
        registerEntity(world, entity);
      selectPlan(world, "fence");
      placePlot(world);
      expect(!!getPlot(world, target)).toBe(allowed);
    }
  );

  it("selects an affordable plan and previews it", () => {
    const { world, hero } = setup([woodHammer, ...fence.parts]);

    selectPlan(world, "fence");

    expect(hero[CONDITIONABLE].build).toBeDefined();
    expect(hero[PLAYER].popup).toBeUndefined();
  });

  it("places a plot in front of the hero and consumes the parts", () => {
    const { world, hero, target } = setup([woodHammer, ...fence.parts]);

    selectPlan(world, "fence");
    placePlot(world);

    expect(getPlot(world, target)?.[BUILDABLE].cell).toBe("fence");
    expect(getPlot(world, target)?.[STATS]).toMatchObject({
      hp: 1,
      maxHp: fence.effort + 1,
    });
    expect(countItems(world, hero, { stackable: "stick" })).toBe(0);
    expect(playedSounds).toContain("build");
  });

  it("refuses a second plot once the parts are used up", () => {
    const { world, hero } = setup([woodHammer, ...fence.parts]);

    selectPlan(world, "fence");
    placePlot(world);
    playedSounds.length = 0;
    turn(world, "up");
    act(world, "interact");

    expect(
      getPlot(world, { x: hero[POSITION].x, y: hero[POSITION].y - 1 })
    ).toBeUndefined();
    expect(playedSounds).toContain("deny");
  });

  it("hammers a plot into the finished construction", () => {
    const { world, target } = setup([woodHammer, ...fence.parts]);

    selectPlan(world, "fence");
    placePlot(world);

    expect(hammerPlot(world, target)).toBe(
      Math.ceil(fence.effort / getEquipmentStats(woodHammer).build)
    );
    expect(getResource(world, target)?.HARVESTABLE.resource).toBe("fence");
  });

  it("builds faster with an iron hammer", () => {
    const { world, target } = setup([ironHammer, ...fence.parts]);

    selectPlan(world, "fence");
    placePlot(world);

    expect(hammerPlot(world, target)).toBe(
      Math.ceil(fence.effort / getEquipmentStats(ironHammer).build)
    );
  });

  it("places effortless constructions immediately", () => {
    const sand = getConstruction("sand");
    const { world, target } = setup([woodHammer, ...sand.parts]);

    selectPlan(world, "sand");
    placePlot(world);
    step(world, 30);

    expect(getPlot(world, target)).toBeUndefined();
    expect(getResource(world, target)?.HARVESTABLE.resource).toBe("sand");
  });

  it("can't place a boat on land", () => {
    const boat = getConstruction("boat");
    const { world, hero, target } = setup([woodHammer, ...boat.parts]);

    selectPlan(world, "boat");
    placePlot(world);

    expect(getPlot(world, target)).toBeUndefined();
    expect(countItems(world, hero, { stackable: "plank" })).toBe(1);
  });

  it("builds a boat on water", () => {
    const boat = getConstruction("boat");
    const { world, hero } = setup([woodHammer, ...boat.parts]);
    const water = { x: hero[POSITION].x + 2, y: hero[POSITION].y };

    holdUntil(world, "right", () => hero[POSITION].x === water.x - 1);
    selectPlan(world, "boat");
    placePlot(world);

    expect(getPlot(world, water)?.[BUILDABLE].cell).toBe("boat");

    hammerPlot(world, water);

    expect(
      getEntitiesAt(world, water).some((entity) => MOUNTABLE in entity)
    ).toBe(true);
  });

  it("finishes the Trader's supplied bench plot with just a hammer", () => {
    const { world, hero, target } = setup([woodHammer]);
    const plot = placeSuppliedPlot(world, getConstruction("bench"), target);
    act(world, "skill");
    step(world, 30);
    act(world, "right");
    expect(hero[CONDITIONABLE].hammer).toBeDefined();
    holdUntil(world, "right", () => plot.STATS.hp === plot.STATS.maxHp, plot.STATS.maxHp * 2000);
    advanceUntil(world, () => !!findEntityAt(world, target, ["CRAFTABLE"]), 1000);
    expect(countItems(world, hero, {stackable: "stick"})).toBe(0);
    expect(countItems(world, hero, {stackable: "ore"})).toBe(0);
  });

  it("repairs a damaged fence without a plan", () => {
    const yard = `
|       |
| ♀±    |
|       |
`;
    const { world, hero } = setupTools(yard, [woodHammer]);
    const fenceEntity = findEntityAt(
      world,
      { x: hero[POSITION].x + 1, y: hero[POSITION].y },
      [STATS]
    )!;
    fenceEntity[STATS].hp = 1;

    act(world, "skill");
    step(world, 30);
    act(world, "right");

    expect(hero[CONDITIONABLE].hammer).toBeDefined();

    holdUntil(world, "right", () => fenceEntity[STATS].hp > 1);

    expect(fenceEntity[STATS].hp).toBe(1 + getEquipmentStats(woodHammer).build);
    expect(playedSounds).toContain("harvest");
  });

  it("rotates between variants by turning while planning", () => {
    const chair = getConstruction("chair_right");
    const { world, hero, target } = setup([woodHammer, ...chair.parts]);

    selectPlan(world, "chair_right");
    turn(world, "right");
    holdUntil(world, "down", () => hero[CONDITIONABLE].build?.modifier === 1);
    step(world, 30);
    act(world, "interact");

    expect(hero[ORIENTABLE].facing).toBe("right");
    expect(getPlot(world, target)?.[BUILDABLE].cell).toBe(
      chair.variants[1].cell
    );
  });
  it.each([
    ["sand", "░"],
    ["a path", "▒"],
  ])("places a fence plot on %s", (_, ground) => {
    const { world, hero } = setupTools(
      `
|       |
| ♀${ground}    |
|       |
`,
      [woodHammer, ...fence.parts]
    );
    const target = { x: hero[POSITION].x + 1, y: hero[POSITION].y };

    selectPlan(world, "fence");
    placePlot(world);

    expect(getPlot(world, target)?.[BUILDABLE].cell).toBe("fence");
  });

  it("extends a jetty from shallow water and exposes the next shallow cell", () => {
    const jetty = getConstruction("jetty_horizontal");
    const { world, hero } = setupTools(`
|  ~~~~ |
| ♀~~~~ |
|  ~~~~ |
`, [ironHammer, ...jetty.parts]);
    const water = { x: hero[POSITION].x + 1, y: hero[POSITION].y };
    const next = { x: water.x + 1, y: water.y };
    selectPlan(world, "jetty_vertical");
    expect(canPlot(world, hero, next)).toBe(false);
    expect(canPlot(world, hero, water)).toBe(true);
    placePlot(world);
    hammerPlot(world, water);

    expect(findEntityAt(world, water, [ORIENTABLE, SPRITE])).toMatchObject({
      [ORIENTABLE]: { facing: "up" },
      [SPRITE]: { id: jettySprite.id },
    });
    expect(
      getEntitiesAt(world, water).some((entity) => IMMERSIBLE in entity)
    ).toBe(false);
    expect(findEntityAt(world, next, [IMMERSIBLE])?.IMMERSIBLE.deep).toBe(false);
    expect(canPlot(world, hero, next)).toBe(true);
    holdUntil(world, "right", () => hero[POSITION].x === water.x);
  });

  it("wraps around the variants when turning past the last one", () => {
    const chair = getConstruction("chair_right");
    const { world, hero } = setup([woodHammer, ...chair.parts]);
    const start = { ...hero[POSITION] };

    selectPlan(world, "chair_right");
    turn(world, "right");
    holdUntil(world, "down", () => hero[CONDITIONABLE].build?.modifier === 1);
    step(world, 30);
    holdUntil(world, "down", () => hero[CONDITIONABLE].build?.modifier === 0);
    step(world, 30);

    expect(hero[ORIENTABLE].facing).toBe("down");

    holdUntil(world, "right", () => hero[CONDITIONABLE].build?.modifier === 1);

    expect(hero[ORIENTABLE].facing).toBe("right");
    expect(hero[POSITION]).toEqual(start);
  });

  it("walks while planning by moving into the faced direction", () => {
    const { world, hero } = setup([woodHammer, ...fence.parts]);

    selectPlan(world, "fence");
    turn(world, "down");
    holdUntil(world, "down", () => hero[POSITION].y === 2);

    expect(hero[CONDITIONABLE].build).toBeDefined();
    expect(getPlot(world, { x: 2, y: 2 })).toBeUndefined();
  });

  it("walks with the hammer ready when there is nothing to repair", () => {
    const { world, hero } = setup([woodHammer]);

    act(world, "skill");
    step(world, 30);
    act(world, "right");
    expect(hero[CONDITIONABLE].hammer).toBeDefined();

    holdUntil(world, "down", () => hero[POSITION].y === 2);

    expect(hero[CONDITIONABLE].hammer).toBeDefined();
  });
});
