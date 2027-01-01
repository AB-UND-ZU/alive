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
