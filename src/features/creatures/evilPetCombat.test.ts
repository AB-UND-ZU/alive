import * as simulation from "../../engine/simulation";
import { EvilPetCombat } from "../../engine/systems/evilPetCombat";
import { getItemConsumption } from "../../engine/systems/consume";
import { collectItem } from "../../engine/systems/collect";
import { getActiveSpell } from "../../engine/systems/magic";
import { moveEntity } from "../../engine/systems/map";
import { getAbilityStats } from "../../game/balancing/abilities";
import { rage } from "../../game/assets/ui";
import { seedRandom } from "../../testing/env";
import { advanceUntil, giveItems, holdMove, step } from "../../testing/harness";
import { advanceTicks, createCreatureWorld, getCreature, toughen } from "./helpers";

function fight(phase: EvilPetCombat["phase"], offset = 0) {
  seedRandom(42);
  const { world, hero } = createCreatureWorld("|♀   P|", { P: "evilPet" });
  toughen(hero, 999);
  const pet = getCreature(world, "evilPet");
  const center = { x: 16, y: 16 };
  moveEntity(world, pet, { ...center, x: center.x + offset });
  moveEntity(world, hero, { x: 16, y: 19 });
  const state: EvilPetCombat = { phase };
  pet.BEHAVIOUR.patterns = [{ name: "evil_pet", memory: { home: center, combat: state } }];
  pet.BELONGABLE.faction = "hostile";
  pet.STATS.hp = 100;
  delete pet.TOOLTIP.idle;
  delete pet.TOOLTIP.override;
  step(world);
  return { world, hero, pet, center, state };
}

it.each([false, true])("warns on each fish impact and heals only for its own fish (hero camping center: %s)", camping => {
  const { world, hero, pet, center, state } = fight("fish");
  advanceUntil(world, () => world.getEntities(["SPRITE"]).filter(e => e.SPRITE.id === "warn_on").length === 4);
  const wave = world.getEntities(["CASTABLE"]).find(e => e.CASTABLE.caster === world.getEntityId(pet))!;
  expect(wave.CASTABLE).toMatchObject({ magic: 3, knock: 1, retrigger: 2 });
  const warned = world.metadata.playtime;
  const tick = world.metadata.gameEntity.REFERENCE.tick;
  const markers = world.getEntities(["SPRITE", "SEQUENCABLE"]).filter(e => e.SPRITE.id === "warn_on");
  advanceUntil(world, () => markers.every(e => e.SPRITE.id === "warn_off"), tick);
  advanceUntil(world, () => markers.every(e => e.SEQUENCABLE.states.dispose?.particles.artillery0));
  for (const marker of markers) {
    const trail = Object.values(marker.SEQUENCABLE.states.dispose!.particles);
    expect(trail).toHaveLength(3);
    for (const id of trail) {
      const particle = world.assertByIdAndComponents(id, ["PARTICLE"]).PARTICLE;
      expect(particle.offsetY - particle.animatedOrigin!.y).toBe(9);
      expect(particle.duration).toBe(2 * tick);
    }
  }
  const aim = state.targets![0];
  moveEntity(world, hero, aim);
  const before = hero.STATS.hp;
  advanceUntil(world, () => !!state.fish?.length);
  expect(Math.abs(world.metadata.playtime - warned - 6 * tick)).toBeLessThanOrEqual(17);
  expect(state.fish).toHaveLength(4);
  const [killed, ...meals] = state.fish!.map(id => world.assertByIdAndComponents(id, ["ITEM"]));
  const healing = meals.reduce((total, meal) => total + getItemConsumption(meal)!.amount * 4, 0);
  const fish = world.assertByIdAndComponents(killed.ITEM.carrier, ["POSITION", "ATTACKABLE", "STATS"]);
  expect(fish.STATS.hp).toBe(1);
  expect(collectItem(world, hero, fish, undefined, world.getEntityId(killed))).toBe(false);
  const impacts = world.getEntities(["CASTABLE", "POSITION"]).filter(e => e !== wave && e.CASTABLE.caster === world.getEntityId(pet));
  expect(impacts).toHaveLength(state.targets!.length);
  expect(impacts.every(e => e.CASTABLE.magic === 4 && !e.CASTABLE.burn && !e.CASTABLE.freeze)).toBe(true);
  advanceUntil(world, () => hero.STATS.hp <= before - 4);
  giveItems(world, hero, [{ weapon: "sword", material: "iron", amount: 1 }]);
  moveEntity(world, hero, { x: fish.POSITION.x, y: fish.POSITION.y + 1 });
  holdMove(world, ["up"]);
  advanceUntil(world, () => fish.STATS.hp === 0);
  holdMove(world, []);
  moveEntity(world, hero, { x: 16, y: 20 });
  if (camping) {
    advanceUntil(world, () => pet.POSITION.x !== center.x || pet.POSITION.y !== center.y);
    moveEntity(world, hero, { ...center });
  }
  advanceUntil(world, () => state.previous === "fish", 30000);
  expect(pet.STATS.hp).toBe(100 + healing);
  advanceUntil(world, () => !!state.phase, 10000);
  expect(Math.abs(pet.POSITION.x - center.x) + Math.abs(pet.POSITION.y - center.y)).toBe(camping ? 1 : 0);
  expect(state.phase).not.toBe("fish");
});

it("casts the knocking wave before fish land when fish is the first phase", () => {
  const { world, pet, state } = fight(undefined, 5);
  const random = jest.spyOn(simulation, "decisionDraw").mockReturnValue(0);
  try {
    advanceUntil(world, () => !!getActiveSpell(world, pet, "castWave1"));
    expect(state.phase).toBe("fish");
    const wave = world.getEntities(["CASTABLE"]).find(e => e.CASTABLE.caster === world.getEntityId(pet));
    expect(wave?.CASTABLE).toMatchObject({ knock: 1, retrigger: 2 });
    expect(state.targets).toHaveLength(4);
    expect(state.fish).toBeUndefined();
  } finally {
    random.mockRestore();
  }
});

it("returns to the center before starting combat when the hero attacks after fetch", () => {
  const { world, pet, center, state } = fight(undefined, 5);
  advanceTicks(world, 2);
  expect(state.phase).toBeUndefined();
  advanceUntil(world, () => !!state.phase);
  expect(pet.POSITION).toEqual(center);
});

it("shoots five four-way iron volleys, then stays exposed until the last disc disappears", () => {
  const { world, hero, pet, center, state } = fight("discs");
  const seen = new Set<number>();
  const quadrants: string[] = [];
  const volleys: number[] = [];
  const volleySizes: number[] = [];
  const types = new Set<string>();
  const firstBlock: (number | undefined)[] = [];
  const exposed: boolean[] = [];
  for (let tick = 1; tick < 35 && state.previous !== "discs"; tick++) {
    advanceTicks(world, 1);
    const shots = world.getEntities(["HOMING", "CASTABLE"]).filter(e =>
      e.CASTABLE.caster === world.getEntityId(pet) && !seen.has(world.getEntityId(e)));
    if (shots.length) {
      volleySizes.push(shots.length);
      volleys.push(tick);
      for (const shot of shots) {
        const aim = shot.HOMING.positions[0];
        types.add(shot.HOMING.type);
        quadrants.push([Math.sign(aim.x - center.x), Math.sign(aim.y - center.y)].join(","));
        seen.add(world.getEntityId(shot));
      }
    }
    if (seen.size === 4) firstBlock.push(pet.CONDITIONABLE!.block?.amount);
    if (seen.size === 20) {
      exposed.push(!pet.CONDITIONABLE!.block && !!pet.ATTACKABLE);
    }
    hero.STATS.hp = 999;
  }
  expect(state.previous).toBe("discs");
  expect(types).toEqual(new Set(["ironDisc"]));
  expect(volleySizes).toEqual([4, 4, 4, 4, 4]);
  expect(new Set(firstBlock)).toEqual(new Set([3]));
  expect(new Set(exposed)).toEqual(new Set([true]));
  expect(volleys).toEqual([1, 5, 9, 13, 17]);
  expect(seen.size).toBe(20);
  expect(pet.STATS.hp).toBe(100);
  expect([...new Set(quadrants)].map(q => quadrants.filter(s => s === q).length)).toEqual([5, 5, 5, 5]);
  expect([...seen].every(id => !world.getEntityById(id))).toBe(true);
});

it("can hit the hero without spending the Evil Pet's shield at launch", () => {
  const { world, hero, pet } = fight("discs");
  const hp = hero.STATS.hp;
  advanceUntil(world, () => world.getEntities(["HOMING", "POSITION"])
    .some(disc => disc.POSITION.x !== pet.POSITION.x || disc.POSITION.y !== pet.POSITION.y));
  const shot = world.getEntities(["HOMING", "POSITION"])
    .find(disc => disc.POSITION.x !== pet.POSITION.x || disc.POSITION.y !== pet.POSITION.y)!;
  moveEntity(world, hero, shot.POSITION);
  advanceUntil(world, () => hero.STATS.hp < hp);
  expect(pet.CONDITIONABLE!.block?.amount).toBe(3);
  expect(pet.STATS.hp).toBe(100);
});

it("alternates chasing and vulnerable sleep three times, dealing melee damage on contact", () => {
  const { world, hero, pet, state } = fight("hunt");
  // Isolate the walk and sleep cadence from the separate dash phase.
  moveEntity(world, hero, { x: pet.POSITION.x, y: pet.POSITION.y + 1 });
  let hit = false;
  const expression: (string | undefined)[] = [];
  const movementWhileAsleep: typeof pet.POSITION[] = [];
  for (let i = 0; i < 80; i++) {
    const beforeStep = { ...pet.POSITION };
    advanceTicks(world, 1);
    const idle = pet.TOOLTIP.idle?.id;
    hit ||= hero.STATS.hp < hero.STATS.maxHp;
    hero.STATS.hp = hero.STATS.maxHp;
    expression.push(idle?.startsWith("sleep") ? "sleep" : idle);
    if (idle && (pet.POSITION.x !== beforeStep.x || pet.POSITION.y !== beforeStep.y))
      movementWhileAsleep.push({ ...pet.POSITION });
    expect(pet.ATTACKABLE).toBeDefined();
    expect(pet.AFFECTABLE).toBeDefined();
  }
  expect(movementWhileAsleep).toEqual([]);
  expect(expression).toEqual(Array.from({ length: 80 }, (_, i) =>
    i % 26 < 2 ? rage.id : i % 26 >= 14 ? "sleep" : undefined));
  expect(state.previous).toBe("hunt");
  expect(hit).toBe(true);
});


it("can dash with iron when the hero is across the arena", () => {
  const { world, hero, pet, center } = fight("hunt");
  moveEntity(world, hero, { x: center.x + 8, y: center.y });
  advanceUntil(world, () => !!getActiveSpell(world, pet, "castDash"), 12000);
  const spell = world.getEntities(["SEQUENCABLE", "ORIENTABLE"]).find(e => e.SEQUENCABLE.states.spell?.name === "castDash")!;
  expect(spell.SEQUENCABLE.states.spell!.args.material).toBe("iron");
  expect(spell.SEQUENCABLE.states.spell!.args.duration)
    .toBe(getAbilityStats({ spell: "dash", material: "wood" }, "tutorialBoss").duration);
  expect(spell.ORIENTABLE.facing).toBe("right");
});
