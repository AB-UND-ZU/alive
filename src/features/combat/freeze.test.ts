import {
  act,
  advanceUntil,
  countItems,
  createAreaWorld,
  giveItems,
  holdMove,
  step,
  trigger,
  walk,
} from "../../testing/harness";
import { STATS } from "../../engine/components/stats";
import { AFFECTABLE } from "../../engine/components/affectable";
import { POSITION } from "../../engine/components/position";
import { applyEffects } from "../../engine/systems/damage";
import { isControllable, isFrozen, meltCell } from "../../engine/systems/freeze";
import { getImmersible } from "../../engine/systems/immersion";
import { waterDeep, waterShallow } from "../../game/assets/sprites";
import { attackUntil, createCombatWorld, getUnit } from "./helpers";

// ♀ hero, U target unit
const area = `
|         |
| ♀ U     |
|         |
`;

describe("freezing", () => {
  it("is caused by water swords and wears off", () => {
    const { world, hero } = createCombatWorld(area, { U: "prism" });
    const prism = world.assertComponents(getUnit(world, area, "U"), [
      AFFECTABLE,
      STATS,
    ]);
    walk(world, "right");
    giveItems(world, hero, [
      { weapon: "sword", material: "wood", element: "water", amount: 1 },
    ]);

    attackUntil(world, "right", () => prism[STATS].hp < 8);

    expect(prism[AFFECTABLE].freeze).toBe(2);
    expect(isFrozen(world, prism)).toBe(true);
    expect(isControllable(world, prism)).toBe(false);

    advanceUntil(world, () => !isFrozen(world, prism));
    expect(isControllable(world, prism)).toBe(true);
  });

  it("stops a frozen hero from moving until thawed", () => {
    const { world, hero } = createCombatWorld(area);
    applyEffects(world, hero, 0, 2);

    holdMove(world, ["right"]);
    step(world, 15);
    expect(hero[POSITION]).toEqual({ x: 1, y: 1 });

    advanceUntil(world, () => hero[POSITION].x > 1);
    expect(isFrozen(world, hero)).toBe(false);
  });

  it("stops a frozen hero from attacking", () => {
    const { world, hero } = createCombatWorld(area, { U: "pot" });
    const pot = getUnit(world, area, "U");
    walk(world, "right");
    giveItems(world, hero, [{ weapon: "sword", material: "iron", amount: 1 }]);
    applyEffects(world, hero, 0, 2);

    holdMove(world, ["right"]);
    step(world, 15);
    expect(pot[STATS].hp).toBe(10);

    advanceUntil(world, () => pot[STATS].hp < 10);
  });

  it.each(["spell", "skill"] as const)(
    "drops a queued %s when the hero freezes before using it",
    (action) => {
      const { world, hero } = createCombatWorld(area);
      hero[STATS].maxMp = hero[STATS].mp = 10;
      giveItems(world, hero, [
        { spell: "wave", material: "wood", amount: 1 },
        { skill: "block", material: "wood", amount: 1 },
        { stackable: "charge", amount: 1 },
      ]);
      const resource = () => action === "spell"
        ? hero[STATS].mp
        : countItems(world, hero, { stackable: "charge" });
      const before = resource();

      trigger(world, action);
      applyEffects(world, hero, 0, 2);
      advanceUntil(world, () => !isFrozen(world, hero));
      walk(world, "right");

      expect(resource()).toBe(before);
      act(world, action);
      expect(resource()).toBeLessThan(before);
    }
  );

  it("is reduced by thaw", () => {
    const { world, hero } = createCombatWorld(area);
    hero[STATS].thaw = 2;

    expect(applyEffects(world, hero, 0, 2)).toBe(false);
    expect(applyEffects(world, hero, 0, 3)).toBe(true);
    expect(hero[AFFECTABLE].freeze).toBe(1);
  });

  it("is cancelled by fire together with the burn", () => {
    const { world, hero } = createCombatWorld(area);
    applyEffects(world, hero, 0, 2);

    expect(applyEffects(world, hero, 3, 0)).toBe(true);
    expect(hero[AFFECTABLE].freeze).toBe(0);
    expect(hero[AFFECTABLE].burn).toBe(0);
  });

  it("doesn't freeze units without affectable state", () => {
    const { world } = createCombatWorld(area, { U: "pot" });
    const pot = getUnit(world, area, "U");

    expect(applyEffects(world, pot, 3, 3)).toBe(false);
    expect(isFrozen(world, pot)).toBeFalsy();
  });
});

it("keeps thawed interior lake cells deep while the surrounding ice melts", () => {
  const world = createAreaWorld(`
|♀     |
| IIII |
| IIII |
| IIII |
| IIII |
|      |
`, { legend: { I: "ice" } });
  const center = { x: 2, y: 2 };
  meltCell(world, center);
  meltCell(world, { x: 3, y: 2 });
  meltCell(world, { x: 2, y: 3 });
  const thawed = getImmersible(world, center)!;
  expect(thawed.IMMERSIBLE?.deep).toBe(true);
  expect(thawed.SPRITE?.id).toBe(waterDeep.id);
  expect(thawed.REFILLABLE?.element).toBe("water");
  const shore = { x: 1, y: 1 };
  meltCell(world, shore);
  expect(getImmersible(world, shore)?.SPRITE?.id).toBe(waterShallow.id);
  for (let x = 1; x <= 4; x++) for (let y = 1; y <= 4; y++) meltCell(world, { x, y });
  expect(thawed.IMMERSIBLE?.deep).toBe(true);
  expect(getImmersible(world, { x: 3, y: 3 })?.SPRITE?.id).toBe(waterDeep.id);
});
