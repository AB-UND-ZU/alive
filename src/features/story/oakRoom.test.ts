import { createHero } from "../../engine/systems/fate";
import { advance } from "../../testing/harness";
import { World } from "../../engine";
import { createCell } from "../../bindings/creation";
import { registerEntity } from "../../engine/systems/map";
import { BELONGABLE } from "../../engine/components/belongable";
import { IDENTIFIABLE } from "../../engine/components/identifiable";
import { POSITION } from "../../engine/components/position";
import { LIGHT } from "../../engine/components/light";
import { STATS } from "../../engine/components/stats";
import { VIEWABLE } from "../../engine/components/viewable";
import { assertIdentifierAndComponents } from "../../engine/utils";
import { advanceUntil, holdMove } from "../../testing/harness";
import { createCreatureWorld, getCreatures, teleport, toughen } from "../creatures/helpers";
import { getStep } from "./helpers";

// ♀ hero, O oak boss, ô bushes
const arena = `
|                     |
|   ô ô         ô ô   |
|                     |
|          O          |
|                     |
|                     |
|   ô ô         ô ô   |
|                     |
|                     |
|          ♀          |
|                     |
`;

const setupOak = () => {
  const { world, ...rest } = createCreatureWorld(arena);
  toughen(rest.hero);
  const hero = world.assertComponents(rest.hero, [LIGHT, STATS, POSITION]);
  const room = assertIdentifierAndComponents(world, "oakRoom", [
    LIGHT,
    VIEWABLE,
  ]);
  const oak = assertIdentifierAndComponents(world, "oak_boss", [
    BELONGABLE,
    STATS,
  ]);
  teleport(world, room, { x: 10, y: 6 });
  return { world, hero, room, oak };
};

const barriers = (world: World) =>
  world
    .getEntities([IDENTIFIABLE])
    .filter((entity) => entity[IDENTIFIABLE].name === "oak:barrier");

const awaken = (world: World, oak: ReturnType<typeof setupOak>["oak"]) => {
  holdMove(world, ["up"]);
  advanceUntil(world, () => oak[BELONGABLE].faction === "wild", 3000);
  holdMove(world, []);
};

describe("oak room", () => {
  it("lights up the room and dims the hero on entering", () => {
    const { world, hero, room } = setupOak();

    advanceUntil(world, () => getStep(world, room) === "enter", 2000);

    expect(room[LIGHT].brightness).toBe(7.2);
    expect(room[VIEWABLE].active).toBe(true);
    expect(hero[LIGHT].brightness).toBe(0);
    expect(barriers(world)).toHaveLength(0);
  });

  it("restores the hero's light after leaving", () => {
    const { world, hero, room } = setupOak();
    advanceUntil(world, () => getStep(world, room) === "enter", 2000);

    teleport(world, hero, { x: 10, y: 30 });
    advanceUntil(world, () => getStep(world, room) === "wait", 2000);

    expect(room[LIGHT].brightness).toBe(0);
    expect(room[VIEWABLE].active).toBe(false);
    expect(hero[LIGHT].brightness).toBe(hero[LIGHT].visibility);
  });

  it("closes the room and brings the hero's companion in once the oak wakes up", () => {
    const { world, hero, room, oak } = setupOak();
    advanceUntil(world, () => getStep(world, room) === "enter", 2000);
    const pet = world.assertComponents(
      createCell(world, { x: 10, y: 23 }, "pet", "visible", false).cell,
      ["POSITION", "TAMEABLE"]
    );
    registerEntity(world, pet);
    pet.TAMEABLE.owner = world.getEntityId(hero);

    awaken(world, oak);
    advanceUntil(world, () => barriers(world).length > 0, 2000);
    expect(pet.POSITION).toEqual(hero.POSITION);
  });

  it("leaves a teammate's companion outside when its owner is outside", () => {
    const { world, room, oak, hero } = setupOak();
    world.metadata.warpPlayer = () => {};
    advanceUntil(world, () => getStep(world, room) === "enter", 2000);
    const teammate = createHero(world, hero);
    registerEntity(world, teammate);
    teleport(world, teammate, { x: 10, y: 24 });
    const pet = world.assertComponents(
      createCell(world, { x: 10, y: 23 }, "pet", "visible", false).cell,
      ["POSITION", "TAMEABLE"]
    );
    registerEntity(world, pet);
    pet.TAMEABLE.owner = world.getEntityId(teammate);
    awaken(world, oak);
    advanceUntil(world, () => barriers(world).length > 0, 2000);
    expect(pet.POSITION.y).toBeGreaterThan(12);
  });

  it("clears the towers and lets a pet follow its owner out after victory", () => {
    const { world, hero, room, oak } = setupOak();
    advanceUntil(world, () => getStep(world, room) === "enter", 2000);
    awaken(world, oak);
    advanceUntil(world, () => getStep(world, room) === "fight", 2000);

    advanceUntil(world, () => getCreatures(world, "oakTower").length === 2, 15000);
    oak[STATS].hp = 0;
    advanceUntil(world, () => barriers(world).length === 0, 10000);
    expect(getCreatures(world, "oakTower")).toHaveLength(0);

    const pet = world.assertComponents(
      createCell(world, { x: 11, y: 6 }, "pet", "visible", false).cell,
      ["POSITION", "TAMEABLE"]
    );
    registerEntity(world, pet);
    Object.assign(pet.TAMEABLE, { owner: world.getEntityId(hero), attributes: {} });
    teleport(world, hero, { x: 11, y: 18 });
    advanceUntil(world, () => pet[POSITION].y >= 15);
  });

  it("opens the barrier again when the hero dies", () => {
    const { world, hero, room, oak } = setupOak();
    advanceUntil(world, () => getStep(world, room) === "enter", 2000);
    awaken(world, oak);
    advanceUntil(world, () => getStep(world, room) === "fight", 2000);

    hero[STATS].hp = 0;
    advanceUntil(world, () => barriers(world).length === 0, 5000);
  });
});

it.each([2, 3])(
  "restores each of %i teammates' light when they leave Oak's room",
  (count) => {
    const { world, hero, room } = setupOak();
    world.metadata.warpPlayer = () => {};
    const players = [hero];
    for (let index = 1; index < count; index++) {
      const teammate = createHero(world, hero);
      registerEntity(world, teammate);
      teleport(world, teammate, { x: 10 + index, y: 9 });
      players.push(teammate);
    }
    advanceUntil(world, () => getStep(world, room) === "enter", 2000);
    advance(world, 2500);
    for (const player of players) expect(player[LIGHT].brightness).toBe(0);
    teleport(world, hero, { x: 10, y: 30 });
    advance(world, 500);
    expect(hero[LIGHT].brightness).toBe(hero[LIGHT].visibility);
    expect(room[VIEWABLE].active).toBe(true);
    for (const teammate of players.slice(1)) {
      teleport(world, teammate, { x: 10, y: 30 });
      advance(world, 500);
      expect(teammate[LIGHT].brightness).toBe(teammate[LIGHT].visibility);
    }
    expect(room[VIEWABLE].active).toBe(false);
  }
);

it("turns off Oak's room light and restores the last disconnected participant", () => {
  const { world, hero, room } = setupOak();
  world.metadata.warpPlayer = () => {};
  advance(world, 3000);
  expect(room[LIGHT].visibility).toBe(7);
  expect(hero[LIGHT].brightness).toBe(0);
  hero.PLAYER!.connected = false;
  advance(world, 500);
  expect(room[LIGHT].visibility).toBe(0);
  expect(room[VIEWABLE].active).toBe(false);
  expect(hero[LIGHT].brightness).toBe(hero[LIGHT].visibility);
});
