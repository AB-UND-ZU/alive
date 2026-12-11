import type { GiantAscensionSequence } from "../../engine/systems/giantAscension";
import { fireGiantMazeDiscs, giantMazePaths, startGiantMaze } from "../../engine/systems/giantMaze";
import { decayHoming, isHomingActive, shootHoming } from "../../engine/systems/homing";
import { enemySpawner, fountain, ghost as soul, granite, ice, none, warnOff, warnOn } from "../../game/assets/sprites";
import { getEquipmentStats } from "../../game/balancing/equipment";
import { getSegments } from "../../renderers/interface/segments";
import { getSceneFrame } from "../../renderers/interface/frame";
import { colors } from "../../game/assets/colors";
import { resolveSprite } from "../../game/assets/spriteIds";
import { createCell, populateItems } from "../../bindings/creation";
import { getCellEntities, moveEntity, registerEntity } from "../../engine/systems/map";
import { openDoor } from "../../engine/systems/trigger";
import { assertIdentifierAndComponents } from "../../engine/utils";
import { getAttackables, getLimbs, isFriendlyFire, knockEntity } from "../../engine/systems/damage";
import { dropEntity } from "../../engine/systems/drop";
import { spawnGiantTowers } from "../../engine/systems/giantTowers";
import { getSequence } from "../../engine/systems/sequence";
import { getExertables, glacierWarningStep } from "../../engine/systems/magic";
import { saveAndLoad } from "../../testing/saves";
import { createShout, getFacingLayers, rage, rage2 } from "../../game/assets/ui";
import { giantFountainSites, giantRingCells, giantRingSites, giantWallRockSites, placeGiantArena } from "../../game/levels/glacier/giant";
import { glacierSize, giantRatio, giantRingRadii } from "../../game/levels/glacier/rooms";
import { pixelCircle } from "../../game/math/tracing";
import { getIdentifier, getIdentifiers } from "../../engine/utils";
import { createMatrix } from "../../game/math/matrix";
import { findPath, getWalkableMatrix } from "../../game/math/path";
import { act, advance, advanceUntil, FRAME, giveItems, walk } from "../../testing/harness";
import { advanceTicks, createCreatureWorld, getCreatures, getGeneration, getSpells, getTick } from "./helpers";

const sound = jest.requireMock<typeof import("../../game/sound")>("../../game/sound");

const arena = () => {
  const { world, hero } = createCreatureWorld("|♀|", {}, { size: 110 });
  const level = world.metadata.gameEntity.LEVEL;
  level.biomes = createMatrix(level.size, level.size, "glacier");
  placeGiantArena(world, { x: 48, y: 48 }, { x: 48, y: 60 });
  level.walkable = getWalkableMatrix(world);
  const boss = assertIdentifierAndComponents(world, "giantBoss", ["POSITION", "MELEE", "TOOLTIP", "STATS", "BEHAVIOUR", "MOVABLE"]);
  const door = assertIdentifierAndComponents(world, "giant_door", ["LOCKABLE"]);
  return { world, hero, boss, door };
};

it("keeps the unlocked Water entrance open and waits for the hero to reach the innermost ring", () => {
  const { world, hero, boss } = arena();
  const entry = assertIdentifierAndComponents(world, "giant_entry", ["LOCKABLE"]);
  expect(entry.LOCKABLE).toMatchObject({ locked: true, type: "frame", element: "water" });
  openDoor(world, entry);
  moveEntity(world, hero, { x: 48, y: 57 });
  advanceTicks(world, 8);
  expect(entry.LOCKABLE).toMatchObject({ locked: false, element: "water" });
  const edge = (x: number, y: number) => getCellEntities(world, { x, y }).find(e => e.BLOCKABLE)?.SPRITE?.id;
  for (const x of [28, 68]) {
    for (const y of [36, 60]) expect(edge(x, y)).toBe("barrier_corner");
    expect(edge(x, 48)).toBe("barrier_side");
  }
  expect(edge(48, 60)).toBe("barrier_side");
  for (const [side, position] of Object.entries({
    up: { x: 48, y: 38 }, right: { x: 65, y: 48 },
    down: { x: 48, y: 58 }, left: { x: 31, y: 48 },
  })) {
    expect(assertIdentifierAndComponents(world, `giant_spawner_${side}`, ["POSITION"]).POSITION).toEqual(position);
  }
  expect(boss.TOOLTIP.dialogs).toEqual([]);
  expect(boss.POSITION).toEqual({ x: 49, y: 48 });
  moveEntity(world, hero, { x: 48, y: 51 });
  advanceUntil(world, () => boss.TOOLTIP.dialogs.length > 0);
  expect(["Intruder\u0112", "Go away\u0112", "Leave me alone\u0112", "An enemy\u0112"].map(createShout))
    .toContainEqual(boss.TOOLTIP.dialogs[0]);
  expect(boss.TOOLTIP.enemy).toBe(true);
  expect(boss.POSITION).toEqual({ x: 49, y: 48 });
});

it("has three flat rings, 25 spawners on clear ground, and four symmetric fountains", () => {
  const { world } = arena();
  const center = { x: 48, y: 48 };
  const level = world.metadata.gameEntity.LEVEL;
  const spawners = world.getEntities(["IDENTIFIABLE", "POSITION"]).filter(e =>
    e.IDENTIFIABLE.name.startsWith("giant_spawner_") || e.IDENTIFIABLE.name.startsWith("giant_ring_"));
  expect(spawners).toHaveLength(25);
  expect(assertIdentifierAndComponents(world, "giant_spawner_center", ["POSITION"]).POSITION).toEqual(center);
  for (const radius of giantRingRadii) {
    const ring = pixelCircle(center, radius, giantRatio);
    for (const side of [-1, 1]) for (const dx of [-1, 0, 1])
      expect(ring).toContainEqual({ x: center.x + dx, y: center.y + side * radius });
    for (const point of giantRingSites(center, radius)) {
      expect(ring).toContainEqual(point);
      expect(level.cells[point.x][point.y]).toBe("air");
      expect(spawners.some(entity => entity.POSITION.x === point.x && entity.POSITION.y === point.y)).toBe(true);
    }
  }
  for (const y of [43, 42, 40, 39, 53, 54, 56, 57]) expect(level.cells[48][y]).toBe("air");
  for (const point of giantFountainSites(center))
    expect(getCellEntities(world, point).some(entity => entity.SPRITE?.id === "fountain")).toBe(true);
  for (const point of giantWallRockSites(center, { x: 48, y: 60 }, level.size))
    expect(level.cells[point.x][point.y]).toBe("rock");
  expect(level.cells[28][48]).toBe("glacier_granite");
});

it("freezes a blocking hero, strikes once, and releases the bandits in order", () => {
  const { world, hero, boss, door } = arena();
  hero.STATS.hp = hero.STATS.maxHp = 25;
  const startHp = hero.STATS.hp;
  giveItems(world, hero, [
    { skill: "block", material: "gold", amount: 1 },
    { stackable: "charge", amount: 1 },
  ]);
  act(world, "skill");
  expect(hero.CONDITIONABLE?.block?.amount).toBe(3);
  moveEntity(world, hero, { x: 52, y: 49 });
  advanceUntil(world, () => getSpells(world, boss).length > 0);
  const [wave] = getSpells(world, boss);
  expect(wave.POSITION).toEqual({ x: 48, y: 48 });
  expect(wave.CASTABLE).toMatchObject({ magic: 0, melee: 0, true: 0, freeze: 30, retrigger: 1 });
  advanceUntil(world, () => !!hero.AFFECTABLE?.freeze);
  expect(hero.STATS.hp).toBe(startHp);
  advanceUntil(world, () => !door.LOCKABLE.locked);
  expect(boss.POSITION).toEqual({ x: 48, y: 48 });
  expect(door.SPRITE?.id).toBe("frame_open");
  expect(door.ENTERABLE?.sprite.id).toBe("frame_open");
  advanceUntil(world, () => boss.TOOLTIP.enemy === true && boss.TOOLTIP.dialogs.length > 0 &&
    boss.POSITION.y > door.POSITION!.y);
  expect(["You have no chance.", "I will crush you.", "Say goodbye."].map(createShout))
    .toContainEqual(boss.TOOLTIP.dialogs[0]);
  expect(door.LOCKABLE).toMatchObject({ locked: true, type: "frame", element: "air" });
  expect(door.SPRITE?.id).toBe("frame_closed_air");
  const layers = resolveSprite(door.SPRITE!).layers;
  expect(layers[0]).toEqual({ char: "█", color: colors.teal });
  expect(layers[1]).toEqual({ char: "\u0106", color: colors.silver });
  const stance = { ...boss.POSITION };
  expect(stance).toEqual({ x: 52, y: 51 });
  advanceUntil(world, () => boss.MELEE.hits > 0);
  expect(hero.STATS.hp).toBe(startHp - 1);
  advanceUntil(world, () => boss.TOOLTIP.dialogs[0]?.length === createShout("Minions, fight\u0112").length &&
    boss.POSITION.x === stance.x && boss.POSITION.y === stance.y);
  expect(boss.TOOLTIP.dialogs[0]).toEqual(createShout("Minions, fight\u0112"));
  moveEntity(world, hero, { x: 35, y: 54 });
  advanceUntil(world, () => door.LOCKABLE.locked && boss.POSITION.x === 49 && boss.POSITION.y === 48);
  hero.STATS.hp = hero.STATS.maxHp = 999;
  const living = () => getIdentifiers(world, "giant:bandit")
    .flatMap(unit => unit.STATS && unit.STATS.hp > 0 ? [unit] : []);
  const waitForWave = (count: number) =>
    advanceUntil(world, () => living().length === count && door.LOCKABLE.locked, 30000);
  waitForWave(3);
  expect(living().map(unit => unit.NPC?.type)).toEqual(["banditMage", "banditRogue", "banditPriest"]);
  expect(getCreatures(world, "giantTower")).toHaveLength(8);
  const archer = living()[1];
  expect(archer.EQUIPPABLE?.weapon).toBeUndefined();
  expect(archer.BEHAVIOUR?.patterns.some(pattern => pattern.name === "archer")).toBe(true);
  const tower = getCreatures(world, "giantTower").find(unit => unit.POSITION.y === 58)!;
  tower.STATS.hp -= 10;
  const wounded = tower.STATS.hp;
  advanceUntil(world, () => tower.STATS.hp > wounded, 15000);
  // Successive drops can otherwise seal all three cells outside the igloo door.
  for (const position of [{ x: 47, y: 50 }, { x: 49, y: 50 }, { x: 48, y: 51 }]) {
    const [flask] = populateItems(world, hero, [{ consume: "potion", stat: "hp", material: "wood", amount: 1 }], false);
    dropEntity(world, { INVENTORY: { items: [world.getEntityId(flask)] } }, position);
  }
  living()[0].SHOOTABLE!.shots = 3;
  for (const type of [
    "banditMage", "banditRogue", "banditPriest",
    "banditMage", "banditRogue", "banditPriest", "banditKnight",
  ]) {
    const [unit] = living();
    const previous = new Set(living());
    unit.STATS!.hp = 0;
    waitForWave(3);
    expect(living().filter(unit => !previous.has(unit)).map(unit => unit.NPC?.type)).toEqual([type]);
  }
  const returned = getIdentifiers(world, "giant:bandit:drop").find(item => item.ITEM?.stackable === "arrow");
  expect(returned?.ITEM?.amount).toBe(3);
  for (const unit of living()) unit.STATS!.hp = 0;
  advanceUntil(world, () => boss.TOOLTIP.dialogs.length > 0);
  expect(["Hmm?", "Huh?", "What?"].map(createShout)).toContainEqual(boss.TOOLTIP.dialogs[0]);
  expect(boss.POSITION).toEqual({ x: 49, y: 48 });
  advanceUntil(world, () => boss.POSITION.y >= 50 && door.LOCKABLE.locked);
  expect(living()).toHaveLength(0);
  expect(getCreatures(world, "giantTower")).toHaveLength(8);
  expect(boss.MELEE.hits).toBe(1);
  expect(getCellEntities(world, { x: 48, y: 60 }).some(e => e.BLOCKABLE)).toBe(true);
});

it("can emerge and strike when the frozen hero is standing directly outside the igloo door", () => {
  const { world, hero, boss } = arena();
  hero.STATS.hp = hero.STATS.maxHp = 999;
  moveEntity(world, hero, { x: 48, y: 50 });
  advanceUntil(world, () => boss.MELEE.hits > 0, 30000);
  expect(hero.POSITION).toEqual({ x: 48, y: 51 });
  advanceUntil(world, () => getCreatures(world, "giantTower").length === 8, 30000);
});

it.each([[29, 37], [29, 59], [67, 37], [67, 59]])("taunts and strikes a cornered hero at %i,%i before the ice melts", (x, y) => {
  const { world, hero, boss } = arena();
  moveEntity(world, hero, { x: 48, y: 51 });
  advanceUntil(world, () => boss.TOOLTIP.dialogs.length > 0);
  moveEntity(world, hero, { x, y });
  const stance = { x, y: y + (y === 37 ? 2 : -2) };
  const chest = createCell(world, stance, "woodChest", "visible").cell;
  registerEntity(world, world.assertComponents(chest, ["POSITION"]));
  advanceUntil(world, () => boss.MELEE.hits > 0, 30000);
  expect(boss.MELEE.hits).toBe(1);
  expect(hero.AFFECTABLE!.freeze).toBeGreaterThan(0);
});

it("resumes the Giant’s warning from a save and freezes all four corners without spilling past the walls", () => {
  const start = arena();
  moveEntity(start.world, start.hero, { x: 44, y: 47 });
  advanceUntil(start.world, () => start.boss.TOOLTIP.dialogs.length > 0);
  const world = saveAndLoad(start.world);
  const boss = assertIdentifierAndComponents(world, "giantBoss", ["POSITION", "MELEE"]);
  const atCorner = (x: number, y: number) => getExertables(world, { x, y }).some(cell => {
    const cast = world.getEntityById(cell.EXERTABLE.castable)?.CASTABLE;
    return cast?.caster === world.getEntityId(boss) && cast.freeze === 30;
  });
  advanceUntil(world, () => atCorner(29, 37), 25000);
  for (const x of [29, 67]) for (const y of [37, 59]) expect(atCorner(x, y)).toBe(true);
  expect(atCorner(28, 37)).toBe(false);
  expect(atCorner(48, 36)).toBe(false);
  expect(getSpells(world, boss)).toHaveLength(1);
});

it.each([[1, 1], [3, 2]])("uses the size %i voice for a red Giant shout", (scale, variant) => {
  const { world, hero, boss } = arena();
  boss.STATS.scale = scale;
  const play = jest.spyOn(sound, "play");
  try {
    moveEntity(world, hero, { x: 48, y: 51 });
    advanceUntil(world, () => play.mock.calls.some(([, speaker, cue]) => speaker === boss && cue === "talk"));
    expect(play).toHaveBeenCalledWith(world, boss, "talk", { variant });
    expect(boss.TOOLTIP.enemy).toBe(true);
  } finally {
    play.mockRestore();
  }
});

const fleeing = () => {
  const fight = arena();
  const { world, hero, boss, door } = fight;
  const memory = boss.BEHAVIOUR.patterns.find(pattern => pattern.name === "giant_boss")!.memory;
  memory.phase = "flee";
  memory.direction = 1;
  moveEntity(world, boss, { x: 48, y: 50 });
  moveEntity(world, hero, { x: 48, y: 52 });
  hero.STATS.hp = hero.STATS.maxHp = 999;
  return { world, hero, boss, door, memory };
};

it("charges three ticks, freezes the hero, slaps three times, and returns to the igloo wall", () => {
  const { world, hero, boss, memory } = fleeing();
  advanceUntil(world, () => memory.chase === "charge");
  const charge = getGeneration(world);
  expect(boss.POSITION).toEqual({ x: 48, y: 50 });
  expect(boss.TOOLTIP.idle).toBeDefined();
  advanceTicks(world, 2);
  expect(memory.shot).toBeUndefined();
  advanceUntil(world, () => memory.chase === "shot");
  expect(getGeneration(world) - charge).toBe(3);
  const shot = world.assertByIdAndComponents(memory.shot, ["CASTABLE", "HOMING"]);
  expect(shot.HOMING).toMatchObject({ type: "giantFreeze", target: world.getEntityId(hero), ttl: 240 });
  expect(resolveSprite(shot.SPRITE!)?.name).toBe("homing");
  advanceUntil(world, () => memory.chase === "slap");
  expect(shot.CASTABLE.freeze).toBe(9);
  expect(hero.AFFECTABLE!.freeze).toBeGreaterThanOrEqual(8);
  advanceUntil(world, () => memory.chase === "charge", 20000);
  expect(boss.MELEE.hits).toBe(3);
  expect(boss.POSITION).toEqual(memory.stance);
});

it("heals a Giant-arena ally with the priest’s earth sword before the first wave", () => {
  const { world, boss } = arena();
  const priest = world.assertComponents(createCell(world, { x: 41, y: 51 }, "banditPriest", "visible", false).cell,
    ["NPC", "STATS", "POSITION", "BEHAVIOUR", "BELONGABLE"]);
  const knight = world.assertComponents(createCell(world, { x: 42, y: 51 }, "banditKnight", "visible", false).cell,
    ["NPC", "STATS", "POSITION", "BEHAVIOUR", "BELONGABLE"]);
  priest.BELONGABLE.group = knight.BELONGABLE.group = world.getEntityId(boss);
  priest.BEHAVIOUR.patterns = [{ name: "bandit_priest", memory: { giant: true } }];
  knight.BEHAVIOUR.patterns = [];
  knight.STATS.hp = 25;
  registerEntity(world, priest);
  registerEntity(world, knight);
  advanceUntil(world, () => knight.STATS.hp > 25);
  expect(knight.STATS.hp).toBe(29);
  expect(getSpells(world, priest)).toHaveLength(0);
});

it("fires from an adjacent stance or gives up aiming after ten ticks", () => {
  const adjacent = fleeing();
  moveEntity(adjacent.world, adjacent.boss, { x: 48, y: 51 });
  advanceUntil(adjacent.world, () => adjacent.memory.chase === "charge");
  expect(adjacent.boss.POSITION).toEqual({ x: 48, y: 51 });
  expect(adjacent.memory.stance).toEqual({ x: 48, y: 50 });

  const blocked = fleeing();
  moveEntity(blocked.world, blocked.boss, { x: 41, y: 52 });
  for (const position of [{ x: 40, y: 52 }, { x: 42, y: 52 }, { x: 41, y: 51 }, { x: 41, y: 53 }]) {
    const wall = createCell(blocked.world, position, "granite", "visible", false).cell;
    registerEntity(blocked.world, wall);
  }
  advanceUntil(blocked.world, () => blocked.memory.aimSince !== undefined);
  const aim = blocked.memory.aimSince;
  advanceUntil(blocked.world, () => blocked.memory.chase === "charge");
  expect(getGeneration(blocked.world) - aim).toBe(10);
  advanceUntil(blocked.world, () => blocked.memory.chase === "shot");
  expect(blocked.boss.POSITION).toEqual({ x: 41, y: 52 });
});

it("blinks only the marked shots that track a unit and turns them on actual movement", () => {
  const { world, boss, hero } = arena();
  moveEntity(world, boss, { x: 48, y: 52 });
  moveEntity(world, hero, { x: 58, y: 56 });
  const shots = (["giantFreeze", "oakHedge", "goldDisc"] as const).map(type =>
    shootHoming(world, boss, { type, target: world.getEntityId(hero), positions: [] }, boss.POSITION, false));
  const plain = (["goldDisc", "oakTower", "healDisc", "ironDisc"] as const).map(type =>
    shootHoming(world, boss, { type, positions: [{ x: 59, y: 57 }] }, boss.POSITION, false));
  const sprites = plain.map(shot => shot.SPRITE.id);
  const before = shots.map(shot => shot.SPRITE.id);
  advanceUntil(world, () => world.metadata.elapsed >= 200);
  expect(shots.every((shot, index) => shot.SPRITE.id !== before[index])).toBe(true);
  expect(plain.map(shot => shot.SPRITE.id)).toEqual(sprites);
  expect(shots.every(shot => !getFacingLayers(resolveSprite(shot.SPRITE), "down")
    .some(layer => layer.char === "∙"))).toBe(true);
  advanceUntil(world, () => world.metadata.elapsed >= 400);
  expect(shots.map(shot => shot.SPRITE.id)).toEqual(before);
  expect(plain.map(shot => shot.SPRITE.id)).toEqual(sprites);
  const shot = shots[0];
  advanceUntil(world, () => !!shot.ORIENTABLE.facing);
  const facing = shot.ORIENTABLE.facing;
  const position = { ...shot.POSITION };
  moveEntity(world, hero, { x: position.x, y: position.y + 6 });
  advanceUntil(world, () => {
    if (shot.POSITION.x !== position.x || shot.POSITION.y !== position.y) return true;
    expect(shot.ORIENTABLE.facing).toBe(facing);
    return false;
  });
  expect(shot.ORIENTABLE.facing).toBe("down");
  decayHoming(world, shot);
  expect(shot.ORIENTABLE.facing).toBe("down");
});

it("ramps lighter ice rain and two staggered tornadoes over two minutes while spawning one prism at a time", () => {
  const { world, hero, boss, memory } = fleeing();
  const center = { x: 48, y: 48 };
  spawnGiantTowers(world, center, world.getEntityId(boss), 1);
  const towerPositions = getCreatures(world, "giantTower").map(tower => ({ ...tower.POSITION }));
  advanceUntil(world, () => memory.hazards !== undefined);
  const insideSpawner = assertIdentifierAndComponents(world, "giant_spawner_center", ["POSITION"]);
  const insideId = world.getEntityId(insideSpawner);
  expect(memory.hazards.sites).not.toContain(insideId);
  memory.hazards.sites.unshift(insideId);
  const elapsed = () => (getGeneration(world) - memory.hazards.started) * getTick(world);
  const until = (ms: number) => advanceUntil(world, () => elapsed() >= ms, ms + 1000);
  const prisms = () => getIdentifiers(world, "giant:prism");
  const warnings = () => getIdentifiers(world, "giant:warning");
  until(8000);
  expect(warnings()).toHaveLength(0);
  expect(prisms()).toHaveLength(0);
  until(9000);
  expect(prisms()).toHaveLength(1);
  const prism = world.assertComponents(prisms()[0], ["EQUIPPABLE", "NPC", "POSITION"]);
  expect(prism.POSITION).not.toEqual(insideSpawner.POSITION);
  const weapon = world.assertByIdAndComponents(prism.EQUIPPABLE.weapon, ["ITEM"]);
  expect(prism.NPC.type).toBe("diamondPrism");
  expect(getEquipmentStats(weapon.ITEM, prism.NPC.type).melee).toBe(2);
  expect(getEquipmentStats({ weapon: "sword", material: "diamond" }, "diamondPrism").melee).toBe(3);
  advanceUntil(world, () => warnings().length > 0, 3000);
  expect(elapsed()).toBeGreaterThanOrEqual(10000);
  expect(memory.hazards.tornadoes).toHaveLength(0);
  const warning = world.assertComponents(warnings()[0], ["POSITION", "SPRITE"]);
  const state = getSequence(world, warning, "dispose")!;
  expect(warning.SPRITE.id).toBe(warnOn.id);
  const play = jest.spyOn(sound, "play");
  try {
    const blink = glacierWarningStep;
    expect(blink).toBe(225);
    advanceUntil(world, () => warning.SPRITE.id === warnOff.id);
    expect(state.elapsed).toBeGreaterThanOrEqual(blink);
    expect(state.elapsed).toBeLessThanOrEqual(blink + FRAME);
    advanceUntil(world, () => warning.SPRITE.id === warnOn.id);
    expect(state.elapsed).toBeGreaterThanOrEqual(2 * blink);
    expect(state.elapsed).toBeLessThanOrEqual(2 * blink + FRAME);
    moveEntity(world, hero, { x: warning.POSITION.x + 1, y: warning.POSITION.y });
    advanceUntil(world, () => world.getEntities(["CASTABLE", "POSITION"]).some(e => e.CASTABLE.freeze === 3 &&
      e.CASTABLE.magic === 1 && e.POSITION.x === warning.POSITION.x &&
      e.POSITION.y === warning.POSITION.y && e.CASTABLE.affected[world.getEntityId(hero)]), 3000);
    expect(state.elapsed).toBeGreaterThanOrEqual(getTick(world) * 5);
    expect(state.elapsed).toBeLessThanOrEqual(getTick(world) * 5 + FRAME);
    expect(play.mock.calls.some(([, source, cue, options]) =>
      cue === "bolt" && source === warning && options?.volume === 0.55)).toBe(true);
    expect(play.mock.calls.some(([, source, cue, options]) =>
      cue === "wave" && source === warning && options?.offset === 440 &&
      options.intensity === 2 / 7 && options.volume === 0.8)).toBe(true);
  } finally {
    play.mockRestore();
  }
  moveEntity(world, hero, { x: 48, y: 52 });
  until(20000);
  expect(memory.hazards.tornadoes).toHaveLength(1);
  const first = memory.hazards.tornadoes[0];
  const wind = world.assertByIdAndComponents(first.id, ["POSITION"]);
  const index = first.index;
  advanceTicks(world, 6);
  expect(first.index).toBe((index + 1) % memory.hazards.windPath.length);
  expect(wind.POSITION).toEqual(memory.hazards.windPath[first.index]);
  until(40000);
  expect(memory.hazards.tornadoes).toHaveLength(2);
  const second = memory.hazards.tornadoes[1];
  until(65000);
  const peak = warnings().length;
  expect(peak).toBeGreaterThan(10);
  expect(getSequence(world, wind, "tornado")?.args.radius).toBe(2);
  until(100000);
  expect(world.getEntityById(first.id)).toBeUndefined();
  expect(world.getEntityById(second.id)).toBeDefined();
  until(118000);
  expect(warnings().length).toBeLessThan(peak);
  expect(getSequence(world, world.assertById(second.id), "tornado")?.args.radius).toBe(1);
  until(120000);
  advanceUntil(world, () => memory.phase === "maze_intro", 1500);
  expect(world.getEntityById(second.id)).toBeUndefined();
  expect(warnings()).toHaveLength(0);
  expect(world.getEntityById(first.id)).toBeUndefined();
  expect(getCreatures(world, "giantTower").map(tower => tower.POSITION)).toEqual(towerPositions);
  expect(prisms().length).toBeGreaterThan(2);
});

it("keeps arena prisms out of an open igloo even when knocked toward the door", () => {
  const { world, door, memory } = fleeing();
  advanceUntil(world, () => !!memory.hazards?.sites.length);
  advanceUntil(world, () => getIdentifiers(world, "giant:prism").length > 0, 12000);
  const prism = world.assertComponents(getIdentifiers(world, "giant:prism")[0], ["POSITION"]);
  moveEntity(world, prism, { x: 48, y: 50 });
  openDoor(world, door);
  knockEntity(world, prism, "up", 2);
  expect(prism.POSITION).toEqual({ x: 48, y: 50 });
});

it("keeps the encounter until the fallen hero's halo leaves and resets it for another attempt", () => {
  const { world, hero, boss, door, memory } = fleeing();
  spawnGiantTowers(world, { x: 48, y: 48 }, world.getEntityId(boss), 1);
  advanceUntil(world, () => memory.hazards?.tornadoes.length > 0, 25000);
  expect(getIdentifiers(world, "giant:prism").length).toBeGreaterThan(0);
  const windId = memory.hazards.tornadoes[0].id;
  hero.STATS.hp = 0;
  advanceUntil(world, () => !!world.getEntity(["PLAYER", "POSITION"])?.PLAYER.ghost, 12000);
  const halo = world.getEntity(["PLAYER", "POSITION"])!;
  expect(getIdentifiers(world, "giant:tower")).toHaveLength(8);
  moveEntity(world, halo, { x: 48, y: 62 });
  advanceTicks(world, 2);
  expect(getIdentifiers(world, "giant:tower")).toHaveLength(0);
  expect(getIdentifiers(world, "giant:prism")).toHaveLength(0);
  expect(getIdentifiers(world, "giant:warning")).toHaveLength(0);
  expect(world.getEntityById(windId)).toBeUndefined();
  expect(boss.BEHAVIOUR.patterns).toEqual([{ name: "giant_boss", memory: {} }]);
  expect(boss.ATTACKABLE).toBeUndefined();
  expect(boss.POSITION).toEqual({ x: 49, y: 48 });
  expect(door.LOCKABLE.locked).toBe(true);
});

it("tracks a new side of the igloo while the homing shot is in flight", () => {
  const { world, hero, boss, memory } = fleeing();
  advanceUntil(world, () => memory.chase === "shot");
  const original = { ...memory.stance };
  moveEntity(world, hero, { x: 62, y: 46 });
  advanceUntil(world, () => memory.chase === "shot" && memory.stance.x > original.x);
  expect(memory.stance).not.toEqual(original);
  expect(boss.MOVABLE.orientations.length || boss.MOVABLE.pendingOrientation).toBeTruthy();
  const shot = world.assertByIdAndComponents(memory.shot, ["POSITION"]);
  moveEntity(world, shot, { ...hero.POSITION });
  advanceUntil(world, () => boss.MELEE.hits > 0);
  advanceUntil(world, () => memory.chase === "return");
  expect(memory.stance.x).toBeGreaterThan(original.x);
  expect(boss.MOVABLE.orientations.length || boss.MOVABLE.pendingOrientation).toBeTruthy();
});

it("waits for thaw and freezes long enough to chase a hero who rounds the igloo", () => {
  const { world, hero, boss, memory } = fleeing();
  hero.AFFECTABLE!.freeze = 10;
  advanceTicks(world, 4);
  expect(memory.chase).toBeUndefined();
  expect(memory.shot).toBeUndefined();
  advanceUntil(world, () => memory.chase === "charge");
  expect(hero.AFFECTABLE!.freeze).toBe(0);
  advanceUntil(world, () => memory.chase === "shot");

  moveEntity(world, hero, { x: 48, y: 40 });
  const shot = world.assertByIdAndComponents(memory.shot, ["POSITION", "CASTABLE"]);
  moveEntity(world, shot, { ...hero.POSITION });
  const path = findPath(world.metadata.gameEntity.LEVEL.walkable, boss.POSITION, hero.POSITION, true, true);
  expect(path.some(point => Math.abs(point.x - 48) > 2)).toBe(true);
  advanceUntil(world, () => memory.chase === "slap");
  const duration = hero.AFFECTABLE!.freeze;
  expect(shot.CASTABLE.freeze).toBe(path.length + 7);
  expect(duration).toBeGreaterThanOrEqual(path.length + 6);
  advanceUntil(world, () => boss.MELEE.hits > 0, duration * getTick(world));
  expect(hero.AFFECTABLE!.freeze).toBeGreaterThan(0);
});

it.each([-1, 1])("draws spaced maze arms in direction %i with an open route around the towers", direction => {
  const center = { x: 48, y: 48 };
  const paths = giantMazePaths(center, direction);
  expect(paths[0][0]).toEqual({ x: 48 - direction * 5, y: 51 });
  expect(paths[1].slice(0, 4)).toEqual([
    { x: 48 + direction, y: 51 }, { x: 48 + direction, y: 50 },
    { x: 48 + direction * 2, y: 50 }, { x: 48 + direction * 2, y: 53 },
  ]);
  const origin = { x: 48, y: 51 };
  const trails = paths.map(path => path.flatMap((p, i) => {
    const previous = path[i - 1] ?? origin;
    const length = Math.abs(p.x - previous.x) + Math.abs(p.y - previous.y);
    expect(length).toBeLessThan(glacierSize / 2);
    return Array.from({ length }, (_, index) => ({
      x: previous.x + Math.sign(p.x - previous.x) * (index + 1),
      y: previous.y + Math.sign(p.y - previous.y) * (index + 1),
    }));
  }));
  const positions = trails.flat();
  expect(new Set(positions.map(({ x, y }) => `${x},${y}`)).size).toBe(positions.length);
  expect(paths[0].at(-1)).toEqual({ x: 48 + direction * 17, y: 58 });
  expect(paths[1].at(-1)).toEqual({ x: 48 + direction * 14, y: 59 });
  const cells = new Set(trails.flatMap(trail => trail.filter((_, i) => i % 4 !== 0))
    .map(({ x, y }) => `${x},${y}`));
  const passable = new Set<string>();
  const rocks = giantWallRockSites(center, { x: 48, y: 60 }, 110);
  const obstacles = rocks.concat(giantFountainSites(center), giantRingSites(center, giantRingRadii[2]));
  for (let x = 29; x <= 67; x++) for (let y = 37; y <= 59; y++) {
    if ((Math.abs(x - 48) <= 2 && Math.abs(y - 48) <= 1) || (x === 48 && y === 51) ||
        obstacles.some(p => p.x === x && p.y === y) || cells.has(`${x},${y}`)) continue;
    passable.add(`${x},${y}`);
  }
  const queue = [{ x: 48, y: 52 }];
  passable.delete("48,52");
  for (const p of queue) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const x = p.x + dx, y = p.y + dy;
    if (passable.delete(`${x},${y}`)) queue.push({ x, y });
  }
  expect(passable.size).toBe(0);
});

it("shouts, starts moving gold discs during the iron waves, and leads a distant target with its diamond beam", () => {
  const { world, hero, boss, memory } = fleeing();
  memory.phase = "maze_intro";
  moveEntity(world, hero, { x: 64, y: 51 });
  hero.STATS.hp = hero.STATS.maxHp = 90;
  const center = { x: 48, y: 48 };
  const middleRing = pixelCircle(center, giantRingRadii[1], giantRatio);
  const sites = giantRingSites(center, giantRingRadii[1]);
  const fossils = middleRing.filter(p => !sites.some(site => site.x === p.x && site.y === p.y));
  for (const p of fossils) {
    if (getCellEntities(world, p).some(entity => entity.SPRITE?.id.startsWith("fossil_tree"))) continue;
    const tile = world.assertComponents(createCell(world, p, "fossil_tree", "visible", false).cell, ["POSITION"]);
    registerEntity(world, tile);
  }
  advanceUntil(world, () => boss.TOOLTIP.dialogs.length > 0);
  expect(boss.POSITION).toEqual({ x: 48, y: 51 });
  expect(["Still here?", "Come on...", "I'll show you!"].map(createShout)).toContainEqual(boss.TOOLTIP.dialogs[0]);
  advanceUntil(world, () => memory.chargeUntil !== undefined);
  const charged = getGeneration(world);
  expect(memory.chargeUntil - charged).toBe(3);
  advanceUntil(world, () => memory.waves === 1);
  const firstWaveTick = getGeneration(world);
  const first = world.assertByIdAndComponents(memory.mazeWave, ["CASTABLE"]);
  expect(first.CASTABLE).toMatchObject({ magic: 1, knock: 1, retrigger: 1 });
  const wave = getSequence(world, first, "spell")!;
  expect(wave.args).toMatchObject({ material: "iron" });
  expect(wave.args.duration).toBe(wave.args.range);
  expect(wave.args.range).toBe(1 + Math.max(...middleRing.map(
    p => Math.abs(p.x - boss.POSITION.x) + Math.abs(p.y - boss.POSITION.y)
  )));
  expect(wave.args.memory.bounds).toBeUndefined();
  const discs = () => world.getEntities(["HOMING", "EXERTABLE", "POSITION"]).filter(projectile =>
    projectile.EXERTABLE.castable === memory.maze.castable);
  advanceUntil(world, () => discs().length >= 2);
  const gold = discs()[0];
  expect(gold.HOMING.type).toBe("goldDisc");
  expect(gold.POSITION).toEqual({ x: 48, y: 51 });
  advanceTicks(world, 2);
  expect(gold.POSITION).not.toEqual({ x: 48, y: 51 });
  const cast = world.assertByIdAndComponents(memory.maze.castable, ["CASTABLE"]);
  expect(cast.CASTABLE).toMatchObject({ magic: 3, knock: 1, retrigger: 1, outwardKnock: true });
  advanceUntil(world, () => wave.args.areas.some(id => {
    const position = world.getEntityByIdAndComponents(id, ["POSITION"])?.POSITION;
    return position?.x === 48 && position.y === 37;
  }));
  const tip = world.assertByIdAndComponents(wave.particles["side-up"], ["PARTICLE", "SPRITE"]);
  expect(tip.PARTICLE.offsetY).toBe(-14);
  expect(tip.SPRITE.id).not.toBe("none");
  advanceUntil(world, () => memory.phase === "maze_charge" && memory.chargeUntil !== undefined, 15000);
  expect(memory.chargeUntil - getGeneration(world)).toBe(3);
  advanceUntil(world, () => !getSequence(world, first, "spell"));
  expect(hero.STATS.hp).toBeLessThan(90);
  expect(fossils.every(p => getCellEntities(world, p).some(e => e.HARVESTABLE?.resource === "stump")))
    .toBe(true);
  advanceUntil(world, () => memory.waves === 3, 12000);
  advanceUntil(world, () => memory.phase === "maze", 12000);
  const waveTime = (getGeneration(world) - firstWaveTick) * getTick(world);
  expect(waveTime).toBeGreaterThanOrEqual(18500);
  expect(waveTime).toBeLessThanOrEqual(22000);
  expect(memory.mazeUntil - firstWaveTick).toBe(Math.ceil(72000 / getTick(world)));
  moveEntity(world, hero, { x: 61, y: 55 });
  hero.MOVABLE!.orientations = ["up"];
  advanceUntil(world, () => !!memory.beam);
  expect(memory.beam).toMatchObject({ facing: "right", range: 15 });
  expect(hero.POSITION.y).toBeGreaterThan(51);
  expect(boss.POSITION).toEqual({ x: 48, y: 51 });

  let beam: ReturnType<typeof getSpells>[number] | undefined;
  advanceUntil(world, () => !!(beam = getSpells(world, boss)
    .find(spell => getSequence(world, spell, "spell")?.name === "castBeam1")));
  expect(beam!.CASTABLE).toMatchObject({ magic: 3, retrigger: 1 });
  expect(getSequence(world, beam!, "spell")?.args).toMatchObject({ material: "diamond", range: 15 });
  expect(boss.POSITION).toEqual({ x: 48, y: 51 });

  hero.MOVABLE!.orientations = [];
  hero.MOVABLE!.pendingOrientation = undefined;
  moveEntity(world, hero, { x: 61, y: 51 });
  const hp = hero.STATS.hp;
  advanceUntil(world, () => hero.STATS.hp < hp);
  const firstHit = getGeneration(world);
  expect(hero.STATS.hp).toBe(hp - 3);
  advanceUntil(world, () => hero.STATS.hp < hp - 3);
  expect(getGeneration(world) - firstHit).toBe(1);
  expect(hero.STATS.hp).toBe(hp - 6);

  const tracked = [...discs().map(world.getEntityId), memory.maze.castable];
  hero.STATS.hp = 0;
  advanceUntil(world, () => !!world.getEntity(["PLAYER", "POSITION"])?.PLAYER.ghost, 12000);
  moveEntity(world, world.getEntity(["PLAYER", "POSITION"])!, { x: 48, y: 62 });
  advanceTicks(world, 2);
  expect(tracked.every(id => world.getEntityById(id) === undefined)).toBe(true);
});

it("moves both gold discs through their spiral turns until the outer end", () => {
  const { world, hero, boss, memory } = fleeing();
  hero.STATS.hp = hero.STATS.maxHp = 50;
  delete memory.phase;
  const center = { x: 48, y: 48 };
  moveEntity(world, hero, { x: 44, y: 51 });
  moveEntity(world, boss, { x: 48, y: 51 });
  const maze = startGiantMaze(world, world.assertComponents(boss, ["BELONGABLE"]), center, 1);
  fireGiantMazeDiscs(world, boss, maze);
  const discs = [...world.getEntities(["HOMING", "POSITION"])];
  expect(discs).toHaveLength(2);
  const hp = hero.STATS.hp;
  const arrived = new Set<number>();
  advanceUntil(world, () => {
    for (const [index, shot] of discs.entries()) {
      const last = maze.paths[index].positions.at(-1)!;
      if (shot.POSITION.x === last.x && shot.POSITION.y === last.y) arrived.add(index);
    }
    return arrived.size === 2;
  }, 105000);
  expect(hero.POSITION).toEqual({ x: 44, y: 52 });
  expect(hero.STATS.hp).toBe(hp - 3);
});


it("waits for all three knock waves, warns for three ticks, and finishes a close slash after the hero steps away", () => {
  const { world, hero, boss, memory } = fleeing();
  const center = { x: 48, y: 48 };
  moveEntity(world, boss, { x: 48, y: 51 });
  moveEntity(world, hero, { x: 64, y: 51 });
  memory.phase = "maze_charge";
  spawnGiantTowers(world, center, world.getEntityId(boss), 1);
  const tower = getCreatures(world, "giantTower")[0];
  const towerPower = tower.BEHAVIOUR.patterns[0].memory;
  for (const count of [1, 2, 3]) {
    advanceUntil(world, () => memory.waves === count);
    expect(towerPower.waveNext).toBeUndefined();
    expect(tower.TOOLTIP?.idle).toBeUndefined();
    expect(getSpells(world, tower)).toHaveLength(0);
  }
  advanceUntil(world, () => memory.phase === "maze", 12000);
  advanceUntil(world, () => towerPower.waveNext !== undefined);
  expect(world.getEntities(["HOMING"]).every(shot => shot.CASTABLE?.caster !== world.getEntityId(tower))).toBe(true);
  const firstWave = towerPower.waveNext;
  advanceUntil(world, () => tower.TOOLTIP?.idle?.id === rage.id, 22000);
  expect(firstWave - getGeneration(world)).toBe(3);
  expect(getSpells(world, tower)).toHaveLength(0);
  advanceUntil(world, () => getSpells(world, tower).length > 0);
  expect(getGeneration(world)).toBe(firstWave);
  expect(tower.TOOLTIP?.idle).toBeUndefined();
  expect(getSpells(world, tower)[0].CASTABLE).toMatchObject({ freeze: 5, knock: 0, magic: 0 });

  moveEntity(world, hero, { x: 52, y: 51 });
  advanceUntil(world, () => memory.beam?.slash === true);
  expect(memory.beam.ready - getGeneration(world)).toBe(3);
  expect(boss.TOOLTIP.idle?.id).toBe("rage");
  moveEntity(world, hero, { x: 54, y: 51 });
  const slash = () => world.getEntities(["CASTABLE"]).find(entity =>
    entity.CASTABLE.caster === world.getEntityId(boss) && getSequence(world, entity, "slash")?.args.material === "iron");
  advanceUntil(world, () => !!slash());
  expect(slash()!.CASTABLE.melee).toBe(3);
  expect(memory.slashNext + 3 - getGeneration(world)).toBeGreaterThanOrEqual(7);
  expect(memory.slashNext + 3 - getGeneration(world)).toBeLessThanOrEqual(12);
  expect(getSpells(world, boss).some(spell => getSequence(world, spell, "spell")?.name === "castBeam1")).toBe(false);
});

it("can cast a freeze wave instead of a beam just outside slash range", () => {
  const { world, hero, boss, memory } = fleeing();
  moveEntity(world, boss, { x: 48, y: 51 });
  moveEntity(world, hero, { x: 53, y: 51 });
  memory.phase = "maze";
  const roll = jest.spyOn(Math, "random").mockReturnValue(0);
  try {
    advanceUntil(world, () => memory.beam?.freeze === true);
  } finally {
    roll.mockRestore();
  }
  advanceUntil(world, () => getSpells(world, boss).length > 0);
  const [spell] = getSpells(world, boss);
  expect(getSequence(world, spell, "spell")?.name).toBe("castWave1");
  expect(spell.CASTABLE).toMatchObject({ freeze: 5, magic: 0 });
});

it("retreats through the locked door and alternates shorter phases without healing", () => {
  const { world, hero, boss, door, memory } = fleeing();
  moveEntity(world, hero, { x: 55, y: 52 });
  moveEntity(world, boss, { x: 48, y: 54 });
  advanceTicks(world, 1);
  boss.STATS.hp = 45;
  memory.phase = "maze";
  memory.retry = "flee_exit";
  memory.mazeRounds = 1;
  memory.mazeUntil = getGeneration(world);

  advanceUntil(world, () => memory.phase === "maze_return");
  expect(door.LOCKABLE.locked).toBe(true);
  expect(memory.retry).toBe("minions");
  advanceUntil(world, () => !door.LOCKABLE.locked);
  expect(boss.POSITION).toEqual({ x: 48, y: 50 });
  advanceUntil(world, () => door.LOCKABLE.locked && memory.phase === "minions");
  const living = () => getIdentifiers(world, "giant:bandit").filter(unit => unit.STATS!.hp > 0);
  advanceUntil(world, () => living().length === 3 && door.LOCKABLE.locked, 25000);
  for (const type of ["banditMage", "banditKnight"]) {
    const previous = new Set(living());
    living()[0].STATS!.hp = 0;
    advanceUntil(world, () => living().length === 3 && door.LOCKABLE.locked, 25000);
    expect(living().find(unit => !previous.has(unit))?.NPC?.type).toBe(type);
  }
  living().forEach(unit => unit.STATS!.hp = 0);
  advanceUntil(world, () => memory.phase === "maze_charge");
  expect(memory.released).toBe(5);
  expect(boss.STATS.hp).toBe(45);
  expect(door.LOCKABLE.locked).toBe(true);
  advanceUntil(world, () => memory.waves === 1);
  expect(memory.mazeUntil - getGeneration(world)).toBe(Math.ceil(72000 * 1.1 / getTick(world)));

  memory.phase = "maze";
  memory.mazeUntil = getGeneration(world);
  advanceUntil(world, () => !!memory.hazards?.short, 20000);
  expect(memory.retry).toBe("flee_exit");
  const started = memory.hazards.started;
  advanceUntil(world, () => memory.hazards.tornadoes.length > 0, 25000);
  advanceUntil(world, () => memory.phase === "maze_intro", 45000);
  expect((getGeneration(world) - started) * getTick(world)).toBeLessThan(61000);
  expect(memory.hazards.tornadoes).toHaveLength(1);
});

it("finishes a lethal hit and spawns one Giant ghost when the hero's halo leaves the arena", () => {
  const { world, hero, boss, memory } = fleeing();
  moveEntity(world, boss, { x: 48, y: 51 });
  moveEntity(world, hero, { x: 60, y: 51 });
  memory.phase = "maze";
  hero.STATS.hp = 0;
  advanceUntil(world, () => !!world.getEntity(["PLAYER"])?.PLAYER.ghost, 12000);
  const halo = world.getEntity(["PLAYER", "POSITION"])!;
  boss.STATS.hp = 0;
  moveEntity(world, halo, { x: 48, y: 62 });
  advanceUntil(world, () => !!getIdentifier(world, "giant_ghost"), 7000);
  expect(getIdentifier(world, "giantBoss")).toBeUndefined();
  expect(getIdentifiers(world, "giant_ghost")).toHaveLength(1);
});

it("keeps the arena sealed, revives in view, and destroys the igloo with three diamond blasts", () => {
  const { world, hero, boss, door, memory } = fleeing();
  const bossId = world.getEntityId(boss);
  moveEntity(world, boss, { x: 48, y: 51 });
  moveEntity(world, hero, { x: 48, y: 56 });
  memory.phase = "maze_charge";
  advanceUntil(world, () => !!boss.ATTACKABLE && memory.phase === "maze_wave");
  expect(boss.STATS).toMatchObject({ hp: 200, armor: 2, mp: 1 });
  expect(resolveSprite(boss.SPRITE)?.name).toBe("");
  advanceUntil(world, () => world.getEntities(["HOMING", "EXERTABLE"]).some(shot =>
    shot.EXERTABLE.castable === memory.maze.castable));
  const liveMaze = world.getEntities(["HOMING", "EXERTABLE"]).filter(shot =>
    shot.EXERTABLE.castable === memory.maze.castable);
  boss.STATS.hp = 0;
  advanceUntil(world, () => !!getIdentifier(world, "giant_ghost"), 7000);
  expect(liveMaze.some(disc => isHomingActive(world, disc) && world.getEntityById(world.getEntityId(disc)) === disc)).toBe(true);
  const ghost = assertIdentifierAndComponents(world, "giant_ghost", ["CASTABLE", "POSITION"]);
  expect(getSequence(world, ghost, "evaporate")).toBeUndefined();
  expect(ghost.POSITION).toEqual(boss.POSITION);
  expect(ghost.FOG).toEqual({ type: "float", visibility: "visible", fixed: true });
  expect(resolveSprite(ghost.SPRITE!)).toEqual(soul);
  expect(getCellEntities(world, { x: 48, y: 60 }).some(entity => entity.BLOCKABLE)).toBe(true);
  expect(getIdentifiers(world, "giantBoss:drop").some(item => item.ITEM?.consume === "key" &&
    item.ITEM.element === "air")).toBe(true);
  expect(getCellEntities(world, boss.POSITION).some(entity => entity.REMAINABLE?.cell === "tombstone2" ||
    entity.SPRITE?.id === "tombstone2")).toBe(true);
  const ritual = () => getSequence(world, ghost, "npc")!;
  expect(ritual().args.step).toBe("rise");
  advanceUntil(world, () => ghost.POSITION.y === 48);
  expect(ghost.POSITION.x).toBe(48);
  advanceUntil(world, () => ritual().args.step === "roam");
  const roof = { x: 48, y: 44 };
  expect(ghost.POSITION).toEqual(roof);
  advanceTicks(world, 4);
  expect(ghost.POSITION).toEqual(roof);
  advanceUntil(world, () => !!ritual().args.memory.roamTarget);
  const stop = { ...ritual().args.memory.roamTarget };
  expect(Math.abs(stop.x - roof.x) + Math.abs(stop.y - roof.y)).toBeGreaterThanOrEqual(3);
  advanceUntil(world, () => ghost.POSITION.x === stop.x && ghost.POSITION.y === stop.y);
  advanceTicks(world, 4);
  expect(ghost.POSITION).toEqual(stop);
  advanceUntil(world, () => {
    expect(Math.abs(ghost.POSITION.x - 48) > 3 || Math.abs(ghost.POSITION.y - 48) > 2).toBe(true);
    return ghost.POSITION.y > roof.y;
  }, 15000);
  expect(door.LOCKABLE.locked).toBe(true);

  const chest = assertIdentifierAndComponents(world, "giant_chest", ["STATS", "INVENTORY"]);
  expect(chest.INVENTORY.items).toEqual([]);
  openDoor(world, door);
  moveEntity(world, hero, { x: 48, y: 50 });
  walk(world, "up", 2);
  const igloo = world.assertByIdAndComponents(door.FRAGMENT!.structure, ["VIEWABLE"]);
  advanceUntil(world, () => igloo.VIEWABLE.active);
  expect(hero.LAYER?.structure).toBe(world.getEntityId(igloo));
  expect(door.LOCKABLE.locked).toBe(false);
  expect(getSceneFrame(world, 19, 15, undefined, { instant: true }).some(entry =>
    entry.entity === ghost && !entry.hidden && !entry.fog &&
    entry.layers.some(layer => layer.color === colors.yellow))).toBe(true);
  spawnGiantTowers(world, { x: 48, y: 48 }, bossId, 1);
  const sources = giantFountainSites({ x: 48, y: 48 }).map(position =>
    getCellEntities(world, position).find(entity => entity.SPRITE?.id === fountain.id)!);
  expect(sources.every(source => !!getSequence(world, source, "fountain"))).toBe(true);
  chest.STATS.hp = 0;
  advanceUntil(world, () => door.LOCKABLE.locked);
  expect(ghost.TOOLTIP?.dialogs).toEqual([]);
  const towers = getCreatures(world, "giantTower");
  expect(towers.every(tower => tower.BEHAVIOUR.patterns[0].name === "orb")).toBe(true);
  for (const tower of towers) tower.STATS.hp = 0;
  advanceUntil(world, () => ritual().args.step === "taunt");
  expect(ghost.POSITION).toEqual({ x: 48, y: 52 });
  expect(igloo.VIEWABLE.fraction?.y).not.toBe(4);
  expect(["Too bad!", "Nice try!", "Not so fast!"].map(createShout)).toContainEqual(ghost.TOOLTIP?.dialogs[0]);

  advanceUntil(world, () => ritual().args.step === "charge", 16000);
  for (const source of sources) {
    expect(getSequence(world, source, "fountain")).toBeUndefined();
    expect(source.FOG?.type).toBe("float");
    expect(resolveSprite(source.SPRITE!)?.layers.map(layer => layer.color)).toEqual([
      colors.silver, colors.red, colors.maroon,
    ]);
    for (const tile of getLimbs(world, source).filter(part => part !== source)) {
      const sprite = resolveSprite(tile.SPRITE!);
      expect(getFacingLayers(sprite, tile.ORIENTABLE?.facing).slice(0, ice.layers.length)).toEqual(ice.layers);
    }
  }
  expect(ghost.POSITION).toEqual({ x: 48, y: 55 });
  expect(igloo.VIEWABLE.fraction).toEqual({ x: 0, y: 4 });
  expect(["RESURRECTĒ", "REVIVEĒ", "ARISEĒ"].map(createShout)).toContainEqual(ghost.TOOLTIP?.dialogs[0]);
  const flashes = () => world.getEntities(["SEQUENCABLE"]).flatMap(entity => {
    const flash = getSequence(world, entity, "flash");
    return flash && entity !== ghost ? [{ entity, flash }] : [];
  });
  const zap = jest.spyOn(sound, "play");
  try {
    const zapCalls = () => zap.mock.calls.filter(([, , name, options]) =>
      name === "zap" && options?.variant === 2);
    advance(world, 100);
    expect(flashes()).toHaveLength(1);
    expect(zapCalls()).toHaveLength(1);
    advanceUntil(world, () => ritual().args.step === "blink", 8500);
    expect(flashes()).toHaveLength(4);
    expect(flashes().every(({ entity, flash }) =>
      entity.POSITION?.x === 48 && entity.POSITION.y === 55 &&
      flash.args.color === colors.red && flash.args.duration === getTick(world))).toBe(true);
    advanceUntil(world, () => getSceneFrame(world, 19, 11, undefined, { instant: true }).some(
      entry => entry.particleSequence === "lightningFlash" && !entry.hidden &&
        entry.layers.some(layer => layer.color === colors.red)
    ));
    const pulseCalls = () => zapCalls().filter(([, , , options]) => options?.volume === 0.25).length;
    expect(pulseCalls()).toBe(4);
    const paths = () => flashes().flatMap(({ flash }) => Object.values(flash.particles).map(id => {
      const particle = world.assertByIdAndComponents(id, ["PARTICLE", "SPRITE"]);
      return { id, offset: { ...particle.PARTICLE }, sprite: particle.SPRITE };
    }));
    const original = paths();
    const flash = flashes()[0].flash;
    const intervals = flash.args.blink!.intervals;
    expect(intervals[0]).toBe(getTick(world));
    expect(intervals.at(-1)).toBe(100);
    expect(intervals.every((interval, index) => index === 0 || interval <= intervals[index - 1])).toBe(true);
    const extraFlashes: { color?: string; targets: { x: number; y: number }[] }[] = [];
    let elapsed = flash.args.duration!;
    for (const [index, interval] of intervals.entries()) {
      const boundary = elapsed;
      advanceUntil(world, () => flash.elapsed >= boundary);
      const visible = index % 2 !== 0;
      expect(paths()).toEqual(original.map(particle =>
        visible ? particle : { ...particle, sprite: { id: none.id } }));
      expect(pulseCalls()).toBe((1 + Math.ceil(index / 2)) * 4);
      if (!visible) {
        advanceUntil(world, () => !!getSequence(world, ghost, "flash"));
        extraFlashes.push(getSequence(world, ghost, "flash")!.args);
      }
      elapsed += interval;
    }
    expect(extraFlashes.every(({ color, targets }) => color === colors.fuchsia &&
      new Set(targets.map(point => `${point.x},${point.y}`)).size === targets.length &&
      targets.every(point => point.y > ghost.POSITION.y - 6 && Math.abs(point.x - ghost.POSITION.x) <= 3)
    )).toBe(true);
    expect(extraFlashes[0].targets).toHaveLength(1);
    expect(extraFlashes.at(-1)?.targets).toHaveLength(5);
  } finally {
    zap.mockRestore();
  }
  advanceUntil(world, () => !!getIdentifier(world, "giant_revived"), 3500);
  const revived = assertIdentifierAndComponents(world, "giant_revived", ["FRAGMENT", "STATS", "BEHAVIOUR", "POSITION"]);
  expect(revived.POSITION).toEqual({ x: 48, y: 54 });
  expect(revived.STATS).toMatchObject({ hp: 500, maxHp: 500, armor: 2, resist: -2, scale: 8, offsetX: 0.5, offsetY: 2 });
  const rendered = getSceneFrame(world, 19, 11, undefined, { instant: true })
    .filter(entry => entry.entity.FRAGMENT?.structure === world.getEntityId(revived) && !entry.hidden);
  expect(rendered.some(entry => entry.hp?.scale === 8)).toBe(true);
  expect(rendered.filter(entry => entry.entity !== revived && entry.layers.length && !entry.fog).length)
    .toBeGreaterThan(20);
  expect(revived.BEHAVIOUR.patterns).toEqual([]);
  expect(world.getEntities(["FRAGMENT"]).filter(entity => entity.FRAGMENT.structure === world.getEntityId(revived)).length)
    .toBeGreaterThan(20);
  expect(door.LOCKABLE.locked).toBe(true);
  expect(isFriendlyFire(world, revived, hero)).toBe(false);
  expect(["DESTROYĒ", "CRUSHĒ"].map(createShout)).toContainEqual(revived.TOOLTIP?.dialogs[0]);
  const play = jest.spyOn(sound, "play");
  try {
    advanceUntil(world, () => play.mock.calls.some(
      ([, speaker, name, options]) => speaker === revived && name === "talk" && options?.variant === 2
    ));
  } finally {
    play.mockRestore();
  }
  const wall = getCellEntities(world, { x: 46, y: 48 }).find(entity => entity.ENTERABLE)!;
  const insideSprite = wall.ENTERABLE!.sprite;
  expect(insideSprite.id).not.toBe(none.id);
  const buildingId = world.getEntityId(igloo);
  const doorId = world.getEntityId(door);
  const health = hero.STATS.hp;
  const nextBlast = (shot: number) => {
    const demolition = () => getSequence(world, revived, "npc")!.args;
    advanceUntil(world, () => demolition().memory.shot === shot && demolition().step === "charge", 12000);
    expect(revived.TOOLTIP?.idle).toEqual(rage2);
    expect(revived.TOOLTIP?.dialogs).toEqual([]);
    const charging = getGeneration(world);
    advanceTicks(world, 3);
    expect(demolition().step).toBe("charge");
    advanceUntil(world, () => demolition().step === "blast");
    expect(getGeneration(world) - charging).toBe(4);
    expect(revived.TOOLTIP?.idle).toBeUndefined();
    const cast = world.assertByIdAndComponents(demolition().memory.blast, ["CASTABLE", "POSITION"]);
    expect(cast.CASTABLE).toMatchObject({ magic: 5, knock: 2, retrigger: 2 });
    expect(cast.POSITION).toEqual({ x: 48, y: 53 });
    const spell = getSequence(world, cast, "spell")!;
    expect(spell.args.material).toBe("diamond");
    expect(spell.args.memory.speed).toBe(2);
    advanceUntil(world, () => !!spell.particles.blast);
    const particle = world.assertByIdAndComponents(spell.particles.blast, ["PARTICLE"]);
    expect(particle.PARTICLE.duration).toBe(spell.args.range * 350);
    return spell;
  };

  const scratches = () => Object.values(getSequence(world, revived, "npc")!.particles).map(id => {
    const particle = world.assertByIdAndComponents(id, ["PARTICLE", "SPRITE"]);
    const { offsetX, offsetY, animatedOrigin } = particle.PARTICLE;
    return {
      x: animatedOrigin!.x + revived.POSITION.x, y: animatedOrigin!.y + revived.POSITION.y,
      dx: offsetX - animatedOrigin!.x, dy: offsetY - animatedOrigin!.y,
      color: resolveSprite(particle.SPRITE).layers[0].color,
    };
  });
  const firstBlast = nextBlast(0);
  expect(firstBlast.args.range).toBe(3);
  expect(world.getEntityById(doorId)).toBe(door);
  advanceUntil(world, () => !world.getEntityById(doorId), 6000);
  expect(firstBlast.args.areas.length).toBeGreaterThan(1);
  expect(scratches()).toEqual([
    { x: 48, y: 49, dx: -1, dy: 0, color: colors.teal },
    { x: 48, y: 49, dx: 0, dy: -1, color: colors.teal },
    { x: 48, y: 49, dx: 1, dy: 0, color: colors.teal },
  ]);
  expect(world.metadata.gameEntity.LEVEL.cells[48][49]).toBe("rubble");
  expect(getCellEntities(world, { x: 48, y: 49 }).some(entity => entity.LOCKABLE)).toBe(false);
  expect(hero.LAYER?.structure).toBe(buildingId);
  expect(igloo.VIEWABLE.quake).toBe(getGeneration(world) + 2);
  expect(hero.STATS.hp).toBe(health);

  const secondBlast = nextBlast(1);
  expect(secondBlast.args.range).toBe(firstBlast.args.range);
  expect(world.getEntityById(buildingId)).toBe(igloo);
  advanceUntil(world, () => !world.getEntityById(buildingId), 6000);
  expect(scratches()).toEqual(expect.arrayContaining([
    { x: 46, y: 47, dx: -1, dy: 0, color: colors.aqua },
    { x: 46, y: 47, dx: 0, dy: -1, color: colors.aqua },
    { x: 50, y: 47, dx: 0, dy: -1, color: colors.aqua },
    { x: 50, y: 47, dx: 1, dy: 0, color: colors.aqua },
  ]));
  expect(scratches().every(scratch => scratch.dy <= 0)).toBe(true);
  expect(secondBlast.args.areas.map((id: number) => world.getEntityById(id)?.POSITION))
    .toContainEqual({ x: 48, y: 49 });
  expect(hero.LAYER?.structure).toBeUndefined();
  expect(world.getEntities(["VIEWABLE"]).filter(view => view.VIEWABLE.active)
    .map(view => view.VIEWABLE.quake)).toContain(getGeneration(world) + 2);
  expect(hero.STATS.hp).toBe(health);
  expect(igloo.VIEWABLE.active).toBe(false);
  expect(wall.SPRITE).toEqual(insideSprite);
  expect(wall.ENTERABLE).toBeUndefined();
  expect(wall.FRAGMENT).toBeUndefined();
  expect(wall.LIGHT).toBeUndefined();
  expect(world.getEntities(["FRAGMENT"]).some(entity => entity.FRAGMENT.structure === buildingId)).toBe(false);

  walk(world, "down", 2);
  expect(hero.POSITION).toEqual({ x: 48, y: 50 });
  moveEntity(world, hero, { x: 48, y: 44 });
  const thirdBlast = nextBlast(2);
  expect(thirdBlast.args.range).toBe(10);
  const beforeThird = hero.STATS.hp;
  const thirdCast = getSpells(world, revived).find(cast => getSequence(world, cast, "spell") === thirdBlast)!;
  advanceUntil(world, () => !!thirdCast.CASTABLE.affected[world.getEntityId(hero)], 10000);
  expect(hero.STATS.hp).toBeLessThan(beforeThird);
  expect(hero.POSITION.y).toBeLessThan(44);
  advanceUntil(world, () => !getSequence(world, revived, "npc"), 10000);
  expect(revived.BEHAVIOUR.patterns[0].name).toBe("giant_revived");
  expect(revived.STRUCTURABLE?.rigid).toBe(true);
  const fountains = getIdentifiers(world, "giant:healingFountain").map(fountain =>
    world.assertComponents(fountain, ["POSITION", "STATS", "SPRITE"]));
  expect(fountains).toHaveLength(4);
  for (const fountain of fountains) {
    expect(fountain.STATS.maxHp).toBe(towers[0].STATS.maxHp);
    expect(getAttackables(world, fountain.POSITION)).toContain(fountain);
    expect(getSegments(world, fountain, { isTransparent: false, receiveShadow: false })
      .some(segment => segment.sprite.id === "shadow")).toBe(false);
    expect(resolveSprite(fountain.SPRITE).layers.map(layer => layer.color))
      .toEqual([colors.silver, colors.red, colors.maroon]);
  }

  const behavior = revived.BEHAVIOUR.patterns[0];
  behavior.memory.nextSpikes = Infinity;
  const sword = world.assertByIdAndComponents(revived.EQUIPPABLE?.weapon, ["ITEM"]);
  expect(getEquipmentStats(sword.ITEM, "giantBoss")).toMatchObject({ melee: 4, true: 0, knock: 2, reproc: 1 });
  const center = { ...revived.POSITION };
  moveEntity(world, hero, { x: center.x + 7, y: center.y });
  advanceUntil(world, () => revived.POSITION.x > center.x);
  const firstStep = getGeneration(world);
  const moved = { ...revived.POSITION };
  advanceTicks(world, 2);
  expect(revived.POSITION).toEqual(moved);
  advanceUntil(world, () => revived.POSITION.x > moved.x);
  expect(getGeneration(world) - firstStep).toBe(3);

  advanceUntil(world, () => revived.TOOLTIP?.idle?.id === rage.id);
  const blastCharge = getGeneration(world);
  const attackBlasts = () => getSpells(world, revived).filter(cast =>
    getSequence(world, cast, "spell")?.name === "castBlast");
  advanceUntil(world, () => attackBlasts().length === 1);
  expect(getGeneration(world) - blastCharge).toBe(3);
  const firstShot = getGeneration(world);
  expect(attackBlasts()[0].CASTABLE).toMatchObject({ magic: 5, knock: 2 });
  advanceUntil(world, () => attackBlasts().length === 2);
  expect(getGeneration(world) - firstShot).toBe(3);
  const secondShot = getGeneration(world);
  for (const attack of attackBlasts()) {
    const spell = getSequence(world, attack, "spell")!;
    expect(spell.args).toMatchObject({ range: 20, duration: 20, memory: { speed: 3 } });
  }
  advanceUntil(world, () => !!behavior.memory.walkAt);
  expect(getGeneration(world) - secondShot).toBe(2);
  expect(behavior.memory.walkAt - getGeneration(world)).toBe(3);
  expect(revived.TOOLTIP?.idle?.id).toBe(rage.id);
  advanceUntil(world, () => !behavior.memory.walkAt);
  behavior.memory.nextBlast = Infinity;
  advanceUntil(world, () => !attackBlasts().length);

  behavior.memory.nextSlash = getGeneration(world);
  const rightEdge = Math.max(...getLimbs(world, revived).map(limb => limb.POSITION!.x));
  moveEntity(world, hero, { x: rightEdge + 1, y: revived.POSITION.y });
  advanceUntil(world, () => revived.TOOLTIP?.idle?.id === rage2.id);
  const sweeping = world.assertByIdAndComponents(behavior.memory.slash, ["CASTABLE", "POSITION"]);
  const slash = getSequence(world, sweeping, "slash")!;
  expect(sweeping.CASTABLE).toMatchObject({ melee: 5, knock: 4 });
  expect(slash.args.windup).toBe(7 * getTick(world));
  expect(slash.args.tick).toBe(5 * getTick(world));
  advanceUntil(world, () => !!slash.particles["warning-0"]);
  const markers = Object.values(slash.particles).map(id => world.assertByIdAndComponents(id, ["PARTICLE", "SPRITE"]));
  const leftEdge = Math.min(...getLimbs(world, revived).map(part => part.POSITION!.x));
  const topEdge = Math.min(...getLimbs(world, revived).map(part => part.POSITION!.y));
  const bottomEdge = Math.max(...getLimbs(world, revived).map(part => part.POSITION!.y));
  expect(markers.some(marker => marker.PARTICLE.offsetX + sweeping.POSITION.x < leftEdge)).toBe(true);
  expect(markers.some(marker => marker.PARTICLE.offsetX + sweeping.POSITION.x > rightEdge)).toBe(true);
  expect(markers.some(marker => marker.PARTICLE.offsetY + sweeping.POSITION.y < topEdge)).toBe(true);
  expect(markers.some(marker => marker.PARTICLE.offsetY + sweeping.POSITION.y > bottomEdge)).toBe(true);
  expect(slash.args.exertables).toEqual([]);
  const blinking = markers.findIndex((_, index) => slash.args.warnings![index].sprites[0].id !==
    slash.args.warnings![index].sprites[1].id);
  const beforeSlash = hero.STATS.hp;
  advanceUntil(world, () => markers[blinking].SPRITE.id === slash.args.warnings![blinking].sprites[1].id);
  expect(hero.STATS.hp).toBe(beforeSlash);
  advanceUntil(world, () => !!slash.particles["slash-0"]);
  expect(slash.particles["warning-0"]).toBeUndefined();
  expect(slash.args.sweep!.filter(part => part.offset.y === 0).every(part =>
    part.offset.x + sweeping.POSITION.x < leftEdge - 1 || part.offset.x + sweeping.POSITION.x > rightEdge + 1)).toBe(true);
  expect(slash.args.sweep![0].exertables).toHaveLength(slash.args.sweep![0].areas.length);
  expect(slash.args.material).toBe("diamond");
  const glyph = world.assertByIdAndComponents(slash.particles["slash-0"], ["SPRITE"]);
  expect(resolveSprite(glyph.SPRITE).layers[0].color).toBe(colors.aqua);
  expect(["▀", "▄", "█"]).toContain(resolveSprite(glyph.SPRITE).layers[0].char);
  advanceUntil(world, () => !!sweeping.CASTABLE.affected[world.getEntityId(hero)]);
  expect(hero.STATS.hp).toBeLessThan(beforeSlash);
  advanceUntil(world, () => !getSequence(world, sweeping, "slash"));
  expect(slash.args.exertables).toEqual([]);
  advanceUntil(world, () => !!behavior.memory.walkAt);
  expect(behavior.memory.walkAt - getGeneration(world)).toBe(3);
  expect(revived.TOOLTIP?.idle?.id).toBe(rage.id);

  const healDiscs = () => world.getEntities(["CASTABLE", "HOMING"]).filter(
    disc => disc.HOMING.target === world.getEntityId(revived) && isHomingActive(world, disc));
  expect(healDiscs()).toHaveLength(0);
  revived.STATS.hp = 400;
  advanceUntil(world, () => healDiscs().length === 4);
  expect(new Set(healDiscs().map(disc => disc.CASTABLE.caster))).toEqual(new Set(fountains.map(world.getEntityId)));
  expect(healDiscs().every(disc => disc.HOMING.type === "healDisc" && disc.CASTABLE.heal === 10)).toBe(true);
  const surviving = fountains.at(-1)!;
  for (const fountain of fountains.slice(0, -1)) fountain.STATS.hp = 0;
  advanceUntil(world, () => revived.STATS.hp > 400, 30000);
  expect(revived.STATS.hp).toBe(410);
  surviving.STATS.hp = 0;
  advanceUntil(world, () => !healDiscs().length);
  advanceUntil(world, () => getIdentifiers(world, "giant:healingFountain").length === 0);
  expect(getCellEntities(world, surviving.POSITION).some(tile => tile.REFILLABLE)).toBe(true);

  const roomCenter = { x: 48, y: 48 };
  const ringCast = () => getSpells(world, revived).find(cast =>
    getSequence(world, cast, "spell")?.name === "giantRingSpikes");
  advanceUntil(world, () => !ringCast());
  behavior.memory.nextSpikes = getGeneration(world);
  advanceUntil(world, () => !!ringCast());
  const cast = ringCast()!;
  const spikeSequence = getSequence(world, cast, "spell")!;
  const radius = spikeSequence.args.range;
  expect(giantRingRadii).toContain(radius);
  const spawners = giantRingSites(roomCenter, radius);
  const ring = giantRingCells(roomCenter, radius);
  const tile = (id: number) => world.assertByIdAndComponents(id, ["POSITION", "SPRITE"]);
  const tiles = spikeSequence.args.areas.map(tile);
  expect(tiles.map(tile => tile.POSITION)).toEqual(expect.arrayContaining(ring));
  expect(tiles).toHaveLength(ring.length);
  const warnings = tiles.filter(tile => tile.SPRITE.id === warnOn.id);
  expect(warnings).toHaveLength(8);
  expect(warnings.every(tile => tile.FOG?.type === "float")).toBe(true);
  advanceUntil(world, () => warnings[0].SPRITE.id === warnOff.id);
  expect(tiles.every(tile => !tile.EXERTABLE)).toBe(true);
  advanceUntil(world, () => spikeSequence.args.progress === -3);
  expect(tiles.every(tile => tile.SPRITE.id === none.id && !tile.EXERTABLE)).toBe(true);
  advanceUntil(world, () => tiles.every(tile => !!tile.EXERTABLE));
  expect(spikeSequence.elapsed).toBeCloseTo(4.25 * getTick(world), -2);
  const north = spawners[0];
  const impactTile = tiles.find(tile => tile.POSITION.x === north.x && tile.POSITION.y === north.y)!;
  moveEntity(world, hero, impactTile.POSITION);
  advanceUntil(world, () => !!cast.CASTABLE.affected[world.getEntityId(hero)]);
  advanceUntil(world, () => !getSequence(world, cast, "spell"));
  expect(spikeSequence.elapsed).toBeCloseTo(9.25 * getTick(world), -2);
  expect(tiles.every(tile => !getCellEntities(world, tile.POSITION).includes(tile))).toBe(true);
  expect(revived.STATS.hp).toBe(410);
  behavior.memory.nextSpikes = getGeneration(world);
  advanceUntil(world, () => !!ringCast());
  const pending = getSequence(world, ringCast()!, "spell")!;
  const endingWarnings = pending.args.areas.map(tile);
  behavior.memory.nextBlast = Infinity;
  behavior.memory.nextSlash = getGeneration(world);
  const edge = Math.max(...getLimbs(world, revived).map(part => part.POSITION!.x));
  moveEntity(world, hero, { x: edge + 1, y: revived.POSITION.y });
  advanceUntil(world, () => !!behavior.memory.slash);
  const lastSlash = world.assertById(behavior.memory.slash);
  const lastSlashState = getSequence(world, lastSlash, "slash")!;
  advanceUntil(world, () => lastSlashState.args.exertables.length > 0);
  revived.STATS.hp = 0;
  advanceUntil(world, () => !getSequence(world, lastSlash, "slash"));
  expect(lastSlashState.args.exertables).toEqual([]);
  advanceUntil(world, () => !!getSequence(world, revived, "vanish"));
  expect(revived.VANISHABLE?.color).toBe(colors.aqua);
  advanceUntil(world, () => !getIdentifier(world, "giant_revived"));
  expect(endingWarnings.every(tile => !getCellEntities(world, tile.POSITION).includes(tile))).toBe(true);
  expect(getIdentifier(world, "giant_ghost")).toBeUndefined();
  const ascension = assertIdentifierAndComponents(world, "giant_ascension", ["SEQUENCABLE", "CASTABLE"]);
  const stage = () => getSequence(world, ascension, "npc")!.args as GiantAscensionSequence;
  expect(stage().step).toBe("wait");
  const grave = assertIdentifierAndComponents(world, "giant:grave", ["POSITION"]);
  const stumpSite = { x: 40, y: 48 };
  const stump = createCell(world, stumpSite, "fossil_stump", "visible", false).cell;
  registerEntity(world, stump);
  const basins = giantFountainSites(roomCenter);
  moveEntity(world, hero, basins[0]);
  advanceTicks(world, 2);
  expect(stage().step).toBe("wait");
  advanceUntil(world, () => stage().step === "quake");
  expect(ascension.CASTABLE).toMatchObject({ knock: 1, reproc: 1, retrigger: 1, outwardKnock: true });
  expect(basins.every(site => getExertables(world, site).length > 0)).toBe(true);
  advanceUntil(world, () => stage().step === "settle", 8000);
  expect(hero.POSITION).not.toEqual(basins[0]);
  expect(getCellEntities(world, stumpSite).some(entity => entity.HARVESTABLE?.resource === "rubble")).toBe(true);
  const isCell = (x: number, y: number, sprite: string) =>
    getCellEntities(world, { x, y }).some(entity => entity.SPRITE?.id === sprite);
  for (const point of basins) for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) {
    expect(isCell(point.x + x, point.y + y, granite.id)).toBe(true);
  }
  expect(isCell(46, 47, enemySpawner.id)).toBe(true);
  expect(getCellEntities(world, { x: 48, y: 49 }).some(entity => entity.HARVESTABLE?.resource === "rubble")).toBe(true);
  advanceUntil(world, () => stage().step === "rings" && stage().memory.ringStep === 1);
  const outer = stage().memory.rings[0];
  expect(outer.tiles).toHaveLength(8);
  advanceUntil(world, () => stage().step === "rings" && stage().memory.ring === 1);
  expect(outer.tiles).toHaveLength(giantRingCells(roomCenter, giantRingRadii[2]).length);
  advanceUntil(world, () => stage().step === "build");
  const rings = stage().memory.rings;
  const pieces = () => world.getEntities(["HOMING"]).filter(shot => shot.HOMING.type === "giantBlock");
  for (const layer of rings) for (const id of layer.tiles) {
    const floor = tile(id);
    expect(floor.BEHAVIOUR).toBeUndefined();
    expect(floor.MOVABLE).toBeUndefined();
  }
  advanceUntil(world, () => stage().memory.pulse === 0);
  expect(resolveSprite(tile(rings[0].tiles[0]).SPRITE).layers[0].color).toBe(colors.fuchsia);
  advanceUntil(world, () => stage().memory.pulse === 4);
  expect(pieces()).toHaveLength(0);
  const firstPulse = getSequence(world, ascension, "npc")!.elapsed;
  advanceUntil(world, () => pieces().length > 0);
  expect(pieces()).toHaveLength(3);
  expect(getSequence(world, ascension, "npc")!.elapsed - firstPulse).toBeCloseTo(getTick(world), -2);
  advanceUntil(world, () => stage().memory.pulse === 1 && stage().memory.overlap === 0);
  expect(resolveSprite(tile(rings[0].tiles[0]).SPRITE).layers[0].color).toBe(colors.fuchsia);
  advanceUntil(world, () => stage().memory.built.length > 0, 10000);
  const blueprint = world.assertByIdAndComponents(stage().memory.built[0], ["COLLIDABLE", "SPRITE"]);
  expect(blueprint.ATTACKABLE).toBeUndefined();
  expect(getIdentifier(world, "giant_large")).toBeUndefined();
  advanceUntil(world, () => !!getIdentifier(world, "giant_large"), 45000);
  const giant = assertIdentifierAndComponents(world, "giant_large", ["POSITION", "STATS", "BEHAVIOUR"]);
  expect(giant.STATS).toMatchObject({ hp: 1000, maxHp: 1000, armor: 2, resist: -2, scale: 12 });
  expect(giant.BEHAVIOUR.patterns).toEqual([]);
  const limbs = getLimbs(world, giant).map(limb => world.assertComponents(limb, ["POSITION", "SPRITE"]));
  expect(Math.max(...limbs.map(limb => limb.POSITION.x)) - Math.min(...limbs.map(limb => limb.POSITION.x))).toBe(11);
  expect(Math.max(...limbs.map(limb => limb.POSITION.y)) - Math.min(...limbs.map(limb => limb.POSITION.y))).toBe(10);
  expect(limbs.every(limb => resolveSprite(limb.SPRITE).layers[0].char === "█")).toBe(true);
  expect(limbs.some(limb => resolveSprite(limb.SPRITE).layers[0].color === colors.aqua)).toBe(true);
  expect(getCellEntities(world, grave.POSITION).includes(grave)).toBe(false);
  advanceTicks(world, 1);
  expect(pieces()).toHaveLength(0);
  expect(getCellEntities(world, { x: 48, y: 60 }).some(entity => entity.BLOCKABLE)).toBe(true);
});
