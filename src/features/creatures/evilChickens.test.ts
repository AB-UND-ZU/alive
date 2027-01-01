import { createHero } from "../../engine/systems/fate";
import { World } from "../../engine";
import { growthAlert } from "../../game/assets/ui";
import { heart } from "../../game/assets/sprites";
import { createAmountMarker } from "../../engine/systems/damage";
import { collectItem } from "../../engine/systems/collect";
import { dropBagItem } from "../../engine/systems/drop";
import { getCellEntities, moveEntity, registerEntity } from "../../engine/systems/map";
import { updateGlacierCombat, placeGlacierCombat } from "../../game/levels/glacier/combat";
import { GlacierRoom } from "../../game/levels/glacier/rooms";
import { getIdentifiersAndComponents } from "../../engine/utils";
import { advanceUntil, giveItems, holdMove, step } from "../../testing/harness";
import { getCreature, getCreatures, createCreatureWorld, giveSword, toughen } from "./helpers";

function coop() {
  const { world, hero } = createCreatureWorld("|♀|", {}, { level: "LEVEL_GLACIER" });
  const room: GlacierRoom = { kind: "miniboss2", center: { x: 12, y: 12 }, doors: [{ x: 12, y: 18 }] };
  placeGlacierCombat(world, room);
  moveEntity(world, hero, { x: 19, y: 16 });
  toughen(hero, 999);
  const memory = {};
  const update = () => updateGlacierCombat(world, room, memory);
  const advanceTo = (test: () => boolean, timeout = 20000) => advanceUntil(world, () => {
    update();
    return test();
  }, timeout);
  const blocked = () => getCellEntities(world, room.doors[0]).some(e => e.BLOCKABLE);
  update();
  const chicks = getCreatures(world, "chick");
  const feed = (bird: typeof chicks[number]) => {
    const [grain] = giveItems(world, hero, [{ stackable: "grain", amount: 1 }]);
    const drop = dropBagItem(world, hero, world.assertComponents(grain, ["ITEM", "SPRITE"]), { ...bird.POSITION })!;
    advanceTo(() => !!drop.INVENTORY.items.length || !!bird.SEQUENCABLE?.states.collect);
    if (drop.INVENTORY.items.length) collectItem(world, bird, drop);
    advanceTo(() => !bird.SEQUENCABLE?.states.collect);
  };
  return { world, hero, chicks, room, advanceTo, feed, blocked };
}

const waterKeys = (world: World) => world.getEntities(["ITEM"])
  .filter(({ ITEM }) => ITEM.consume === "key" && ITEM.element === "water");

function eggs(world: World) {
  return getIdentifiersAndComponents(world, "glacier:miniboss2:chicken:drop", ["ITEM"])
    .filter(e => e.ITEM.stackable === "egg" && e.ITEM.amount > 0);
}

it.each([1, 2])("keeps the pen open through hatching and drops one key from each parent with %i players", count => {
  const { world, chicks, advanceTo, feed, blocked, hero } = coop();
  if (count === 2) {
    world.metadata.warpPlayer = () => {};
    const visitor = createHero(world, hero);
    registerEntity(world, visitor);
    moveEntity(world, visitor, { x: 6, y: 14 });
  }
  expect(blocked()).toBe(false);
  feed(chicks[0]);
  const onlyOne = world.metadata.elapsed;
  advanceTo(() => world.metadata.elapsed >= onlyOne + 5500);
  expect(chicks.map(b => b.NPC.type)).toEqual(["chick", "chick"]);
  feed(chicks[1]);
  const fed = world.metadata.elapsed;
  expect(chicks.some(b => b.TOOLTIP.idle?.id === growthAlert.id)).toBe(false);
  advanceTo(() => chicks.every(b => b.NPC.type !== "chick"));
  expect(world.metadata.elapsed - fed).toBeGreaterThanOrEqual(3000);
  expect(world.metadata.elapsed - fed).toBeLessThanOrEqual(5000);
  expect(chicks.map(b => b.NPC.type).sort()).toEqual(["hen", "rooster"]);
  expect(chicks.every(b => b.TOOLTIP.idle?.id === growthAlert.id)).toBe(true);
  advanceTo(() => chicks.every(b => b.TOOLTIP.idle?.id !== growthAlert.id), 1100);
  expect(blocked()).toBe(false);
  moveEntity(world, chicks[0], { x: 10, y: 12 });
  moveEntity(world, chicks[1], { x: 13, y: 12 });
  for (const bird of chicks) feed(bird);
  const adultFed = world.metadata.elapsed;
  expect(chicks.some(b => b.TOOLTIP.idle?.id === heart.id)).toBe(false);
  advanceTo(() => eggs(world).length === 1, 8000);
  const laid = world.metadata.elapsed;
  expect(laid - adultFed).toBeGreaterThanOrEqual(3000);
  expect(laid - adultFed).toBeLessThanOrEqual(5000);
  expect(chicks.every(b => b.TOOLTIP.idle?.id === heart.id)).toBe(true);
  advanceTo(() => chicks.every(b => b.TOOLTIP.idle?.id !== heart.id), 1100);
  expect(blocked()).toBe(false);
  advanceTo(() => world.getEntities(["LOOTABLE"]).some(drop => drop.LOOTABLE.crack === 3));
  chicks[0].STATS.hp--;
  createAmountMarker(world, chicks[0], -1, "up", "melee");
  advanceTo(() => getCreatures(world, "chick").length === 1, 8000);
  expect(blocked()).toBe(false);
  expect(world.metadata.elapsed - laid).toBeGreaterThanOrEqual(3000);
  expect(world.metadata.elapsed - laid).toBeLessThanOrEqual(5000);
  expect(getCreatures(world, "chick")).toHaveLength(1);
  for (const bird of chicks) {
    const id = world.getEntityId(bird);
    advanceTo(() => world.getEntities(["LOOTABLE", "INVENTORY"]).some(drop =>
      drop.LOOTABLE.droppedBy === id && drop.INVENTORY.items.some(item =>
        world.getEntityById(item)?.ITEM?.consume === "key")));
  }
  expect(waterKeys(world)).toHaveLength(1);
  expect(world.getEntities(["ITEM"]).filter(e => e.ITEM.consume === "key" && e.ITEM.material === "iron")).toHaveLength(1);
  const resting = world.metadata.elapsed;
  advanceTo(() => world.metadata.elapsed >= resting + 600);
  expect(blocked()).toBe(false);
  expect(getCreatures(world, "evilRooster")).toHaveLength(0);
  giveSword(world, hero);
  moveEntity(world, hero, { ...chicks[0].POSITION, y: chicks[0].POSITION.y + 1 });
  holdMove(world, ["up"]);
  advanceTo(blocked);
  holdMove(world, []);
  expect(chicks[0].STATS.hp).toBeLessThan(chicks[0].STATS.maxHp);
  expect(chicks[0].STATS.hp).toBeGreaterThan(0);
  advanceTo(() => getCreatures(world, "evilRooster").length === 10, 8000);
  for (const bird of getCreatures(world, "evilRooster")) bird.STATS.hp = 0;
  advanceTo(() => !blocked());
  expect(waterKeys(world)).toHaveLength(1);
});

it("counts down ten separate roosters after a chick dies and opens only when all are defeated", () => {
  const { world, hero, chicks, advanceTo, feed, blocked } = coop();
  giveSword(world, hero);
  moveEntity(world, hero, { ...chicks[0].POSITION, y: chicks[0].POSITION.y + 1 });
  holdMove(world, ["up"]);
  advanceTo(() => chicks[0].STATS.hp <= 0);
  holdMove(world, []);
  const spawners = () => getIdentifiersAndComponents(world, "glacier:miniboss2:roosters:spawner", ["POSITION"]);
  advanceTo(() => spawners().length === 10);
  expect(new Set(spawners().map(e => e.POSITION.x + "," + e.POSITION.y)).size).toBe(10);
  expect(getCreatures(world, "evilRooster")).toHaveLength(0);
  advanceTo(() => getCreatures(world, "evilRooster").length === 10, 8000);
  const flock = getCreatures(world, "evilRooster");
  expect(flock.every(b => b.STATS.hp === 15 && b.STATS.armor === 2 && b.STATS.resist === 2)).toBe(true);
  for (const b of flock.slice(1)) b.STATS.hp = 0;
  const bird = getCreature(world, "evilRooster");
  bird.STATS.hp = 12;
  feed(bird);
  advanceTo(() => bird.INVENTORY.items.some(id => world.getEntityById(id)?.ITEM?.stackable === "grain"));
  expect(bird.STATS.hp).toBe(12);
  expect(bird.BELONGABLE.faction).toBe("hostile");
  moveEntity(world, hero, { ...bird.POSITION, y: bird.POSITION.y + 1 });
  const hp = hero.STATS.hp;
  advanceTo(() => hero.STATS.hp < hp);
  expect(hp - hero.STATS.hp).toBe(1);
  expect(blocked()).toBe(true);
  expect(waterKeys(world)).toHaveLength(1);
  expect(waterKeys(world)[0].ITEM.carrier).toBe(world.getEntityId(chicks[1]));
  chicks[1].STATS.hp = 0;
  advanceTo(() => !!world.getEntityById(waterKeys(world)[0].ITEM.carrier)?.LOOTABLE);
  bird.STATS.hp = 0;
  advanceTo(() => !blocked());
  step(world);
  expect(waterKeys(world)).toHaveLength(1);
});
