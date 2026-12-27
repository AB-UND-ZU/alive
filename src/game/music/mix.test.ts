import {
  advanceUntil,
  assertHero,
  createAreaWorld,
  holdMove,
  step,
  trigger,
} from "../../testing/harness";
import { assignBuilding, createCell, createNpc } from "../../bindings/creation";
import type { LevelName } from "../../engine/components/level";
import { NpcType } from "../../engine/components/npc";
import { entities } from "../../engine";
import { createItemAsDrop } from "../../engine/systems/drop";
import { disposeEntity, moveEntity, registerEntity } from "../../engine/systems/map";
import { selectNetworkView } from "../../engine/network/interest";
import { createReplica } from "../../engine/network/replica";
import { createSnapshot, restoreSnapshot } from "../../engine/snapshot";
import { getIdentifierAndComponents, setIdentifier } from "../../engine/utils";
import { getItemSprite, npcSequence } from "../assets/utils";
import { sceneMusic } from "./mix";
import {
  bossLayers,
  heartbeatLayers,
  itemMusicGroup,
  itemGroups,
  mobGroups,
  weightedLayerGroups,
} from "./groups";
import type { Item } from "../../engine/components/item";
import { musicLayers } from "./synthesis";

function arena(levelName: LevelName = "LEVEL_TUTORIAL") {
  const world = createAreaWorld("|♀   |", { level: levelName, size: 64 });
  const hero = assertHero(world);
  for (const view of world.getEntities(["VIEWABLE"]))
    view.VIEWABLE.active = view === hero;
  world.metadata.visibleCells.clear();
  world.metadata.dimensions = {
    ...world.metadata.dimensions,
    renderedColumns: 9,
    renderedRows: 7,
  };
  return { world, hero, level: world.metadata.gameEntity.LEVEL };
}

it("builds the mix from visible cells, loose items and living units", () => {
  const { world, level } = arena();
  for (let x = 0; x < 4; x++) {
    level.cells[x][0] = "water_deep";
    world.metadata.visibleCells.add(x * 64);
  }
  const pet = createNpc(world, "pet", { x: 2, y: 0 });
  registerEntity(world, pet);
  pet.FOG!.visibility = "visible";
  expect(sceneMusic(world)).toMatchObject({
    kick: 0,
    bass: 0,
    water: 4 / 28,
    pet: 1,
    quietPad: 1,
  });
  world.metadata.visibleCells.delete(2 * 64);
  pet.FOG!.visibility = "fog";
  expect(sceneMusic(world).pet).toBeUndefined();
  pet.FOG!.type = "float";
  expect(sceneMusic(world).pet).toBe(1);
  for (let x = 0; x < 4; x++) level.cells[x][0] = "mountain";
  expect(sceneMusic(world)).toMatchObject({
    kick: 1,
    bass: 1,
    stone: 3 / 10,
    snare: 3 / 9,
  });
  const apple = { stackable: "apple", amount: 1, bound: false } as const;
  const item = createItemAsDrop(world, { x: 1, y: 0 }, entities.createItem, {
    ITEM: apple,
    SPRITE: getItemSprite(apple),
  });
  const drop = world.assertByIdAndComponents(item.ITEM.carrier, [
    "FOG",
    "INVENTORY",
    "POSITION",
  ]);
  registerEntity(world, drop);
  drop.FOG.visibility = "visible";
  expect(sceneMusic(world).fruit).toBe(1);
  drop.FOG.visibility = "fog";
  expect(sceneMusic(world).fruit).toBeUndefined();
  drop.FOG.visibility = "visible";
  drop.INVENTORY.items = [];
  expect(sceneMusic(world).fruit).toBeUndefined();
});

it("counts explored terrain through the walls of a wrapped 21 by 13 footprint", () => {
  const { world, level } = arena();
  const place = (
    x: number,
    y: number,
    terrain: "water_deep" | "mountain",
    fog: "fog" | "hidden"
  ) => {
    level.cells[x][y] = terrain;
    const { cell } = createCell(world, { x, y }, terrain, fog, false);
    const tile = world.assertComponents(cell, ["FOG", "POSITION"]);
    registerEntity(world, tile);
    return tile;
  };

  place(54, 0, "water_deep", "fog");
  place(10, 0, "water_deep", "fog");
  place(0, 58, "water_deep", "fog");
  place(0, 6, "water_deep", "fog");
  place(53, 0, "mountain", "fog");
  place(11, 0, "mountain", "fog");
  place(0, 57, "mountain", "fog");
  place(0, 7, "mountain", "fog");
  const hidden = place(2, 0, "mountain", "hidden");
  expect(world.metadata.visibleCells.size).toBe(0);
  const mix = sceneMusic(world);
  expect(mix).toMatchObject({ water: 4 / 28 });
  expect(mix.stone).toBeUndefined();
  expect(mix.snare).toBeUndefined();

  world.metadata.dimensions.renderedColumns = 33;
  world.metadata.dimensions.renderedRows = 15;
  expect(sceneMusic(world)).toEqual(mix);
  hidden.FOG.visibility = "fog";
  expect(sceneMusic(world)).toMatchObject({ water: 4 / 28, snare: 1 / 7 });
});

it("keeps creatures, items and boss cues within the active viewpoint's footprint", () => {
  const { world } = arena();
  world.metadata.dimensions.renderedColumns = 33;
  world.metadata.dimensions.renderedRows = 15;
  const position = { x: 11, y: 7 };
  const boss = createNpc(world, "chestBoss", position);
  boss.FOG!.visibility = "visible";
  boss.BELONGABLE.faction = "wild";
  registerEntity(world, boss);
  const apple = { stackable: "apple", amount: 1 } as const;
  const item = createItemAsDrop(world, position, entities.createItem, {
    ITEM: apple,
    SPRITE: getItemSprite(apple),
  });
  const drop = world.assertByIdAndComponents(item.ITEM.carrier, [
    "FOG",
    "POSITION",
  ]);
  drop.FOG.visibility = "visible";
  registerEntity(world, drop);

  const outside = sceneMusic(world);
  expect(outside.hats).toBeUndefined();
  expect(outside.fruit).toBeUndefined();
  expect(outside.bossD3).toBeUndefined();

  entities.createViewpoint(world, {
    POSITION: { x: 2, y: 1 },
    RENDERABLE: { generation: 0 },
    VIEWABLE: { active: true, priority: 90 },
  });
  expect(sceneMusic(world)).toMatchObject({ hats: 1, fruit: 1, bossD3: 1 });
});

it("counts ore still drawn in explored fog while it is within light range", () => {
  const { world, hero } = arena();
  const { cell } = createCell(world, { x: 2, y: 0 }, "ore", "fog", false);
  registerEntity(world, world.assertComponents(cell, ["POSITION"]));
  const { LIGHT } = world.assertComponents(hero, ["LIGHT"]);
  LIGHT.brightness = 3;
  expect(sceneMusic(world).mining).toBe(1);
  LIGHT.brightness = 0.5;
  expect(sceneMusic(world).mining).toBeUndefined();
});

it("ranks terrain by both cell count and height, including its percussion", () => {
  const { world, level } = arena();
  const put = (
    x: number,
    y: number,
    cell: "mountain" | "sand" | "water_deep"
  ) => {
    level.cells[x][y] = cell;
    world.metadata.visibleCells.add(x * level.size + y);
  };
  const chosen = () => {
    const mix = sceneMusic(world);
    return weightedLayerGroups[0].filter((layer) => mix[layer]);
  };

  put(1, 1, "mountain");
  put(2, 1, "sand");
  put(3, 1, "water_deep");
  expect(chosen()).toEqual(["stone", "snare"]);
  for (let x = 0; x < 5; x++) put(x, 0, "water_deep");
  expect(chosen()).toEqual(["water", "snare"]);
});

it("plays the sand melody and wall snare beside a desert cliff", () => {
  const { world, level } = arena();
  for (let x = 0; x < 5; x++) {
    for (let y = 0; y < 4; y++) {
      level.cells[x][y] = y === 3 && x < 3 ? "mountain" : "sand";
      world.metadata.visibleCells.add(x * level.size + y);
    }
  }

  const mix = sceneMusic(world);
  expect(weightedLayerGroups[0].filter((layer) => mix[layer])).toEqual([
    "sand",
    "snare",
  ]);
  expect(mix).toMatchObject({ sand: 17 / 41, snare: 3 / 9 });
});

it("ranks terrain and wall percussion by distance from the hero across the map edge", () => {
  const { world, hero, level } = arena();
  const wallY = level.size - 3;
  level.cells[0][wallY] = "mountain";
  world.metadata.visibleCells.add(wallY);
  for (const x of [0, 1, level.size - 1, level.size - 2]) {
    level.cells[x][0] = "water_deep";
    level.cells[x][level.size - 2] = "sand";
    world.metadata.visibleCells.add(x * level.size);
    world.metadata.visibleCells.add(x * level.size + level.size - 2);
  }

  const waterMix = sceneMusic(world);
  expect(waterMix).toMatchObject({ water: 4 / 28, snare: 1 / 7 });
  expect(waterMix.sand).toBeUndefined();

  moveEntity(world, hero, { x: 0, y: level.size - 2 }, false);
  const sandMix = sceneMusic(world);
  expect(sandMix).toMatchObject({ sand: 4 / 28, snare: 1 / 7 });
  expect(sandMix.water).toBeUndefined();
});

it("ranks mob groups by HP, attack threat, and distance while preserving hats", () => {
  const { world } = arena();
  const add = (type: NpcType, maxHp: number, power = 0) => {
    const unit = createNpc(world, type, { x: 1, y: 1 });
    registerEntity(world, unit);
    unit.FOG!.visibility = "visible";
    Object.assign(unit.STATS, { maxHp, hp: maxHp, power });
    return unit;
  };
  const eye = add("eye", 1);
  add("prism", 18);
  add("pet", 36);
  const chosen = () => {
    const mix = sceneMusic(world);
    expect(mix.hats).toBe(1);
    return weightedLayerGroups[1].filter((layer) => mix[layer]);
  };

  expect(chosen()).toEqual(["prisms", "pet"]);
  eye.STATS.power = 12;
  expect(chosen()).toEqual(["eyes", "pet"]);
  add("prism", 18);
  add("prism", 18);
  expect(chosen()).toEqual(["eyes", "prisms"]);
  moveEntity(world, eye, { x: 4, y: 3 }, false);
  expect(chosen()).toEqual(["prisms", "pet"]);
  moveEntity(world, eye, { x: 63, y: 0 }, false);
  expect(chosen()).toEqual(["eyes", "prisms"]);
});

it("ranks item groups by stack sale value and distance with a floor for important loot", () => {
  const { world } = arena();
  const add = (item: Item) => {
    const drop = createItemAsDrop(world, { x: 1, y: 1 }, entities.createItem, {
      ITEM: item,
      SPRITE: getItemSprite(item),
    });
    const carrier = world.assertByIdAndComponents(drop.ITEM.carrier, [
      "FOG",
      "POSITION",
    ]);
    carrier.FOG.visibility = "visible";
    registerEntity(world, carrier);
    return drop.ITEM;
  };
  const fruit = add({ stackable: "banana", amount: 1 });
  const fish = add({ stackable: "cod", amount: 2 });
  add({ weapon: "sword", material: "wood", amount: 1 });
  add({ stackable: "letter", amount: 1 });
  add({ stackable: "book", amount: 1 });
  add({ stackable: "resource", material: "wood", element: "air", amount: 1 });
  const chosen = () => {
    const mix = sceneMusic(world);
    return weightedLayerGroups[2].filter((layer) => mix[layer]);
  };

  expect(chosen()).toEqual(["elements", "gear"]);
  fruit.amount = 26;
  expect(chosen()).toEqual(["fruit", "gear"]);
  fish.amount = 18;
  expect(chosen()).toEqual(["fishing", "gear"]);
  const carrier = world.assertByIdAndComponents(fish.carrier, ["POSITION"]);
  moveEntity(world, carrier, { x: 4, y: 3 }, false);
  expect(chosen()).toEqual(["fruit", "gear"]);
  moveEntity(world, carrier, { x: 63, y: 0 }, false);
  expect(chosen()).toEqual(["fishing", "gear"]);
});

it("selects one heartbeat pattern as health falls and clears it on death", () => {
  const { world, hero } = arena();
  const { STATS } = world.assertComponents(hero, ["STATS"]);
  STATS.maxHp = 100;
  for (const [hp, expected] of [
    [30, []],
    [29, ["heartbeat"]],
    [21, ["heartbeat"]],
    [20, ["heartbeatFrequent"]],
    [11, ["heartbeatFrequent"]],
    [10, ["heartbeatCritical"]],
    [1, ["heartbeatCritical"]],
    [0, []],
  ] as const) {
    STATS.hp = hp;
    const mix = sceneMusic(world);
    expect(heartbeatLayers.filter((name) => mix[name])).toEqual(expected);
  }
});

it.each(["golem", "goldGolem"] as const)("switches %s to the fairy piano without boss HP music", type => {
  const { world } = arena();
  const unit = createNpc(world, type, { x: 63, y: 0 });
  registerEntity(world, unit);
  unit.FOG!.visibility = "visible";

  expect(sceneMusic(world).golem).toBe(1);
  expect(sceneMusic(world).fairy).toBeUndefined();
  unit.BEHAVIOUR.patterns = [{ name: "golem", memory: { phase: 5 } }];
  expect(sceneMusic(world).golem).toBeUndefined();
  expect(sceneMusic(world).fairy).toBe(1);
  expect(bossLayers.some(layer => sceneMusic(world)[layer])).toBe(false);
});

it.each<NpcType>([
  "tutorialBoss",
  "ilexElite",
  "fireNomad",
  "chestBoss",
])("gates the %s piano by proximity, encounter state and death", (type) => {
  const { world, hero } = arena();
  const unit = createNpc(world, type, { x: 63, y: 0 });
  unit.BELONGABLE.faction = "unit";
  expect(sceneMusic(world).bossD3).toBeUndefined();
  unit.BELONGABLE.faction = type === "fireNomad" ? "hostile" : "wild";
  expect(sceneMusic(world).bossD3).toBe(1);
  unit.STATS.maxHp = 100;
  for (const [hp, pitch] of [
    [76, "bossD3"],
    [75, "bossD4"],
    [50, "bossD5"],
    [25, "bossD6"],
  ] as const) {
    unit.STATS.hp = hp;
    expect(
      bossLayers.filter((layer) => sceneMusic(world)[layer] === 1)
    ).toEqual([pitch]);
  }
  unit.POSITION.y = 25;
  expect(bossLayers.some((layer) => sceneMusic(world)[layer])).toBe(false);
  unit.POSITION.y = 0;
  hero.STATS!.hp = 0;
  expect(bossLayers.some((layer) => sceneMusic(world)[layer])).toBe(false);
  hero.STATS!.hp = 1;
  unit.STATS.hp = 0;
  expect(bossLayers.some((layer) => sceneMusic(world)[layer])).toBe(false);
});

it("assigns a score layer to every item and mob group", () => {
  for (const name of [...Object.keys(itemGroups), ...Object.keys(mobGroups)])
    expect(musicLayers).toContain(name);
});

it.each<[Partial<Item>, keyof typeof itemGroups]>([
  [{ stackable: "fruit" }, "fruit"],
  [{ stackable: "thorn" }, "plantItems"],
  [{ stackable: "resource", material: "wood" }, "plantItems"],
  [{ stackable: "resource", material: "gold" }, "gold"],
  [{ stackable: "resource", material: "iron" }, "mining"],
  [{ stackable: "crystal" }, "mining"],
  [{ stackable: "resource", material: "diamond" }, "gems"],
  [{ stackable: "algae" }, "fishing"],
  [{ stackable: "soup" }, "brewing"],
  [{ stackable: "resource", element: "fire", material: "wood" }, "elements"],
  [{ consume: "potion", stat: "hp" }, "potions"],
  [{ weapon: "sword", material: "gold", element: "fire" }, "gear"],
  [{ stackable: "arrow" }, "gear"],
  [{ stat: "xp" }, "potions"],
])("groups %j with %s", (item, group) => {
  expect(itemMusicGroup({ amount: 1, ...item })).toBe(group);
});

it("uses the closer boss when two encounters are in range", () => {
  const { world } = arena();
  const far = createNpc(world, "chestBoss", { x: 6, y: 1 });
  const nearby = createNpc(world, "chestBoss", { x: 1, y: 0 });
  far.BELONGABLE.faction = nearby.BELONGABLE.faction = "wild";
  nearby.STATS.hp = nearby.STATS.maxHp / 4;
  const mix = sceneMusic(world);
  expect(bossLayers.filter((layer) => mix[layer] === 1)).toEqual(["bossD6"]);
});

it.each(["tutorialBoss", "ilexElite", "fireNomad"] as const)("gives %s both the fairy melody and HP cue", type => {
  const { world } = arena();
  const house = world.assertComponents(
    createCell(world, { x: 2, y: 0 }, "house", "visible").cell,
    ["POSITION"]
  );
  world.addComponentToEntity(house, "FRAGMENT", { structure: world.getEntityId(house) });
  world.metadata.gameEntity.LEVEL.cells[2][0] = "house";
  registerEntity(world, house);

  expect(sceneMusic(world)).toMatchObject({ backing: "tutorial", houses: 1 });
  const boss = createNpc(world, type, { x: 1, y: 0 });
  boss.FOG!.visibility = "visible";
  registerEntity(world, boss);
  expect(sceneMusic(world).fairy).toBe(type === "tutorialBoss" ? 1 : undefined);
  boss.BELONGABLE.faction = type === "fireNomad" ? "hostile" : "wild";
  expect(sceneMusic(world)).toMatchObject({
    backing: "tutorial", fairy: 1, houses: 1, bossD3: 1,
  });
  boss.STATS.hp = 5;
  expect(sceneMusic(world)).toMatchObject({ fairy: 1, bossD6: 1 });
  boss.STATS.hp = 0;
  expect(sceneMusic(world).fairy).toBeUndefined();
  expect(bossLayers.some((layer) => sceneMusic(world)[layer])).toBe(false);
});

it("starts the Oak backing while the Oak sleeps and adds the earth piano once it fights", () => {
  const { world } = arena("LEVEL_ISLAND");
  const oak = world.assertComponents(
    createCell(world, { x: 0, y: 0 }, "oak_boss", "visible").cell,
    ["BELONGABLE", "STATS"]
  );
  const room = getIdentifierAndComponents(world, "oakRoom", ["VIEWABLE"])!;
  expect(sceneMusic(world).backing).toBeUndefined();
  room.VIEWABLE.active = true;
  expect(sceneMusic(world).backing).toBe("oakBoss");
  expect(sceneMusic(world).houses).toBeUndefined();
  oak.BELONGABLE.faction = "wild";
  expect(sceneMusic(world)).toMatchObject({ backing: "oakBoss", houses: 1 });
  oak.STATS.hp = 0;
  expect(sceneMusic(world).backing).toBeUndefined();
  expect(sceneMusic(world).houses).toBeUndefined();
});

it("plays the fort piano throughout the worm cave before, during and after the fight", () => {
  const { world, hero } = arena("LEVEL_ISLAND");
  createCell(world, { x: 0, y: 60 }, "worm_bait", "visible");
  moveEntity(world, hero, { x: 0, y: 3 });
  expect(sceneMusic(world).buildings).toBe(1);
  const worm = createNpc(world, "wormBoss", { x: 0, y: 1 }, "worm_boss");
  expect(sceneMusic(world)).toMatchObject({ backing: "wormBoss", buildings: 1 });
  moveEntity(world, hero, { x: 0, y: 2 });
  expect(sceneMusic(world)).toMatchObject({ backing: "wormBoss", buildings: 1 });
  worm.STATS.hp = 0;
  moveEntity(world, hero, { x: 54, y: 0 });
  expect(sceneMusic(world).backing).toBeUndefined();
  expect(sceneMusic(world).buildings).toBe(1);
  moveEntity(world, hero, { x: 14, y: 7 });
  expect(sceneMusic(world).buildings).toBeUndefined();
});

it("silences the Giant assembly, resumes with the boss piano, and plays the earth piano after victory", () => {
  const { world, hero } = arena("LEVEL_GLACIER");
  const view = entities.createWorld(world, {
    POSITION: { x: 0, y: 0 },
    RENDERABLE: { generation: 0 },
    SEQUENCABLE: { states: {} },
    VIEWABLE: { active: false, priority: 0 },
  });
  setIdentifier(world, view, "glacier_rooms");
  const memory = { current: "start" };
  npcSequence(world, view, "glacierRoomsNpc", memory);
  const small = createNpc(world, "giantBoss", { x: 1, y: 0 });
  registerEntity(world, small);
  expect(sceneMusic(world).backing).toBe("glacier");
  memory.current = "giant";
  expect(sceneMusic(world).backing).toBe("giant");
  disposeEntity(world, small, false, false);
  hero.PLAYER.defeatedUnits.giantBoss = 1;
  const ghost = entities.createWorld(world, {
    POSITION: { x: 1, y: 0 },
    RENDERABLE: { generation: 0 },
    SEQUENCABLE: { states: {} },
    VIEWABLE: { active: false, priority: 0 },
  });
  setIdentifier(world, ghost, "giant_ghost");
  registerEntity(world, ghost);
  npcSequence(world, ghost, "giantRevival", {});
  expect(sceneMusic(world).backing).toBe("giant");
  ghost.IDENTIFIABLE!.name = "giant_ascension";
  const ascension = ghost.SEQUENCABLE.states.npc!;
  ascension.args.step = "rings";
  expect(sceneMusic(world)).toEqual({ backing: "silent", immediateBacking: true, indoors: false });
  ascension.args.step = "build";
  expect(sceneMusic(world)).toEqual({ backing: "silent", immediateBacking: true, indoors: false });
  ascension.args.step = "done";
  const giant = createNpc(world, "giantBoss", { x: 1, y: 0 }, "giant_large");
  giant.BELONGABLE.faction = "hostile";
  registerEntity(world, giant);
  expect(sceneMusic(world)).toMatchObject({ backing: "giant", bossD3: 1 });
  disposeEntity(world, ghost, false, false);
  giant.STATS.hp = 0;
  expect(sceneMusic(world)).toEqual({ backing: "silent", houses: 1, indoors: false });
  disposeEntity(world, giant, false, false);
  hero.PLAYER.defeatedUnits.giantBoss = 3;
  memory.current = "start";
  expect(sceneMusic(restoreSnapshot(createSnapshot(world)))).toEqual({
    backing: "silent", houses: 1, indoors: false,
  });
});

it("selects one piano by the most common distinct building type in sight", () => {
  const { world, level } = arena();
  const cells: string[][] = level.cells;
  const fragment = (
    x: number,
    y: number,
    style: "house" | "fortress_house" | "igloo",
    id?: number
  ) => {
    cells[x][y] = style;
    const { cell } = createCell(world, { x, y }, style, "fog", false);
    const tile = world.assertComponents(cell, ["FOG", "POSITION"]);
    world.addComponentToEntity(tile, "FRAGMENT", {
      structure: id ?? world.getEntityId(tile),
    });
    registerEntity(world, tile);
    return tile;
  };
  const piano = () => {
    const { buildings, houses, igloos } = sceneMusic(world);
    return [houses ?? 0, buildings ?? 0, igloos ?? 0];
  };
  expect(piano()).toEqual([0, 0, 0]);
  const fort = fragment(1, 0, "fortress_house");
  for (const y of [1, 2, 3]) fragment(1, y, "fortress_house", world.getEntityId(fort));
  expect(piano()).toEqual([0, 1, 0]);
  const igloo = fragment(2, 1, "igloo");
  const otherIgloo = fragment(3, 1, "igloo");
  expect(piano()).toEqual([0, 0, 1]);
  const house = fragment(2, 0, "house");
  expect(piano()).toEqual([0, 0, 1]);
  const otherHouse = fragment(3, 0, "house");
  expect(piano()).toEqual([1, 0, 0]);
  otherHouse.FOG.visibility = "hidden";
  house.FOG.visibility = "hidden";
  expect(piano()).toEqual([0, 0, 1]);
  igloo.FOG.visibility = "hidden";
  otherIgloo.FOG.visibility = "hidden";
  expect(piano()).toEqual([0, 1, 0]);
});

it("plays the house piano on a multiplayer replica without terrain cells", () => {
  const { world, hero } = arena();
  const position = { x: 1, y: 0 };
  const { cell } = createCell(world, position, "house", "visible", false);
  registerEntity(world, world.assertComponents(cell, ["POSITION"]));
  assignBuilding(world, position);

  const id = world.getEntityId(hero);
  const view = selectNetworkView(world, id);
  const replica = createReplica();
  replica.world.metadata.localPlayerId = id;
  replica.receive({
    sequence: 1,
    serverTime: world.metadata.elapsed,
    snapshot: createSnapshot(world, view),
    cells: view.sorted,
  });
  expect(sceneMusic(replica.world).houses).toBe(1);
});

it("marks the mix as indoors only while the hero is inside a building", () => {
  const world = createAreaWorld(`
|      |
| ╒╦╦╕ |
| ╠╬╬╣ |
| ╞╪╪╡ |
| └D┴┘ |
|  ♀   |
|      |
`, { legend: { D: "wood_door" } });
  assignBuilding(world, { x: 3, y: 2 });
  const hero = assertHero(world);
  expect(sceneMusic(world).indoors).toBeUndefined();

  step(world, 15);
  trigger(world, "interact");
  holdMove(world, ["up"]);
  advanceUntil(world, () => !!hero.LAYER?.structure, 3000);
  expect(sceneMusic(world)).toMatchObject({ indoors: true, houses: 1 });

  holdMove(world, ["down"]);
  advanceUntil(world, () => !hero.LAYER?.structure, 1000);
  expect(sceneMusic(world).indoors).toBeUndefined();
});
