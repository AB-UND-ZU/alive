import { playedSounds } from "../../testing/env";
import { bait } from "../../game/assets/sprites";
import { assertHero, createAreaWorld, FRAME, giveItems, step } from "../../testing/harness";
import { getBumpMotion, getRenderedPosition } from "../motion";
import { createSnapshot } from "../snapshot";
import { selectNetworkView } from "./interest";
import { createReplica } from "./replica";
import { connectLocal } from "../protocol/memory";
import { createGrowthPrediction, previewHarvest, previewLine } from "./harvest";
import { renderPresentations } from "./presentation";
import { presentationSprites } from "../presentation";
import { requestAction } from "../playerInput";
import { plantSeed } from "../systems/harvest";
import { moveEntity } from "../systems/map";
import { getSequence } from "../systems/sequence";

it("aims a fishing line without briefly walking into the casting cell", () => {
  const host = createAreaWorld("|♀  ≈≈≈≈≈≈≈|", { size: 32 });
  const hero = assertHero(host);
  giveItems(host, hero, [
    { tool: "hook", material: "wood", amount: 1 },
    { stackable: "worm", amount: 2 },
  ]);
  step(host, 64);
  const outcomes: string[] = [];
  const client = connectLocal(host, (_, data) => {
    const message = JSON.parse(data);
    if (message.type === "outcome") outcomes.push(message.status);
  });
  client.render(0);
  const actor = client.world.assertByIdAndComponents(host.getEntityId(hero), ["POSITION"]);
  const origin = { ...actor.POSITION };
  requestAction(client.world, actor, { kind: "skill" });
  for (let frame = 0; frame < 32; frame++) {
    if (frame === 15) client.move(["right"]);
    client.render(FRAME);
    expect(getRenderedPosition(actor)).toEqual(origin);
  }
  expect(hero.CONDITIONABLE?.hook?.orientation).toBe("right");
  expect(outcomes.slice(0, 3)).toEqual(["applied", "applied", "applied"]);
});

it.each([["axe", "#"], ["pickaxe", "█"]] as const)(
  "matches three %s impacts on the native clock and stops at depletion",
  (tool, cell) => {
    const host = createAreaWorld(`|       |
| ♀${cell}    |
|       |`, { size: 32 });
    const hero = assertHero(host);
    giveItems(host, hero, [
      { weapon: "sword", material: "wood", amount: 1 },
      { tool, material: "iron", amount: 1 },
    ]);
    step(host, 64);
    const outcomes: string[] = [];
    const client = connectLocal(host, (_, data) => {
      const message = JSON.parse(data);
      if (message.type === "outcome") outcomes.push(message.status);
    });
    client.render(0);
    const actor = client.world.assertById(host.getEntityId(hero));
    requestAction(client.world, actor, { kind: "skill" });
    playedSounds.length = 0;
    const impacts: number[] = [];
    let scratching = false;
    for (let frame = 1; frame <= 51; frame++) {
      if (frame === 15) client.move(["right"]);
      client.render(FRAME);
      const particles = getSequence(client.world, actor, "condition")?.particles;
      expect(particles?.tool).toBeDefined();
      const hit = !!particles?.["scratch-0"];
      if (hit && !scratching) impacts.push(frame);
      scratching = hit;
    }
    expect(impacts).toEqual([22, 31, 40]);
    // Three swings plus the separate break sound from Drop.
    expect(playedSounds.filter(name => name === "harvest")).toHaveLength(4);
    expect(outcomes.slice(0, 4)).toEqual(Array(4).fill("applied"));
  }
);

it.each([
  ["axe", true], ["axe", false], ["pickaxe", true], ["pickaxe", false],
] as const)("keeps a box in place during %s turns (equip confirmed %s)", (tool, confirmed) => {
  const host = createAreaWorld("|      |\n| ♀■   |\n|      |", { size: 32 });
  const hero = assertHero(host);
  giveItems(host, hero, [
    { weapon: "sword", material: "wood", amount: 1 },
    { tool, material: "iron", amount: 1 },
  ]);
  step(host, 64);
  const id = host.getEntityId(hero);
  const box = host.getEntities(["DISPLACABLE", "HARVESTABLE", "POSITION"])[0];
  const client = connectLocal(host);
  try {
    client.render(0);
    const equip = () => {
      requestAction(client.world, client.world.assertById(id), { kind: "skill" });
      for (let frame = 0; frame < 15; frame++) client.render(FRAME);
    };
    if (confirmed) equip();
    const selection = selectNetworkView(host, id);
    let seq = 0;
    const replica = createReplica(undefined, () => ++seq);
    const view = replica.world;
    view.metadata.localPlayerId = id;
    replica.receive({ sequence: 1, serverTime: host.metadata.elapsed, cells: selection.sorted,
      snapshot: createSnapshot(host, selection) });
    const actor = view.assertById(id);
    const target = view.assertById(host.getEntityId(box));
    replica.render(0);
    if (!confirmed) replica.prediction.action("skill", 0);
    replica.prediction.move(["right"]);
    let hits = 0;
    let scratching = false;
    // Hold through two impacts and one more turn without a host update.
    for (let frame = 0; frame < (confirmed ? 27 : 36); frame++) {
      replica.render(FRAME);
      expect(getRenderedPosition(actor)).toEqual(hero.POSITION);
      expect(getRenderedPosition(target)).toEqual(box.POSITION);
      expect(getBumpMotion(actor)).toBeUndefined();
      const hit = !!getSequence(view, actor, "condition")?.particles["scratch-0"];
      if (hit && !scratching) hits++;
      scratching = hit;
    }
    expect(seq).toBe(3);
    expect(hits).toBe(tool === "axe" ? 2 : 0);
    if (!confirmed) equip();
    client.move(["right"]);
    for (let frame = 0; frame < 27; frame++) client.render(FRAME);
    expect(hero.POSITION.x).toBe(1);
    expect(box.POSITION.x).toBe(2);
    expect(box.HARVESTABLE.amount).toBe(tool === "axe" ? 0 : 4);
  } finally { client.close(); }
});

it("swings at a dormant plant without previewing a touch during logging or decay", () => {
  const host = createAreaWorld("|       |\n| ♀P    |\n|       |", { size: 32, legend: { P: "rose" } });
  const hero = assertHero(host);
  const plant = host.getEntities(["NPC", "HARVESTABLE"]).find(e => e.NPC.type === "rose")!;
  giveItems(host, hero, [{ tool: "axe", material: "iron", amount: 1 }]);
  step(host, 64);
  const client = connectLocal(host);
  const actor = client.world.assertById(host.getEntityId(hero));
  client.render(0);
  requestAction(client.world, actor, { kind: "skill" });
  for (let frame = 1; frame <= 45; frame++) {
    if (frame === 15) client.move(["right"]);
    client.render(FRAME);
    expect(getBumpMotion(actor)).toBeUndefined();
  }
  expect(plant.HARVESTABLE.amount).toBe(0);
  expect(getSequence(host, plant, "decay")).toBeDefined();
  client.close();
});

it("counts pending pickaxe blows even when the swing finishes before confirmation", () => {
  const host = createAreaWorld("|       |\n| ♀█    |\n|       |", { size: 32 });
  const hero = assertHero(host);
  giveItems(host, hero, [
    { weapon: "sword", material: "wood", amount: 1 },
    { tool: "pickaxe", material: "iron", amount: 1 },
  ]);
  step(host, 64);
  const client = connectLocal(host);
  try {
    const world = client.world;
    const actor = world.assertByIdAndComponents(host.getEntityId(hero), ["POSITION"]);
    requestAction(world, actor, { kind: "skill" });
    for (let frame = 0; frame < 15; frame++) client.render(FRAME);
    const swing = () => previewHarvest(world, actor, actor.POSITION, "right");
    // No host frame between local swings. The rock still shows its original amount.
    const strike = () => {
      const blow = swing();
      for (let frame = 0; frame < 11; frame++) renderPresentations(world, Infinity, FRAME, 0);
      return blow;
    };
    expect(strike()).toBeDefined();
    expect(strike()).toBeDefined();
    const last = strike();
    expect(last).toBeDefined();
    expect(swing()).toBeUndefined();
    last!.settle(false);
    expect(swing()).toBeDefined();
  } finally { client.close(); }
});

it("previews the scheduled sapling without advancing the farm", () => {
  const host = createAreaWorld("|       |\n| ♀☼    |\n|       |", { size: 32 });
  const soil = host.getEntities(["FARMABLE", "POSITION"])[0];
  const hero = assertHero(host);
  moveEntity(host, hero, soil.POSITION);
  giveItems(host, hero, [{ stackable: "berry", amount: 1 }]);
  const seed = host.getEntities(["ITEM"]).find(item => item.ITEM.stackable === "berry")!;
  plantSeed(host, hero, seed);
  step(host, 15);
  const sprout = host.assertById(soil.FARMABLE.sapling!);
  const next = soil.FARMABLE.nextGeneration!;
  const predict = createGrowthPrediction(host);
  predict(next - 1);
  expect(presentationSprites.has(sprout)).toBe(false);
  predict(next);
  expect(presentationSprites.get(sprout)?.id).toBe("sapling2");
  expect(soil.FARMABLE.progress).toBe(0);
  predict(-1);
  expect(presentationSprites.has(sprout)).toBe(false);
});

it("resumes the hammer clock after selecting and placing a fence", () => {
  const host = createAreaWorld("|       |\n| ♀     |\n|       |", { size: 32 });
  const hero = assertHero(host);
  giveItems(host, hero, [
    { tool: "hammer", material: "iron", amount: 1 },
    { stackable: "stick", amount: 3 },
  ]);
  hero.ORIENTABLE!.facing = "right";
  step(host, 64);
  const client = connectLocal(host);
  client.render(0);
  const actor = client.world.assertById(host.getEntityId(hero));
  const swings = [];
  const starts: number[] = [];
  let extended = false;
  const actions = { 1: "skill", 38: "down", 54: "right", 92: "interact", 118: "skill" } as const;
  for (let frame = 1; frame <= 200; frame++) {
    const kind = actions[frame as keyof typeof actions];
    if (kind) requestAction(client.world, actor, { kind });
    if (frame === 138) client.move(["right"]);
    client.render(FRAME);
    const start = hero.CONDITIONABLE?.hammer?.modifier;
    if (start && start !== starts.at(-1)) starts.push(start);
    const id = getSequence(client.world, actor, "condition")?.particles.tool;
    const out = client.world.getEntityById(id)?.PARTICLE?.offsetX === 1;
    if (out && !extended) swings.push(frame);
    extended = out;
  }
  expect(swings).toEqual([146, 155, 164, 173, 181]);
  const period = host.assertByIdAndComponents(hero.MOVABLE.reference, ["REFERENCE"]).REFERENCE.tick;
  expect(starts).toHaveLength(5);
  for (let i = 1; i < starts.length; i++) expect(starts[i] - starts[i - 1]).toBeCloseTo(period, 3);
  expect(host.getEntities(["BUILDABLE"])).toHaveLength(0);
});

it.each(["rose", "lever"] as const)("predicts one touch on a %s until a correction allows a retry", (cell) => {
  const host = createAreaWorld("|       |\n| ♀P    |\n|       |", { size: 32, legend: { P: cell } });
  const hero = assertHero(host);
  giveItems(host, hero, [{ weapon: "sword", material: "wood", amount: 1 }]);
  const id = host.getEntityId(hero);
  step(host, 64);
  const selection = selectNetworkView(host, id);
  let seq = 0;
  const replica = createReplica(undefined, () => ++seq);
  const view = replica.world;
  view.metadata.localPlayerId = id;
  replica.receive({ sequence: 1, serverTime: host.metadata.elapsed, cells: selection.sorted,
    snapshot: createSnapshot(host, selection) });
  const actor = view.assertById(id);
  replica.prediction.move(["right"]);
  replica.render(FRAME);
  const bump = getBumpMotion(actor);
  expect(bump).toBeDefined();
  for (let i = 0; i < 12; i++) replica.render(FRAME);
  expect(seq).toBe(2);
  expect(getBumpMotion(actor)).toBe(bump);
  expect(view.getEntities(["CLICKABLE"])[0].CLICKABLE.clicked).toBe(false);
  replica.prediction.rejected(1);
  expect(getBumpMotion(actor)).toBeUndefined();
  for (let i = 0; i < 10; i++) replica.render(FRAME);
  expect(getBumpMotion(actor)).toBeDefined();
  expect(getBumpMotion(actor)).not.toBe(bump);
});

it("casts the line up to the first obstacle and retracts a refused cast without creating bait", () => {
  const host = createAreaWorld("|♀  █≈≈≈≈≈≈|", { size: 32 });
  const hero = assertHero(host);
  giveItems(host, hero, [
    { tool: "hook", material: "wood", amount: 1 },
    { stackable: "worm", amount: 2 },
  ]);
  step(host, 64);
  const client = connectLocal(host);
  const { world } = client;
  try {
    client.render(0);
    const actor = world.assertByIdAndComponents(host.getEntityId(hero), ["POSITION", "CONDITIONABLE"]);
    requestAction(world, actor, { kind: "skill" });
    for (let frame = 0; frame < 15; frame++) client.render(FRAME);
    const toss = previewLine(world, actor, actor.POSITION, "right");
    expect(toss).toBeDefined();
    expect(previewLine(world, actor, actor.POSITION, "right")).toBeUndefined();
    for (let frame = 0; frame < 15; frame++)
      renderPresentations(world, world.metadata.elapsed + 500, FRAME, 500);
    const state = getSequence(world, actor, "condition")!;
    expect(state.particles["wire-1"]).toBeLessThan(0);
    expect(state.particles["wire-2"]).toBeUndefined();
    expect(world.assertById(state.particles.bait).SPRITE?.id).toBe(bait.id);
    expect(world.getEntities(["BAITABLE"])).toHaveLength(0);
    expect(actor.CONDITIONABLE.hook?.orientation).toBeUndefined();
    toss!.settle(false);
    renderPresentations(world, world.metadata.elapsed + 500, FRAME, 500);
    expect(Object.keys(state.particles)).toEqual(["tool"]);
    expect(hero.CONDITIONABLE?.hook?.orientation).toBeUndefined();
  } finally { client.close(); }
});
