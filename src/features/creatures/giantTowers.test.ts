import { createCell } from "../../bindings/creation";
import { getMotion, sampleMotion } from "../../engine/motion";
import { beamSpacing } from "../../game/balancing/abilities";
import { CASTABLE } from "../../engine/components/castable";
import { orientations, orientationPoints } from "../../engine/components/orientable";
import { getExertables } from "../../engine/systems/magic";
import { giantTowersDefeated, startGiantTowers } from "../../engine/systems/giantTowers";
import { registerEntity } from "../../engine/systems/map";
import { setIdentifier } from "../../engine/utils";
import { combine } from "../../game/math/std";
import { unitDefinitions } from "../../game/balancing/units";
import { rage2 } from "../../game/assets/ui";
import { advanceUntil } from "../../testing/harness";
import { advanceTicks, createCreatureWorld, getCreatures, getGeneration, getSpells } from "./helpers";

const center = { x: 0, y: 0 };
const size = 48;
const setup = () => {
  const { world } = createCreatureWorld("|   ♀ |", {}, { size });
  const door = createCell(world, { x: 0, y: 1 }, "wood_door", "visible").cell;
  setIdentifier(world, door, "giant_door");
  for (const direction of orientations) {
    const delta = orientationPoints[direction];
    const pos = combine(size, center, { x: delta.x * 10, y: delta.y * 6 });
    const spawner = createCell(world, pos, "spawner", "visible").cell;
    registerEntity(world, spawner);
    setIdentifier(world, spawner, `giant_spawner_${direction}`);
  }
  startGiantTowers(world);
  return world;
};

it("fires freezing beams from each tower towards both the arena wall and the center", () => {
  const world = setup();
  advanceUntil(world, () => getCreatures(world, "giantTower").length === 4);
  const towers = getCreatures(world, "giantTower");
  const lanes = towers.map(tower => {
    const id = world.getEntityId(tower);
    const spellAt = (position: typeof center) => getExertables(world, position)
      .some(area => world.getEntityById(area.EXERTABLE.castable)?.[CASTABLE]?.caster === id);
    return { tower, spellAt };
  });
  advanceUntil(world, () => lanes.every(({ spellAt }) => spellAt(center)));
  const first = getSpells(world, towers[0])[0];
  expect(first.SEQUENCABLE.states.spell?.args).toMatchObject({ material: "iron", element: "water" });
  expect(first.CASTABLE.freeze).toBe(6);
  for (const { tower, spellAt } of lanes) {
    const away = orientationPoints[getSpells(world, tower)[0].ORIENTABLE!.facing!];
    const range = away.x ? 10 : 6;
    for (const side of [-1, 1]) for (let i = 1; i <= range; i++)
      expect(spellAt(combine(size, tower.POSITION, { x: away.x * i * side, y: away.y * i * side }))).toBe(true);
  }
  const sameLane = () => getSpells(world, towers[0]).filter(spell =>
    spell.ORIENTABLE?.facing === first.ORIENTABLE!.facing);
  advanceUntil(world, () => sameLane().length === 2 && !!sameLane()[1].SEQUENCABLE.states.spell?.particles.start);
  const position = (id: number) =>
    sampleMotion(getMotion(world.assertById(id))!, world.metadata.elapsed);
  const previous = position(first.SEQUENCABLE.states.spell!.particles.end);
  const next = position(sameLane()[1].SEQUENCABLE.states.spell!.particles.start);
  expect(Math.abs(Math.hypot(previous.x - next.x, previous.y - next.y) - beamSpacing)).toBeLessThan(0.6);

});

it("warns three ticks before each wave, spaces the four casts six ticks apart, and resumes beams", () => {
  const world = setup();
  advanceUntil(world, () => getCreatures(world, "giantTower").length === 4);
  const towers = getCreatures(world, "giantTower");
  const warnings = new Map<number, number>();
  const cast = new Map<number, number>();
  const waveStats = [];
  for (let ticks = 0; ticks < 65 && cast.size < 4; ticks++) {
    advanceTicks(world, 1);
    for (const tower of towers) {
      const id = world.getEntityId(tower);
      if (tower.TOOLTIP.idle?.id === rage2.id && !warnings.has(id))
        warnings.set(id, getGeneration(world));
      const wave = getSpells(world, tower).find(s => s.SEQUENCABLE.states.spell?.name === "castWave1");
      if (wave && !cast.has(id)) {
        cast.set(id, getGeneration(world));
        waveStats.push({ freeze: wave.CASTABLE.freeze, ...wave.SEQUENCABLE.states.spell!.args });
      }
    }
  }
  expect(cast.size).toBe(4);
  for (const stats of waveStats)
    expect(stats).toMatchObject({ freeze: 6, range: 7, material: "iron", element: "water" });
  const times = [...cast.values()];
  expect(times.map(time => time - times[0])).toEqual([0, 6, 12, 18]);
  expect([...cast].map(([id, time]) => time - warnings.get(id)!)).toEqual([3, 3, 3, 3]);
  advanceUntil(world, () => towers.every(t => getSpells(world, t).some(s => s.SEQUENCABLE.states.spell?.name === "castBeam1")));
});

it("counts down in two groups of four and waits for the last tower to fall", () => {
  const world = setup();
  const towers = () => getCreatures(world, "giantTower");
  expect(giantTowersDefeated(world)).toBe(false);
  for (let wave = 0; wave < 2; wave++) {
    advanceUntil(world, () => towers().length === 4);
    for (const tower of towers()) {
      expect(tower.STATS).toMatchObject(unitDefinitions.oakTower.stats);
    }
    towers().slice(1).forEach(t => { t.STATS.hp = 0; });
    advanceUntil(world, () => towers().length === 1);
    advanceTicks(world, 15);
    expect(towers()).toHaveLength(1);
    expect(giantTowersDefeated(world)).toBe(false);
    towers()[0].STATS.hp = 0;
    advanceUntil(world, () => towers().length === 0);
  }
  advanceUntil(world, () => giantTowersDefeated(world));
});
