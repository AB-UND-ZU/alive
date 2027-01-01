import { chooseTarget } from "../systems/ai";
import { createCell } from "../../bindings/creation";
import { registerEntity } from "../systems/map";
import { deserialize, serialize } from "v8";
import { seedRandom } from "../../testing/env";
import { savePages } from "../journal";
import { createHost } from "./host";
import { createPublication } from "./publication";
import { moveEntity } from "../systems/map";
import { writing } from "../changes";
import { sendHostCommand } from "../../testing/hostCommands";

it("applies independent cuts without advancing saves or sharing private rows", () => {
  seedRandom(37);
  const host = createHost();
  const ids = ["one", "two"];
  for (const id of ids) host.join(id);
  const mirror = createPublication();
  const world = host.world;
  const hero = world.assertByIdAndComponents(host.actorId("one"), ["POSITION", "PLAYER"]);
  const friend = world.assertByIdAndComponents(host.actorId("two"), ["POSITION", "PLAYER"]);
  moveEntity(world, friend, { ...hero.POSITION });
  const saving = host.captureSave(true);
  for (let turn = 0; turn < 7; turn++) {
    if (turn === 1) sendHostCommand(host, "one", ["right"]);
    if (turn === 2) writing(friend.PLAYER).sight = {};
    if (turn === 3) moveEntity(world, hero, { x: 0, y: 1 });
    const since = mirror.tick;
    const { data, cuts } = host.capturePublication(turn === 0, since);
    const expected = host.beginPublication();
    const frames = ids.map(id => host.frame(id, since, true));
    expected();
    host.step();
    const pages = savePages(cuts);
    cuts.forEach(cut => cut.finish());
    const batch = deserialize(serialize({ data, pages }));
    mirror.apply(batch.data, batch.pages);
    const done = mirror.beginPublication();
    ids.forEach((id, index) => {
      const actual = mirror.frame(id, since, true);
      expect(actual).toEqual(frames[index]);
      expect(actual.parts?.viewer).toBe(host.actorId(id));
    });
    done();
  }
  expect(savePages(saving.cuts).length).toBeGreaterThan(0);
  saving.cuts.forEach(cut => cut.finish());
});

it("announces target switches two turns ahead, filters private identities and cancels invalid decisions", () => {
  const host = createHost();
  const { world } = host;
  const a = host.join("a"), b = host.join("b");
  const first = world.assertByIdAndComponents(a, ["POSITION", "PLAYER", "STATS"]);
  const second = world.assertByIdAndComponents(b, ["POSITION", "PLAYER", "STATS"]);
  const mob = world.assertComponents(createCell(world, { x: 4, y: 1 }, "orb", "visible", false).cell,
    ["POSITION", "BEHAVIOUR"]);
  registerEntity(world, mob);
  const id = world.getEntityId(mob);
  const size = world.metadata.gameEntity.LEVEL.size;
  moveEntity(world, first, { x: 2, y: 1 });
  moveEntity(world, second, { x: 8, y: 1 });
  expect(chooseTarget(world, mob, 10)).toBe(first);
  moveEntity(world, second, { x: 5, y: 1 });
  expect(chooseTarget(world, mob, 11)).toBe(first);
  expect(mob.BEHAVIOUR.targeting).toEqual({ active: a });
  expect(new Map(host.frame("a").snapshot.entities).get(id)?.BEHAVIOUR).not.toHaveProperty("challenger");
  expect(chooseTarget(world, mob, 12)).toBe(first);
  expect(mob.BEHAVIOUR.targeting).toEqual({ active: a, pending: b, effective: 14 });
  const restored = createHost(host.save());
  const loaded = restored.world.assertByIdAndComponents(id, ["BEHAVIOUR", "POSITION"]);
  expect(loaded.BEHAVIOUR.targeting).toEqual(mob.BEHAVIOUR.targeting);
  restored.join("b");
  expect(chooseTarget(restored.world, loaded, 13)).toBeUndefined();
  expect(loaded.BEHAVIOUR.targeting).toEqual({ active: null, pending: b, effective: 14 });
  expect(chooseTarget(restored.world, loaded, 14)).toBe(restored.world.getEntityById(b));
  first.PLAYER.sight = { [4 * size + 1]: true, [2 * size + 1]: true };
  second.PLAYER.sight = { ...first.PLAYER.sight, [5 * size + 1]: true };
  const mirror = createPublication();
  const capture = () => {
    const { data, cuts } = host.capturePublication(mirror.tick < 0, mirror.tick);
    mirror.apply(data, savePages(cuts));
    cuts.forEach(c => c.finish());
  };
  capture();
  const read = (viewer: string) => new Map(mirror.frame(viewer, -1, true).snapshot.entities)
    .get(id)?.BEHAVIOUR;
  const finish = mirror.beginPublication();
  expect(read("a")).toMatchObject({ targeting: { active: a, pending: null, effective: 14 } });
  expect(read("b")).toMatchObject({ targeting: { active: a, pending: b, effective: 14 } });
  finish();
  moveEntity(world, second, { x: 8, y: 1 });
  expect(chooseTarget(world, mob, 13)).toBe(first);
  expect(chooseTarget(world, mob, 14)).toBe(second);
  moveEntity(world, second, { x: 6, y: 1 });
  expect(chooseTarget(world, mob, 15)).toBe(second);
  expect(mob.BEHAVIOUR.targeting).toEqual({ active: b });
  writing(second.STATS).hp = 0;
  expect(chooseTarget(world, mob, 16)).toBeUndefined();
  capture();
  expect(read("a")).toMatchObject({ targeting: { active: null, pending: a, effective: 18 } });
  writing(first.PLAYER).connected = false;
  expect(chooseTarget(world, mob, 17)).toBeUndefined();
  expect(mob.BEHAVIOUR.targeting).toEqual({ active: null });
  writing(first.PLAYER).connected = true;
  chooseTarget(world, mob, 18);
  expect(chooseTarget(world, mob, 19)).toBeUndefined();
  expect(chooseTarget(world, mob, 20)).toBe(first);
});
