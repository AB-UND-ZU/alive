import { createCreatureWorld, toughen } from "../../features/creatures/helpers";
import { advanceUntil, FRAME, holdMove, step } from "../../testing/harness";
import { presentationSprites } from "../presentation";
import { createSnapshot } from "../snapshot";
import { getSequences } from "../systems/sequence";
import { getIdentifier } from "../utils";
import { selectNetworkView } from "./interest";
import { createReplica } from "./replica";

const setup = () => {
  const { world, hero } = createCreatureWorld(`|         |
|    I    |
|         |
|         |
|    ♀    |`);
  toughen(hero);
  const ilex = world.assertComponents(getIdentifier(world, "ilex_elite")!, ["BEHAVIOUR", "STATS"]);
  holdMove(world, ["up"]);
  advanceUntil(world, () => !ilex.BEHAVIOUR.patterns.some(p => p.name === "passive"));
  holdMove(world, []);
  const replica = createReplica();
  const view = replica.world;
  const owner = world.getEntityId(hero);
  view.metadata.localPlayerId = owner;
  let sequence = 0;
  const send = () => {
    const selection = selectNetworkView(world, owner);
    replica.receive({ sequence: sequence++, serverTime: world.metadata.elapsed,
      cells: selection.sorted, snapshot: createSnapshot(world, selection) });
  };
  const drawTurn = () => {
    const clock = world.metadata.gameEntity.REFERENCE;
    const frames = Math.ceil((clock.tick - clock.delta) / FRAME);
    for (let i = 0; i < frames; i++) replica.render(FRAME);
  };
  return { world, ilex, view, send, drawTurn, replica };
};

it("fires the three marked Ilex limbs together and replaces their previews with server discs", () => {
  const { world, ilex, view, send, drawTurn } = setup();
  advanceUntil(world, () => {
    const patterns = ilex.BEHAVIOUR.patterns;
    return patterns.some(p => p.name === "ilex" && p.memory.phase === 11) &&
      patterns.some(p => p.name === "wait" && p.memory.ticks === 0);
  }, 10000);
  send();
  const boss = view.assertById(world.getEntityId(ilex));
  const launch = () => getSequences(view, boss).find(state => state.name === "discLaunch");
  drawTurn();
  expect(Object.values(launch()!.particles)).toHaveLength(3);
  expect(view.getEntities(["HOMING"])).toHaveLength(0);
  advanceUntil(world, () => world.getEntities(["HOMING"]).length === 3);
  send();
  expect(launch()).toBeUndefined();
  expect(view.getEntities(["HOMING"])).toHaveLength(3);
});

it("shows a tulip at the end of its seed flight without creating a combatant", () => {
  const { world, ilex, view, send, drawTurn, replica } = setup();
  advanceUntil(world, () => ilex.BEHAVIOUR.patterns.some(p => p.name === "ilex" && p.memory.phase === 10));
  ilex.STATS.hp = Math.floor(ilex.STATS.maxHp * 0.8);
  const isSeed = (e: { HOMING: { type: string; decayedGeneration?: number } }) =>
    e.HOMING.type === "ilexTulip" && e.HOMING.decayedGeneration !== undefined;
  advanceUntil(world, () => world.getEntities(["HOMING"]).some(isSeed), 5000);
  send();
  const seed = view.getEntities(["HOMING"]).find(isSeed)!;
  drawTurn();
  replica.render(FRAME);
  expect(presentationSprites.get(seed)?.id).toBe("unit_ilex_tulip");
  const tulips = () => view.getEntities(["NPC"]).filter(unit => unit.NPC.type === "ilexTulip");
  expect(tulips()).toHaveLength(0);
  const generation = world.metadata.gameEntity.RENDERABLE.generation;
  advanceUntil(world, () => world.metadata.gameEntity.RENDERABLE.generation > generation);
  step(world);
  send();
  expect(tulips()).toHaveLength(1);
  expect(presentationSprites.has(seed)).toBe(false);
});
