import type { NpcType } from "../../engine/components/npc";
import { createCell } from "../../bindings/creation";
import { createHero } from "../../engine/systems/fate";
import { addKeyChest } from "../../game/levels/glacier/puzzles";
import { disposeEntity, getCellEntities, moveEntity, registerEntity } from "../../engine/systems/map";
import { getSequence } from "../../engine/systems/sequence";
import { resolveSprite } from "../../game/assets/spriteIds";
import { colors } from "../../game/assets/colors";
import { rage2 } from "../../game/assets/ui";
import {
  placeGlacierCombat,
  spawnGoldenGolem,
  updateGlacierCombat,
} from "../../game/levels/glacier/combat";
import type { GlacierRoom } from "../../game/levels/glacier/rooms";
import { seedRandom } from "../../testing/env";
import { advanceUntil, holdMove } from "../../testing/harness";
import {
  advanceTicks,
  countDrops,
  createCreatureWorld,
  getCreatures,
  giveSword,
  getDrops,
  toughen,
} from "./helpers";

function setup(kind: GlacierRoom["kind"], enter = true) {
  const { world, hero } = createCreatureWorld("| ♀ |");
  const room: GlacierRoom = { kind, center: { x: 14, y: 12 }, doors: [{ x: 14, y: 18 }] };
  moveEntity(world, hero, { x: 14, y: 16 });
  toughen(hero);
  const memory: Parameters<typeof updateGlacierCombat>[2] = {};
  placeGlacierCombat(world, room);
  if (kind === "diamonds" || kind === "knock") {
    const chest = addKeyChest(world, { x: 12, y: 12 });
    room.keyChest = world.getEntityId(chest);
    if (enter) chest.STATS.hp = 0;
  }
  const update = () => updateGlacierCombat(world, room, memory);
  const tick = () => {
    advanceTicks(world, 1);
    return update();
  };
  const blocked = () =>
    getCellEntities(world, room.doors[0]).some((e) => e.BLOCKABLE);
  if (enter) {
    if (kind === "flowers") getCreatures(world, "glacierTulip")[0].CLICKABLE!.clicked = true;
    update();
  }
  return { world, hero, room, memory, update, tick, blocked };
}

it("seals the pet's room on aggression and releases its key and potions after combat", () => {
  const { world, hero } = createCreatureWorld("| ♀ |", {}, { level: "LEVEL_GLACIER", size: 64 });
  toughen(hero);
  const room: GlacierRoom = { kind: "miniboss", center: { x: 12, y: 12 }, doors: [{ x: 12, y: 18 }] };
  const fight = {};
  const update = () => updateGlacierCombat(world, room, fight);
  const blocked = () => getCellEntities(world, room.doors[0]).some(e => e.BLOCKABLE);
  placeGlacierCombat(world, room);
  const [pet] = getCreatures(world, "evilPet");
  expect(pet.POSITION).toEqual(room.center);
  expect(pet.SPRITE?.id).toBe("pet");
  expect(pet.TAMEABLE).toBeUndefined();
  expect(pet.STATS).toMatchObject({ hp: 250, armor: 3, resist: -1 });
  expect(pet.BELONGABLE.faction).toBe("animal");
  expect(pet.TOOLTIP.idle?.id).toBe("sleep1");
  expect(pet.MOVABLE.reference).toBe(world.getEntityId(world.metadata.gameEntity));

  moveEntity(world, hero, { x: 12, y: 16 });
  update();
  expect(blocked()).toBe(false);
  advanceTicks(world, 2);
  expect(pet.POSITION).toEqual(room.center);
  expect(pet.TOOLTIP.dialogs).toEqual([]);
  giveSword(world, hero);
  moveEntity(world, hero, { x: 12, y: 13 });
  holdMove(world, ["up"]);
  advanceUntil(world, () => pet.BELONGABLE.faction === "hostile");
  holdMove(world, []);
  update();
  expect(pet.STATS.hp).toBeLessThan(250);
  expect(blocked()).toBe(true);
  pet.STATS.hp = 0;
  advanceUntil(world, () => { update(); return !blocked(); });
  advanceUntil(world, () => countDrops(world, { consume: "key", material: "iron" }) === 1);
  expect(countDrops(world, { consume: "key", element: "water" })).toBe(1);
  expect(countDrops(world, { consume: "potion", stat: "hp", material: "iron" })).toBe(5);
});

it("brings a companion through the room barrier and lets it step off the hero's tile", () => {
  const { world, hero, room, update, blocked } = setup("bandits", false);
  const outside = { x: room.center.x, y: room.doors[0].y + 1 };
  const spawnPet = (x: number) => {
    const pet = world.assertComponents(
      createCell(world, { ...outside, x }, "pet", "visible", false).cell,
      ["POSITION", "TAMEABLE", "MOVABLE"]
    );
    registerEntity(world, pet);
    return pet;
  };
  const pet = spawnPet(outside.x);
  const wild = spawnPet(outside.x + 1);
  pet.TAMEABLE.owner = world.getEntityId(hero);
  pet.TAMEABLE.attributes = {};
  pet.MOVABLE.orientations = ["down"];
  pet.MOVABLE.pendingOrientation = "down";

  update();
  expect(blocked()).toBe(false);
  moveEntity(world, hero, { ...room.center, y: room.center.y + 2 });
  advanceUntil(world, () => { update(); return blocked(); });
  expect(pet.POSITION).toEqual(hero.POSITION);
  expect(pet.MOVABLE.orientations).toEqual([]);
  expect(pet.MOVABLE.pendingOrientation).toBeUndefined();
  expect(wild.POSITION).toEqual({ ...outside, x: outside.x + 1 });

  advanceUntil(world, () => pet.POSITION.x !== hero.POSITION.x || pet.POSITION.y !== hero.POSITION.y);
  expect(pet.POSITION.y).toBeLessThan(room.doors[0].y);
});

it("wakes the optional gold golem when hit and drops its gold key with its treasure", () => {
  const { world } = createCreatureWorld("| ♀ |", {}, { level: "LEVEL_GLACIER" });
  const golem = world.assertComponents(
    spawnGoldenGolem(world, { x: 7, y: 5 }),
    ["SPRITE", "STATS", "INVENTORY"]
  );
  expect(golem.STATS).toMatchObject({ maxHp: 300, armor: 4 });
  const dormant = golem.SPRITE.id;
  expect(resolveSprite(golem.SPRITE).layers.some(l => l.color === colors.yellow)).toBe(true);
  golem.STATS.hp--;
  advanceUntil(world, () => golem.SPRITE.id !== dormant);
  expect(resolveSprite(golem.SPRITE).layers.some(l => l.color === colors.yellow)).toBe(true);
  golem.STATS.hp = 0;
  advanceUntil(world, () => getDrops(world).length === 4);
  expect(countDrops(world, { consume: "key", material: "gold" })).toBe(1);
  expect(countDrops(world, { stackable: "resource", material: "gold" })).toBe(2);
  expect(countDrops(world, { stackable: "ingot" })).toBe(0);
  expect(countDrops(world, { stat: "xp" })).toBe(3);
  expect(countDrops(world, { consume: "potion", material: "gold", stat: "hp" })).toBe(3);
});

it.each(["diamonds", "knock"] as const)("waits for the %s room key to drop before starting both players' fight", kind => {
  const { world, hero, room, update, blocked } = setup(kind, false);
  world.metadata.warpPlayer = () => {};
  const visitor = createHero(world, hero);
  registerEntity(world, visitor);
  moveEntity(world, visitor, { x: 14, y: 19 });
  const spawners = world.getEntities(["IDENTIFIABLE", "BEHAVIOUR"])
    .filter(e => e.IDENTIFIABLE.name === `glacier:${kind}:spawner`);
  expect(spawners).toHaveLength(4);
  update();
  advanceTicks(world, 20);
  expect(blocked()).toBe(false);
  moveEntity(world, visitor, { x: 12, y: 13 });
  update();
  expect(spawners.every(e => !e.BEHAVIOUR.patterns.length)).toBe(true);
  const chest = world.assertByIdAndComponents(room.keyChest!, ["INVENTORY", "STATS"]);
  const key = chest.INVENTORY.items.map(id => world.assertByIdAndComponents(id, ["ITEM"]))
    .find(item => item.ITEM.consume === "key")!;
  chest.STATS.hp = 0;
  update();
  expect(blocked()).toBe(false);
  advanceUntil(world, () => { update(); return blocked(); });
  expect(world.getEntityById(key.ITEM.carrier)?.LOOTABLE).toBeDefined();
  expect(spawners.every(e => e.BEHAVIOUR.patterns[0]?.name === "spawner")).toBe(true);
  visitor.PLAYER.connected = false;
  update();
  expect(blocked()).toBe(true);
});

it("spawns all three diamond waves in varying order, with four of the same kind per wave", () => {
  const kinds = ["diamondEye", "diamondPrism", "diamondOrb"] as const;
  const orders = [1, 2, 3].map(seed => {
    seedRandom(seed);
    const { world, update, tick } = setup("diamonds");
    const order = [];
    for (let wave = 0; wave < 3; wave++) {
      const living = () => kinds.flatMap(kind => getCreatures(world, kind)).filter(e => e.STATS.hp > 0);
      for (let i = 0; i < 40 && !living().length; i++) tick();
      const group = living();
      expect(group).toHaveLength(4);
      expect(new Set(group.map(e => e.NPC.type)).size).toBe(1);
      order.push(group[0].NPC.type);
      expect(update()).toBe(false);
      group.forEach(e => { e.STATS.hp = 0; });
    }
    expect(new Set(order)).toEqual(new Set(kinds));
    for (let i = 0; i < 24 && !update(); i++) tick();
    expect(update()).toBe(true);
    return order.join(",");
  });
  expect(new Set(orders).size).toBeGreaterThan(1);
});

it("gives each diamond tower a solo three-tick warning before its iron wave", () => {
  const { world, hero, tick } = setup("knock");
  expect(getCreatures(world, "glacierTower")).toHaveLength(0);
  for (let i = 0; i < 20 && !getCreatures(world, "glacierTower").length; i++)
    tick();
  const towers = getCreatures(world, "glacierTower");
  expect(towers).toHaveLength(4);
  for (const tower of towers) {
    expect(tower.STATS).toMatchObject({ maxHp: 100, resist: -2 });
    expect(resolveSprite(tower.SPRITE)?.name).toBe("");
  }
  const warned = () => towers.filter((t) => t.TOOLTIP?.idle?.id === rage2.id);
  expect(warned()).toHaveLength(1);
  const first = warned()[0];
  moveEntity(world, hero, { x: first.POSITION.x - 1, y: first.POSITION.y });
  tick();
  expect(getSequence(world, first, "dialog")?.args.text).toEqual([rage2]);
  tick();
  expect(warned()).toEqual([first]);
  tick();
  expect(warned()).toHaveLength(0);
  expect(
    world
      .getEntities(["CASTABLE"])
      .some(
        (e) =>
          e.CASTABLE.caster === world.getEntityId(first) &&
          e.CASTABLE.knock === 1 && e.CASTABLE.retrigger === 2 &&
          getSequence(world, e, "spell")?.args.material === "iron"
      )
  ).toBe(true);
  for (let i = 0; i < 25 && !warned().length; i++) tick();
  expect(warned()).toHaveLength(1);
  expect(warned()[0]).not.toBe(first);
});

it("fires three straight iron discs per burst and retargets the next wave caster", () => {
  const { world, memory, tick } = setup("knock");
  for (let i = 0; i < 20 && !getCreatures(world, "glacierTower").length; i++) tick();
  const towers = getCreatures(world, "glacierTower");
  const states = memory.combat!;
  const alreadySeen = new Set<number>();
  const shots: number[] = [];
  const selected = new Set<number>();
  const changed = [];
  for (let i = 0; i < 28; i++) {
    const previous = { ...states.discPaths };
    const warning = states.castAt;
    tick();
    for (const disc of world.getEntities(["HOMING", "CASTABLE", "SPRITE"])) {
      const id = world.getEntityId(disc);
      if (alreadySeen.has(id)) continue;
      alreadySeen.add(id);
      expect(disc.HOMING.type).toBe("ironDisc");
      expect(disc.CASTABLE.magic).toBe(2);
      if (disc.CASTABLE.caster === world.getEntityId(towers[0])) shots.push(i);
    }
    if (states.tower === undefined || states.castAt === warning) continue;
    const path = states.discPaths![states.tower];
    const tower = world.getEntityById(states.tower)!;
    const origin = tower.POSITION!;
    const target = path.at(-1)!;
    expect(towers.filter(other => other !== tower).map(other => other.POSITION)).toContainEqual(target);
    expect(path.every((point, index) => {
      const previous = path[index - 1] ?? origin;
      return Math.abs(point.x - previous.x) + Math.abs(point.y - previous.y) === 1;
    })).toBe(true);
    if (previous[states.tower]) changed.push({ target, previous: previous[states.tower].at(-1) });
    selected.add(states.tower);
  }
  expect(selected.size).toBeGreaterThan(1);
  expect(changed.length).toBeGreaterThan(0);
  expect(changed.every(({ target, previous }) => target.x !== previous?.x || target.y !== previous?.y)).toBe(true);
  expect(shots.slice(1).some((shot, index) =>
    shot - shots[index] === 6 &&
    shots[index + 2] - shot === 1 &&
    shots[index + 3] - shots[index + 2] === 1)).toBe(true);
});

it("gives a lone knock tower the same time between attacks as a tower in a pair", () => {
  function interval(total: number) {
    const { world, tick } = setup("knock");
    for (let i = 0; i < 20 && !getCreatures(world, "glacierTower").length; i++)
      tick();
    const towers = getCreatures(world, "glacierTower");
    const first = towers.find((t) => t.TOOLTIP.idle?.id === rage2.id)!;
    towers
      .filter((t) => t !== first)
      .slice(total - 1)
      .forEach((t) => {
        t.STATS.hp = 0;
      });
    for (let i = 1; i <= 60; i++) {
      tick();
      if (i > 3 && first.TOOLTIP.idle?.id === rage2.id) return i;
    }
    throw new Error("surviving tower never attacked again");
  }
  expect(interval(1)).toBe(interval(2));
});

it("brings all four bandit roles to one fire", () => {
  const { world } = setup("bandits");
  const bandits = [
    "banditPriest",
    "banditKnight",
    "banditMage",
    "banditRogue",
  ].flatMap((t) =>
    world.getEntities(["NPC", "BELONGABLE"]).filter((e) => e.NPC.type === t)
  );
  expect(bandits).toHaveLength(4);
  const group = new Set(bandits.map((b) => b.BELONGABLE.group));
  expect(group.size).toBe(1);
  expect(world.getEntityById([...group][0])?.BURNABLE?.burning).toBe(true);
});

it("pursues from the far corner of the four-golem room", () => {
  const { world, hero, tick } = setup("golems");
  const corner = { x: 5, y: 7 };
  moveEntity(world, hero, corner);
  const far = getCreatures(world, "golem").find(golem => golem.POSITION.x === 21 && golem.POSITION.y === 16)!;
  expect(far).toBeDefined();
  getCreatures(world, "golem")[0].STATS.hp--;
  let chased = false;
  for (let i = 0; i < 45; i++) {
    tick();
    if (far.POSITION.x < 21 || far.POSITION.y < 16) {
      chased = true;
      break;
    }
  }
  expect(chased).toBe(true);
});

it("waits for a hit before waking all four golems", () => {
  const { world, update, tick, blocked } = setup("golems");
  const golems = getCreatures(world, "golem");
  expect(golems).toHaveLength(4);
  for (const golem of golems)
    expect(
      getCellEntities(world, golem.POSITION).some(
        (e) => e.IDENTIFIABLE?.name === "glacier:golems:spawner"
      )
    ).toBe(false);
  for (let i = 0; i < 20; i++) tick();
  expect(blocked()).toBe(false);
  golems[0].STATS.hp--;
  update();
  expect(blocked()).toBe(true);
  for (let i = 0; i < 6; i++) tick();
  expect(golems[0].SPRITE?.id).not.toBe("rock2");
  expect(golems.slice(1).every((g) => g.SPRITE?.id !== "rock2")).toBe(true);
  for (let i = 0; i < 15; i++) tick();
  expect(golems.every((g) => g.SPRITE?.id !== "rock2")).toBe(true);
  golems.forEach((golem) => {
    golem.STATS.hp = 0;
  });
  for (let i = 0; i < 24 && !update(); i++) tick();
  expect(blocked()).toBe(false);
  expect(getCreatures(world, "dummy")).toHaveLength(0);
});

it("wakes neutral flowers on first touch and has Lilies retreat until an ally needs healing", () => {
  const { world, hero, room, tick, update, blocked } = setup("flowers", false);
  const flowers = world
    .getEntities(["NPC", "STATS", "POSITION", "BELONGABLE"])
    .filter((e) => e.NPC.type.startsWith("glacier"));
  expect(flowers).toHaveLength(6);
  expect(new Set(flowers.map((f) => f.STATS.maxHp))).toEqual(new Set([56]));
  for (const flower of flowers)
    expect(
      getCellEntities(world, flower.POSITION).some(
        (e) => e.IDENTIFIABLE?.name === "glacier:flowers:spawner"
      )
    ).toBe(false);
  for (let i = 0; i < 24; i++) tick();
  expect(flowers.every((f) => f.BELONGABLE.faction === "unit")).toBe(true);
  expect(blocked()).toBe(false);
  expect(world.getEntities(["HOMING"])).toHaveLength(0);
  flowers[0].CLICKABLE!.clicked = true;
  update();
  expect(blocked()).toBe(true);
  for (let i = 0; i < 14; i++) tick();
  expect(
    flowers.every((f) => f.ATTACKABLE && f.BELONGABLE.faction === "wild")
  ).toBe(true);

  const lily = flowers.find((f) => f.NPC.type === "glacierLily")!;
  const wounded = flowers.find((f) => f.NPC.type === "glacierViolet")!;
  for (const other of flowers) {
    // Loot from the other four flowers can block every tile next to the patient.
    if (other !== lily && other !== wounded) disposeEntity(world, other);
  }
  moveEntity(world, lily, { x: room.center.x - 7, y: room.center.y - 3 });
  moveEntity(world, wounded, { x: room.center.x + 6, y: room.center.y + 1 });
  wounded.BEHAVIOUR!.patterns = [];
  moveEntity(world, hero, { x: lily.POSITION.x - 1, y: lily.POSITION.y });
  const initialX = lily.POSITION.x;
  for (let i = 0; i < 4; i++) tick();
  expect(lily.POSITION.x).toBeGreaterThan(initialX);

  wounded.STATS.hp = 15;
  for (let i = 0; i < 6; i++) tick();
  expect(wounded.STATS.hp).toBe(15);
  for (let i = 0; i < 30 && wounded.STATS.hp === 15; i++) tick();
  expect(wounded.STATS.hp).toBe(19);
  expect(
    Math.abs(wounded.POSITION.x - lily.POSITION.x) +
      Math.abs(wounded.POSITION.y - lily.POSITION.y)
  ).toBe(1);
  expect(
    world.getEntities(["HOMING"]).some((e) => e.HOMING.type === "healDisc")
  ).toBe(false);
});

it("keeps yellow Tulips rooted and limits each to one spiraling disc at a time", () => {
  const { world, tick } = setup("flowers");
  const [tulip] = getCreatures(world, "glacierTulip");
  const position = { ...tulip.POSITION };
  const discs = () =>
    world
      .getEntities(["HOMING", "CASTABLE"])
      .filter((e) => e.CASTABLE.caster === world.getEntityId(tulip));
  for (let i = 0; i < 40 && !discs().length; i++) {
    tick();
    expect(tulip.POSITION).toEqual(position);
  }
  const [disc] = discs();
  expect(disc?.HOMING.type).toBe("goldDisc");
  const corners = disc!.HOMING.positions;
  expect(Math.max(...corners.map((p) => Math.abs(p.x - position.x)))).toBe(5);
  expect(Math.max(...corners.map((p) => Math.abs(p.y - position.y)))).toBe(5);
  for (const flower of world.getEntities(["NPC", "STATS"])) {
    if (flower !== tulip && flower.NPC.type.startsWith("glacier")) flower.STATS.hp = 0;
  }
  const shots = new Set([world.getEntityId(disc)]);
  for (let i = 0; i < 100 && shots.size < 2; i++) {
    tick();
    const active = discs();
    expect(active.length).toBeLessThanOrEqual(1);
    for (const shot of active) shots.add(world.getEntityId(shot));
  }
  expect(shots.size).toBe(2);
});

it("has Clover take half steps and stop throughout its healing phase", () => {
  const { world, hero, room, tick } = setup("flowers");
  const [clover] = getCreatures(world, "glacierClover");
  moveEntity(world, hero, { x: room.center.x + 8, y: room.center.y + 4 });
  moveEntity(world, clover, { x: room.center.x - 8, y: room.center.y - 4 });
  for (let i = 0; i < 30 && !clover.ATTACKABLE; i++) tick();
  expect(clover.ATTACKABLE).toBeDefined();
  const flowers = world
    .getEntities(["NPC", "STATS"])
    .filter((e) => e !== clover && e.NPC.type.startsWith("glacier"));
  flowers.forEach((plant) => {
    plant.STATS.hp = 0;
  });
  clover.STATS.hp -= 20;
  let previous = { ...clover.POSITION };
  let movedLastTick = false;
  let steps = 0;
  for (let i = 0; i < 22 && !clover.TOOLTIP.idle; i++) {
    tick();
    const moved =
      previous.x !== clover.POSITION.x || previous.y !== clover.POSITION.y;
    expect(moved && movedLastTick).toBe(false);
    if (moved) steps++;
    previous = { ...clover.POSITION };
    movedLastTick = moved;
  }
  expect(steps).toBeGreaterThan(1);
  const start = { ...clover.POSITION };
  const wounded = clover.STATS.hp;
  for (let i = 0; i < 10; i++) {
    tick();
    expect(clover.POSITION).toEqual(start);
  }
  expect(clover.STATS.hp).toBeGreaterThan(wounded);
});

it("draws a Violet toward the hero from the opposite end of the room", () => {
  const { world, hero, room, tick } = setup("flowers");
  const [violet] = getCreatures(world, "glacierViolet");
  moveEntity(world, hero, { x: room.center.x - 8, y: room.center.y + 4 });
  moveEntity(world, violet, { x: room.center.x + 8, y: room.center.y - 4 });
  let previouslyMoved = false;
  for (let i = 0; i < 36; i++) {
    const previous = { ...violet.POSITION };
    tick();
    const moved = previous.x !== violet.POSITION.x || previous.y !== violet.POSITION.y;
    expect(previouslyMoved && moved).toBe(false);
    previouslyMoved = moved;
  }
  expect(violet.POSITION.x).toBeLessThan(room.center.x + 6);
});

it("casts iron bolts for four magic damage when a Glacier Violet lines up with the hero", () => {
  const { world, hero, room, tick } = setup("flowers");
  const [violet] = getCreatures(world, "glacierViolet");
  for (let i = 0; i < 24 && !violet.ATTACKABLE; i++) tick();
  world.getEntities(["NPC", "STATS"]).forEach(plant => {
    if (plant !== violet && plant.NPC.type.startsWith("glacier")) plant.STATS.hp = 0;
  });
  moveEntity(world, violet, room.center);
  moveEntity(world, hero, { x: room.center.x, y: room.center.y + 3 });
  const bolt = () => world.getEntities(["CASTABLE", "SEQUENCABLE"]).find(
    e => e.CASTABLE.caster === world.getEntityId(violet) && getSequence(world, e, "aura")
  );
  for (let i = 0; i < 30 && !bolt(); i++) tick();
  const spell = bolt()!;
  expect(getSequence(world, spell, "aura")?.args.material).toBe("iron");
  expect(spell.CASTABLE.magic).toBe(4);
});

it("varies flower colors between chambers while keeping all four kinds", () => {
  const arrangements = [9, 31, 44].map((seed) => {
    seedRandom(seed);
    const { world } = setup("flowers");
    return world
      .getEntities(["NPC"])
      .map((e) => e.NPC.type)
      .filter((type) => type.startsWith("glacier"));
  });
  for (const flowers of arrangements) {
    expect(flowers).toHaveLength(6);
    expect(new Set(flowers).size).toBe(4);
    for (const kind of new Set(flowers))
      expect(flowers.filter(f => f === kind).length).toBeLessThanOrEqual(3);
  }
  expect(
    new Set(arrangements.map((types) => types.join())).size
  ).toBeGreaterThan(1);
});

function defeatInGlacier(type: NpcType) {
  const { world, hero } = createCreatureWorld("| D ♀ |", { D: type }, { level: "LEVEL_GLACIER" });
  moveEntity(world, hero, { x: 15, y: 15 });
  const [mob] = getCreatures(world, type);
  if (mob.CLICKABLE) {
    mob.CLICKABLE.clicked = true;
    advanceUntil(world, () => !!mob.ATTACKABLE);
  }
  mob.STATS.hp = 0;
  advanceTicks(world, 20);
  return world;
}

it.each([
  ["diamondEye", ["hp"]], ["diamondPrism", ["mp"]], ["diamondOrb", ["hp", "mp"]],
] as const)("drops normal treasure from %s in Glacier", (type, stats) => {
  const world = defeatInGlacier(type);
  expect(countDrops(world, { stackable: "nugget" })).toBe(1);
  expect(countDrops(world, { stat: "xp" })).toBe(3);
  const pickup = getDrops(world).find(item => item.stat === "hp" || item.stat === "mp");
  expect(stats).toContain(pickup?.stat);
  expect(pickup?.amount).toBe(1);
  expect(getDrops(world)).toHaveLength(3);
});

it.each([
  ["banditKnight", "hp"], ["banditRogue", "hp"],
  ["banditPriest", "mp"], ["banditMage", "mp"],
] as const)("drops coins, XP and an iron potion from %s", (type, stat) => {
  const world = defeatInGlacier(type);
  expect(countDrops(world, { stackable: "coin" })).toBe(3);
  expect(countDrops(world, { stat: "xp" })).toBe(3);
  expect(countDrops(world, { consume: "potion", material: "iron", stat })).toBe(1);
  expect(getDrops(world)).toHaveLength(3);
});

it("drops a head, iron, a nugget and XP from an iron golem", () => {
  const world = defeatInGlacier("golem");
  expect(countDrops(world, { stackable: "golem" })).toBe(1);
  expect(countDrops(world, { stackable: "resource", material: "iron" })).toBe(1);
  expect(countDrops(world, { stackable: "nugget" })).toBe(1);
  expect(countDrops(world, { stat: "xp" })).toBe(3);
  expect(getDrops(world)).toHaveLength(4);
});

it.each([
  ["glacierViolet", "mp"], ["glacierLily", "mp"],
  ["glacierClover", "hp"], ["glacierTulip", "hp"],
] as const)("drops a nugget, XP, a sapling and a gold potion from %s", (type, stat) => {
  const world = defeatInGlacier(type);
  expect(countDrops(world, { stackable: "nugget" })).toBe(1);
  expect(countDrops(world, { stat: "xp" })).toBe(3);
  expect(countDrops(world, { stackable: "sapling" })).toBe(1);
  expect(countDrops(world, { consume: "potion", material: "gold", stat })).toBe(1);
  expect(getDrops(world)).toHaveLength(4);
});

it.each([["chick", 1], ["hen", 2], ["rooster", 2]] as const)("drops XP and raw drumsticks from a %s", (type, amount) => {
  const world = defeatInGlacier(type);
  expect(countDrops(world, { stat: "xp" })).toBe(1);
  expect(countDrops(world, { stackable: "raw" })).toBe(amount);
  expect(countDrops(world, { consume: "potion" })).toBe(0);
});

it("drops an iron HP potion and XP from an enraged rooster", () => {
  const world = defeatInGlacier("evilRooster");
  expect(countDrops(world, { consume: "potion", stat: "hp", material: "iron" })).toBe(1);
  expect(countDrops(world, { stat: "xp" })).toBe(1);
  expect(getDrops(world)).toHaveLength(2);
});

it.each(["discTower", "glacierTower", "giantTower"] as const)("drops one wood HP potion from %s", type => {
  const world = defeatInGlacier(type);
  expect(getDrops(world)).toEqual([expect.objectContaining({ consume: "potion", material: "wood", stat: "hp", amount: 1 })]);
});
