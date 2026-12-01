import {
  createPresetWorld,
  getPresetLoadout,
  presets,
  PresetName,
} from "./presets";
import { getItemSprite } from "../game/assets/utils";
import { missing } from "../game/assets/sprites";
import { assertHero, advance } from "../testing/harness";
import { up4Center } from "../game/levels/tutorial/areas";
import { normalize } from "../game/math/std";
import { LEVEL } from "../engine/components/level";

test("scenario supplies use the reproducible roll of the corresponding kit", () => {
  for (const [name, kit, level, coins] of [
    ["bandit", "bandit_boss", 1, 6],
    ["island", "island_spawn", 2, 10],
    ["earth", "island_spawn", 2, 10],
    ["ilex", "ilex_boss", 3, 30],
    ["oak", "oak_boss", 4, 100],
    ["haven", "fire_nomad", 5, 250],
    ["nomad", "fire_nomad", 5, 250],
    ["worm", "worm_boss", 6, 500],
  ] as const) {
    const loadout = getPresetLoadout(name);
    expect(loadout).toMatchObject({ kit, level });
    expect(loadout.items).toContainEqual({ stackable: "coin", amount: coins });
    expect(getPresetLoadout(name)).toEqual(loadout);
  }
});
test("all scenario items have an existing game sprite", () => {
  for (const name of Object.keys(presets) as PresetName[]) {
    const { equipment, items } = getPresetLoadout(name);
    for (const item of [...equipment, ...items])
      expect(getItemSprite(item).name).not.toBe(missing.name);
  }
});

test("Dungeon starts empty-handed at level one in the real tutorial", () => {
  const world = createPresetWorld("dungeon"),
    hero = assertHero(world);
  expect(world.metadata.gameEntity[LEVEL].name).toBe("LEVEL_TUTORIAL");
  expect(hero.EQUIPPABLE).toEqual({});
  expect(hero.INVENTORY?.items).toEqual([]);
  expect(hero.STATS?.level).toBe(1);
  expect(hero.STATS?.hp).toBeGreaterThan(0);
});
test("Bandit preset starts inside the boss room with its tutorial sword", () => {
  const world = createPresetWorld("bandit"),
    hero = assertHero(world);
  advance(world, 500);
  expect(hero.EQUIPPABLE?.weapon).toBeDefined();
  expect(hero.EQUIPPABLE?.offhand).toBeUndefined();
  expect(hero.STATS?.level).toBe(1);
  expect(hero.POSITION.y).toBe(
    normalize(up4Center.y + 4, world.metadata.gameEntity[LEVEL].size)
  );
});
