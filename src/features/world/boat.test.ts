import {
  advanceUntil,
  createAreaWorld,
  giveItems,
  step,
  trigger,
} from "../../testing/harness";
import { ACTIONABLE } from "../../engine/components/actionable";
import { CONDITIONABLE } from "../../engine/components/conditionable";
import { castConditionable } from "../../engine/systems/trigger";
import { EQUIPPABLE } from "../../engine/components/equippable";
import { INVENTORY } from "../../engine/components/inventory";
import { ITEM } from "../../engine/components/item";
import { orientationPoints } from "../../engine/components/orientable";
import { MOUNTABLE } from "../../engine/components/mountable";
import { MOVABLE } from "../../engine/components/movable";
import { PLAYER } from "../../engine/components/player";
import { POSITION } from "../../engine/components/position";
import { TypedEntity } from "../../engine/entities";
import { getSegments } from "../../renderers/interface/segments";
import { playedSounds, resetPlayedSounds } from "../../testing/env";
import { createSave } from "../../game/saves";
import { restoreUpgradedSave } from "../../testing/saves";
import { getCellEntities } from "../../engine/systems/map";
import { isSubmerged } from "../../engine/systems/immersion";
import { isMounting } from "../../engine/systems/vessel";
import { addCell, assertUnit, hold } from "./helpers";

// boat is placed on the water right of the hero
const area = `
|                |
|   ≈≈≈≈≈≈≈≈     |
|  ♀≈≈≈≈≈≈≈≈     |
|   ≈≈≈≈≈≈≈≈     |
|                |
`;

const shore = { x: 10, y: 2 };

const setup = (map = area) => {
  const world = createAreaWorld(map);
  const boat = addCell(world, { x: 3, y: 2 }, "boat") as TypedEntity<
    "MOUNTABLE" | "MOVABLE" | "POSITION"
  >;
  const hero = assertUnit(world);
  step(world, 15);
  return { world, boat, hero };
};

const visibleGear = (world: ReturnType<typeof setup>["world"], hero: TypedEntity) =>
  getSegments(world, hero, { isTransparent: false, receiveShadow: false }).map(segment => segment.id);

const mount = (world: ReturnType<typeof setup>["world"]) => {
  trigger(world, "interact");
  advanceUntil(world, () => isMounting(world, assertUnit(world)), 1000);
};

// steering is a single command per key press
const steer = (
  world: ReturnType<typeof setup>["world"],
  orientation: "left" | "right" | "up" | "down"
) => {
  const hero = assertUnit(world);
  hold(world, [orientation]);
  advanceUntil(world, () => hero[MOVABLE].orientations.length === 0, 1000);
  hold(world, []);
};

describe("boats", () => {
  it.each(["axe", "hook", "hammer", "pickaxe"] as const)("stows the %s when boarding", tool => {
    const { world, hero } = setup();
    giveItems(world, hero, [
      { weapon: "sword", material: "iron", amount: 1 },
      { tool, material: "wood", amount: 1 },
      { stackable: "worm", amount: 1 },
    ]);
    const equipped = world.assertByIdAndComponents(hero[EQUIPPABLE].tool, [ITEM]);
    castConditionable(world, hero, equipped);
    expect(hero[CONDITIONABLE]?.[tool]).toBeDefined();
    mount(world);
    expect(hero[CONDITIONABLE]?.[tool]).toBeUndefined();
    expect(hero[ACTIONABLE]?.toolEquipped).toBe(false);
    expect(hero[EQUIPPABLE].tool).toBe(world.getEntityId(equipped));
    step(world, 25);
    expect(visibleGear(world, hero)).not.toContain(hero[EQUIPPABLE].weapon);
    expect(hero[INVENTORY].items.some(id => world.getEntityById(id)?.[ITEM]?.stackable === "worm")).toBe(true);
  });

  it("washes through water while sailing and only bubbles when starting or stopping", () => {
    const { world, boat } = setup(`
|                            |
|   ≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈     |
|  ♀≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈     |
|   ≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈≈     |
|                            |
`);
    mount(world);
    resetPlayedSounds();
    steer(world, "right");
    expect(playedSounds).toContain("bubble");
    advanceUntil(world, () => boat[POSITION].x === 5, 2000);
    resetPlayedSounds();
    advanceUntil(world, () => boat[POSITION].x === 12, 3000);
    expect(playedSounds.filter((sound) => sound === "sail")).toHaveLength(1);
    expect(playedSounds).not.toContain("bubble");
    resetPlayedSounds();
    steer(world, "left");
    expect(playedSounds).toContain("bubble");
    resetPlayedSounds();
    step(world, 30);
    expect(playedSounds).not.toContain("sail");
    expect(playedSounds).not.toContain("bubble");
  });

  it("returns an unoccupied boat from deep water and stops in boarding range", () => {
    const world = createAreaWorld(`
|              |
| ≈≈≈≈≈≈≈≈≈≈≈≈ |
| ≈≈≈≈≈≈≈≈≈≈≈≈ |
| ≈≈≈≈≈≈≈≈≈≈≈≈ |
| ≈≈≈≈≈≈≈≈≈≈≈≈ |
| ≈≈≈≈≈≈≈≈≈≈≈≈ |
|       ♀      |
`);
    const boat = world.assertComponents(addCell(world, { x: 6, y: 3 }, "boat")!, [POSITION]);
    const start = { ...boat.POSITION };
    advanceUntil(world, () => boat.POSITION.y !== start.y, 3000);
    const landing = { ...boat.POSITION };
    step(world, 120);
    expect(boat.POSITION).toEqual(landing);
    expect([2, 4]).toContain(landing.y);
  });

  it("can drift across unexplored water without passing through a rock", () => {
    const world = createAreaWorld("| ♀ |", {size:24});
    const level = world.metadata.gameEntity.LEVEL;
    for (let x = 4; x < 18; x++) for (let y = 4; y < 17; y++) {
      level.cells[x][y] = "water_deep";
      level.initialized[x][y] = false;
    }
    // Only the boat and the obstacle have been explored.
    const origin = {x:9, y:9};
    addCell(world, origin, "water_deep");
    const boat = world.assertComponents(addCell(world,origin,"boat")!, [POSITION]);
    const rock = {x:9,y:8};
    addCell(world,rock,"water_deep");
    addCell(world,rock,"rock");
    level.initialized[9][9] = level.initialized[9][8] = true;
    expect(isSubmerged(world, origin)).toBe(true);
    advanceUntil(world, () => {
      expect(boat.POSITION).not.toEqual(rock);
      return !isSubmerged(world, boat.POSITION) || Object.values(orientationPoints).some(offset => {
        const p = {x:boat.POSITION.x+offset.x,y:boat.POSITION.y+offset.y};
        return level.initialized[p.x]?.[p.y] && !isSubmerged(world,p);
      });
    }, 8000);
    expect(boat.POSITION).not.toEqual(origin);
    expect(getCellEntities(world, boat.POSITION)).toContain(boat);
  });

  it("boards an adjacent boat", () => {
    const { world, boat, hero } = setup();

    mount(world);

    expect(hero[POSITION]).toEqual(boat[POSITION]);
    expect(hero[PLAYER].mount).toBe(world.getEntityId(boat));
    expect(boat[MOUNTABLE].passenger).toBe(world.getEntityId(hero));
  });

  it("restores the 200 ms sailing interval for a boat saved on the slower curve", () => {
    const { world, boat, hero } = setup();
    mount(world);
    const clockId = boat[MOVABLE].reference;
    const clock = world.assertByIdAndComponents(clockId, [
      "REFERENCE",
    ]).REFERENCE;
    expect(clock.tick).toBe(200);
    Object.assign(clock, { tick: 247, delta: 123.5 });
    for (const unit of [boat, hero]) unit[MOVABLE].spring = { duration: 247 };

    const restored = restoreUpgradedSave({ ...createSave(world), version: "0.8.0" });
    expect(
      restored.assertByIdAndComponents(clockId, ["REFERENCE"]).REFERENCE
    ).toMatchObject({ tick: 200, delta: 100 });
    for (const unit of [hero, boat]) {
      expect(
        restored.assertByIdAndComponents(world.getEntityId(unit), [MOVABLE])
          .MOVABLE.spring?.duration
      ).toBe(200);
    }
  });

  it("keeps a blocked empty boat silent", () => {
    const { world, hero, boat } = setup(`
|                |
|   ≈≈≈≈≈≈≈≈     |
|  ♀≈█≈≈≈≈≈≈     |
|   ≈≈≈≈≈≈≈≈     |
|                |
`);
    resetPlayedSounds();
    hold(world, ["right"]);
    step(world, 30);
    hold(world, []);
    expect(hero[POSITION]).toEqual({ x: 2, y: 2 });
    expect(boat[POSITION]).toEqual({ x: 3, y: 2 });
    expect(
      playedSounds.filter((sound) =>
        ["push", "sail", "bubble"].includes(String(sound))
      )
    ).toEqual([]);
  });

  it("pushes an empty boat instead of boarding it", () => {
    const { world, hero, boat } = setup();

    hold(world, ["right"]);
    advanceUntil(world, () => hero[POSITION].x === 3, 1000);
    hold(world, []);
    step(world, 30);

    expect(boat[POSITION]).toEqual({ x: 4, y: 2 });
    expect(isMounting(world, hero)).toBe(false);
  });

  it("keeps sailing in the steered direction until reaching the shore", () => {
    const { world, boat, hero } = setup();
    mount(world);

    steer(world, "right");
    advanceUntil(world, () => boat[POSITION].x === shore.x, 3000);
    step(world, 30);

    expect(boat[POSITION]).toEqual(shore);
    expect(hero[POSITION]).toEqual(shore);
    expect(boat[MOVABLE].orientations).toEqual([]);
    expect(isMounting(world, hero)).toBe(true);
  });

  it("stops sailing when steering backwards", () => {
    const { world, boat, hero } = setup();
    mount(world);

    steer(world, "right");
    advanceUntil(world, () => boat[POSITION].x === 5, 2000);
    steer(world, "left");
    step(world, 30);

    expect(boat[POSITION]).toEqual({ x: 5, y: 2 });
    expect(hero[POSITION]).toEqual({ x: 5, y: 2 });
  });

  it("changes course when steering sideways", () => {
    const { world, boat } = setup();
    mount(world);

    steer(world, "right");
    advanceUntil(world, () => boat[POSITION].x === 5, 2000);
    resetPlayedSounds();
    steer(world, "down");
    expect(playedSounds).toContain("bubble");
    advanceUntil(world, () => boat[MOVABLE].orientations.length === 0, 2000);

    expect(boat[POSITION]).toEqual({ x: 5, y: 3 });
  });

  it("steps ashore even when the vessel and passenger reach matching generations", () => {
    const { world, boat, hero } = setup();
    mount(world);
    steer(world, "right");
    advanceUntil(world, () => boat.POSITION.x === shore.x, 3000);
    step(world, 30);
    const rider = world.assertByIdAndComponents(hero.MOVABLE!.reference, ["RENDERABLE", "REFERENCE"]);
    const vessel = world.assertByIdAndComponents(boat.MOVABLE.reference, ["RENDERABLE"]);
    vessel.RENDERABLE.generation = rider.RENDERABLE.generation + 1;
    rider.REFERENCE.delta = rider.REFERENCE.tick;
    hold(world, ["right"]);
    step(world);
    expect(hero.POSITION.x).toBe(shore.x + 1);
    expect(boat.POSITION).toEqual(shore);
  });

  it("leaves the boat at the shore when steering onto land", () => {
    const { world, boat, hero } = setup();
    mount(world);
    steer(world, "right");
    advanceUntil(world, () => boat[POSITION].x === shore.x, 3000);
    step(world, 30);

    hold(world, ["right"]);
    advanceUntil(world, () => hero[POSITION].x === shore.x + 1, 2000);
    hold(world, []);

    expect(isMounting(world, hero)).toBe(false);
    expect(boat[MOUNTABLE].passenger).toBeUndefined();
    expect(boat[POSITION]).toEqual(shore);
  });

  it("stows the weapon while sailing", () => {
    const { world, boat, hero } = setup();
    const armed = world.assertComponents(hero, [
      EQUIPPABLE,
      INVENTORY,
      POSITION,
    ]);
    const [sword] = giveItems(world, armed, [
      { weapon: "sword", material: "iron", amount: 1 },
    ]);
    const weapon = world.assertByIdAndComponents(armed[EQUIPPABLE].weapon, [
      ITEM,
    ]);
    expect(sword).toBe(weapon);

    mount(world);
    expect(weapon[ITEM].amount).toBe(1);
    expect(visibleGear(world, hero)).not.toContain(world.getEntityId(weapon));

    steer(world, "right");
    advanceUntil(world, () => boat[POSITION].x === shore.x, 3000);
    step(world, 30);
    hold(world, ["right"]);
    advanceUntil(world, () => !isMounting(world, hero), 1000);
    hold(world, []);

    expect(visibleGear(world, hero)).toContain(world.getEntityId(weapon));
  });
});
