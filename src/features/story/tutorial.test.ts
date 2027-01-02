import { selectViewable } from "../../engine/players";
import { PLAYER } from "../../engine/components/player";
import { INVENTORY } from "../../engine/components/inventory";
import { ITEM } from "../../engine/components/item";
import { EQUIPPABLE } from "../../engine/components/equippable";
import { collectItem, getLootable } from "../../engine/systems/collect";
import { World } from "../../engine";
import { BEHAVIOUR } from "../../engine/components/behaviour";
import { CLICKABLE } from "../../engine/components/clickable";
import { COLLIDABLE } from "../../engine/components/collidable";
import { IDENTIFIABLE } from "../../engine/components/identifiable";
import { POSITION } from "../../engine/components/position";
import { REVIVABLE } from "../../engine/components/revivable";
import { SEQUENCABLE } from "../../engine/components/sequencable";
import { SPRITE } from "../../engine/components/sprite";
import { STATS } from "../../engine/components/stats";
import { VIEWABLE } from "../../engine/components/viewable";
import { fogVisibility } from "../../engine/components/fog";
import { createHero } from "../../engine/systems/fate";
import { registerEntity } from "../../engine/systems/map";
import { disposeEntity, getCellEntities } from "../../engine/systems/map";
import { getSequence } from "../../engine/systems/sequence";
import { assertIdentifierAndComponents, getPlayerFocus } from "../../engine/utils";
import { leverOff, leverOn } from "../../game/assets/sprites";
import { roomSize, up4Center } from "../../game/levels/tutorial/areas";
import {
  advance,
  advanceUntil,
  assertHero,
  countItems,
  createTestWorld,
  getHero,
  step,
} from "../../testing/harness";
import { teleport } from "../creatures/helpers";
import { interactAsPlayer } from "../doors/helpers";
import { getStep, refresh } from "./helpers";

const setupTutorial = () => {
  const world = createTestWorld({ level: "LEVEL_TUTORIAL" });
  const hero = world.assertComponents(assertHero(world), [STATS]);
  const viewpoint = world
    .getEntities([SEQUENCABLE, VIEWABLE, POSITION])
    .find(
      (entity) => getSequence(world, entity, "npc")?.name === "tutorialNpc"
    )!;
  step(world, 5);
  return { world, hero, viewpoint };
};

const named = (world: World, name: string) =>
  world
    .getEntities([IDENTIFIABLE])
    .filter((entity) => entity[IDENTIFIABLE].name === name);

const enterRoom = (world: World, offsetY: number) => {
  teleport(world, assertHero(world), { x: 0, y: offsetY + 1 });
  refresh(world);
};

const takeWaveKey = (world: World, actor = assertHero(world)) => {
  const key = getLootable(world, { x: 0, y: -3 * roomSize.y }, actor)!;
  expect(collectItem(world, actor, key, "up")).toBe(true);
};

const respawn = (world: World) => {
  advanceUntil(
    world,
    () => !!world.getEntity([REVIVABLE])?.[REVIVABLE].available,
    10000
  );
  advanceUntil(world, () => !!world.metadata.interact.active, 1000);
  interactAsPlayer(world);
};

describe("tutorial rooms", () => {
  it("starts in the first room with its quest", () => {
    const { world, hero, viewpoint } = setupTutorial();

    expect(getStep(world, viewpoint)).toBe("wait");
    expect(viewpoint[POSITION]).toEqual({ x: 0, y: 0 });
    expect(getSequence(world, hero, "quest")?.name).toBe("centerQuest");
  });

  it("reveals the next room and moves the camera there", () => {
    const { world, hero, viewpoint } = setupTutorial();
    expect(named(world, "north1:float").length).toBeGreaterThan(0);

    enterRoom(world, -roomSize.y);
    advanceUntil(world, () => getStep(world, viewpoint) === "wait", 2000);

    expect(viewpoint[POSITION]).toEqual({ x: 0, y: 72 - roomSize.y });
    expect(viewpoint[VIEWABLE].active).toBe(true);
    expect(named(world, "north1:float")).toHaveLength(0);
    expect(getSequence(world, hero, "quest")?.name).toBe("north1Quest");
  });

  it("starts the waves only after taking the iron key", () => {
    const { world, viewpoint } = setupTutorial();

    enterRoom(world, -roomSize.y * 3);
    advance(world, 1500);
    expect(named(world, "north3:barrier")).toHaveLength(0);
    expect(named(world, "north3:spawner")).toHaveLength(0);
    takeWaveKey(world);
    advanceUntil(world, () => getStep(world, viewpoint) === "fight", 2000);

    expect(named(world, "north3:blocker")).toHaveLength(2);
    expect(named(world, "north3:barrier").length).toBeGreaterThan(0);
    const spawners = named(world, "north3:spawner");
    expect(spawners).toHaveLength(2);
    spawners.forEach((spawner) =>
      expect(
        world.assertComponents(spawner, [BEHAVIOUR])[BEHAVIOUR].patterns[0].name
      ).toBe("spawner")
    );
  });

  it("opens the arena again once the hero dies in it", () => {
    const { world, hero, viewpoint } = setupTutorial();
    enterRoom(world, -roomSize.y * 3);
    takeWaveKey(world);
    advanceUntil(world, () => getStep(world, viewpoint) === "fight", 2000);

    hero[STATS].hp = 0;
    respawn(world);
    advanceUntil(world, () => getStep(world, viewpoint) === "death", 5000);

    expect(viewpoint[VIEWABLE].active).toBe(false);
    expect(named(world, "north3:blocker")).toHaveLength(0);
    expect(named(world, "north3:barrier")).toHaveLength(0);
    named(world, "north3:spawner").forEach((spawner) =>
      expect(
        world.assertComponents(spawner, [BEHAVIOUR])[BEHAVIOUR].patterns
      ).toEqual([])
    );
  });

  it("follows the hero again after respawning", () => {
    const { world, hero, viewpoint } = setupTutorial();
    enterRoom(world, -roomSize.y * 3);
    takeWaveKey(world);
    advanceUntil(world, () => getStep(world, viewpoint) === "fight", 2000);
    hero[STATS].hp = 0;
    respawn(world);
    advanceUntil(world, () => getStep(world, viewpoint) === "death", 5000);

    advanceUntil(world, () => !!getHero(world), 20000);
    advanceUntil(world, () => getStep(world, viewpoint) === "wait", 5000);

    expect(viewpoint[VIEWABLE].active).toBe(true);
    expect(viewpoint[POSITION]).toEqual({ x: 0, y: 0 });
  });

  it("opens the arena once all waves are defeated", () => {
    const { world, viewpoint } = setupTutorial();
    enterRoom(world, -roomSize.y * 3);
    takeWaveKey(world);
    advanceUntil(world, () => getStep(world, viewpoint) === "fight", 2000);

    named(world, "north3:spawner").forEach((spawner) =>
      disposeEntity(world, spawner)
    );
    advanceUntil(world, () => getStep(world, viewpoint) === "wait", 2000);

    expect(named(world, "north3:blocker")).toHaveLength(0);
    expect(named(world, "north3:barrier")).toHaveLength(0);
  });

  it("opens the shortcut to the first room with the final lever", () => {
    const { world } = setupTutorial();
    const lever = assertIdentifierAndComponents(world, "unlock_lever", [
      CLICKABLE,
      SPRITE,
    ]);
    const shortcut = { x: 0, y: roomSize.y / 2 };
    const isBlocked = () =>
      getCellEntities(world, shortcut).some((entity) => COLLIDABLE in entity);

    expect(lever[SPRITE].id).toBe(leverOff.id);
    expect(isBlocked()).toBe(true);

    lever[CLICKABLE].clicked = true;
    step(world, 5);

    expect(lever[SPRITE].id).toBe(leverOn.id);
    expect(isBlocked()).toBe(false);
  });
});

it("starts a dungeon fight for the arriving teammate and closes its barriers", () => {
  const { world, hero, viewpoint } = setupTutorial();
  world.metadata.warpPlayer = () => {};
  const teammate = createHero(world, hero);
  registerEntity(world, teammate);
  enterRoom(world, -roomSize.y * 3);
  advance(world, 800);
  expect(named(world, "north3:barrier")).toHaveLength(0);
  teleport(world, teammate, { x: 0, y: -roomSize.y * 3 + 1 });
  refresh(world);
  expect(named(world, "north3:barrier")).toHaveLength(0);
  takeWaveKey(world, teammate);
  advanceUntil(world, () => getStep(world, viewpoint) === "fight", 2000);
  expect(
    named(world, "north3:spawner").some(
      (entity) => entity.SPAWNABLE || entity.BEHAVIOUR
    )
  ).toBe(true);
  expect(named(world, "north3:blocker").length).toBeGreaterThan(0);
  expect(named(world, "north3:barrier").length).toBeGreaterThan(0);
});

it("keeps the tutorial starter stick as shared ground loot, without giving teammates swords", () => {
  const { world, hero } = setupTutorial();
  world.metadata.warpPlayer = () => {};
  const teammate = createHero(world, hero);
  registerEntity(world, teammate);
  const source = assertIdentifierAndComponents(world, "wood_one", [INVENTORY]);
  expect(collectItem(world, hero, source)).toBe(true);
  advance(world, 1500);
  const swords = (player: typeof teammate) =>
    player[INVENTORY].items
      .map((id) => world.assertByIdAndComponents(id, [ITEM]))
      .filter((item) => item[ITEM].weapon === "sword");
  expect(swords(teammate)).toHaveLength(0);
  expect(hero[EQUIPPABLE]!.weapon).not.toBe(teammate[EQUIPPABLE].weapon);
  expect(collectItem(world, hero, source)).toBe(false);
  const arriving = createHero(world, hero);
  registerEntity(world, arriving);
  advance(world, 1500);
  expect(swords(arriving)).toHaveLength(0);
  expect(swords(teammate)).toHaveLength(0);
});

it("keeps the single-player starter pickup as one ordinary wooden sword", () => {
  const { world, hero } = setupTutorial();
  const source = assertIdentifierAndComponents(world, "wood_one", [INVENTORY]);
  expect(collectItem(world, hero, source)).toBe(true);
  advance(world, 1500);
  const items = world.assertComponents(hero, [INVENTORY])[INVENTORY].items;
  expect(items).toHaveLength(1);
  expect(world.assertByIdAndComponents(items[0], [ITEM])[ITEM].weapon).toBe(
    "sword"
  );
});

it("keeps dungeon quests stable while teammates occupy different rooms", () => {
  const { world, hero } = setupTutorial();
  world.metadata.warpPlayer = () => {};
  const teammate = createHero(world, hero);
  registerEntity(world, teammate);
  enterRoom(world, -roomSize.y);
  teleport(world, teammate, { x: 0, y: -roomSize.y * 2 + 1 });
  advance(world, 1500);
  const quest = getSequence(world, teammate, "quest");
  expect(quest?.name).toBe("north2Quest");
  expect(getSequence(world, hero, "quest")?.name).toBe("north1Quest");
  advance(world, 2000);
  expect(getSequence(world, teammate, "quest")).toBe(quest);
  const arriving = createHero(world, hero);
  registerEntity(world, arriving);
  teleport(world, arriving, teammate[POSITION]);
  advance(world, 1000);
  expect(getSequence(world, arriving, "quest")?.name).toBe("north2Quest");
  expect(getSequence(world, teammate, "quest")).toBe(quest);
});

it("restarts an interrupted cooperative fight when the party reconnects", () => {
  const { world, hero, viewpoint } = setupTutorial();
  world.metadata.warpPlayer = () => {};
  enterRoom(world, -roomSize.y * 3);
  takeWaveKey(world);
  advanceUntil(world, () => getStep(world, viewpoint) === "fight", 2000);
  hero[PLAYER]!.connected = false;
  advanceUntil(world, () => getStep(world, viewpoint) === "wait", 2000);
  hero[PLAYER]!.connected = true;
  advanceUntil(world, () => getStep(world, viewpoint) === "fight", 2000);
  expect(
    named(world, "north3:spawner").some(
      (spawner) => spawner[BEHAVIOUR]?.patterns[0]?.name === "spawner"
    )
  ).toBe(true);
});

it("reveals the optional pond when another teammate has already cleared a later room", () => {
  const { world, hero, viewpoint } = setupTutorial();
  world.metadata.warpPlayer = () => {};
  enterRoom(world, -roomSize.y * 3);
  takeWaveKey(world);
  advanceUntil(world, () => getStep(world, viewpoint) === "fight", 2000);
  named(world, "north3:spawner").forEach((spawner) =>
    disposeEntity(world, spawner)
  );
  advanceUntil(world, () => getStep(world, viewpoint) === "wait", 2000);
  const teammate = createHero(world, hero);
  registerEntity(world, teammate);
  teleport(world, teammate, { x: roomSize.x, y: -roomSize.y * 2 });
  const cover = named(world, "north2east1:float")[0];
  expect(fogVisibility(world, cover, hero)).toBe("fog");
  advanceUntil(world, () => fogVisibility(world, cover, teammate) === "hidden", 2000);
  expect(fogVisibility(world, cover, hero)).toBe("fog");
  expect(teammate.PLAYER.interface?.camera).toBeDefined();
  expect(teammate.PLAYER.interface?.camera).not.toBe(hero.PLAYER!.interface?.camera);
  expect(teammate.PLAYER.explored?.LEVEL_TUTORIAL?.rooms.north3).toBeUndefined();
  expect(getSequence(world, teammate, "quest")?.name).toBe("north2East1Quest");
  const quest = getSequence(world, teammate, "quest");
  advance(world, 1000);
  expect(getSequence(world, teammate, "quest")).toBe(quest);
});

it("keeps dungeon cameras in each player's own room", () => {
  const { world, hero } = setupTutorial();
  world.metadata.warpPlayer = () => {};
  const teammate = createHero(world, hero);
  registerEntity(world, teammate);
  teleport(world, hero, { x: 0, y: -roomSize.y });
  teleport(world, teammate, { x: 0, y: 0 });
  advance(world, 1000);
  const cameras = world.getEntities([VIEWABLE, POSITION]);
  const first = selectViewable(cameras, world, world.getEntityId(hero));
  const second = selectViewable(cameras, world, world.getEntityId(teammate));
  expect(first).not.toBe(second);
  expect(first?.[POSITION]).toEqual({ x: 0, y: 72 - roomSize.y });
  expect(second?.[POSITION]).toEqual({ x: 0, y: 0 });
});

it("transfers the Dungeon spawn key to only the first collector", () => {
  const { world, hero } = setupTutorial();
  world.metadata.warpPlayer = () => {};
  const second = createHero(world, hero);
  registerEntity(world, second);
  const drop = assertIdentifierAndComponents(world, "spawn_key", [INVENTORY, POSITION]);
  const position = { ...drop.POSITION };
  const key = { consume: "key", material: "iron" } as const;
  expect(getLootable(world, position, second)).toBe(drop);
  expect(collectItem(world, hero, drop)).toBe(true);
  expect(collectItem(world, second, drop)).toBe(false);
  advance(world, 800);
  expect(getLootable(world, position, second)).toBeUndefined();
  expect(countItems(world, world.assertComponents(hero, [INVENTORY]), key)).toBe(1);
  expect(countItems(world, world.assertComponents(second, [INVENTORY]), key)).toBe(0);
});

it.each([1, 2])("waits for proximity before sealing the bandit arena with %i players", count => {
  const { world, hero, viewpoint } = setupTutorial();
  if (count === 2) world.metadata.warpPlayer = () => {};
  const visitor = count === 2 ? createHero(world, hero) : hero;
  if (visitor !== hero) registerEntity(world, visitor);
  const boss = world.getEntities(["NPC", "BEHAVIOUR", "TOOLTIP", "STATS"])
    .find(e => e.NPC.type === "tutorialBoss")!;
  const entrance = { x: 0, y: up4Center.y + 6 };
  teleport(world, hero, entrance);
  advance(world, 1500);
  expect(named(world, "north4:barrier")).toHaveLength(0);
  expect(getCellEntities(world, up4Center).some(e => e.SPRITE?.id === "enemy_spawner")).toBe(false);
  expect(boss.TOOLTIP.idle?.id).toMatch(/whistle/);
  teleport(world, visitor, { x: 0, y: up4Center.y + 2 });
  advanceUntil(world, () => getStep(world, viewpoint) === "fight", 2000);
  expect(named(world, "north4:barrier").length).toBeGreaterThan(0);
  expect(named(world, "north4:spawner")).toHaveLength(0);
  expect(boss.BEHAVIOUR.patterns.some(p => p.name === "bandit_camp" && p.memory.engaged)).toBe(true);
  boss.STATS.hp = 0;
  advanceUntil(world, () => named(world, "north4:barrier").length === 0);
  expect(named(world, "north4:blocker")).toHaveLength(0);
  advanceUntil(world, () => world.getEntities(["LOOTABLE", "POSITION", "INVENTORY"]).some(e =>
    e.POSITION.y < 30 && e.POSITION.y > 18 &&
    countItems(world, e, { consume: "key", material: "iron" }) > 0));
});

it.each(["fruit_chest", "potion_chest"])("lets just one player take the key from %s", name => {
  const { world, hero } = setupTutorial();
  world.metadata.warpPlayer = () => {};
  const second = createHero(world, hero);
  registerEntity(world, second);
  const chest = assertIdentifierAndComponents(world, name, [INVENTORY, STATS]);
  const key = chest.INVENTORY.items.find(id => world.getEntityById(id)?.ITEM?.consume === "key")!;
  chest.STATS.hp = 0;
  advance(world, 3000);
  const item = world.assertByIdAndComponents(key, [ITEM]);
  const ground = world.assertByIdAndComponents(item.ITEM.carrier, ["LOOTABLE", POSITION]);
  expect(ground.LOOTABLE.personal).toBeUndefined();
  expect(collectItem(world, second, ground, "right", key)).toBe(true);
  expect(collectItem(world, hero, ground, "left", key)).toBe(false);
  advance(world, 800);
  expect(countItems(world, second, { consume: "key", material: item.ITEM.material })).toBe(1);
});

it("keeps separate room objectives after one player unlocks the shared exit", () => {
  const { world, hero } = setupTutorial();
  world.metadata.warpPlayer = () => {};
  const second = createHero(world, hero);
  registerEntity(world, second);
  const firstDoor = assertIdentifierAndComponents(world, "center:door", ["LOCKABLE"]);
  firstDoor.LOCKABLE.locked = false;
  teleport(world, second, { x: 0, y: -roomSize.y * 3 + 4 });
  advance(world, 800);
  expect(getPlayerFocus(world, hero)?.FOCUSABLE.target).toBe(world.getEntityId(firstDoor));
  const waveTarget = getPlayerFocus(world, second)?.FOCUSABLE.target;
  expect(world.assertByIdAndComponents(waveTarget, [INVENTORY]).INVENTORY.items
    .some(id => world.getEntityById(id)?.ITEM?.consume === "key")).toBe(true);
  teleport(world, second, { x: 0, y: up4Center.y + 6 });
  advance(world, 800);
  const boss = getPlayerFocus(world, second)?.FOCUSABLE.target;
  expect(world.getEntityById(boss)?.NPC?.type).toBe("tutorialBoss");
  expect(getPlayerFocus(world, hero)?.FOCUSABLE.target).toBe(world.getEntityId(firstDoor));
});
