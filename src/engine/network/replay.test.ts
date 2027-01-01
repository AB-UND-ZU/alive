import { deserialize, serialize } from "v8";
import { advance, assertHero, createAreaWorld, FRAME, giveItems } from "../../testing/harness";
import { seedRandom } from "../../testing/env";
import { firstDivergence, replaySeat } from "../../testing/replay";
import { decisionDraw, lifetime } from "../simulation";
import { createSnapshot } from "../snapshot";
import { ensurePlayerInterface } from "../../bindings/interface";
import { createHost, HostedWorld } from "./host";

const fixture = (): HostedWorld => {
  seedRandom(42);
  const world = createAreaWorld("|       |\n|  █    |\n| ♀ß    |\n|  █    |", { size: 32, level: "LEVEL_ISLAND" });
  const player = world.assertComponents(assertHero(world), ["PLAYER", "POSITION", "SPAWNABLE", "BELONGABLE"]);
  player.PLAYER.accountId = "one";
  ensurePlayerInterface(world, player);
  giveItems(world, player, [{ weapon: "sword", material: "wood", amount: 1 }]);
  const hedge = world.getEntities(["ATTACKABLE", "HARVESTABLE", "STATS"])[0];
  hedge.STATS.armor = 0;
  hedge.STATS.hp = 1;
  advance(world, 2000);
  const { POSITION, SPAWNABLE, BELONGABLE } = player;
  return {
    epoch: 42, commit: 60, elapsed: world.metadata.elapsed,
    realms: [{ snapshot: createSnapshot(world), spawn: { POSITION, SPAWNABLE, BELONGABLE } }],
  };
};

const replay = (saved: HostedWorld, delayed = false) => {
  seedRandom(123);
  const host = createHost(deserialize(serialize(saved)));
  const id = host.join("one");
  const seat = replaySeat(host, "one", 1);
  const actor = lifetime(host.progress, "LEVEL_ISLAND", id);
  const draws: number[] = [];
  const samples = Array.from({ length: 75 }, (_, frame) => {
    const arrival = frame * FRAME;
    if (frame % 9 === 0 && frame < 54) {
      const draw = decisionDraw(123, actor, draws.length, "input offset");
      draws.push(draw);
      seat.send({ kind: "axes", dirs: ["right"] }, arrival + draw * 5);
    }
    host.step(Math.max(arrival + FRAME, delayed ? 100 : 0));
    return seat.sample();
  });
  return { draws, samples };
};

it("replays the same combat, decay, collection and movement from a restored authority", () => {
  const saved = fixture();
  const first = replay(saved);
  const second = replay(saved, true);
  expect(second.draws).toEqual(first.draws);
  expect(firstDivergence(first.samples, second.samples)).toBeUndefined();
  const samples = first.samples;
  expect(samples.flatMap(s => s.effects).filter(e => e.effect === "impact")).toHaveLength(1);
  expect(samples.some(s => s.sounds.length > 0)).toBe(true);
  expect(samples.some(s => s.items.length > samples[0].items.length)).toBe(true);
  expect(samples[samples.length - 1].position.x).toBeGreaterThan(2);
  const actions = samples.filter(s => s.action);
  expect(new Set(actions.map(s => s.action)).size).toBe(actions.length);
  expect(samples.flatMap(s => s.messages).filter(m => m.type === "receipt")).toHaveLength(first.draws.length);
  second.samples[12].position.x++;
  expect(firstDivergence(first.samples, second.samples)?.index).toBe(12);
  expect(firstDivergence(first.samples, first.samples.slice(0, 14))?.index).toBe(14);
});
