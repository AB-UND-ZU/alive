import { advance, createAreaWorld, assertHero, createTestWorld, giveItems } from "../testing/harness";
import { findPath } from "../game/math/path";
import { createRegion, Unresolved } from "./region";
import { getCellEntities, moveEntity } from "./systems/map";
import { castSpell } from "./systems/trigger";

it("forks only visited rows, detaches nested writes and never allocates a real spell", () => {
  const view = createTestWorld();
  const hero = assertHero(view);
  giveItems(view, hero, [{ spell: "beam", material: "wood", amount: 1 }]);
  advance(view, 2500);
  hero.STATS.mp = 5;
  const next = view.metadata.ecs.nextId;
  const id = view.getEntityId(hero);
  const origin = { ...hero.POSITION };
  const fork = createRegion(view);
  fork.run(world => {
    expect(world.getEntities(["POSITION"])).toHaveLength(0);
    const actor = world.assertByIdAndComponents(id, ["POSITION", "STATS", "INVENTORY"]);
    expect(getCellEntities(world, origin)).toContain(actor);
    const item = world.assertByIdAndComponents(hero.ACTIONABLE!.spell, ["ITEM"]);
    const spell = castSpell(world, actor, item);
    expect(world.getEntityId(spell)).toBeLessThanOrEqual(-0x40000000);
    expect(actor.STATS.mp).toBe(4);
    expect(spell.CASTABLE.caster).toBe(id);
    actor.INVENTORY.items.length = 0;
    moveEntity(world, actor, { x: origin.x + 1, y: origin.y });
    expect(getCellEntities(world, origin)).not.toContain(actor);
  });
  expect(hero.POSITION).toEqual(origin);
  expect(getCellEntities(view, origin)).toContain(hero);
  expect(hero.STATS.mp).toBe(5);
  expect(hero.INVENTORY.items.length).toBeGreaterThan(0);
  expect(view.metadata.ecs.nextId).toBe(next);
  expect(fork.bytes).toBeLessThan(128 * 1024);
});

it("fails closed on missing references, unknown cells and exhausted pages", () => {
  const view = createTestWorld();
  expect(() => createRegion(view, 32)).toThrow("budget");
  const { world } = createRegion(view);
  expect(() => world.assertById(999999)).toThrow(Unresolved);
  const game = view.getEntityId(view.metadata.gameEntity);
  expect(() => world.assertByIdAndComponents(game, ["PLAYER"])).toThrow(Unresolved);
  expect(() => view.assertByIdAndComponents(game, ["PLAYER"])).toThrow("Missing component");
  view.metadata.gameEntity.LEVEL.initialized[0][0] = false;
  expect(() => getCellEntities(world, { x: 0, y: 0 })).toThrow("cell");
});

it("rebinds shared and circular references to a single draft row", () => {
  const view = createTestWorld();
  const hero = assertHero(view);
  const id = view.getEntityId(hero);
  const target = view.createEntity();
  const memory = { owner: hero, target, origin: hero.POSITION };
  view.addComponentToEntity(hero, "BEHAVIOUR", { patterns: [{ name: "passive", memory }] });
  const { world } = createRegion(view);
  const actor = world.assertByIdAndComponents(id, ["POSITION", "BEHAVIOUR"]);
  const state = actor.BEHAVIOUR.patterns[0].memory;
  expect(state.owner).toBe(actor);
  expect(state.origin).toBe(actor.POSITION);
  expect(state.target).toBe(world.assertById(view.getEntityId(target)));
  expect(state.target).not.toBe(target);
});

it("uses the same wrap and obstacle detour with a single projected grid", () => {
  const view = createAreaWorld("|♀  █   |", { size: 32 });
  const level = view.metadata.gameEntity.LEVEL;
  const from = { x: 30, y: 0 };
  const to = { x: 5, y: 0 };
  const expected = findPath(level.walkable, from, to, true, true);
  expect(expected.length).toBeGreaterThan(7);
  level.walkable = level.walkable.slice(0, level.size).map(row => row.slice(0, level.size));
  const { world } = createRegion(view);
  const path = () => findPath(world.metadata.gameEntity.LEVEL.walkable, from, to, true, true);
  expect(path()).toEqual(expected);
  level.initialized[to.x][to.y] = false;
  expect(() => findPath(createRegion(view).world.metadata.gameEntity.LEVEL.walkable, from, to)).toThrow("cell");
});

it("also stops provisional allocations at the page limit", () => {
  const view = createTestWorld();
  const fork = createRegion(view, createRegion(view).bytes + 1024);
  fork.world.createEntity();
  expect(() => fork.world.createEntity()).toThrow("budget");
});
