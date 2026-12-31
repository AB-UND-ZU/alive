import { assertHero, createAreaWorld, FRAME, giveItems, step } from "../../testing/harness";
import { getBumpMotion, getRenderedPosition } from "../motion";
import { connectLocal } from "../protocol/memory";
import { createGrowthPrediction, previewHarvest } from "./harvest";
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
    expect(outcomes.slice(0, 4)).toEqual(Array(4).fill("applied"));
  }
);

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
  let extended = false;
  const actions = { 1: "skill", 38: "down", 54: "right", 92: "interact", 118: "skill" } as const;
  for (let frame = 1; frame <= 200; frame++) {
    const kind = actions[frame as keyof typeof actions];
    if (kind) requestAction(client.world, actor, { kind });
    if (frame === 138) client.move(["right"]);
    client.render(FRAME);
    const id = getSequence(client.world, actor, "condition")?.particles.tool;
    const out = client.world.getEntityById(id)?.PARTICLE?.offsetX === 1;
    if (out && !extended) swings.push(frame);
    extended = out;
  }
  expect(swings).toEqual([146, 155, 164, 172, 181]);
  expect(host.getEntities(["BUILDABLE"])).toHaveLength(0);
});
