import { createNpc } from "../../bindings/creation";
import { orientations, orientationPoints } from "../../engine/components/orientable";
import { applySnow, isSnowy, thawTerrain } from "../../engine/systems/freeze";
import { LargeGiantFight, startLargeGiantFight } from "../../engine/systems/giantFinal";
import { getCellEntities, moveEntity, registerEntity } from "../../engine/systems/map";
import { getSequence } from "../../engine/systems/sequence";
import { disc } from "../../game/assets/templates/particles";
import { glacierSize, giantSize } from "../../game/levels/glacier/rooms";
import { createMatrix } from "../../game/math/matrix";
import { add } from "../../game/math/std";
import { advanceUntil } from "../../testing/harness";
import { advanceTicks, createCreatureWorld, getGeneration } from "./helpers";

const edge = { x: (giantSize.x - 1) / 2, y: (giantSize.y - 1) / 2 };

function arena() {
  const { world, hero } = createCreatureWorld("|♀|", {}, { size: glacierSize });
  const { LEVEL: level } = world.metadata.gameEntity;
  level.initialized = createMatrix(level.size, level.size, true);
  level.biomes = createMatrix(level.size, level.size, "glacier");
  const center = { x: 20, y: 24 };
  moveEntity(world, hero, add(center, { x: -8, y: 0 }));
  hero.STATS.hp = hero.STATS.maxHp = 1000;
  const giant = createNpc(world, "giantBoss", center, "giant_large");
  giant.BEHAVIOUR.patterns = [];
  registerEntity(world, giant);
  startLargeGiantFight(world, giant, center);
  const memory = getSequence(world, giant, "npc")!.args.memory as LargeGiantFight;
  memory.nextAttack = Infinity;
  const startRoom = (roll: number) => {
    memory.nextHazard = getGeneration(world) + 1;
    const random = jest.spyOn(Math, "random").mockReturnValue(roll);
    try {
      advanceUntil(world, () => !!memory.room);
    } finally {
      random.mockRestore();
    }
  };
  return { world, hero, center, memory, startRoom };
}

it("fires ten connected ruby disc triples from each wall and crosses the wide arena", () => {
  const { world, hero, center, memory, startRoom } = arena();
  startRoom(0.9);
  expect(memory.room?.type).toBe("discs");
  const start = memory.room!.start;
  const shots = () => world.getEntities(["HOMING", "POSITION", "ORIENTABLE", "CASTABLE", "SPRITE"])
    .filter(entity => entity.HOMING.type === "rubyDisc");
  const firstHorizontal = shots().find(shot => shot.ORIENTABLE.facing === "left")!;
  const farSide = add(firstHorizontal.POSITION, { x: -2 * edge.x, y: 0 });
  const ticks = new Map(orientations.map(side => [side, [] as number[]]));

  for (let elapsed = 0; elapsed < 22; elapsed++) {
    const launched = shots().filter(disc => disc.HOMING.generation === getGeneration(world));
    expect(launched).toHaveLength(elapsed < 20 ? 6 : 0);
    for (const facing of orientations) {
      const group = launched.filter(disc => disc.ORIENTABLE.facing === facing);
      if (!group.length) continue;
      ticks.get(facing)!.push(getGeneration(world) - start);
      expect(group).toHaveLength(3);
      const axis = orientationPoints[facing];
      const coordinates = group.map(disc => disc.POSITION).sort((a, b) => axis.x ? a.y - b.y : a.x - b.x);
      expect(coordinates[1]).toEqual(add(coordinates[0], { x: Math.abs(axis.y), y: Math.abs(axis.x) }));
      expect(coordinates[2]).toEqual(add(coordinates[1], { x: Math.abs(axis.y), y: Math.abs(axis.x) }));
      for (const shot of group) {
        expect(shot.CASTABLE).toMatchObject({ magic: 2, knock: 1 });
        expect(shot.SPRITE.id).toBe(disc.ruby.default.id);
        const cross = axis.x ? "x" : "y";
        expect(shot.POSITION[cross]).toBe(center[cross] - axis[cross] * edge[cross]);
      }
    }
    advanceTicks(world, 1);
  }
  for (const times of ticks.values()) {
    expect(times).toHaveLength(10);
    expect(times.slice(1).every((time, index) => time - times[index] === 2)).toBe(true);
  }
  expect(firstHorizontal.POSITION.x).toBeLessThan(center.x);
  advanceUntil(world, () => firstHorizontal.POSITION.x === farSide.x, 20000);
  expect(firstHorizontal.POSITION).toEqual(farSide);
  hero.STATS.hp = 0;
  advanceUntil(world, () => !memory.room);
  expect(shots()).toHaveLength(0);
});

it("a ruby disc damages the hero and knocks them along its lane", () => {
  const { world, hero, startRoom } = arena();
  startRoom(0.9);
  const shot = world.getEntities(["HOMING", "POSITION", "ORIENTABLE"])
    .find(entity => entity.HOMING.type === "rubyDisc" && entity.ORIENTABLE.facing === "left")!;
  const target = add(shot.POSITION, { x: -1, y: 0 });
  moveEntity(world, hero, target);
  const hp = hero.STATS.hp;
  advanceUntil(world, () => hero.STATS.hp < hp);
  expect(hero.STATS.hp).toBe(hp - 2);
  advanceUntil(world, () => hero.POSITION.x !== target.x);
  expect(hero.POSITION).toEqual(add(target, { x: -1, y: 0 }));
});

it("floods a snow-covered edge as ice and thaws it back to shallow water", () => {
  const { world, hero, center, memory, startRoom } = arena();
  const point = add(center, { x: -edge.x, y: -edge.y });
  registerEntity(world, applySnow(world, point));
  expect(isSnowy(world, point)).toBe(true);
  startRoom(0.6);
  expect(memory.room?.type).toBe("rain");
  const cells = world.metadata.gameEntity.LEVEL.cells;
  const random = jest.spyOn(Math, "random").mockReturnValue(0);
  try {
    advanceTicks(world, 2);
  } finally {
    random.mockRestore();
  }
  expect(cells[point.x][point.y]).toBe("ice");
  expect(isSnowy(world, point)).toBe(false);
  const ice = getCellEntities(world, point).find(tile => tile.FREEZABLE?.frozen)!;
  thawTerrain(world, ice);
  expect(cells[point.x][point.y]).toBe("water_shallow");
  expect(ice.IMMERSIBLE?.deep).toBe(false);

  hero.STATS.hp = 0;
  advanceUntil(world, () => !!world.getEntity(["PLAYER"])?.PLAYER.ghost, 12000);
  const halo = world.getEntity(["PLAYER", "POSITION"])!;
  moveEntity(world, halo, add(center, { x: 0, y: edge.y + 1 }));
  advanceUntil(world, () => memory.resetFlood === true);
  expect(cells[point.x][point.y]).toBe("air");
  expect(isSnowy(world, point)).toBe(true);
});
