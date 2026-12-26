import { moveEntity } from "../../engine/systems/map";
import { requireComponent } from "../../engine/entities";
import {
  AreaWorldOptions,
  advance,
  giveItems,
  advanceUntil,
  createAreaWorld,
  findEntityAt,
  step,
  trigger,
} from "../../testing/harness";
import { assignBuilding, createCell } from "../../bindings/creation";
import { generateTowerFort } from "../../engine/wfc/haven";
import { iterateMatrix } from "../../game/math/matrix";
import { preloadLevel } from "../../engine/ecs";
import { World } from "../../engine";
import { FOG } from "../../engine/components/fog";
import { LAYER } from "../../engine/components/layer";
import { LOCKABLE } from "../../engine/components/lockable";
import { POSITION } from "../../engine/components/position";
import { VIEWABLE } from "../../engine/components/viewable";
import { isInside } from "../../engine/systems/enter";
import { assertUnit, hold, tryMove } from "./helpers";

import { LIGHT } from "../../engine/components/light";
import { EQUIPPABLE } from "../../engine/components/equippable";
import { ITEM } from "../../engine/components/item";
import { unequipItem } from "../../engine/systems/collect";
import { getEntityVision } from "../../engine/systems/visibility";

// D wooden door
const area = `
|          |
| ╒╦╦╕     |
| ╠╬╬╣     |
| ╞╪╪╡     |
| └D┴┘     |
|  ♀       |
|          |
`;

const door = { x: 2, y: 4 };

const createHouse = (options: AreaWorldOptions = {}) => {
  const world = createAreaWorld(area, {
    ...options,
    legend: { D: "wood_door" },
  });
  const { building, fragments } = assignBuilding(world, { x: 3, y: 2 });
  const hero = assertUnit(world);
  return { world, hero, building, fragments };
};

const openDoor = (world: World) => {
  const lockable = findEntityAt(world, door, [LOCKABLE])!;
  step(world, 15);
  trigger(world, "interact");
  advanceUntil(world, () => !lockable[LOCKABLE].locked, 3000);
};

describe("buildings", () => {
  it("uses the same two front windows for every haven fort", () => {
    for (const shape of ["normal", "one_tower", "two_towers"] as const) {
      const fort = generateTowerFort(9, 6, shape, 3);
      const windows: number[][] = [];
      iterateMatrix(fort, (x, y, cell) => {
        if (cell.endsWith("_window")) windows.push([x, y]);
      });
      expect(windows).toEqual([[1, 5], [7, 5]]);
    }
  });

  it.each([
    { shape: "two_towers", floors: [1, 2, 6, 7], gaps: [4] },
    { shape: "one_tower", floors: [4], gaps: [1, 2, 6, 7] },
  ] as const)("connects the $shape floor to the hall", ({ shape, floors, gaps }) => {
    const world = createAreaWorld("|♀|", { size: 16 });
    iterateMatrix(generateTowerFort(9, 5, shape), (x, y, cell) => {
      if (cell) createCell(world, { x: x + 3, y: y + 2 }, cell, "visible");
    });
    preloadLevel(world);
    const { building, door } = assignBuilding(world, { x: 7, y: 4 });
    const structure = world.getEntityId(building);
    expect(door?.LOCKABLE?.type).toBe("port");
    for (const x of floors) {
      const floor = findEntityAt(world, { x: x + 3, y: 3 }, ["FRAGMENT"])!;
      expect(floor.FRAGMENT.structure).toBe(structure);
      expect(floor.COLLIDABLE).toBeUndefined();
      const wall = findEntityAt(world, { x: x + 3, y: 2 }, ["COLLIDABLE"])!;
      expect(wall.FRAGMENT?.structure).toBe(structure);
    }
    for (const x of gaps) {
      expect(findEntityAt(world, { x: x + 3, y: 2 }, ["FRAGMENT"])).toBeUndefined();
      expect(findEntityAt(world, { x: x + 3, y: 3 }, ["COLLIDABLE"])).toBeDefined();
    }
  });

  it("encloses one outdoor cell in a single connected fort", () => {
    const world = createAreaWorld("|♀|", { size: 16 });
    iterateMatrix(generateTowerFort(7, 7, "circle"), (x, y, cell) => {
      if (cell) createCell(world, { x: x + 2, y: y + 2 }, cell, "visible");
    });
    preloadLevel(world);
    const center = { x: 5, y: 5 };
    const { fragments, door } = assignBuilding(world, center);
    expect(fragments).toHaveLength(48);
    expect(door?.LOCKABLE?.type).toBe("port");
    expect(findEntityAt(world, center, ["FRAGMENT"])).toBeUndefined();
    for (const x of [4, 5, 6]) {
      for (const y of [4, 5, 6]) {
        if (x === 5 && y === 5) continue;
        expect(findEntityAt(world, { x, y }, ["COLLIDABLE"])).toBeDefined();
      }
    }
  });

  it("keeps the hero outside while the door is locked", () => {
    const { world, hero, building } = createHouse();

    tryMove(world, "up");

    expect(hero[POSITION]).toEqual({ x: 2, y: 5 });
    expect(isInside(world, hero)).toBe(false);
    expect(building[VIEWABLE].active).toBe(false);
  });

  it("enters the building layer through the opened door", () => {
    const { world, hero, building } = createHouse();
    openDoor(world);

    hold(world, ["up"]);
    advanceUntil(world, () => hero[POSITION].y === door.y, 1000);

    expect(hero[LAYER].structure).toBe(world.getEntityId(building));
    expect(building[VIEWABLE].active).toBe(true);

    advanceUntil(world, () => hero[POSITION].y === 2, 1000);
    hold(world, []);
    step(world, 30);

    expect(hero[POSITION]).toEqual({ x: 2, y: 2 });
    expect(isInside(world, hero)).toBe(true);
  });

  it("updates the layer after a teleport while the player's movement clock is idle", () => {
    const { world, hero } = createHouse();
    step(world, 20);
    moveEntity(world, hero, { x: 2, y: 2 }, false);
    step(world, 12);
    expect(isInside(world, hero)).toBe(true);
    moveEntity(world, hero, { x: 2, y: 6 }, false);
    step(world, 12);
    expect(isInside(world, hero)).toBe(false);
  });

  it("reveals the whole inside of the building", () => {
    const { world, hero, fragments } = createHouse({ level: "LEVEL_ISLAND" });
    openDoor(world);

    hold(world, ["up"]);
    advanceUntil(world, () => isInside(world, hero), 1000);
    hold(world, []);
    step(world, 5);

    fragments.forEach((fragment) =>
      expect(requireComponent(fragment, FOG).visibility).toBe("visible")
    );
  });

  it("leaves the building layer when walking out", () => {
    const { world, hero, building } = createHouse();
    openDoor(world);

    hold(world, ["up"]);
    advanceUntil(world, () => hero[POSITION].y === 2, 1000);
    hold(world, ["down"]);
    advanceUntil(world, () => hero[POSITION].y === 6, 2000);
    hold(world, []);

    expect(isInside(world, hero)).toBe(false);
    expect(hero[LAYER].structure).toBeUndefined();
    expect(building[VIEWABLE].active).toBe(false);
  });

  it.each([false, true])(
    "applies indoor torch changes after leaving (initial torch: %s)",
    (initialTorch) => {
      const { world, hero, fragments } = createHouse({ level: "LEVEL_ISLAND" });
      advance(world, 2500);
      if (initialTorch)
        giveItems(world, hero, [
          { accessory: "torch", material: "gold", amount: 1 },
        ]);
      advance(world, 6000);
      openDoor(world);
      hold(world, ["up"]);
      advanceUntil(world, () => hero[POSITION].y === 2, 1500);
      hold(world, []);
      expect(isInside(world, hero)).toBe(true);

      if (initialTorch)
        unequipItem(
          world,
          hero,
          world.assertByIdAndComponents(hero[EQUIPPABLE].torch!, [ITEM])
        );
      else
        giveItems(world, hero, [
          { accessory: "torch", material: "gold", amount: 1 },
        ]);
      advance(world, 2500);
      fragments.forEach((fragment) =>
        expect(requireComponent(fragment, FOG).visibility).toBe("visible")
      );
      hold(world, ["down"]);
      advanceUntil(world, () => hero[POSITION].y === 6, 2000);
      hold(world, []);
      advance(world, 3000);

      expect(isInside(world, hero)).toBe(false);
      expect(hero[LIGHT]).toEqual(getEntityVision(world, hero));
    }
  );

  it("is blocked by the walls from inside", () => {
    const { world, hero } = createHouse();
    openDoor(world);

    hold(world, ["up"]);
    advanceUntil(world, () => hero[POSITION].y === 2, 1000);
    hold(world, []);
    tryMove(world, "left");
    tryMove(world, "up");

    expect(hero[POSITION]).toEqual({ x: 2, y: 2 });
  });
});
