import {
  FRAME,
  assertHero,
  createAreaWorld,
  giveItems,
  step,
  advance,
  trigger,
  GivenItem,
  countItems,
} from "../../testing/harness";
import { createFrameClock } from "../../renderers/interface/clock";
import { collectItem } from "../systems/collect";
import { createBubble } from "../systems/water";
import { displayedStats } from "../systems/consume";
import { placeDrop } from "../../features/items/helpers";
import { getSceneFrame } from "../../renderers/interface/frame";
import { getBumpMotion, getMotion, getRenderedPosition, moveMotion, sampleMotion, setPredictedPosition } from "../motion";
import { createCell } from "../../bindings/creation";
import { getBrightness } from "../presentation";
import { createSequence, getSequence } from "../systems/sequence";
import { harvestResource } from "../systems/harvest";
import { getLimbs } from "../systems/damage";
import { getRenderedLoot, lootHeight } from "../../renderers/interface/segments";
import { dropBagItem, dropEntity, planDrops } from "../systems/drop";
import { createHero } from "../systems/fate";
import { registerEntity, moveEntity } from "../systems/map";
import { ensurePlayerInterface } from "../../bindings/interface";
import { createPlayerInput } from "../actorInput";
import { createReplica } from "./replica";
import { createSnapshot } from "../snapshot";
import { selectNetworkView } from "./interest";
import { PLAYER } from "../components/player";
import { POSITION } from "../components/position";
import { STATS } from "../components/stats";
import { NPC } from "../components/npc";
import { ORIENTABLE } from "../components/orientable";

it.each([
  ["water", 2, 1000],
  ["rain", 2, 1000],
  ["rain", 3, 750],
] as const)("ends a %s effect at x=%i after %i ms between snapshots", (type, x, duration) => {
  const host = createAreaWorld("| ♀≈  |", { size: 32 });
  const actor = host.getEntityId(assertHero(host));
  createBubble(host, { x, y: 0 }, type, false);
  const firstFrame = 100;
  host.update(firstFrame);
  host.cleanup();
  const id = host.getEntityId(host.getEntities(["LIQUID"])[0]);
  const replica = createReplica();
  const view = replica.world;
  view.metadata.localPlayerId = actor;
  const publish = (sequence: number) => replica.receive({
    sequence, serverTime: host.metadata.elapsed,
    snapshot: createSnapshot(host, selectNetworkView(host, actor)),
  });
  const visible = () => getSceneFrame(view, 11, 11).some(
    layer => layer.entity === view.getEntityById(id) && !layer.hidden
  );

  publish(1);
  replica.render(duration - firstFrame - 1);
  expect(visible()).toBe(true);
  replica.render(1);
  expect(visible()).toBe(false);
  expect(view.getEntityById(id)).toBeDefined();

  // An older host frame can still contain the last sprite.
  host.update(duration - firstFrame - 50);
  publish(2);
  replica.render(16);
  expect(visible()).toBe(false);
  host.update(50);
  publish(3);
  expect(view.getEntityById(id)).toBeUndefined();
});

it("starts a pickup at the ground stack after turning before the previous step is confirmed", () => {
  const host = createAreaWorld("|     |\n| ♀   |\n|     |", { size: 32 });
  const id = host.getEntityId(assertHero(host));
  placeDrop(host, { x: 2, y: 2 }, [{ stackable: "coin", amount: 1 }]);
  advance(host, 1000);
  let next = 1;
  const replica = createReplica(undefined, () => next++);
  const view = replica.world;
  view.metadata.localPlayerId = id;
  const selection = selectNetworkView(host, id);
  replica.receive({
    sequence: 1, serverTime: host.metadata.elapsed, cells: selection.sorted,
    visibleCells: selection.visible, snapshot: createSnapshot(host, selection),
  });
  const actor = view.assertByIdAndComponents(id, ["POSITION"]);
  replica.prediction.move(["right"]);
  replica.render(FRAME);
  replica.prediction.move(["down"]);
  for (let i = 0; i < 15 && !getSequence(view, actor, "collect"); i++) replica.render(FRAME);

  expect(actor.POSITION).toEqual({ x: 1, y: 1 });
  expect(getRenderedPosition(actor)).toEqual({ x: 2, y: 1 });
  const flight = getSequence(view, actor, "collect")!;
  const particle = view.assertById(flight.particles.loot);
  expect(getMotion(particle)).toMatchObject({ fromX: 0, fromY: 1 });
});

it("previews only the selected ground stack and restores it when the host refuses the pickup", () => {
  const host = createAreaWorld("| ♀  |", { size: 32 });
  const hero = assertHero(host);
  const stack = placeDrop(host, { x: 2, y: 0 }, [
    { stackable: "ore", amount: 1 }, { stackable: "coin", amount: 3 },
  ]);
  advance(host, 1000);
  const id = host.getEntityId(hero);
  const replica = createReplica(undefined, () => 1);
  const view = replica.world;
  view.metadata.localPlayerId = id;
  replica.receive({
    sequence: 1, serverTime: host.metadata.elapsed,
    snapshot: createSnapshot(host, selectNetworkView(host, id)),
  });
  const actor = view.assertByIdAndComponents(id, ["INVENTORY"]);
  const ground = view.assertByIdAndComponents(host.getEntityId(stack), ["INVENTORY"]);
  const loot = () => getSceneFrame(view, 11, 11).filter(s => s.entity === ground && s.loot && !s.hidden);
  const before = loot();
  replica.prediction.move(["right"]);
  replica.render(34);
  replica.prediction.move([]);
  expect(getSequence(view, actor, "collect")?.args.itemId).toBe(stack.INVENTORY.items[1]);
  expect(getSequence(view, actor, "message")?.args.messages).toHaveLength(1);
  replica.render(250);
  expect(getSequence(view, actor, "message")?.particles).toEqual({});
  expect(loot().length).toBeLessThan(before.length);
  expect(ground.INVENTORY.items).toEqual(stack.INVENTORY.items);
  expect(actor.INVENTORY.items).toEqual(hero.INVENTORY.items);
  replica.prediction.rejected(1);
  expect(loot()).toHaveLength(before.length);
  expect(getSequence(view, actor, "collect")).toBeUndefined();
  expect(getSequence(view, actor, "message")).toBeUndefined();
});

it.each([true, false])("waits for ownership before announcing a contested pickup (wins %s)", wins => {
  const host = createAreaWorld("| ♀   |", { size: 32 });
  host.metadata.headless = true;
  const hero = assertHero(host);
  const other = createHero(host, hero);
  registerEntity(host, other);
  moveEntity(host, other, { x: 3, y: 0 });
  const stack = placeDrop(host, { x: 2, y: 0 }, [{ stackable: "coin", amount: 1 }]);
  advance(host, 1000);
  const id = host.getEntityId(hero);
  const replica = createReplica(undefined, () => 1);
  const view = replica.world;
  view.metadata.localPlayerId = id;
  const publish = (sequence: number) => replica.receive({
    sequence, serverTime: host.metadata.elapsed,
    snapshot: createSnapshot(host, selectNetworkView(host, id)),
  });
  publish(1);
  const actor = view.assertById(id);
  replica.prediction.move(["right"]);
  replica.render(34);
  replica.prediction.move([]);
  expect(getBumpMotion(actor)).toBeDefined();
  replica.render(16);
  const ground = view.assertById(host.getEntityId(stack));
  expect(getRenderedLoot(view, ground)).toEqual([]);
  const preview = getSequence(view, actor, "collect")!;
  expect(preview.particles.loot).toBeDefined();
  expect(getSequence(view, actor, "message")).toBeUndefined();

  expect(collectItem(host, wins ? hero : other, stack, wins ? "right" : "left")).toBe(true);
  step(host);
  replica.prediction.applied(1, 2);
  publish(2);
  expect(getSequence(view, actor, "collect") === preview).toBe(wins);
  // Both perspectives should see the winner's flight even when the
  // server clock is already a full pickup ahead of the packet.
  const winner = view.assertByIdAndComponents(host.getEntityId(wins ? hero : other), [POSITION]);
  const origin = stack.POSITION;
  moveMotion(view, winner, origin.x, origin.y, 32, true);
  setPredictedPosition(winner, origin);
  const walk = getMotion(winner)!;
  walk.startedAt = view.metadata.renderTime;
  for (let i = 0; i < 6; i++) {
    const time = host.metadata.elapsed + 200 + i * 16;
    replica.render(16, 400, { time, arrival: time + 200, margin: 0 });
    const particle = view.assertById(getSequence(view, winner, "collect")!.particles.loot);
    const motion = getMotion(particle)!;
    const playerX = sampleMotion(walk, view.metadata.renderTime).x;
    expect(motion.fromX + playerX).toBeCloseTo(origin.x);
    const itemX = sampleMotion(motion, view.metadata.renderTime).x + playerX;
    expect(itemX).toBeGreaterThanOrEqual(Math.min(origin.x, playerX) - 0.001);
    expect(itemX).toBeLessThanOrEqual(Math.max(origin.x, playerX) + 0.001);
  }
  expect(!!getSequence(view, actor, "collect")).toBe(wins);
  expect(getSequence(view, actor, "message")?.args.messages.length ?? 0).toBe(wins ? 1 : 0);
});

it("keeps diagonal XP in flight until the first world turn after landing", () => {
  const host = createAreaWorld("|        |\n|  ♀     |\n|        |", { size: 32 });
  host.metadata.headless = true;
  step(host, 4);
  const ground = placeDrop(host, { x: 4, y: 2 }, [{ stat: "xp", amount: 1 }]);
  const itemId = ground.INVENTORY.items.pop()!;
  createSequence(host, ground, "collect", "itemCollect", {
    origin: { x: 3, y: 1 }, drop: true, itemId, amount: 1, delay: 125,
  });
  const id = host.getEntityId(assertHero(host));
  const replica = createReplica();
  const view = replica.world;
  view.metadata.localPlayerId = id;
  replica.receive({ sequence: 1, serverTime: host.metadata.elapsed,
    snapshot: createSnapshot(host, selectNetworkView(host, id)) });
  const copy = view.assertById(host.getEntityId(ground));
  for (let frame = 0; frame < 10; frame++) replica.render(FRAME);
  expect(getSequence(view, copy, "xp")).toBeUndefined();
  for (let frame = 0; frame < 10; frame++) replica.render(FRAME);
  expect(Object.keys(getSequence(view, copy, "xp")!.particles)).toHaveLength(4);
});

it("keeps the same burst when the flight frame retires on a world turn", () => {
  const host = createAreaWorld("|        |\n|  ♀     |\n|        |", { size: 32 });
  const clock = createFrameClock(host);
  clock.advance(41 * FRAME);
  host.metadata.headless = true;
  const ground = placeDrop(host, { x: 4, y: 2 }, [{ stat: "xp", amount: 1 }]);
  createSequence(host, ground, "collect", "itemCollect", {
    origin: { x: 3, y: 1 }, drop: true, itemId: ground.INVENTORY.items.pop()!, amount: 1, delay: 125,
  });
  const id = host.getEntityId(assertHero(host));
  const replica = createReplica();
  const view = replica.world;
  view.metadata.localPlayerId = id;
  const send = (sequence: number) => replica.receive({ sequence, serverTime: host.metadata.elapsed,
    snapshot: createSnapshot(host, selectNetworkView(host, id)) });
  send(1);
  const copy = view.assertById(host.getEntityId(ground));
  for (let frame = 1; frame < 20; frame++) {
    clock.advance(FRAME);
    if (frame === 10) send(2);
    replica.render(FRAME);
  }
  const particles = getSequence(view, copy, "xp")!.particles;
  expect(Object.keys(particles)).toHaveLength(4);
  send(3);
  replica.render(FRAME);
  const spell = view.getEntities(["CASTABLE", "SEQUENCABLE"]).find(e => e.SEQUENCABLE.states.xp)!;
  expect(getSequence(view, spell, "xp")?.particles).toBe(particles);
});

it("does not replay a dot step when the recipient moves between snapshots", () => {
  const host = createAreaWorld("|         |\n| ♀       |\n|         |", { size: 32 });
  const hero = assertHero(host);
  advance(host, 1000);
  host.metadata.headless = true;
  placeDrop(host, { x: 3, y: 1 }, [{ stat: "xp", amount: 1 }]);
  step(host, 12);
  const id = host.getEntityId(hero);
  const replica = createReplica(undefined, () => 1);
  const view = replica.world;
  view.metadata.localPlayerId = id;
  replica.receive({ sequence: 1, serverTime: host.metadata.elapsed,
    snapshot: createSnapshot(host, selectNetworkView(host, id)) });
  const spell = view.getEntities(["CASTABLE", "SEQUENCABLE"]).find(e => e.SEQUENCABLE.states.xp)!;
  const dots = () => getSequence(view, spell, "xp")!.args.dots;
  const elapsed = host.metadata.elapsed - spell.SEQUENCABLE.states.xp!.started!;
  replica.render(570 - elapsed);
  const before = { ...dots() };
  setPredictedPosition(view.assertById(id), { x: 2, y: 1 });
  replica.render(1);
  expect(dots()).toEqual(before);
  step(host, Math.ceil((570 - elapsed) / FRAME));
  expect(host.assertById(view.getEntityId(spell)).SEQUENCABLE!.states.xp!.args.dots).toEqual(before);
  expect(before.up).toEqual({ x: 1, y: -2 });
  expect(before.right).toEqual({ x: 1, y: 2 });
  setPredictedPosition(view.assertById(id));
  replica.render(180);
  expect(dots()?.up).toEqual({ x: 1, y: -1 });
  expect(dots()?.right).toEqual({ x: 1, y: 1 });
});

it("animates XP between snapshots and exchanges each predicted quarter for real credit once", () => {
  const host = createAreaWorld("|       |\n| ♀     |\n|       |", { size: 32 });
  const hero = assertHero(host);
  host.metadata.headless = true;
  step(host, 15);
  const ground = placeDrop(host, { x: 3, y: 1 }, [{ stat: "xp", amount: 1 }]);
  const id = host.getEntityId(hero);
  const replica = createReplica();
  const view = replica.world;
  view.metadata.localPlayerId = id;
  let sequence = 0;
  const send = () => replica.receive({
    sequence: ++sequence, serverTime: host.metadata.elapsed,
    snapshot: createSnapshot(host, selectNetworkView(host, id)),
  });
  send();
  const actor = view.assertByIdAndComponents(id, ["STATS"]);
  const anchor = view.assertById(host.getEntityId(ground));
  const shown = () => displayedStats(actor, actor.STATS).xp;
  for (let frame = 0; frame < 12; frame++) {
    step(host);
    replica.render(FRAME);
  }
  const particles = getSequence(view, anchor, "xp")!.particles;
  expect(Object.keys(particles)).toHaveLength(4);
  send();
  const spell = host.getEntities(["CASTABLE", "SEQUENCABLE"]).find(e => e.SEQUENCABLE.states.xp)!;
  const copy = view.assertByIdAndComponents(host.getEntityId(spell), ["SEQUENCABLE"]);
  expect(getSequence(view, copy, "xp")?.particles).toBe(particles);
  let predicted = false;
  for (let frame = 1; frame <= 60; frame++) {
    step(host);
    replica.render(FRAME);
    predicted ||= shown() > actor.STATS.xp;
    expect(shown()).toBe(hero.STATS.xp);
    if (frame % 8 === 0) send();
    expect(shown()).toBe(hero.STATS.xp);
  }
  expect(predicted).toBe(true);
  expect(shown()).toBe(1);
});

it.each([false, true])("draws the landing before inventory confirmation (water: %s)", water => {
  const host = createAreaWorld(`|     |\n| ♀${water ? "~" : " "}  |\n|     |`, { size: 32 });
  const hero = assertHero(host);
  giveItems(host, hero, [{ stackable: "stick", amount: 6 }]);
  advance(host, 1000);
  host.metadata.headless = true;
  const item = host.getEntities(["ITEM", "SPRITE"]).find(e => e.ITEM.stackable === "stick")!;
  const ground = dropBagItem(host, hero, item, { x: 2, y: 1 }, 6);
  step(host);
  const replica = createReplica();
  const view = replica.world;
  const selection = selectNetworkView(host, host.getEntityId(hero));
  view.metadata.localPlayerId = selection.viewer;
  replica.receive({ sequence: 1, serverTime: host.metadata.elapsed, cells: selection.sorted,
    snapshot: createSnapshot(host, selection) });
  const copy = view.assertById(host.getEntityId(ground));
  const draw = () => getSceneFrame(view, 11, 11).filter(s => s.entity === copy && !s.hidden);
  const shadow = () => draw().some(s => !s.loot && !s.particle && !s.swimming && s.layers.length > 0);
  replica.render(10);
  expect(shadow()).toBe(false);
  expect(draw().some(s => s.swimming || s.dots)).toBe(false);
  replica.render(140);
  expect(shadow()).toBe(!water);
  expect(draw().some(s => s.swimming)).toBe(water);
  expect(draw().filter(s => s.dots).map(s => s.dots)).toEqual([6]);
  expect(draw().filter(s => s.z === lootHeight)).toHaveLength(1);
  expect(draw().some(s => s.particle)).toBe(false);
  expect(copy.INVENTORY?.items).toEqual([]);
});

it("plans the same spread from a replica's collision grid before the host drops inventory", () => {
  const world = createAreaWorld("|     |\n| ♀ß  |\n|     |", { size: 32 });
  advance(world, 1000);
  const target = world.getEntities(["ATTACKABLE", "STATS", "HARVESTABLE", "INVENTORY", "POSITION"])[0];
  giveItems(world, target, [
    { stackable: "ore", amount: 1 },
    { stackable: "stick", amount: 1 },
  ]);
  const view = selectNetworkView(world, world.getEntityId(assertHero(world)));
  const replica = createReplica();
  replica.world.metadata.localPlayerId = view.viewer;
  replica.receive({
    sequence: 1, serverTime: world.metadata.elapsed, cells: view.sorted,
    snapshot: createSnapshot(world, view),
  });
  const copy = replica.world.assertByIdAndComponents(world.getEntityId(target), ["INVENTORY", "POSITION"]);
  const plan = planDrops(replica.world, copy.POSITION, copy.INVENTORY.items);
  expect(new Set(plan.map(({ position }) => JSON.stringify(position))).size).toBe(3);
  target.STATS.hp = 0;
  const drops = dropEntity(world, target, target.POSITION);
  expect(drops.map(drop => ({
    itemId: drop.SEQUENCABLE.states.collect?.args.itemId,
    position: drop.POSITION,
  }))).toEqual(plan);
});

it("keeps the golem covered until the vanished sprite is confirmed", () => {
  const world = createAreaWorld("|       |\n|   G   |\n|       |\n|       |\n|   ♀   |", {
    size: 32, legend: { G: "golem" },
  });
  advance(world, 1000);
  const golem = world.getEntities(["NPC", "STATS"]).find(e => e.NPC.type === "golem")!;
  golem.STATS.hp = 0;
  step(world, 5);
  const id = world.getEntityId(assertHero(world));
  const replica = createReplica();
  replica.world.metadata.localPlayerId = id;
  const send = (sequence: number) => replica.receive({ sequence, serverTime: world.metadata.elapsed,
    snapshot: createSnapshot(world, selectNetworkView(world, id)) });
  send(1);
  const drawn = () => getSceneFrame(replica.world, 11, 11).map(s => s.sprite.id);
  replica.render(FRAME);
  expect(drawn()).toContain("decay");
  replica.render(350);
  expect(drawn()).toContain("decay");
  // Other limbs can start decaying while the head is already gone.
  step(world, 45);
  expect(world.getEntities(["NPC"]).some(e => e.NPC.type === "golem")).toBe(false);
  send(2);
  replica.render(FRAME);
  expect(drawn()).not.toContain("decay");
});

it("retires both oak cells together without replacing visible ground with fog", () => {
  const world = createAreaWorld("|     |\n| ♀T  |\n|     |", { size: 32, legend: { T: "stem" } });
  advance(world, 1000);
  const oak = world.getEntities(["HARVESTABLE"]).find(e => e.HARVESTABLE.resource === "oak")!;
  const ids = getLimbs(world, oak).map(part => world.getEntityId(part));
  expect(ids).toHaveLength(2);
  harvestResource(world, oak, oak.HARVESTABLE.amount);
  step(world);
  const id = world.getEntityId(assertHero(world));
  const replica = createReplica();
  const view = replica.world;
  view.metadata.localPlayerId = id;
  replica.receive({ sequence: 1, serverTime: world.metadata.elapsed,
    snapshot: createSnapshot(world, selectNetworkView(world, id)) });
  const drawn = () => getSceneFrame(view, 11, 11).filter(s =>
    s.entity && ids.includes(view.getEntityId(s.entity)));
  replica.render(300);
  expect(drawn().filter(s => s.sprite.id === "decay")).toHaveLength(2);
  replica.render(300);
  expect(drawn().length).toBe(0);
  expect(getSceneFrame(world, 11, 11).some(s => s.sprite.id === "fog" &&
    s.entity?.POSITION?.x === 2 && s.entity.POSITION.y === 1)).toBe(false);
  for (let frame = 0; frame < 20; frame++) {
    step(world);
    expect(!!world.getEntityById(ids[0])).toBe(!!world.getEntityById(ids[1]));
  }
  expect(world.getEntityById(ids[0])).toBeUndefined();
});

it("hides the expired corpse and keeps landed loot visible until the cleanup snapshot", () => {
  const world = createAreaWorld("|     |\n| ♀ß  |\n|     |", { size: 32 });
  const hero = assertHero(world);
  giveItems(world, world.assertComponents(hero, ["INVENTORY", "POSITION"]), [
    { weapon: "sword", material: "wood", amount: 1 },
  ]);
  advance(world, 1000);
  const hedge = world.getEntities(["ATTACKABLE", "STATS", "HARVESTABLE"])[0];
  hedge.STATS.hp = 0;
  world.metadata.headless = true;
  step(world, 2);

  const id = world.getEntityId(hero);
  const replica = createReplica();
  replica.world.metadata.localPlayerId = id;
  const send = (sequence: number) => replica.receive({
    sequence, serverTime: world.metadata.elapsed,
    snapshot: createSnapshot(world, selectNetworkView(world, id)),
  });
  send(1);
  const view = replica.world;
  const target = view.assertById(world.getEntityId(hedge));
  const drop = view.getEntities(["LOOTABLE", "INVENTORY", "SEQUENCABLE"])
    .find(entity => entity.SEQUENCABLE.states.collect?.args.drop)!;
  replica.render(370);
  const decay = getSequence(view, target, "decay")!.particles.decay;
  const loot = getSequence(view, drop, "collect")!.particles.loot;
  expect(decay).toBeLessThan(0);
  expect(loot).toBeLessThan(0);
  replica.render(400);
  expect(view.getEntityById(decay)).toBeUndefined();
  expect(getSceneFrame(view, 11, 11).some(sprite => sprite.entity === target)).toBe(false);
  expect(view.getEntityById(loot)).toBeDefined();
  expect(drop.INVENTORY.items).toHaveLength(0);

  advance(world, 800);
  send(2);
  replica.render(16);
  expect(view.getEntityById(decay)).toBeUndefined();
  expect(view.getEntityById(loot)).toBeUndefined();
  expect(drop.INVENTORY.items).toHaveLength(1);
});

const attacks: GivenItem[] = [
  { spell: "beam", material: "wood", amount: 1 },
  { spell: "wave", material: "wood", amount: 1 },
  { weapon: "wand", skill: "wand", material: "wood", amount: 1 },
  { weapon: "spear", skill: "spear", material: "wood", amount: 1 },
  { skill: "slash", material: "iron", amount: 10 },
  { skill: "bow", material: "iron", amount: 1 },
];

it.each(attacks)(
  "preserves damage and costs for $spell $skill with one to three connected players",
  (item) => {
    const outcomes = [0, 1, 2, 3].map((count) => {
      const world = createAreaWorld(
        "|                |\n| ♀D             |\n|                |",
        {
          size: 40,
          legend: { D: "dummy" },
        }
      );
      if (count) world.metadata.warpPlayer = () => {};
      let hero = world.assertComponents(assertHero(world), [
        PLAYER,
        POSITION,
        STATS,
        ORIENTABLE,
        "INVENTORY",
      ]);
      for (let index = 1; index < count; index++) {
        const teammate = createHero(world, hero);
        registerEntity(world, teammate);
        teammate[PLAYER].interface = undefined;
        ensurePlayerInterface(world, teammate);
        moveEntity(world, hero, { x: 20 + index, y: 20 });
        hero = world.assertComponents(teammate, [
          PLAYER,
          POSITION,
          STATS,
          ORIENTABLE,
          "INVENTORY",
        ]);
        moveEntity(world, hero, { x: 1, y: 1 });
      }
      giveItems(world, hero, [
        ...(item.skill === "slash"
          ? [{ weapon: "sword", material: "iron", amount: 1 } as const]
          : []),
        item,
        { stackable: "arrow", amount: 20 },
        { stackable: "charge", amount: 20 },
      ]);
      advance(world, 1000);
      hero[STATS].maxMp = 20;
      hero[STATS].mp = 20;
      hero[ORIENTABLE].facing = "right";
      const target = world
        .getEntities([NPC, STATS])
        .find((entity) => entity[NPC].type === "dummy")!;
      const hp = target[STATS].hp;
      const kind = item.spell ? "spell" : "skill";
      const input = createPlayerInput(world, world.getEntityId(hero));
      if (count) input.enqueueCommand({ kind }, 0, Infinity, () => {});
      else trigger(world, kind);
      world.metadata.headless = count > 0;
      const replica = createReplica();
      replica.world.metadata.localPlayerId = world.getEntityId(hero);
      for (let frame = 0; frame < 150; frame++) {
        if (count) input.onUpdate();
        step(world);
        // Uneven delivery and a brief stall must not replay gameplay on clients.
        if (frame % 3 === 0 && (frame < 30 || frame > 45))
          replica.receive({
            sequence: frame,
            serverTime: world.metadata.elapsed,
            snapshot: createSnapshot(world, selectNetworkView(world, world.getEntityId(hero))),
          });
        replica.render(1000 / 30);
      }
      replica.receive({
        sequence: 151,
        serverTime: world.metadata.elapsed,
        snapshot: createSnapshot(world, selectNetworkView(world, world.getEntityId(hero))),
      });
      expect(
        replica.world.assertByIdAndComponents(world.getEntityId(target), [
          STATS,
        ])[STATS]
      ).toEqual(target[STATS]);
      expect(
        replica.world.assertByIdAndComponents(world.getEntityId(hero), [
          STATS,
          POSITION,
        ])[STATS]
      ).toEqual(hero[STATS]);
      return {
        damage: hp - target[STATS].hp,
        mana: hero[STATS].mp,
        charges: countItems(world, hero, { stackable: "charge" }),
        arrows: countItems(world, hero, { stackable: "arrow" }),
      };
    });
    expect(outcomes[0].damage).toBeGreaterThan(0);
    expect(outcomes.slice(1)).toEqual([outcomes[0], outcomes[0], outcomes[0]]);
  }
);

it.each(["slash", "spear", "beam", "wave", "wand", "blast"] as const)(
  "animates %s between packets without creating or removing hit areas on the client",
  attack => {
    const world = createAreaWorld("| ♀          |", { size: 40 });
    const hero = world.assertComponents(assertHero(world), [PLAYER, STATS, ORIENTABLE]);
    world.metadata.headless = true;
    const item: GivenItem = attack === "blast" ? { spell: "blast", material: "iron", amount: 1 } : attacks.find(item => item.spell === attack || item.skill === attack)!;
    giveItems(world, hero, [
      ...(attack === "slash" ? [{ weapon: "sword", material: "iron", amount: 1 } as const] : []),
      item,
      { stackable: "charge", amount: 20 },
    ]);
    advance(world, 1000);
    hero.STATS.mp = hero.STATS.maxMp = 20;
    hero.ORIENTABLE.facing = "right";
    trigger(world, item.spell ? "spell" : "skill");
    const slot = attack === "wand" ? "aura" : item.spell ? "spell" : "slash";
    const casting = () => world.getEntities(["SEQUENCABLE"])
      .find(entity => entity.SEQUENCABLE.states[slot]);
    for (let frame = 0; frame < 15 && !casting(); frame++) step(world);
    const spell = casting()!;
    step(world);
    expect(spell.SEQUENCABLE.states[slot]?.particles).toEqual({});
    const replica = createReplica();
    const view = replica.world;
    const id = world.getEntityId(hero);
    view.metadata.localPlayerId = id;
    replica.receive({
      sequence: 1,
      serverTime: world.metadata.elapsed,
      snapshot: createSnapshot(world, selectNetworkView(world, id)),
    });
    const local = view.assertByIdAndComponents(world.getEntityId(spell), ["SEQUENCABLE"]);
    expect(local.SEQUENCABLE.states[slot]?.particles).toEqual({});
    const time = world.metadata.elapsed;
    replica.render(0, 0, { time, arrival: time, margin: 0 });
    expect(getSequence(view, local, slot)!.elapsed).toBeCloseTo(spell.SEQUENCABLE.states[slot]!.elapsed);
    const areas = () => view.getEntities(["EXERTABLE"]).map(e => view.getEntityId(e));
    const before = areas();
    const confirmed = JSON.stringify(local.SEQUENCABLE);
    const poses = new Set<string>();
    for (let frame = 0; frame < 24; frame++) {
      replica.render(33);
      const particles = Object.values(getSequence(view, local, slot)!.particles);
      expect(particles.every(key => key < 0)).toBe(true);
      poses.add(particles.map(key => {
        const motion = getMotion(view.assertById(key));
        return motion ? sampleMotion(motion, view.metadata.renderTime).x : key;
      }).join());
      expect(JSON.stringify(local.SEQUENCABLE)).toBe(confirmed);
      expect(areas()).toEqual(before);
    }
    expect(poses.size).toBeGreaterThanOrEqual(attack === "slash" ? 8 : 2);
  }
);

it("animates light and fountain drops without revealing terrain or healing between snapshots", () => {
  const world = createAreaWorld("|        |\n| ♀      |\n|        |", { size: 24 });
  world.metadata.headless = true;
  const hero = world.assertComponents(assertHero(world), ["LIGHT", STATS]);
  const id = world.getEntityId(hero);
  const position = { x: hero.POSITION.x + 1, y: hero.POSITION.y };
  const fountain = createCell(world, position, "fountain", "visible", false).cell;
  registerEntity(world, fountain);
  advance(world, 3000);
  hero.STATS.hp = 5;
  hero.STATS.maxHp = 20;
  createSequence(world, hero, "vision", "changeRadius", {
    fast: false, light: { brightness: 1, visibility: 1, darkness: 0 },
  });
  step(world);
  expect(getSequence(world, fountain, "fountain")!.particles).toEqual({});

  const replica = createReplica();
  const view = replica.world;
  view.metadata.localPlayerId = id;
  replica.receive({
    sequence: 1, serverTime: world.metadata.elapsed,
    snapshot: createSnapshot(world, selectNetworkView(world, id)),
  });
  const actor = view.assertByIdAndComponents(id, ["LIGHT", STATS]);
  const source = view.assertById(world.getEntityId(fountain));
  replica.render(0);
  // A late observer sees the whole fountain, including both falling sides.
  const initial = Object.values(getSequence(view, source, "fountain")!.particles);
  expect(initial).toHaveLength(9);
  expect(initial.map(id => view.assertById(id).PARTICLE?.offsetX)).toEqual(
    expect.arrayContaining([-1, 1])
  );
  const poses = new Set<number>();
  for (let frame = 0; frame < 20; frame++) {
    replica.render(33);
    poses.add(getBrightness(view, actor)!);
  }
  expect(poses.size).toBeGreaterThan(5);
  expect(actor.LIGHT).toEqual(hero.LIGHT);
  expect(actor.STATS.hp).toBe(5);
  const drops = Object.values(getSequence(view, source, "fountain")!.particles);
  expect(drops.length).toBeGreaterThan(1);
  expect(drops.every(key => key < 0)).toBe(true);
  const arcs = getSequence(view, source, "fountain")!;
  const before = arcs.args.generation;
  for (let frame = 0; frame < 120; frame++) replica.render(33);
  expect(arcs.args.generation).toBeGreaterThan(before + 4);
  expect(Object.keys(arcs.particles)).toHaveLength(9);
  expect(actor.STATS.hp).toBe(5);
  advance(world, 2600);
  expect(hero.STATS.hp).toBeGreaterThan(5);
  expect(actor.STATS.hp).toBe(5);
  replica.receive({
    sequence: 2, serverTime: world.metadata.elapsed,
    snapshot: createSnapshot(world, selectNetworkView(world, id)),
  });
  replica.render(33);
  expect(actor.STATS.hp).toBe(hero.STATS.hp);
  expect(getBrightness(view, actor)).toBe(hero.LIGHT.brightness);
  const healing = getSequence(view, source, "fountain")!.args;
  expect(healing.healingTurn).toBeGreaterThan(0);
  expect(healing.healingDrops).toBeUndefined();
  hero.STATS.hp = hero.STATS.maxHp;
  advance(world, 900);
  replica.receive({
    sequence: 3, serverTime: world.metadata.elapsed,
    snapshot: createSnapshot(world, selectNetworkView(world, id)),
  });
  replica.render(500);
  expect(getSequence(view, source, "fountain")!.args.healingTurn).toBeLessThan(0);
});

it("keeps collected quarters when movement changes the XP path before confirmation", () => {
  const host = createAreaWorld("|         |\n| ♀       |\n|         |", { size: 32 });
  const hero = assertHero(host);
  advance(host, 1000);
  host.metadata.headless = true;
  placeDrop(host, { x: 2, y: 1 }, [{ stat: "xp", amount: 1 }]);
  step(host, 25);
  const id = host.getEntityId(hero);
  const replica = createReplica(undefined, () => 1);
  const view = replica.world;
  view.metadata.localPlayerId = id;
  const send = (sequence: number) => replica.receive({
    sequence, serverTime: host.metadata.elapsed,
    snapshot: createSnapshot(host, selectNetworkView(host, id)),
  });
  send(1);
  const actor = view.assertByIdAndComponents(id, ["STATS", "POSITION"]);
  const shown = () => displayedStats(actor, actor.STATS).xp;
  replica.render(11 * FRAME);
  expect(shown()).toBe(0.5);
  replica.prediction.move(["right"]);
  replica.render(FRAME);
  expect(getRenderedPosition(actor).x).toBe(2);
  expect(shown()).toBe(0.5);
  expect(actor.STATS.xp).toBe(0);
  replica.prediction.rejected(1);
  step(host, 12);
  send(2);
  expect(shown()).toBe(0.5);
  step(host, 24);
  send(3);
  expect(shown()).toBe(1);
  expect(actor.STATS.xp).toBe(1);
});

it("draws the shoreline at the predicted cell on entry, rollback and exit", () => {
  const host = createAreaWorld("|     |\n| ♀~  |\n|     |", { size: 32 });
  advance(host, 1000);
  const hero = assertHero(host);
  const id = host.getEntityId(hero);
  let seq = 0;
  const replica = createReplica(undefined, () => ++seq);
  const view = replica.world;
  view.metadata.localPlayerId = id;
  const send = (sequence: number) => {
    const selection = selectNetworkView(host, id);
    replica.receive({ sequence, serverTime: host.metadata.elapsed, cells: selection.sorted,
      snapshot: createSnapshot(host, selection) });
  };
  send(1);
  const actor = view.assertByIdAndComponents(id, ["SWIMMABLE", "POSITION"]);
  const swimming = () => getSceneFrame(view, 11, 11).some(s => s.entity === actor && s.swimming && !s.hidden);
  replica.prediction.move(["right"]);
  replica.render(FRAME);
  expect(swimming()).toBe(true);
  expect(actor.SWIMMABLE.swimming).toBe(false);
  replica.prediction.rejected(1);
  expect(swimming()).toBe(false);
  moveEntity(host, hero, { x: 2, y: 1 });
  step(host, 12);
  send(2);
  expect(actor.SWIMMABLE.swimming).toBe(true);
  expect(swimming()).toBe(true);
  for (let i = 0; i < 15 && seq < 2; i++) replica.render(FRAME);
  expect(getRenderedPosition(actor).x).toBe(3);
  expect(swimming()).toBe(false);
  expect(actor.SWIMMABLE.swimming).toBe(true);
  replica.prediction.rejected(2);
  expect(swimming()).toBe(true);
});

it("keeps the full pickup receipt for a solo peer even after a late award", () => {
  const host = createAreaWorld("| ♀  |", { size: 32 });
  host.metadata.headless = true;
  const hero = assertHero(host);
  const ground = placeDrop(host, { x: 2, y: 0 }, [{ stackable: "coin", amount: 3 }]);
  advance(host, 1000);
  const id = host.getEntityId(hero);
  const replica = createReplica(undefined, () => 1);
  const view = replica.world;
  view.metadata.localPlayerId = id;
  const publish = (sequence: number) => replica.receive({
    sequence, serverTime: host.metadata.elapsed,
    snapshot: createSnapshot(host, selectNetworkView(host, id)),
  });
  publish(1);
  const actor = view.assertById(id);
  replica.prediction.move(["right"]);
  replica.render(34);
  replica.prediction.move([]);
  expect(getSequence(view, actor, "collect")?.particles.loot).toBeDefined();
  const message = () => getSequence(view, actor, "message")!;
  const length = message().args.messages[0].line.length;
  for (let i = 0; i < 16; i++) {
    replica.render(34);
    expect(message().particles).toEqual({});
  }
  expect(collectItem(host, hero, ground, "right")).toBe(true);
  step(host);
  replica.prediction.applied(1, 2);
  publish(2);
  replica.render(34);
  expect(Object.keys(message().particles)).toHaveLength(length);
  publish(3);
  replica.render(34);
  expect(message().args.messages).toHaveLength(1);
  expect(Object.keys(message().particles)).toHaveLength(length);
});
