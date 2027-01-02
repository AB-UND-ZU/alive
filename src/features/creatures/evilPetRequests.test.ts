import { createHero } from "../../engine/systems/fate";
import { Item, Stackable } from "../../engine/components/item";
import { collectItem } from "../../engine/systems/collect";
import { getSequence } from "../../engine/systems/sequence";
import { dropBagItem } from "../../engine/systems/drop";
import { getCellEntities, moveEntity, registerEntity } from "../../engine/systems/map";
import { dialogStart, heart, shoutStart } from "../../game/assets/sprites";
import { colors } from "../../game/assets/colors";
import { resolveSprite } from "../../game/assets/spriteIds";
import { createShout, sleep1, sleep2 } from "../../game/assets/ui";
import { getItemSprite } from "../../game/assets/utils";
import { placeGlacierCombat, updateGlacierCombat } from "../../game/levels/glacier/combat";
import { GlacierRoom } from "../../game/levels/glacier/rooms";
import { advance, advanceUntil, countItems, giveItems, holdMove } from "../../testing/harness";
import { createCreatureWorld, getCreature, giveSword, toughen } from "./helpers";

const rewards: [Partial<Item>, number][] = [
  [{ consume: "key", material: "iron" }, 1],
  [{ consume: "key", element: "water" }, 1],
  [{ consume: "potion", material: "iron", stat: "hp" }, 5],
];

function encounter() {
  const { world, hero } = createCreatureWorld("| ♀ |", {}, { level: "LEVEL_GLACIER", size: 64 });
  const room: GlacierRoom = { kind: "miniboss", center: { x: 14, y: 12 }, doors: [{ x: 14, y: 18 }] };
  const fight = {};
  placeGlacierCombat(world, room);
  const pet = getCreature(world, "evilPet");
  moveEntity(world, hero, { x: 14, y: 16 });
  updateGlacierCombat(world, room, fight);
  const blocked = () => {
    updateGlacierCombat(world, room, fight);
    return getCellEntities(world, room.doors[0]).some(e => e.BLOCKABLE);
  };
  const approach = () => moveEntity(world, hero, { x: 15, y: 12 });
  const asking = (item: Omit<Item, "amount">) => pet.TOOLTIP.dialogs[0]?.[1].name === getItemSprite(item, "display").name;
  const takeRewards = (delivered: boolean) => {
    for (const [item, amount] of rewards) {
      const find = () => world.getEntities(["LOOTABLE", "INVENTORY", "POSITION"]).find(
        drop => !drop.NPC && countItems(world, drop, item) === amount
      );
      advanceUntil(world, () => !!find());
      const drop = find()!;
      if (delivered) {
        expect(drop.LOOTABLE.droppedBy).toBe(world.getEntityId(pet));
        expect(Math.abs(drop.POSITION.x - hero.POSITION.x) + Math.abs(drop.POSITION.y - hero.POSITION.y)).toBe(1);
      }
      expect(collectItem(world, hero, drop)).toBe(true);
      advanceUntil(world, () => countItems(world, hero, item) === amount);
    }
  };
  return { world, hero, pet, blocked, approach, asking, takeRewards };
}

it("keeps the room open for the second player and accepts a teammate's matching gift", () => {
  const { world, hero, blocked, pet, asking } = encounter();
  world.metadata.warpPlayer = () => {};
  const visitor = createHero(world, hero);
  registerEntity(world, visitor);
  moveEntity(world, hero, { x: 32, y: 12 });
  moveEntity(world, visitor, { x: 15, y: 12 });
  giveItems(world, visitor, [{ stackable: "apple", amount: 1 }]);
  expect(blocked()).toBe(false);
  advanceUntil(world, () => asking({ stackable: "apple" }), 1500);
  moveEntity(world, hero, { x: 12, y: 12 });
  const [apple] = giveItems(world, hero, [{ stackable: "apple", amount: 1 }]);
  dropBagItem(world, hero, world.assertComponents(apple, ["ITEM", "SPRITE"]), { x: 13, y: 12 });
  advanceUntil(world, () => countItems(world, pet, { stackable: "apple" }) === 1, 2000);
  visitor.PLAYER.connected = false;
  expect(blocked()).toBe(false);
  moveEntity(world, hero, { x: 32, y: 12 });
  expect(blocked()).toBe(false);
});

it.each([1, 2])("rewards food, a valuable gift and a game of fetch only once with %i players", count => {
  const { world, hero, pet, blocked, approach, asking, takeRewards } = encounter();
  if (count === 2) {
    world.metadata.warpPlayer = () => {};
    const visitor = createHero(world, hero);
    registerEntity(world, visitor);
    moveEntity(world, visitor, { x: 6, y: 14 });
  }
  toughen(hero);
  const gifts = giveItems(world, hero, [
    { stackable: "apple", amount: 2 }, { stackable: "soup", amount: 1 },
    { stackable: "cod", amount: 1 }, { stackable: "ingot", amount: 1 },
    { stackable: "stick", amount: 1 },
  ]);
  const offer = (index: number, amount = 1) => {
    const item = world.assertComponents(gifts[index], ["ITEM", "SPRITE"]);
    advanceUntil(world, () => asking(item.ITEM));
    return dropBagItem(world, hero, item, { x: 13, y: 12 }, amount);
  };

  advance(world, 1000);
  expect([sleep1.id, sleep2.id]).toContain(pet.TOOLTIP.idle?.id);
  expect(blocked()).toBe(false);
  approach();
  const apples = offer(0, 2);
  advanceUntil(world, () => countItems(world, apples, { stackable: "apple" }) === 1);
  expect(pet.TOOLTIP.dialogs).toEqual([]);
  expect(getSequence(world, pet, "collect")).toBeDefined();
  advanceUntil(world, () => countItems(world, pet, { stackable: "apple" }) === 1);
  offer(1);
  offer(3);
  offer(4);
  advanceUntil(world, () => countItems(world, pet, { stackable: "stick" }) === 1);
  const positions: string[] = [];
  advanceUntil(world, () => {
    const point = [pet.POSITION.x - hero.POSITION.x, pet.POSITION.y - hero.POSITION.y].join(",");
    if (positions.at(-1) !== point) positions.push(point);
    return pet.TOOLTIP.idle?.id === heart.id;
  }, 30000);
  const ring = ["0,-1", "1,-1", "1,0", "1,1", "0,1", "-1,1", "-1,0", "-1,-1"];
  const begin = positions.indexOf(ring[0]);
  expect(positions.slice(begin, begin + 17)).toEqual([...ring, ...ring, ring[0]]);
  const heartAt = world.metadata.playtime;
  advanceUntil(world, () => world.getEntities(["LOOTABLE", "INVENTORY"]).some(drop =>
    drop.LOOTABLE.droppedBy === world.getEntityId(pet) && countItems(world, drop, { stackable: "stick" }) === 1
  ));

  takeRewards(true);
  advance(world, heartAt + 2600 - world.metadata.playtime);
  expect(blocked()).toBe(false);
  expect(pet.TOOLTIP.idle?.id).toBe(heart.id);
  const center = { x: 14, y: 12 };
  moveEntity(world, hero, center);
  advanceUntil(world, () => [sleep1.id, sleep2.id].includes(pet.TOOLTIP.idle?.id ?? ""));
  expect([sleep1.id, sleep2.id]).toContain(pet.TOOLTIP.idle?.id);
  expect(pet.POSITION).not.toEqual(center);
  moveEntity(world, hero, { x: 15, y: 13 });
  advanceUntil(world, () => pet.POSITION.x === center.x && pet.POSITION.y === center.y);
  advanceUntil(world, () => [sleep1.id, sleep2.id].includes(pet.TOOLTIP.idle?.id ?? ""));
  const sleeping = pet.TOOLTIP.idle?.id;
  advanceUntil(world, () => pet.TOOLTIP.idle?.id !== sleeping, 1000);
  giveSword(world, hero);
  moveEntity(world, hero, { x: pet.POSITION.x, y: pet.POSITION.y + 1 });
  holdMove(world, ["up"]);
  advanceUntil(world, () => pet.BELONGABLE.faction === "hostile" && blocked());
  holdMove(world, []);
  pet.STATS.hp = 0;
  advanceUntil(world, () => !blocked());
  advance(world, 2000);
  for (const stackable of ["salmon", "pike", "ingot", "soup"] as const) {
    const amount = stackable === "salmon" || stackable === "pike" ? 5 : 1;
    expect(world.getEntities(["LOOTABLE", "INVENTORY"]).some(drop => countItems(world, drop, { stackable }) === amount)).toBe(true);
  }
  for (const [item, amount] of rewards) {
    expect(countItems(world, hero, item)).toBe(amount);
    expect(world.getEntities(["LOOTABLE", "INVENTORY"]).every(drop => countItems(world, drop, item) === 0)).toBe(true);
  }
});

it("shows two white requests and a red last request, giving the hero time to answer each", () => {
  const { world, hero, pet, blocked, approach } = encounter();
  toughen(hero);
  approach();
  const generation = world.metadata.gameEntity.REFERENCE.tick;
  const asks: number[] = [];
  for (const first of [dialogStart, dialogStart, shoutStart]) {
    advanceUntil(world, () => pet.TOOLTIP.dialogs[0]?.[0].id === first.id);
    const start = world.metadata.playtime;
    asks.push(start);
    expect(pet.TOOLTIP.override).toBe("visible");
    expect(["Salmon", "Pike"]).toContain(pet.TOOLTIP.dialogs[0][1].name);
    advanceUntil(world, () => !pet.TOOLTIP.dialogs.length);
    expect(Math.abs(world.metadata.playtime - start - 5000)).toBeLessThanOrEqual(generation);
    expect(pet.BELONGABLE.faction).toBe("animal");
  }
  advanceUntil(world, () => pet.BELONGABLE.faction === "hostile");
  asks.push(world.metadata.playtime);
  for (const [index, time] of asks.slice(1).entries())
    expect(Math.abs(time - asks[index] - 7000)).toBeLessThanOrEqual(generation);
  advanceUntil(world, () => getSequence(world, pet, "dialog")?.args.text.length === 5);
  expect(getSequence(world, pet, "dialog")!.args.text).toEqual(createShout("..."));
  expect(pet.TOOLTIP.dialogs[0][0].id).toBe(shoutStart.id);
  expect(blocked()).toBe(true);
});


it("switches from a red request to combat on a sword hit and drops the room rewards on death", () => {
  const { world, hero, pet, approach, takeRewards } = encounter();
  toughen(hero);
  giveSword(world, hero);
  approach();
  advanceUntil(world, () => pet.TOOLTIP.dialogs[0]?.[0].id === shoutStart.id, 15000);
  advanceUntil(world, () => {
    const bubble = getSequence(world, pet, "dialog")?.particles.bubble;
    return !!world.getEntityByIdAndComponents(bubble, ["SPRITE"])?.SPRITE.id.startsWith("shout_");
  }, 1500);
  expect(pet.BELONGABLE.faction).toBe("animal");
  holdMove(world, ["left"]);
  advanceUntil(world, () => pet.BELONGABLE.faction === "hostile", 1500);
  holdMove(world, []);
  advanceUntil(world, () => getSequence(world, pet, "dialog")?.args.text.length === 5);
  expect(getSequence(world, pet, "dialog")!.args.text).toEqual(createShout("..."));
  pet.STATS.hp = 0;
  takeRewards(false);
});

it("offers fish, a prepared meal or fish, and a Gem when the hero has nothing suitable", () => {
  const { world, hero, approach, asking } = encounter();
  approach();
  const pools: Stackable[][] = [["salmon", "pike"], ["toast", "soup", "cod", "tuna"]];
  for (const options of pools) {
    advanceUntil(world, () => options.some(stackable => asking({ stackable })));
    const stackable = options.find(value => asking({ stackable: value }))!;
    const [item] = giveItems(world, hero, [{ stackable, amount: 1 }]);
    dropBagItem(world, hero, world.assertComponents(item, ["ITEM", "SPRITE"]), { x: 14, y: 13 });
  }
  advanceUntil(world, () => asking({ stackable: "gem" }));
});

it("drops an accepted gift even if killed during pickup, leaving a grave and a rising pet spirit", () => {
  const { world, hero, pet, approach, asking } = encounter();
  const [gift] = giveItems(world, hero, [{ stackable: "apple", amount: 1 }]);
  approach();
  advanceUntil(world, () => asking({ stackable: "apple" }));
  dropBagItem(world, hero, world.assertComponents(gift, ["ITEM", "SPRITE"]), { x: 13, y: 12 });
  advanceUntil(world, () => !!getSequence(world, pet, "collect"));
  pet.STATS.hp = 0;
  const ground = () => world.getEntities(["LOOTABLE", "INVENTORY"]).filter(e => !e.NPC);
  advanceUntil(world, () => ground().some(e => countItems(world, e, { stackable: "apple" }) === 1));
  expect(getCellEntities(world, pet.POSITION).some(e => e.SPRITE?.id === "tombstone2")).toBe(true);
  advanceUntil(world, () => world.getEntities(["PARTICLE", "SPRITE"]).some(e =>
    e.PARTICLE.offsetY < 0 && e.PARTICLE.duration === 4000 &&
    resolveSprite(e.SPRITE).layers.at(-1)?.color === colors.yellow
  ));
});
