import { serialize, deserialize } from "v8";
import { advance, assertHero, createAreaWorld, holdMove, step } from "../testing/harness";
import { seedRandom } from "../testing/env";
import { createSequence } from "./systems/sequence";
import { writing } from "./changes";
import { createJournal, savePages } from "./journal";
import { restoreGraphs, SaveSegment } from "./saveGraph";
import { createSnapshot } from "./snapshot";

const fixture = () => {
  seedRandom(123);
  const world = createAreaWorld("|       |\n| ♀ß  c |\n|       |", { level: "LEVEL_ISLAND", size: 32 });
  advance(world, 500);
  return world;
};

function writer(world: ReturnType<typeof fixture>) {
  const journal = createJournal(world);
  const chain: SaveSegment[] = [];
  return (clean = !chain.length) => {
    const cut = journal.seal(clean);
    return () => {
      const rows = savePages([cut]).flatMap(page => page.rows);
      cut.finish();
      if (clean) chain.length = 0;
      chain.push(deserialize(serialize({
        parent: chain.length || null, commit: chain.length + 1,
        headers: [cut.header], pages: [{ realm: 0, rows }],
      })));
      return { snapshot: restoreGraphs(chain)[0], rows };
    };
  };
}

it("preserves order, cycles, shared records, tombstones and edits made while reading", () => {
  const world = fixture();
  const hero = assertHero(world);
  const shared: Record<string, unknown> = { cap: Infinity, absent: undefined, hero };
  shared.self = shared;
  const first = world.createEntity(), second = world.createEntity();
  Object.assign(first, { data: shared });
  Object.assign(second, { data: shared });
  const save = writer(world);
  const expected = createSnapshot(world);
  const finish = save();
  delete writing(shared).absent;
  world.removeEntity(first, false);
  const result = finish();
  expect(result.snapshot).toEqual(expected);
  const value = result.snapshot.entities.slice(-1)[0][1].data as typeof shared;
  expect(value.cap).toBe(Infinity);
  expect(value.self).toBe(value);
  expect(value).toBe(result.snapshot.entities.slice(-2)[0][1].data);
  expect(value.hero).toEqual({ $entity: world.getEntityId(hero) });
  const next = save()();
  expect(next.snapshot).toEqual(createSnapshot(world));
  expect(next.rows.length).toBeLessThan(6);
  expect(save()().rows).toEqual([]);
  shared.cap = 42;
  expect(save()().rows).toEqual([]);
  expect(save(true)().snapshot).toEqual(createSnapshot(world));
});

it("reconstructs live timers, movement, terrain, combat and collection at each cut", () => {
  const world = fixture();
  const save = writer(world);
  const base = save();
  holdMove(world, ["right"]);
  step(world);
  base();
  for (let frame = 0; frame < 90; frame++) {
    if (frame === 45) holdMove(world, ["down"]);
    step(world);
    if (frame % 9) continue;
    const expected = createSnapshot(world);
    const finish = save();
    step(world);
    expect(finish().snapshot).toEqual(expected);
  }
});

it("does not leak the next dialog into a pending save", () => {
  const world = fixture();
  const save = writer(world);
  save()();
  const before = createSnapshot(world);
  const done = save();
  createSequence(world, assertHero(world), "dialog", "dialogText", {
    text: [], timestamp: 0, active: true, isDialog: true, isIdle: false,
    isEnemy: false, lengthOffset: 0, overridden: true,
  });
  expect(done().snapshot).toEqual(before);
  expect(save()().snapshot).toEqual(createSnapshot(world));
});

it("orders a replacement by its new lifetime even when the original id is reused", () => {
  const world = fixture();
  const old = world.createEntity();
  const id = world.getEntityId(old);
  const save = writer(world);
  save()();
  world.removeEntity(old, false);
  world.createEntity();
  const replacement = world.restoreEntity(id);
  world.addComponentToEntity(replacement, "RENDERABLE", { generation: 9 });
  expect(save()().snapshot).toEqual(createSnapshot(world));
});
