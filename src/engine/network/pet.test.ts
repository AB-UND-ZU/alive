import { createCreatureWorld, getCreature } from "../../features/creatures/helpers";
import { getItemSprite } from "../../game/assets/utils";
import { FRAME, giveItems, step } from "../../testing/harness";
import { entities } from "..";
import { getMotion, getRenderedPosition } from "../motion";
import { pendingPickups, predictedHealth } from "../presentation";
import { createSnapshot } from "../snapshot";
import { createItemAsDrop, dropBagItem } from "../systems/drop";
import { refreshPetClock } from "../systems/petCare";
import { getSequence, getSequences } from "../systems/sequence";
import { selectNetworkView } from "./interest";
import { createReplica } from "./replica";

const setup = (stackable: "stick" | "apple", thrown = false, obstacle = false) => {
  const { world, hero } = createCreatureWorld(obstacle ? "|       |\n| ♀P±   |\n|       |" : "| ♀P    |", { P: "pet" });
  const pet = world.assertComponents(getCreature(world, "pet"), ["TAMEABLE", "STATS", "BELONGABLE"]);
  const owner = world.getEntityId(hero);
  pet.TAMEABLE.owner = owner;
  pet.BELONGABLE.faction = hero.BELONGABLE!.faction;
  pet.TAMEABLE.attributes = {};
  pet.TAMEABLE.skills = [];
  pet.STATS.haste = 1;
  refreshPetClock(world, pet, pet.STATS, pet.TAMEABLE);
  if (stackable === "apple") pet.STATS.hp = 3;
  const item = { stackable, amount: 1, bound: false };
  const position = { x: hero.POSITION.x + 3, y: hero.POSITION.y };
  if (thrown) {
    const [stick] = giveItems(world, hero, [item]);
    dropBagItem(world, hero, world.assertComponents(stick, ["ITEM", "SPRITE"]), position);
  } else createItemAsDrop(world, position, entities.createItem, {
    ITEM: item, SPRITE: getItemSprite(item),
  });
  const replica = createReplica();
  const view = replica.world;
  view.metadata.localPlayerId = owner;
  let sequence = 0;
  const send = (frames: number) => {
    step(world, frames);
    const selection = selectNetworkView(world, owner);
    replica.receive({ sequence: sequence++, serverTime: world.metadata.elapsed,
      cells: selection.sorted, visibleCells: selection.visible, snapshot: createSnapshot(world, selection) });
  };
  send(thrown ? 113 : 7);
  const actor = view.assertByIdAndComponents(world.getEntityId(pet), ["POSITION", "STATS", "INVENTORY"]);
  const draw = (frames: number) => {
    for (let i = 0; i < frames; i++) replica.render(FRAME);
  };
  return { world, view, pet, actor, draw, send };
};

it.each(["apple", "stick"] as const)("previews fetching %s without moving the pet or spending its cargo", stackable => {
  const { view, actor, draw, send } = setup(stackable);
  draw(3);
  expect(getRenderedPosition(actor).x).toBe(actor.POSITION.x + 1);
  send(3);
  expect(getRenderedPosition(actor)).toEqual(actor.POSITION);
  draw(10);
  expect(getSequence(view, actor, "collect")?.particles.loot).toBeLessThan(0);
  expect(actor.INVENTORY.items).toHaveLength(0);
  send(10);
  draw(9);
  expect(actor.INVENTORY.items).toHaveLength(1);
  expect(predictedHealth.get(actor)).toBe(stackable === "apple" ? 5 : undefined);
  const flights = getSequences(view, actor).filter(s => s.name === "itemCollect" && s.particles.loot < 0);
  expect(flights).toHaveLength(stackable === "apple" ? 0 : 1);
  send(9);
  expect(predictedHealth.has(actor)).toBe(false);
  expect(actor.INVENTORY.items).toHaveLength(0);
});

it("restores the ground item when the pet stops foraging before collecting", () => {
  const { view, pet, actor, draw, send } = setup("stick");
  draw(3);
  send(3);
  draw(10);
  const ground = view.getEntities(["LOOTABLE"]).find(entity => pendingPickups.has(entity))!;
  expect(ground).toBeDefined();
  pet.BEHAVIOUR!.patterns = [];
  send(10);
  expect(pendingPickups.has(ground)).toBe(false);
  expect(getSequence(view, actor, "collect")).toBeUndefined();
});

it("waits for the first pet turn after the fetch timeout before tossing the stick", () => {
  const { view, actor, draw, send } = setup("stick", true);
  const tossing = () => getSequences(view, actor).some(s => s.name === "itemCollect" && s.particles.loot);
  expect(actor.INVENTORY.items).toHaveLength(1);
  draw(5);
  expect(tossing()).toBe(false);
  send(5);
  draw(6);
  expect(tossing()).toBe(true);
  send(6);
  expect(actor.INVENTORY.items).toHaveLength(0);
});

it("holds an attack pet at level entry and predicts the next strike on a named opponent", () => {
  const { world, hero } = createCreatureWorld("| ♀PE |", { P: "pet", E: "prism" });
  const pet = world.assertComponents(getCreature(world, "pet"), [
    "TAMEABLE", "STATS", "BEHAVIOUR", "POSITION", "INVENTORY", "BELONGABLE",
  ]);
  const enemy = world.assertComponents(getCreature(world, "prism"), ["STATS", "BEHAVIOUR"]);
  enemy.BEHAVIOUR.patterns = [];
  enemy.STATS.hp = 25;
  enemy.STATS.armor = 0;
  const owner = world.getEntityId(hero);
  pet.TAMEABLE.owner = owner;
  pet.BELONGABLE.faction = hero.BELONGABLE!.faction;
  pet.TAMEABLE.attributes = {};
  pet.TAMEABLE.skills = ["attack"];
  giveItems(world, pet, [{ weapon: "sword", material: "iron", amount: 0, bound: true }]);
  pet.STATS.haste = 1;
  refreshPetClock(world, pet, pet.STATS, pet.TAMEABLE);
  const position = { ...pet.POSITION };
  step(world, 10);
  expect(pet.POSITION).toEqual(position);
  pet.BEHAVIOUR.patterns.find(p => p.name === "pet")!.memory.opponent = world.getEntityId(enemy);
  step(world, 7);
  const replica = createReplica();
  const view = replica.world;
  view.metadata.localPlayerId = owner;
  const selection = selectNetworkView(world, owner);
  replica.receive({ sequence: 1, serverTime: world.metadata.elapsed,
    cells: selection.sorted, snapshot: createSnapshot(world, selection) });
  const actor = view.assertById(world.getEntityId(pet));
  const target = view.assertById(world.getEntityId(enemy));
  for (let i = 0; i < 3; i++) replica.render(FRAME);
  expect(getSequence(view, actor, "melee")?.args.pose).toBe("right");
  expect(predictedHealth.get(target)).toBeLessThan(25);
  expect(target.STATS?.hp).toBe(25);
  step(world, 3);
  expect(enemy.STATS.hp).toBe(predictedHealth.get(target));
});

it("previews a pet disc, keeps the flight through confirmation and predicts its hit once", () => {
  const { world, hero } = createCreatureWorld("| ♀P E  |", { P: "pet", E: "prism" });
  const pet = world.assertComponents(getCreature(world, "pet"), ["TAMEABLE", "STATS", "BELONGABLE"]);
  const enemy = world.assertComponents(getCreature(world, "prism"), ["STATS", "BEHAVIOUR"]);
  enemy.BEHAVIOUR.patterns = [];
  enemy.STATS.hp = 25;
  const owner = world.getEntityId(hero);
  pet.TAMEABLE.owner = owner;
  pet.BELONGABLE.faction = hero.BELONGABLE!.faction;
  pet.TAMEABLE.attributes = { aggression: true };
  pet.TAMEABLE.skills = ["disc"];
  pet.STATS.haste = 1;
  refreshPetClock(world, pet, pet.STATS, pet.TAMEABLE);
  const replica = createReplica();
  const view = replica.world;
  view.metadata.localPlayerId = owner;
  let sequence = 0;
  const send = (frames: number) => {
    step(world, frames);
    const selection = selectNetworkView(world, owner);
    replica.receive({ sequence: sequence++, serverTime: world.metadata.elapsed,
      cells: selection.sorted, snapshot: createSnapshot(world, selection) });
  };
  const draw = (frames: number) => {
    for (let i = 0; i < frames; i++) replica.render(FRAME);
  };
  send(7);
  const actor = view.assertById(world.getEntityId(pet));
  const target = view.assertById(world.getEntityId(enemy));
  draw(3);
  expect(getSequences(view, actor).find(s => s.name === "discLaunch")?.particles[0]).toBeLessThan(0);
  expect(view.getEntities(["HOMING"])).toHaveLength(0);
  send(3);
  draw(4);
  send(4);
  const shot = view.getEntities(["HOMING", "POSITION"])[0];
  expect(getSequences(view, actor).some(s => s.name === "discLaunch")).toBe(false);
  draw(8);
  expect(getRenderedPosition(shot).x).toBe(shot.POSITION.x + 1);
  const started = getMotion(shot)!.startedAt;
  send(8);
  expect(getMotion(shot)!.startedAt).toBe(started);
  draw(10);
  const hp = predictedHealth.get(target);
  expect(hp).toBeLessThan(25);
  expect(target.STATS?.hp).toBe(25);
  send(10);
  expect(target.STATS?.hp).toBe(hp);
  expect(predictedHealth.has(target)).toBe(false);
});

it("reserves the same detour around a fence as the host before the pet can collect", () => {
  const { actor, pet, draw, send } = setup("stick", false, true);
  const from = { ...actor.POSITION };
  draw(3);
  const predicted = { ...getRenderedPosition(actor) };
  expect(predicted.x).toBe(from.x);
  expect(predicted.y).not.toBe(from.y);
  expect(actor.POSITION).toEqual(from);
  send(3);
  expect(pet.POSITION).toEqual(predicted);
  expect(getRenderedPosition(actor)).toEqual(predicted);
});
