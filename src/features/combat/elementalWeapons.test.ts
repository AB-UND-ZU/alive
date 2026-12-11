import { getEquipmentStats } from "../../game/balancing/equipment";
import { getAbilityStats } from "../../game/balancing/abilities";
import { advanceUntil, giveItems, step } from "../../testing/harness";
import { applyEffects, applyProcs } from "../../engine/systems/damage";
import { getSequence } from "../../engine/systems/sequence";
import { attackUntil, createCombatWorld, getUnit } from "./helpers";

const area = `
|       |
| ♀ A   |
|   B   |
|       |
`;

function encounter() {
  const { world, hero } = createCombatWorld(area, { A: "banditKnight", B: "banditMage" });
  const enemy = world.assertComponents(getUnit(world, area, "A"), ["AFFECTABLE"]);
  const neighbor = world.assertComponents(getUnit(world, area, "B"), ["AFFECTABLE"]);
  return { world, hero, enemy, neighbor };
}

it("adds ordinary enchantments in either order and preserves existing mob overrides", () => {
  const wave = { spell: "wave", material: "iron" } as const;
  const airWater = getAbilityStats({ ...wave, element: "air", element2: "water" });
  expect(airWater).toEqual(getAbilityStats({ ...wave, element: "water", element2: "air" }));
  expect(airWater).toMatchObject({ magic: 6, wisdom: 1, freeze: 5 });
  expect(getAbilityStats({ ...wave, element: "earth", element2: "earth" }))
    .toMatchObject({ magic: 2, drain: 2 });
  expect(getAbilityStats({ spell: "trap", material: "iron", element: "water" }, "banditMage"))
    .toMatchObject({ magic: 3, freeze: 3, delay: 10 });
});

it("gives the elemental shield, ring, and amulet their equipment bonuses", () => {
  expect(getEquipmentStats({ offhand: "shield", material: "iron", element: "fire", element2: "water" }))
    .toMatchObject({ armor: 2, damp: 2, thaw: 3 });
  expect(getEquipmentStats({ accessory: "ring", material: "wood", element: "earth" }).vision).toBe(1);
  expect(getEquipmentStats({ accessory: "amulet", material: "wood", element: "fire" }).armor).toBe(1);
  expect(getEquipmentStats({ accessory: "amulet", material: "wood", element: "water" }).resist).toBe(1);
  expect(getEquipmentStats({ accessory: "amulet", material: "wood", element: "earth" }).bless).toBe(1);
  expect(getEquipmentStats({ accessory: "amulet", material: "wood", element: "air" }).maxHp).toBe(4);
});

it("bursts in the surrounding cells on a Fire weapon hit", () => {
  const { world, hero, enemy, neighbor } = encounter();
  giveItems(world, hero, [{
    weapon: "sword", material: "iron", element: "fire", element2: "fire", element3: "fire", amount: 1,
  }]);
  const hp = enemy.STATS.hp;
  attackUntil(world, "right", () => enemy.STATS.hp < hp);
  expect(enemy.AFFECTABLE.burn).toBe(0);
  advanceUntil(world, () => neighbor.AFFECTABLE.burn > 0);
  expect(enemy.AFFECTABLE.burn).toBe(4);
  expect(neighbor.AFFECTABLE.burn).toBe(4);
  expect(hero.AFFECTABLE.burn).toBe(0);
});

it("refreshes burn without delaying the next burn tick", () => {
  const { world, enemy } = encounter();
  applyEffects(world, enemy, 4, 0);
  advanceUntil(world, () => enemy.AFFECTABLE.dot === 1);
  const fire = getSequence(world, enemy, "burn")!;
  const elapsed = fire.elapsed;
  applyEffects(world, enemy, 4, 0);
  expect(enemy.AFFECTABLE.burn).toBe(4);
  expect(fire.elapsed).toBe(elapsed);
  advanceUntil(world, () => enemy.AFFECTABLE.dot === 2);
  expect(getSequence(world, enemy, "burn")).toBe(fire);
  expect(enemy.AFFECTABLE.burn).toBe(3);
});

it("restores one mana per Water weapon proc without bypassing the cooldown", () => {
  const { world, hero, enemy } = encounter();
  giveItems(world, hero, [{
    weapon: "sword", material: "iron", element: "water", element2: "water", element3: "water", amount: 1,
  }]);
  hero.STATS.maxMp = 10;
  hero.STATS.mp = 0;
  const hp = enemy.STATS.hp;
  attackUntil(world, "right", () => enemy.STATS.hp < hp);
  expect(hero.STATS.mp).toBe(1);
  attackUntil(world, "right", () => enemy.STATS.hp < hp - 3);
  expect(hero.STATS.mp).toBe(1);
});

it("heals friendly targets with Earth and adds Bless but not Wisdom", () => {
  const { world, hero, enemy } = encounter();
  enemy.BELONGABLE = { ...hero.BELONGABLE! };
  enemy.STATS.hp = 10;
  hero.STATS.wisdom = 20;
  giveItems(world, hero, [
    { accessory: "amulet", material: "wood", element: "earth", amount: 1 },
    { weapon: "sword", material: "gold", element: "earth", element2: "earth", element3: "earth", amount: 1 },
  ]);
  attackUntil(world, "right", () => enemy.STATS.hp > 10);
  expect(enemy.STATS.hp).toBe(14);
});

it("uses Bless to increase the amount recovered by Drain", () => {
  const { world, hero, enemy } = encounter();
  hero.STATS.hp = 2;
  hero.STATS.wisdom = 20;
  giveItems(world, hero, [{ accessory: "amulet", material: "wood", element: "earth", amount: 1 }]);
  step(world, 5);
  applyProcs(world, hero, { drain: 2 }, world.getEntityId(hero), enemy, enemy, "right");
  expect(hero.STATS.hp).toBe(5);
});

it("deals Air weapon damage as true damage through armor", () => {
  const { world, hero, enemy } = encounter();
  enemy.STATS.armor = 99;
  hero.STATS.power = 10;
  giveItems(world, hero, [{
    weapon: "sword", material: "iron", element: "air", element2: "air", element3: "air", amount: 1,
  }]);
  const hp = enemy.STATS.hp;
  attackUntil(world, "right", () => enemy.STATS.hp < hp);
  expect(enemy.STATS.hp).toBe(hp - 4);
});
