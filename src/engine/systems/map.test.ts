import { assertHero, createAreaWorld, step } from "../../testing/harness";
import { entities } from "..";
import { HOOKABLE } from "../components/hookable";
import { LEVEL } from "../components/level";
import { initializeCell } from "./initialize";
import { POPUP } from "../components/popup";
import { POSITION } from "../components/position";
import setupMap, { disposeEntity, disposeFrame, getCellEntities } from "./map";
import setupMovement, { setMovementOrientations } from "./movement";
import { rerenderEntity } from "./renderer";
import { createPopup } from "./popup";

test("bulk cleanup removes a popup and its owned viewpoint only once", () => {
  const world = createAreaWorld(`
    |   |
    | ♀ |
    |   |
  `);
  const owner = assertHero(world);
  createPopup(world, owner, { tabs: ["inspect"] });
  const viewpoint = world.assertByIdAndComponents(
    world.assertComponents(owner, [POPUP])[POPUP].viewpoint,
    [POSITION]
  );
  setupMap(world).onUpdate(0);
  expect(getCellEntities(world, viewpoint[POSITION])).toContain(viewpoint);
  const warnings = jest.spyOn(console, "warn").mockImplementation(() => {});

  try {
    for (const entity of [owner, viewpoint, owner]) {
      disposeEntity(world, entity);
    }
    world.cleanup();

    expect(getCellEntities(world, viewpoint[POSITION])).not.toContain(viewpoint);
    expect(getCellEntities(world, owner[POSITION])).not.toContain(owner);
    expect(world.getEntityId(viewpoint)).toBeUndefined();
    expect(world.getEntityId(owner)).toBeUndefined();
    expect(warnings.mock.calls).toEqual([]);
  } finally {
    warnings.mockRestore();
  }
});

test("retiring a sequence before cleanup cannot cancel the next movement turn", () => {
  const world = createAreaWorld("| ♀  |");
  const hero = assertHero(world);
  const movement = setupMovement(world);
  const effect = entities.createFrame(world, {
    RENDERABLE: { generation: 1 },
    REFERENCE: { tick: -1, delta: 0, suspended: false, suspensionCounter: -1 },
  });

  disposeFrame(world, effect, true);
  movement.onUpdate(0);
  world.cleanup();

  setMovementOrientations(world, hero, ["right"]);
  rerenderEntity(world, world.assertById(hero.MOVABLE.reference));
  movement.onUpdate(0);
  expect(hero.POSITION.x).toBe(2);
});

test("newly initialized fish enter the map before their first movement", () => {
  const world = createAreaWorld(`
    |   |
    | ♀ |
    |   |
  `);
  const level = world.metadata.gameEntity[LEVEL];
  level.cells[0][0] = "water_fish";
  level.initialized[0][0] = false;
  const warnings = jest.spyOn(console, "warn").mockImplementation(() => {});

  try {
    initializeCell(world, 0, 0);
    const fish = getCellEntities(world, { x: 0, y: 0 }).find(
      (entity) => HOOKABLE in entity
    );
    expect(fish).toBeDefined();
    step(world);
    expect(warnings.mock.calls).toEqual([]);
  } finally {
    warnings.mockRestore();
  }
});
