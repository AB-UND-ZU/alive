import { createCreatureWorld, toughen } from "../../features/creatures/helpers";
import { createFrameClock } from "../../renderers/interface/clock";
import { getMotion, getRenderedPosition } from "../motion";
import { shootHoming } from "../systems/homing";
import { advance, advanceUntil, assertHero, createAreaWorld, FRAME, holdMove, step } from "../../testing/harness";
import { presentationFacings, presentationSprites } from "../presentation";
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

it.each(["ironDisc", "fireOrbit", "rubyDisc", "oakLily"] as const)(
  "follows %s corners across a missed paint and a partial confirmation", type => {
    const world = createAreaWorld("|         |\n| ♀       |\n|         |\n|         |", { size: 32 });
    const hero = assertHero(world);
    advance(world, 1000);
    const origin = { x: 3, y: 1 };
    const positions = [{ x: 4, y: 1 }, { x: 4, y: 2 }];
    if (type !== "fireOrbit") positions.push({ x: 6, y: 2 });
    const shot = shootHoming(world, hero, { type, positions }, origin);
    const clock = createFrameClock(world);
    shot.FOG!.visibility = "visible";
    const replica = createReplica();
    const view = replica.world;
    const owner = world.getEntityId(hero);
    view.metadata.localPlayerId = owner;
    const send = (sequence: number) => {
      const selection = selectNetworkView(world, owner);
      replica.receive({ sequence, serverTime: world.metadata.elapsed,
        cells: selection.sorted, snapshot: createSnapshot(world, selection) });
    };
    send(1);
    const copy = view.assertByIdAndComponents(world.getEntityId(shot), ["POSITION", "HOMING"]);
    replica.render(14 * FRAME);
    expect(getRenderedPosition(copy)).toEqual(positions[1]);
    expect(copy.POSITION).toEqual(origin);
    expect(copy.HOMING.positions).toEqual(positions);
    expect(getMotion(copy)!.fromX).toBeCloseTo(positions[0].x);
    const start = getMotion(copy)!.startedAt;
    clock.advance(3 * FRAME);
    expect(shot.POSITION).toEqual(positions[0]);
    send(2);
    expect(getRenderedPosition(copy)).toEqual(positions[1]);
    expect(getMotion(copy)!.startedAt).toBe(start);
    clock.advance(11 * FRAME);
    expect(getRenderedPosition(copy)).toEqual(shot.POSITION);
    expect(presentationFacings.get(copy)).toBe(shot.ORIENTABLE?.facing);
    clock.advance(9 * FRAME);
    replica.render(9 * FRAME);
    expect(getMotion(copy)!.fromY).toBeCloseTo(positions[1].y);
    expect(getRenderedPosition(copy)).toEqual(shot.POSITION);
    expect(getMotion(copy)!.startedAt).toBeCloseTo(world.metadata.elapsed);
    send(3);
    expect(getRenderedPosition(copy)).toBe(copy.POSITION);
    expect(presentationFacings.has(copy)).toBe(false);
  }
);

it("drops the remaining preview when a partial update redirects a disc", () => {
  const host = createAreaWorld("|         |\n| ♀       |\n|         |", { size: 32 });
  const hero = assertHero(host);
  advance(host, 1000);
  const shot = shootHoming(host, hero, {
    type: "goldDisc", positions: [{ x: 7, y: 1 }], ttl: 2,
  }, { x: 3, y: 1 });
  shot.FOG!.visibility = "visible";
  const replica = createReplica();
  const id = host.getEntityId(hero);
  replica.world.metadata.localPlayerId = id;
  const send = (sequence: number) => {
    const selection = selectNetworkView(host, id);
    replica.receive({ sequence, serverTime: host.metadata.elapsed,
      cells: selection.sorted, snapshot: createSnapshot(host, selection) });
  };
  send(1);
  const copy = replica.world.assertByIdAndComponents(host.getEntityId(shot), ["POSITION"]);
  replica.render(24 * FRAME);
  expect(getRenderedPosition(copy)).toEqual({ x: 5, y: 1 });
  step(host, 3);
  shot.HOMING.positions = [{ x: 4, y: 2 }];
  send(2);
  expect(getRenderedPosition(copy)).toEqual(shot.POSITION);
  replica.render(FRAME);
  expect(getRenderedPosition(copy)).toEqual({ x: 4, y: 2 });
});
