import { advanceUntil } from "../../testing/harness";
import { moveEntity, registerEntity } from "../../engine/systems/map";
import { createNpc } from "../../bindings/creation";
import { placeGiantSpawners } from "../../game/levels/glacier/giant";
import { giantRingRadii } from "../../game/levels/glacier/rooms";
import { unitDefinitions } from "../../game/balancing/units";
import { resolveSprite } from "../../game/assets/spriteIds";
import { disc } from "../../game/assets/templates/particles";
import { giantRingPath, spawnGiantTowers, readyGiantTowers, switchGiantTowersToHealing } from "../../engine/systems/giantTowers";
import { advanceTicks, createCreatureWorld, getCreatures, getSpells } from "./helpers";

it.each([-1, 1])("fires in direction %i into the next living tower with every third shot freezing", direction => {
  const { world, hero } = createCreatureWorld("|♀|", {}, { size: 64 });
  const center = { x: 32, y: 32 };
  placeGiantSpawners(world, center);
  spawnGiantTowers(world, center, world.getEntityId(hero), direction);
  const towers = getCreatures(world, "giantTower");
  expect(towers).toHaveLength(8);
  const ring = giantRingPath(center, giantRingRadii[2], direction);
  const seen = new Set<number>();
  const volleys = new Map(towers.map(tower => [
    world.getEntityId(tower) as number, [] as { at: number; freeze: number; reproc: number; cascade?: number }[],
  ]));

  for (let tick = 0; tick < 17; tick++) {
    advanceTicks(world, 1);
    for (const shot of world.getEntities(["HOMING", "CASTABLE", "POSITION"])) {
      const id = world.getEntityId(shot);
      const volley = volleys.get(shot.CASTABLE.caster);
      if (!volley || seen.has(id)) continue;
      seen.add(id);
      expect(shot.CASTABLE.magic).toBe(2);
      const tower = world.assertByIdAndComponents(shot.CASTABLE.caster, ["POSITION"]);
      const start = ring.findIndex(p => p.x === tower.POSITION.x && p.y === tower.POSITION.y);
      expect(start).toBeGreaterThanOrEqual(0);
      const path = [...ring.slice(start + 1), ...ring.slice(0, start + 1)];
      const stop = path.findIndex(p => towers.some(tower => tower.POSITION.x === p.x && tower.POSITION.y === p.y));
      expect(stop).toBeGreaterThan(0);
      expect(shot.HOMING.positions).toEqual(path.slice(0, stop + 1));
      const sprite = resolveSprite(shot.SPRITE!);
      const base = (shot.CASTABLE.freeze ? disc.diamond : disc.iron).default;
      expect(sprite.layers.filter(layer => layer.char !== "∙")).toEqual(base.layers);
      volley.push({
        at: shot.HOMING.generation, freeze: shot.CASTABLE.freeze,
        reproc: shot.CASTABLE.reproc, cascade: shot.CASTABLE.cascade,
      });
    }
  }
  for (const tower of towers) {
    expect(tower.STATS).toMatchObject(unitDefinitions.oakTower.stats);
    const loot = tower.INVENTORY.items.map(id => world.assertByIdAndComponents(id, ["ITEM"]).ITEM);
    expect(loot).toEqual([expect.objectContaining({ material: "wood", consume: "potion", stat: "hp", amount: 1 })]);
    const shots = volleys.get(world.getEntityId(tower))!;
    expect(shots.map(({ freeze }) => freeze)).toEqual([0, 0, 6, 0]);
    expect(shots[2]).toMatchObject({ reproc: 8, cascade: world.getEntityId(hero) });
    expect(shots.map(({ at }) => at - shots[0].at)).toEqual([0, 5, 10, 15]);
  }
});

it("extends the next shot across a fallen tower and ends inside the next survivor", () => {
  const { world, hero } = createCreatureWorld("|♀|", {}, { size: 64 });
  const center = { x: 32, y: 32 };
  placeGiantSpawners(world, center);
  spawnGiantTowers(world, center, world.getEntityId(hero), 1);
  const towers = getCreatures(world, "giantTower");
  const tower = towers.find(entity => entity.POSITION.x === center.x && entity.POSITION.y < center.y)!;
  const route = tower.BEHAVIOUR.patterns[0].memory.path as { x: number; y: number }[];
  const stop = route.flatMap((p, index) => towers
    .filter(entity => entity.POSITION.x === p.x && entity.POSITION.y === p.y)
    .map(entity => ({ entity, index })));
  advanceTicks(world, 1);
  const shots = () => world.getEntities(["CASTABLE", "HOMING"])
    .filter(shot => shot.CASTABLE.caster === world.getEntityId(tower));
  expect(shots().at(-1)!.HOMING.positions).toEqual(route.slice(0, stop[0].index + 1));
  stop[0].entity.STATS.hp = 0;
  advanceTicks(world, 5);
  expect(shots().at(-1)!.HOMING.positions).toEqual(route.slice(0, stop[1].index + 1));
});

it("idles after the ritual and heals the Large Giant without moving or casting beams", () => {
  const { world, hero } = createCreatureWorld("|♀|", {}, { size: 64 });
  const center = { x: 32, y: 32 };
  placeGiantSpawners(world, center);
  spawnGiantTowers(world, center, world.getEntityId(hero), 1);
  const tower = getCreatures(world, "giantTower").find(unit => unit.POSITION.x === center.x)!;
  const position = { ...tower.POSITION };
  readyGiantTowers(world);
  expect(tower.BEHAVIOUR.patterns).toEqual([]);
  moveEntity(world, hero, { x: position.x + 4, y: position.y });
  advanceTicks(world, 4);
  expect(getSpells(world, tower)).toHaveLength(0);

  const giant = createNpc(world, "giantBoss", center, "giant_large");
  giant.BEHAVIOUR.patterns = [];
  giant.STATS.hp = giant.STATS.maxHp - 40;
  registerEntity(world, giant);
  switchGiantTowersToHealing(world, giant);
  const heals = () => world.getEntities(["HOMING", "CASTABLE"]).find(shot =>
    shot.CASTABLE.caster === world.getEntityId(tower) && shot.HOMING.type === "healDisc");
  advanceUntil(world, () => !!heals());
  expect(heals()!.CASTABLE.heal).toBe(10);
  expect(heals()!.HOMING.target).toBe(world.getEntityId(giant));
  advanceUntil(world, () => giant.STATS.hp === giant.STATS.maxHp);
  expect(tower.POSITION).toEqual(position);
  expect(getSpells(world, tower)).toHaveLength(0);
});
