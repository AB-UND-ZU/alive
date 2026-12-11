import { createAreaWorld, assertHero, giveItems, step } from "../../../testing/harness";
import { createSave, restoreSavedWorld } from "..";
import upgrade from "./0.12.0";

it("restores a released save with the new Air amulet capacity and Bless once", () => {
  const world = createAreaWorld("|♀ |");
  const hero = assertHero(world);
  giveItems(world, hero, [{ accessory: "amulet", material: "iron", element: "air", amount: 1 }]);
  step(world, 10);

  // In 0.11 the Air amulet granted armor and the same HP as an ordinary amulet.
  const effectiveMax = hero.STATS!.maxHp;
  hero.STATS!.maxHp -= 2;
  hero.STATS!.hp = Math.min(hero.STATS!.hp, hero.STATS!.maxHp);
  const previousHp = hero.STATS!.hp;
  Reflect.deleteProperty(hero.STATS!, "bless");
  const released = { ...createSave(world), version: "0.11.0" };

  const loaded = restoreSavedWorld(upgrade(upgrade(released)));
  expect(assertHero(loaded).STATS).toMatchObject({ maxHp: effectiveMax, hp: previousHp, bless: 0 });
  step(loaded, 10);
  expect(assertHero(loaded).STATS!.maxHp).toBe(effectiveMax);
});
