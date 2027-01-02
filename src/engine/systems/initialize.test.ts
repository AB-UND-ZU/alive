import { assertHero, createAreaWorld } from "../../testing/harness";
import { createHero } from "./fate";
import { moveEntity, registerEntity } from "./map";
import setupInitialize from "./initialize";

it("loads the same terrain each step when players travel together", () => {
  const travel = (count: number) => {
    const world = createAreaWorld("|♀|", { size: 128 });
    world.metadata.warpPlayer = jest.fn();
    const hero = assertHero(world);
    const players = [hero];
    for (let i = 1; i < count; i++) {
      const other = createHero(world, hero);
      registerEntity(world, other);
      players.push(other);
    }
    const initialize = setupInitialize(world);
    initialize.onUpdate(0);
    for (const player of players) moveEntity(world, player, { x: 65, y: 65 });
    initialize.onUpdate(0);
    return world.metadata.gameEntity.LEVEL.initialized;
  };

  expect(travel(3)).toEqual(travel(1));
});
