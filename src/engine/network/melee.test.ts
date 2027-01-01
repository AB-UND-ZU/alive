import * as turns from "../localTurn";
import { createSoundPlayer } from "./sound";
import { playedSounds } from "../../testing/env";
import { forecastTurn } from "../forecast";
import { advance, assertHero, createAreaWorld, FRAME, giveItems, holdMove, step } from "../../testing/harness";
import { createTimeline } from "../timeline";
import { createFrameClock } from "../../renderers/interface/clock";
import { getSceneFrame } from "../../renderers/interface/frame";
import { amountMessage } from "../systems/damage";
import { moveEntity } from "../systems/map";
import { queueMessage } from "../../game/assets/utils";
import { getBumpMotion, getMotion, getRenderedPosition, sampleMotion } from "../motion";
import type { CollectSequence } from "../components/sequencable";
import { predictedHealth } from "../presentation";
import { connectLocal } from "../protocol/memory";
import { createSnapshot } from "../snapshot";
import { getParticles, getSequence, getSequences } from "../systems/sequence";
import { selectNetworkView } from "./interest";
import { createReplica } from "./replica";

const setup = (hp = 1) => {
  const host = createAreaWorld("|     |\n|  █  |\n| ♀ß  |\n|  █  |", { size: 32 });
  const hero = assertHero(host);
  giveItems(host, hero, [{ weapon: "sword", material: "wood", amount: 1 }]);
  advance(host, 1000);
  const hedge = host.getEntities(["ATTACKABLE", "HARVESTABLE", "STATS", "INVENTORY"])[0];
  hedge.STATS.armor = 0;
  hedge.STATS.hp = hp;
  const id = host.getEntityId(hero);
  const targetId = host.getEntityId(hedge);
  return { host, hero, hedge, id, targetId };
};

const remote = (hp?: number) => {
  const { host, hedge, id, targetId } = setup(hp);
  host.metadata.headless = true;
  let next = 1, sequence = 0;
  const replica = createReplica(undefined, () => next++);
  const view = replica.world;
  view.metadata.localPlayerId = id;
  const send = (axisSeq?: number) => {
    const selection = selectNetworkView(host, id);
    replica.receive({
      sequence: ++sequence, serverTime: host.metadata.elapsed, cells: selection.sorted,
      snapshot: createSnapshot(host, selection),
      motion: axisSeq === undefined ? null : { axisSeq, nativeRef: sequence, tick: sequence, result: "idle" },
    });
  };
  send();
  const actor = view.assertById(id);
  const target = view.assertByIdAndComponents(targetId, ["STATS", "INVENTORY"]);
  replica.prediction.move(["right"]);
  replica.render(FRAME);
  return { host, hedge, replica, view, actor, target, send };
};

it("adopts a predicted killing blow and a moving drop without spending the inventory or restarting the flight", () => {
  const { host, hedge, replica, view, actor, target, send } = remote();
  replica.prediction.move([]);
  expect(getSequence(view, actor, "melee")?.args.pose).toBe("right");
  expect(getSequence(view, target, "marker")?.particles.scratch).toBeLessThan(0);
  expect(predictedHealth.get(target)).toBe(0);
  expect(target.STATS.hp).toBe(1);
  send();
  replica.render(370);
  const drop = getSequences(view, target).find(state => state.name === "itemCollect")!;
  const fibre = view.assertById(drop.particles.loot);
  const start = getMotion(fibre)!.startedAt;
  expect(view.getEntityId(fibre)).toBeLessThan(0);
  expect(view.getEntities(["LOOTABLE"])).toHaveLength(0);
  expect(target.INVENTORY.items).toEqual(hedge.INVENTORY.items);
  expect(getSequence(view, target, "decay")?.particles.decay).toBeLessThan(0);

  holdMove(host, ["right"]);
  step(host);
  send(1);
  replica.render(FRAME);
  const ground = view.getEntities(["LOOTABLE", "INVENTORY"])[0];
  expect(getSequence(view, ground, "collect")?.particles.loot).toBe(view.getEntityId(fibre));
  expect(getMotion(fibre)?.startedAt).toBe(start);
  expect(getSequence(view, target, "marker")?.particles).toEqual({});
  expect(getSequence(view, target, "message")?.args.messages).toHaveLength(1);
  expect(predictedHealth.has(target)).toBe(false);
  expect(target.STATS.hp).toBe(0);
});

it("starts a late drop partway through its flight instead of jumping to the landing", () => {
  const { replica, view, target } = remote();
  replica.prediction.move([]);
  replica.render(370);
  const drop = getSequences(view, target).find(state => state.name === "itemCollect")!;
  const motion = getMotion(view.assertById(drop.particles.loot))!;
  const elapsed = drop.elapsed - ((drop.args as CollectSequence).delay ?? 0);
  expect(elapsed).toBeGreaterThan(0);
  expect(view.metadata.renderTime - motion.startedAt).toBeCloseTo(elapsed);
});

it("lands on the scheduled frame even when the launch fell between paints", () => {
  const { replica, view, target } = remote();
  replica.prediction.move([]);
  replica.render(370);
  const drop = getSequences(view, target).find(state => state.name === "itemCollect")!;
  const fibre = view.assertById(drop.particles.loot);
  replica.render(100);
  const motion = getMotion(fibre)!;
  expect(sampleMotion(motion, view.metadata.renderTime).x).toBe(1);
});

it("retargets a contested landing from the displayed position and keeps other damage lines", () => {
  const { host, hedge, replica, view, target, send } = remote();
  replica.prediction.move([]);
  replica.render(370);
  replica.render(FRAME);
  const drop = getSequences(view, target).find(state => state.name === "itemCollect")!;
  const fibre = view.assertById(drop.particles.loot);
  const { renderTime: time } = view.metadata;
  const before = sampleMotion(getMotion(fibre)!, time);
  queueMessage(host, hedge, amountMessage(-5, "down", "magic"));
  holdMove(host, ["right"]);
  step(host);
  const ground = host.getEntities(["LOOTABLE", "POSITION"])[0];
  const origin = hedge.POSITION!;
  moveEntity(host, ground, origin);
  send(1);
  const confirmed = view.assertById(host.getEntityId(ground));
  expect(getSequence(view, confirmed, "collect")?.particles.loot).toBe(view.getEntityId(fibre));
  const motion = getMotion(fibre)!;
  expect(sampleMotion(motion, time).x).toBeCloseTo(before.x);
  expect(sampleMotion(motion, time + 300).x).toBe(0);
  replica.render(FRAME);
  const lines = getSequence(view, target, "message")!.args.messages;
  expect(lines.map(line => line.line.map(s => s.layers[0].char).join("")).sort()).toEqual(["-2", "-5"]);
});

it("discards a refused kill including its damage text, decay and speculative drop", () => {
  const { replica, view, actor, target } = remote();
  replica.prediction.move([]);
  replica.render(370);
  const particles = getParticles(view, target).map(p => view.getEntityId(p));
  expect(particles.length).toBeGreaterThan(2);
  const paint = jest.fn();
  view.metadata.listeners[1] = paint;
  replica.prediction.rejected(1);
  expect(paint).toHaveBeenCalled();
  replica.render(FRAME);
  expect(getBumpMotion(actor)).toBeUndefined();
  expect(predictedHealth.has(target)).toBe(false);
  expect(particles.every(id => !view.getEntityById(id))).toBe(true);
  expect(getParticles(view, target)).toEqual([]);
  expect(target.STATS.hp).toBe(1);
  expect(target.INVENTORY.items).toHaveLength(1);
});

it("keeps the second bump and predicted health through a late first hit", () => {
  const { replica, view, actor, target, send, host } = remote(4);
  holdMove(host, ["right"]);
  step(host);
  const first = getBumpMotion(actor);
  for (let frame = 0; frame < 10; frame++) replica.render(FRAME);
  replica.prediction.move([]);
  const second = getBumpMotion(actor);
  expect(second).not.toBe(first);
  send(1);
  expect(target.STATS.hp).toBe(2);
  expect(predictedHealth.get(target)).toBe(0);
  step(host, 10);
  send(2);
  replica.render(FRAME);
  expect(getBumpMotion(actor)).toBe(second);
  expect(getSequence(view, target, "message")?.args.messages).toHaveLength(2);
  expect(predictedHealth.has(target)).toBe(false);
});

it("previews the next adjacent chase turn and cancels it when the monster moves away", () => {
  const host = createAreaWorld("|     |\n| ♀0  |\n|     |", { size: 32 });
  const hero = assertHero(host);
  hero.STATS.hp = hero.STATS.maxHp = 30;
  host.metadata.headless = true;
  step(host, 15);
  const eye = host.getEntities(["NPC", "MELEE", "POSITION"]).find(e => e.NPC.type === "eye")!;
  const id = host.getEntityId(hero);
  const replica = createReplica();
  const view = replica.world;
  view.metadata.localPlayerId = id;
  const send = (sequence: number) => replica.receive({
    sequence, serverTime: host.metadata.elapsed,
    snapshot: createSnapshot(host, selectNetworkView(host, id)),
  });
  send(1);
  const player = view.assertByIdAndComponents(id, ["STATS"]);
  const attacker = view.assertById(host.getEntityId(eye));
  for (let frame = 0; frame < 8; frame++) replica.render(FRAME);
  expect(getSequence(view, attacker, "melee")?.args.pose).toBe("left");
  expect(predictedHealth.get(player)).toBeLessThan(player.STATS.hp);
  expect(player.STATS.hp).toBe(30);
  moveEntity(host, eye, { x: 4, y: 1 });
  step(host, 8);
  send(2);
  expect(predictedHealth.has(player)).toBe(false);
  expect(getSequence(view, attacker, "melee")).toBeUndefined();
  expect(getBumpMotion(attacker)).toBeUndefined();
});

it("acknowledges local melee and draws one uninterrupted item from launch through landing", () => {
  const { host, hedge } = setup();
  const item = host.assertByIdAndComponents(hedge.INVENTORY.items[0], ["SPRITE"]);
  const outcomes: string[] = [];
  const connection = connectLocal(host, (_, json) => {
    const message = JSON.parse(json);
    if (message.type === "outcome") outcomes.push(message.status);
  });
  try {
    connection.render(0);
    connection.move(["right"]);
    let visible = false;
    for (let frame = 0; frame < 36; frame++) {
      connection.render(FRAME);
      connection.move([]);
      const items = getSceneFrame(connection.world, 11, 11).filter(
        s => !s.hidden && s.sprite.id === item.SPRITE.id
      );
      if (items.length) visible = true;
      expect(items).toHaveLength(visible ? 1 : 0);
    }
    expect(visible).toBe(true);
    expect(outcomes).toEqual(["applied"]);
  } finally {
    connection.close();
  }
});

it.each(["sword", "spear", "wand"] as const)("pushes a box without a %s attack, even against a wall", weapon => {
  const host = createAreaWorld("|     |\n| ♀■ █|\n|     |", { size: 32 });
  const hero = assertHero(host);
  giveItems(host, hero, [{ weapon, material: "wood", amount: 1 }]);
  advance(host, 1000);
  const box = host.getEntities(["DISPLACABLE", "STATS", "POSITION"])[0];
  const id = host.getEntityId(hero);
  const hp = box.STATS.hp;
  for (const sequence of [1, 2]) {
    const replica = createReplica(undefined, () => 1);
    const view = replica.world;
    view.metadata.localPlayerId = id;
    const selection = selectNetworkView(host, id);
    replica.receive({ sequence, serverTime: host.metadata.elapsed, cells: selection.sorted,
      snapshot: createSnapshot(host, selection) });
    const target = view.assertById(host.getEntityId(box));
    replica.prediction.move(["right"]);
    replica.render(FRAME);
    const player = view.assertById(id);
    expect(getRenderedPosition(player)).toEqual({ x: 2, y: 1 });
    expect(getRenderedPosition(target)).toEqual({ x: 3, y: 1 });
    expect(target.POSITION).toEqual(box.POSITION);
    expect(predictedHealth.has(target)).toBe(false);
    expect(getSequence(view, target, "marker")).toBeUndefined();
    expect(getSequences(view, player).some(s =>
      ["chargeSpear", "castBolt1", "swordAttack"].includes(s.name))).toBe(false);
    replica.prediction.rejected(1);
    expect(getRenderedPosition(target)).toEqual(box.POSITION);
    expect(getRenderedPosition(player)).toEqual(hero.POSITION);
    holdMove(host, ["right"]);
    step(host);
    holdMove(host, []);
    step(host, 12);
    expect(box.STATS.hp).toBe(hp);
    expect(box.POSITION.x).toBe(3);
  }
});

it.each([499.999, 500, 500.001, 500.002, 1150])("matches contact %f ms after a lethal hedge hit with a stale snapshot", edge => {
  const { host, hero, hedge, id } = setup();
  hedge.INVENTORY.items = [];
  const clock = createFrameClock(host);
  clock.advance(0);
  holdMove(host, ["right"]);
  holdMove(host, []);
  const start = hedge.SEQUENCABLE!.states.decay!.started!;
  clock.advance(420);
  const replica = createReplica(undefined, () => 1);
  const view = replica.world;
  view.metadata.localPlayerId = id;
  replica.receive({ sequence: 14, serverTime: host.metadata.elapsed,
    snapshot: createSnapshot(host, selectNetworkView(host, id)) });
  const actor = view.assertByIdAndComponents(id, ["POSITION"]);
  const arrival = start + edge;
  replica.prediction.move(["right", "up"]);
  replica.render(FRAME, 0, { time: host.metadata.elapsed + FRAME, arrival, margin: 0 });
  // Merge input with a coincident deadline before the sequence phase.
  clock.reset();
  const timeline = createTimeline(host.metadata.elapsed, () => host.metadata.elapsed + host.nextDelay(),
    at => host.update(at - host.metadata.elapsed));
  timeline.enqueue(arrival, () => holdMove(host, ["right", "up"]));
  timeline.drain(arrival);
  expect(hero.POSITION.x).toBe(edge <= 500.001 ? 1 : 2);
  expect(getRenderedPosition(actor)).toEqual(hero.POSITION);
  expect(actor.POSITION.x).toBe(1);
});

it("acknowledges contact during decay and keeps the held attack, pickup and walking cadence", () => {
  const { host, hero, id } = setup();
  const solo = setup();
  // Let the sword equip message finish before comparing the pickup.
  advance(host, 1000);
  advance(solo.host, 1000);
  const outcomes: string[] = [];
  const connection = connectLocal(host, (_, json) => {
    const message = JSON.parse(json);
    if (message.type === "outcome") outcomes.push(message.status);
  });
  try {
    connection.render(0);
    const clock = createFrameClock(solo.host);
    clock.advance(0);
    connection.move(["right"]);
    holdMove(solo.host, ["right"]);
    const actor = connection.world.assertByIdAndComponents(id, ["POSITION"]);
    for (let frame = 0; frame < 84; frame++) {
      clock.advance(FRAME / 2);
      connection.render(FRAME / 2);
      expect(hero.POSITION).toEqual(solo.hero.POSITION);
      expect(getRenderedPosition(actor)).toEqual(hero.POSITION);
      expect(!!getSequence(connection.world, actor, "collect")?.particles.loot)
        .toBe(!!getSequence(solo.host, solo.hero, "collect")?.particles.loot);
      expect(Object.keys(getSequence(connection.world, actor, "message")?.particles ?? {}))
        .toEqual(Object.keys(getSequence(solo.host, solo.hero, "message")?.particles ?? {}));
      expect(hero.MELEE?.hits).toEqual(solo.hero.MELEE?.hits);
      expect(!!hero.SEQUENCABLE?.states.collect).toBe(!!solo.hero.SEQUENCABLE?.states.collect);
    }
    expect(hero.POSITION.x).toBeGreaterThan(2);
    expect(hero.MELEE?.hits).toBe(1);
    expect(outcomes).toEqual(["applied", "applied", "applied", "applied", "applied"]);
  } finally {
    connection.close();
  }
});

it.each([false, true])("predicts a falling leaf only if it lands before collection (landed: %s)", landed => {
  const { host, hero, hedge, id } = setup();
  const itemId = hedge.INVENTORY.items[0];
  holdMove(host, ["right"]);
  step(host);
  holdMove(host, []);
  step(host, 11);
  const ground = host.assertByIdAndComponents(host.assertById(itemId).ITEM!.carrier, ["POSITION", "SEQUENCABLE"]);
  expect(ground.SEQUENCABLE.states.collect?.args.drop).toBe(true);
  moveEntity(host, hero, { x: ground.POSITION.x, y: ground.POSITION.y - 1 });
  step(host);
  const replica = createReplica(undefined, () => 1);
  const view = replica.world;
  view.metadata.localPlayerId = id;
  replica.receive({ sequence: 13, serverTime: host.metadata.elapsed,
    snapshot: createSnapshot(host, selectNetworkView(host, id)) });
  const actor = view.assertByIdAndComponents(id, ["POSITION"]);
  const updates = landed ? 2 : 0;
  const arrival = host.metadata.elapsed + (updates + 0.5) * FRAME;
  replica.prediction.move(["down"]);
  replica.render(FRAME, 0, { time: host.metadata.elapsed + FRAME, arrival, margin: 0 });
  if (updates) step(host, updates);
  holdMove(host, ["down"]);
  step(host);
  expect(hero.SEQUENCABLE?.states.collect?.args.itemId).toBe(landed ? itemId : undefined);
  expect(getSequence(view, actor, "collect")?.args.itemId).toBe(landed ? itemId : undefined);
  expect(getRenderedPosition(actor)).toEqual(hero.POSITION);
});

it("resolves both sides of a simultaneous melee before a player step", () => {
  const host = createAreaWorld("|     |\n| 0♀0 |\n|     |", { size: 32 });
  const hero = assertHero(host);
  hero.STATS.hp = hero.STATS.maxHp = 30;
  host.metadata.headless = true;
  step(host, 15);
  const id = host.getEntityId(hero);
  const replica = createReplica();
  const view = replica.world;
  view.metadata.localPlayerId = id;
  const send = (sequence: number) => replica.receive({
    sequence, serverTime: host.metadata.elapsed,
    snapshot: createSnapshot(host, selectNetworkView(host, id)),
  });
  send(1);
  const player = view.assertByIdAndComponents(id, ["STATS"]);
  const turn = forecastTurn(view);
  if (turn.unresolved) throw turn.unresolved;
  expect(turn.strikes.size).toBe(2);
  for (let frame = 0; frame < 8; frame++) replica.render(FRAME);
  for (const attacker of turn.strikes)
    expect(getSequence(view, attacker, "melee")).toBeDefined();
  expect(player.STATS.hp).toBe(30);
  const expected = predictedHealth.get(player);
  step(host, 8);
  expect(hero.STATS.hp).toBe(28);
  expect(turn.health.get(player)).toBe(hero.STATS.hp);
  expect(expected).toBe(hero.STATS.hp);
  send(2);
  expect(player.STATS.hp).toBe(hero.STATS.hp);
  expect(predictedHealth.has(player)).toBe(false);
});

it("spends one contact before receipt and never replays its lethal cue on rejection", () => {
  const { host, id, hedge } = setup();
  const replica = createReplica(undefined, () => 7);
  const view = replica.world;
  view.metadata.localPlayerId = id;
  const sounds = createSoundPlayer();
  const frame = { sequence: 1, serverTime: host.metadata.elapsed,
    snapshot: createSnapshot(host, selectNetworkView(host, id)) };
  replica.receive(frame);
  sounds.receive(view, frame);
  const resolve = jest.spyOn(turns, "localContact");
  try {
    playedSounds.length = 0;
    replica.prediction.move(["right"]);
    replica.render(FRAME);
    expect(playedSounds).toEqual(["hit", "die"]);
    replica.prediction.move([]);
    replica.prediction.move(["left"]);
    replica.prediction.move(["right"]);
    replica.prediction.assigned(7, frame.serverTime + 50);
    hedge.STATS.hp = 10;
    replica.receive({ ...frame, snapshot: createSnapshot(host, selectNetworkView(host, id)), sequence: 2 });
    replica.prediction.assigned(7, frame.serverTime + 80);
    replica.prediction.rejected(7);
    replica.render(FRAME);
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(playedSounds).toEqual(["hit", "die"]);
    expect(hedge.STATS.hp).toBe(10);
  } finally { resolve.mockRestore(); }
});
