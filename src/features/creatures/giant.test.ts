import { colors } from "../../game/assets/colors";
import { resolveSprite } from "../../game/assets/spriteIds";
import { createCell } from "../../bindings/creation";
import { getCellEntities, moveEntity, registerEntity } from "../../engine/systems/map";
import { openDoor } from "../../engine/systems/trigger";
import { assertIdentifierAndComponents } from "../../engine/utils";
import { getExertables } from "../../engine/systems/magic";
import { saveAndLoad } from "../../testing/saves";
import { createShout } from "../../game/assets/ui";
import { placeGiantArena } from "../../game/levels/glacier/giant";
import { createMatrix } from "../../game/math/matrix";
import { getWalkableMatrix } from "../../game/math/path";
import { act, advanceUntil, giveItems } from "../../testing/harness";
import { advanceTicks, createCreatureWorld, getCreatures, getSpells } from "./helpers";

const sound = jest.requireMock<typeof import("../../game/sound")>("../../game/sound");

const arena = () => {
  const { world, hero } = createCreatureWorld("|♀|", {}, { size: 110 });
  const level = world.metadata.gameEntity.LEVEL;
  level.biomes = createMatrix(level.size, level.size, "glacier");
  placeGiantArena(world, { x: 48, y: 48 }, { x: 48, y: 60 });
  level.walkable = getWalkableMatrix(world);
  const boss = assertIdentifierAndComponents(world, "giantBoss", ["POSITION", "MELEE", "TOOLTIP", "STATS"]);
  const door = assertIdentifierAndComponents(world, "giant_door", ["LOCKABLE"]);
  return { world, hero, boss, door };
};

it("keeps the unlocked Water entrance open and waits for the hero to reach the innermost ring", () => {
  const { world, hero, boss } = arena();
  const entry = assertIdentifierAndComponents(world, "giant_entry", ["LOCKABLE"]);
  expect(entry.LOCKABLE).toMatchObject({ locked: true, element: "water" });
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
    up: { x: 48, y: 42 }, right: { x: 58, y: 48 },
    down: { x: 48, y: 54 }, left: { x: 38, y: 48 },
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

it("freezes a blocking hero, strikes once, and waits outside after both tower groups fall", () => {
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
  for (let group = 0; group < 2; group++) {
    advanceUntil(world, () => getCreatures(world, "giantTower").filter(unit => unit.STATS.hp > 0).length === 4);
    expect(boss.POSITION).toEqual({ x: 49, y: 48 });
    for (const tower of getCreatures(world, "giantTower")) tower.STATS.hp = 0;
  }
  advanceUntil(world, () => boss.POSITION.x === 49 && boss.POSITION.y === 50);
  advanceTicks(world, 5);
  expect(boss.POSITION).toEqual({ x: 49, y: 50 });
  expect(boss.MELEE.hits).toBe(1);
  expect(getCellEntities(world, { x: 48, y: 60 }).some(e => e.BLOCKABLE)).toBe(false);
});

it("can emerge and strike when the frozen hero is standing directly outside the igloo door", () => {
  const { world, hero, boss } = arena();
  moveEntity(world, hero, { x: 48, y: 50 });
  advanceUntil(world, () => boss.MELEE.hits > 0, 30000);
  expect(hero.POSITION).toEqual({ x: 48, y: 51 });
  advanceUntil(world, () => getCreatures(world, "giantTower").length === 4);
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
