import { createTimeline } from "../timeline";
import { moveEntity } from "../systems/map";
import { createHost } from "./host";
import { CommandOutcome, createCommandLedger } from "./commandLedger";
import { seedRandom } from "../../testing/env";

function scenario(period: number, inputs: number[], blocked: boolean, noise = false) {
  seedRandom(53);
  const host = createHost();
  const id = host.join("walker");
  host.identify("walker", "Walker", false);
  const hero = host.world.assertByIdAndComponents(id, ["POSITION", "MOVABLE"]);
  moveEntity(host.world, hero, { x: 4, y: 1 });
  // Let Consume install the initial equipment haste before fixing the test period.
  host.step(0, 350);
  const clock = host.world.assertByIdAndComponents(hero.MOVABLE.reference, ["REFERENCE"]).REFERENCE;
  Object.assign(clock, { tick: period, delta: 0, suspended: true });
  const commands: CommandOutcome[] = [];
  const session = host.openCommands("walker", 1, createCommandLedger(), message => {
    if (message.type === "outcome") commands.push(message);
  });
  session.setReady(true);
  const positions: [number, number][] = [];
  const timeline = createTimeline(0, () => host.nextEvent(host.serverTime - 350), at => {
    const before = hero.POSITION.x;
    host.step(at, 350 + at);
    if (before !== hero.POSITION.x) positions.push([at, hero.POSITION.x]);
  });
  if (noise) for (let t = 2; t < 1100; t += 13) timeline.enqueue(t, () => {});
  inputs.forEach((at, seq) => {
    timeline.enqueue(at, () => session.receive({
      type: "cmd", scope: session.scope, seq,
      verb: { kind: "axes", dirs: [seq % 2 ? "left" : "right"] },
    }, at));
    if (!blocked) timeline.drain(at);
  });
  while (!timeline.drain(1100, () => blocked)) { /* delayed callback */ }
  return { positions, outcomes: commands.map(c => [c.seq, c.reason]),
    worldTurns: host.world.metadata.gameEntity.RENDERABLE.generation };
}

it("keeps every 250 ms turn through a one second stall and unrelated events", () => {
  const inputs = [100, 301, 501, 801];
  const direct = scenario(250, inputs, false);
  expect(direct.positions).toEqual([[250, 5], [500, 4], [750, 5], [1000, 4]]);
  expect(scenario(250, inputs, true)).toEqual(direct);
  expect(scenario(250, inputs, true, true)).toEqual(direct);
});

it.each([249.999, 250, 250.001])("dispatches a step received at %f on its first legal instant", at => {
  expect(scenario(250, [at], true).positions).toEqual([[Math.max(at, 250), 5]]);
});

it("expires at equality using receipt time even after a blocked drain", () => {
  expect(scenario(850, [100], true).outcomes).toEqual([[0, "cooldown"]]);
  expect(scenario(849.999, [100], true).positions).toEqual([[849.999, 5]]);
});
