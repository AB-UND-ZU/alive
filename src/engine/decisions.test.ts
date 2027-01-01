import { createAreaWorld } from "../testing/harness";
import { decisions, draw, birth, choice, shuffle } from "./decisions";
import { createSnapshot, restoreSnapshot } from "./snapshot";

it("replays actor draws and spawn identities through reordering, restore and cosmetic draws", () => {
  const world = createAreaWorld("|       |\n| ♀     |\n|       |", { size: 32 });
  world.metadata.gameEntity.LEVEL.movementSeed = 17;
  const actors = world.getEntities(["POSITION"]).slice(0, 4);
  expect(actors).toHaveLength(4);
  const ids = actors.map(actor => world.getEntityId(actor));
  const read = (w: typeof world, order: number[]) => {
    const results = new Map();
    for (const actor of decisions(w, order.map(id => w.assertById(id)), "ai")) {
      Math.random();
      results.set(w.getEntityId(actor), [draw("turn"), choice(1, 2), shuffle([3, 4, 5]), birth(w), birth(w)]);
    }
    return results;
  };
  const before = read(world, ids);
  expect(read(world, [...ids].reverse())).toEqual(before);
  const restored = restoreSnapshot(createSnapshot(world));
  expect(read(restored, [ids[1]]).get(ids[1])).toEqual(before.get(ids[1]));
  expect(before.get(ids[0])[3]).not.toEqual(before.get(ids[0])[4]);
  restored.metadata.gameEntity.RENDERABLE.generation++;
  expect(read(restored, ids)).not.toEqual(before);
  expect(birth(world)).toBeUndefined();
});
