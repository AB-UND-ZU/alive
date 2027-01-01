import { connectLocal } from "../protocol/memory";
import { requestAction } from "../playerInput";
import { systemsFrame } from "../../renderers/interface/clock";
import { restoreUpgradedSave } from "../../testing/saves";
import {
  act,
  advance,
  advanceUntil,
  assertHero,
  createAreaWorld,
  createTestWorld,
  face,
  findInArea,
  giveItems,
  step,
  trigger,
  walk,
} from "../../testing/harness";
import { frameWidth, getItemSprite } from "../../game/assets/utils";
import { worldLoading } from "../../game/assets/loading";
import { resolveSprite } from "../../game/assets/spriteIds";
import { RESTORABLE } from "../components/restorable";
import { closePopup } from "./popup";
import { POPUP } from "../components/popup";
import { POSITION } from "../components/position";
import { PLAYER } from "../components/player";
import { MOVABLE } from "../components/movable";
import { getTab, getTabSelections, getVerticalIndex, isInPopup } from "./popup";
import { getSequence } from "./sequence";
import { createShop } from "../../features/workstations/helpers";
import { presentations } from "../presentation";
import { assertIdentifier } from "../utils";
import { STATS } from "../components/stats";
import { INVENTORY } from "../components/inventory";
import { AFFECTABLE } from "../components/affectable";
import { LIQUID } from "../components/liquid";
import { TOOLTIP } from "../components/tooltip";
import { createBubble } from "./water";
import { populateItems } from "../../bindings/creation";
import { World } from "../ecs";
import { TypedEntity } from "../entities";
import { playedSounds, resetPlayedSounds } from "../../testing/env";
import {
  createSave,
  restoreSavedWorld,
  getSaveSummaries,
  getSummary,
  saveVersion,
  SaveSummary,
  setSaveSummaries,
} from "../../game/saves";
import { LIGHT } from "../components/light";
import { createSnapshot, restoreSnapshot } from "../snapshot";
import { createSystems, preloadLevel } from "../ecs";

// ♀ hero, Π continue portal of the main menu
const area = `
|         |
| ♀     Π |
|         |
`;

const portal = findInArea(area, "Π");

// ~ shallow water
const water = `
|       |
| ♀  ~  |
|       |
`;

const createSummary = (summary: Partial<SaveSummary>): SaveSummary => ({
  id: summary.name || "",
  name: "",
  version: saveVersion,
  level: "LEVEL_TUTORIAL",
  classKey: "rogue",
  hairColor: "",
  heroLevel: 1,
  items: [],
  playtime: 0,
  kills: 0,
  deaths: 0,
  ...summary,
});

const openSaves = () => {
  const world = createAreaWorld(area);
  const hero = assertHero(world);
  walk(world, "right", 5);
  step(world, 15);

  trigger(world, "interact");
  advanceUntil(world, () => !!isInPopup(world, hero), 1000);
  step(world, 30);

  const popup = world.getEntityById(hero[PLAYER].popup) as TypedEntity<
    "POPUP" | "POSITION"
  >;

  return { world, hero, popup };
};

const confirm = (world: World, outcome: () => boolean) => {
  resetPlayedSounds();
  trigger(world, "right");
  advanceUntil(world, outcome, 1000);
};

const resumeLocalSave = (saved: World) => {
  const world = restoreSavedWorld(createSave(saved));
  world.metadata.initial = false;
  world.metadata.headless = true;
  createSystems(world);
  preloadLevel(world);
  return connectLocal(world);
};

it("redraws an interaction prompt that was already extended in a solo save", () => {
  const saved = createAreaWorld(area);
  createShop(saved, { x: 2, y: 1 }, { tabs: ["buy"] });
  step(saved, 30);
  const id = saved.metadata.interact.active!;
  const sequence = saved.assertByIdAndComponents(id, ["SEQUENCABLE"]).SEQUENCABLE.states.interact!;
  expect(sequence.args.generation).toBeGreaterThan(1);
  delete sequence.initialArgs;
  delete sequence.started;
  const client = resumeLocalSave(saved);
  try {
    for (let frame = 0; frame < 20; frame++) client.render(systemsFrame);
    expect(presentations.get(client.world)?.get(id)?.interact.particles["cell-0"]).toBeDefined();
    const hero = assertHero(client.world);
    requestAction(client.world, hero, { kind: "interact" });
    for (let frame = 0; frame < 20; frame++) client.render(systemsFrame);
    expect(hero.PLAYER.popup).toBe(id);
  } finally { client.close(); }
});

it("rebuilds the visible aura of a totem from a solo save", () => {
  const saved = createAreaWorld(area, { size: 32 });
  giveItems(saved, assertHero(saved), [
    { skill: "totem", material: "wood", amount: 1 },
    { stackable: "charge", amount: 2 },
  ]);
  face(saved, "right");
  act(saved, "skill");
  step(saved, 4);
  const totem = saved.getEntities(["SEQUENCABLE", "CASTABLE"]).find(
    entity => entity.SEQUENCABLE.states.aura?.name === "totemAura"
  )!;
  const id = saved.getEntityId(totem);
  const aura = totem.SEQUENCABLE.states.aura!;
  expect(aura.args.memory?.circle.length).toBeGreaterThan(0);
  delete aura.initialArgs;
  delete aura.started;
  const client = resumeLocalSave(saved);
  try {
    for (let frame = 0; frame < 10; frame++) client.render(systemsFrame);
    const particles = presentations.get(client.world)?.get(id)?.aura.particles;
    expect(Object.keys(particles ?? {}).some(key => key.startsWith("aura-"))).toBe(true);
  } finally { client.close(); }
});

it("draws discovery hints from a solo save without peer animation metadata", () => {
  const saved = createTestWorld({ level: "LEVEL_TUTORIAL" });
  advance(saved, 1000);
  const hint = saved.getEntities(["SEQUENCABLE", "POSITION"]).find(
    entity => entity.SEQUENCABLE.states.discovery
  )!;
  const id = saved.getEntityId(hint);
  const sequence = hint.SEQUENCABLE.states.discovery!;
  delete sequence.initialArgs;
  delete sequence.started;
  const client = resumeLocalSave(saved);
  try {
    client.render(systemsFrame);
    const discovery = presentations.get(client.world)?.get(id)?.discovery;
    expect(discovery?.args.idle).toEqual(sequence.args.idle);
    expect(discovery?.particles.discovery).toBeDefined();
  } finally { client.close(); }
});

it.each([true, false])("resumes the saved dialog on a fresh local clock (legacy %s)", legacy => {
  const saved = createAreaWorld(area);
  advance(saved, 2500);
  act(saved, "gear");
  step(saved, 12);
  const popup = saved.assertByIdAndComponents(assertHero(saved).PLAYER.popup, [POPUP]);
  const id = saved.getEntityId(popup);
  const sequence = getSequence(saved, popup, "popup")!;
  if (legacy) {
    delete popup.POPUP.owner;
    delete sequence.initialArgs;
    delete sequence.started;
  }
  const client = resumeLocalSave(saved);
  try {
    client.render(systemsFrame);
    const dialog = presentations.get(client.world)?.get(id)?.popup;
    // Subtracting two clocks can round a few trillionths of a millisecond.
    expect(dialog!.elapsed - sequence.elapsed).toBeGreaterThanOrEqual(-1e-9);
    expect(Object.keys(dialog!.particles).length).toBeGreaterThan(0);
  } finally { client.close(); }
});

describe("continue portal", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
    setSaveSummaries([]);
  });

  it("selects a row locally and confirms the selected save on the memory host", () => {
    setSaveSummaries([createSummary({ name: "a" }), createSummary({ name: "b" })]);
    const { world, popup } = openSaves();
    const selected = getSaveSummaries()[1];
    const erase = jest.fn();
    world.metadata.eraseGame = erase;
    const client = connectLocal(world);
    try {
      const hero = assertHero(client.world);
      const view = client.world.assertByIdAndComponents(hero.PLAYER.popup!, [POPUP]);
      for (let i = 0; i < 15; i++) client.render(systemsFrame);
      requestAction(client.world, hero, { kind: "content", index: 1, offset: 0 });
      expect(getVerticalIndex(client.world, view)).toBe(1);
      expect(getVerticalIndex(world, popup)).toBe(0);
      requestAction(client.world, hero, { kind: "left" });
      for (let i = 0; i < 15; i++) client.render(systemsFrame);
      expect(getTabSelections(world, popup)).toEqual([1]);
      expect(erase).not.toHaveBeenCalled();
      requestAction(client.world, hero, { kind: "right" });
      for (let i = 0; i < 50; i++) client.render(systemsFrame);
      expect(erase).toHaveBeenCalledWith(selected.id);
      expect(getTabSelections(client.world, view)).toEqual([]);
    } finally { client.close(); }
  });

  it("keeps applying frames while a portal holds the traveler’s movement", () => {
    const save = createSummary({ name: "test" });
    setSaveSummaries([save]);
    const { world } = openSaves();
    const load = jest.fn();
    world.metadata.loadGame = load;
    const commands: string[] = [];
    const client = connectLocal(world, (direction, data) => {
      if (direction === "client") commands.push(JSON.parse(data).type);
    });
    try {
      const hero = assertHero(client.world);
      requestAction(client.world, hero, { kind: "right" });
      let inTransit = false;
      for (let i = 0; i < 150 && !load.mock.calls.length; i++) {
        client.render(systemsFrame);
        if (!hero.MOVABLE) inTransit = true;
      }
      expect(inTransit).toBe(true);
      expect(load).toHaveBeenCalledWith(save.id);
      expect(hero.MOVABLE).toBeDefined();
      expect(commands).not.toContain("resync");
      expect(commands.at(-1)).toBe("applied");
    } finally { client.close(); }
  });

  it("lists saves to choose from", () => {
    setSaveSummaries([
      createSummary({ name: "20261011-151323" }),
      createSummary({ name: "20261106-090000" }),
    ]);
    const { world, popup } = openSaves();

    expect(popup[POSITION]).toEqual(portal);
    expect(getTab(world, popup)).toBe("load");

    trigger(world, "down");
    advanceUntil(world, () => getVerticalIndex(world, popup) === 1, 1000);
    trigger(world, "down");
    step(world, 15);
    expect(getVerticalIndex(world, popup)).toBe(1);
  });

  it("shows the tamed pet with its own markings in the rightmost item slot", () => {
    const savedWorld = createAreaWorld("| ♀P |", { legend: { P: "pet" } });
    const pet = savedWorld.getEntities(["TAMEABLE", "SPRITE"])[0];
    const save = () => getSummary(createSave(savedWorld));
    expect(save().pet).toBeUndefined();

    const hero = assertHero(savedWorld);
    pet.TAMEABLE.owner = savedWorld.getEntityId(hero);
    giveItems(savedWorld, hero, [{ offhand: "shield", material: "gold", amount: 1 }]);
    const summary = save();
    expect(summary.pet).toEqual(pet.SPRITE);
    setSaveSummaries([summary]);
    const { world } = openSaves();
    const lastSlot = (frameWidth - 3) / 2;
    const particles = world.getEntities(["PARTICLE", "SPRITE"]);
    const slotLayers = (column: number, length: number) => particles
      .filter(particle => particle.PARTICLE.offsetX === column)
      .map(particle => resolveSprite(particle.SPRITE).layers.slice(-length));
    const petLayers = resolveSprite(pet.SPRITE).layers;
    const shield = getItemSprite({ offhand: "shield", material: "gold" }, "display");
    expect(slotLayers(lastSlot, petLayers.length)).toContainEqual(petLayers);
    expect(slotLayers(lastSlot - 1, shield.layers.length)).toContainEqual(shield.layers);
  });

  it("stores load state in Restorable and preserves the confirmed ID in snapshots", () => {
    setSaveSummaries([createSummary({ name: "a" })]);
    const { world, hero, popup } = openSaves();
    act(world, "left");
    const restorable = world.assertComponents(popup, [RESTORABLE])[RESTORABLE];
    expect(restorable.saveId).toBe("a");
    expect(restorable.saves).toBe(getSaveSummaries());
    const args = getSequence(world, popup, "popup")!.args;
    expect(args).not.toHaveProperty("saves");
    expect(args).not.toHaveProperty("saveId");
    const restored = restoreSnapshot(createSnapshot(world));
    expect(
      restored.assertByIdAndComponents(world.getEntityId(popup), [RESTORABLE])[
        RESTORABLE
      ].saveId
    ).toBe("a");
    act(world, "left");
    expect(restorable.saveId).toBeUndefined();
    act(world, "left");
    closePopup(world, hero, popup);
    expect(restorable.saveId).toBeUndefined();
  });

  it("initializes Restorable when upgrading an older load dialog", () => {
    setSaveSummaries([createSummary({ name: "a" })]);
    const { world, hero, popup } = openSaves();
    closePopup(world, hero, popup);
    step(world);
    world.removeComponentFromEntity(
      world.assertComponents(popup, [RESTORABLE]),
      RESTORABLE,
      false
    );
    const loaded = restoreUpgradedSave(createSave(world));
    expect(loaded.assertById(world.getEntityId(popup))[RESTORABLE]).toBeDefined();
  });

  it("keeps the portal closed without saves", () => {
    const world = createAreaWorld(area);
    const continuePortal = assertIdentifier(world, "continue_portal");

    expect(continuePortal[POPUP]).toBeUndefined();
    expect(continuePortal[TOOLTIP]?.override).toBe("hidden");
    expect(getSequence(world, continuePortal, "vortex")).toBeUndefined();
    expect(getSequence(world, continuePortal, "discovery")).toBeUndefined();
  });

  it("opens the menu's continue portal while there are saves", () => {
    const world = createTestWorld();
    advance(world, 1000);
    const continuePortal = assertIdentifier(world, "continue_portal");
    expect(continuePortal[POPUP]).toBeUndefined();

    setSaveSummaries([createSummary({ name: "20261011-151323" })]);
    advance(world, 1000);
    expect(continuePortal[POPUP]?.tabs).toEqual(["load"]);
    expect(continuePortal[TOOLTIP]?.override).toBeUndefined();
    expect(getSequence(world, continuePortal, "vortex")).toBeDefined();

    setSaveSummaries([]);
    advance(world, 1000);
    expect(continuePortal[POPUP]).toBeUndefined();
    expect(getSequence(world, continuePortal, "vortex")).toBeUndefined();
  });

  it("asks before erasing a save and can go back", () => {
    setSaveSummaries([
      createSummary({ name: "20261011-151323" }),
      createSummary({ name: "20261106-090000" }),
    ]);
    const { world, popup } = openSaves();
    const eraseGame = jest.fn();
    world.metadata.eraseGame = eraseGame;

    trigger(world, "down");
    advanceUntil(world, () => getVerticalIndex(world, popup) === 1, 1000);
    trigger(world, "left");
    advanceUntil(
      world,
      () => getTabSelections(world, popup).length === 1,
      1000
    );
    expect(getTabSelections(world, popup)).toEqual([1]);

    trigger(world, "left");
    advanceUntil(
      world,
      () => getTabSelections(world, popup).length === 0,
      1000
    );
    expect(getVerticalIndex(world, popup)).toBe(1);
    expect(eraseGame).not.toHaveBeenCalled();
    expect(getSaveSummaries()).toHaveLength(2);
  });

  it("keeps erase disabled while allowing a preview to load the selected save", () => {
    const save = createSummary({ name: "20261106-090000" });
    setSaveSummaries([save]);
    const { world, popup } = openSaves();
    world.metadata.readOnlySaves = true;
    act(world, "left");
    expect(getTabSelections(world, popup)).toEqual([]);
    expect(getSaveSummaries()).toEqual([save]);
    const loadGame = jest.fn();
    world.metadata.loadGame = loadGame;
    trigger(world, "right");
    advanceUntil(world, () => loadGame.mock.calls.length > 0, 5000);
    expect(loadGame).toHaveBeenCalledWith(save.id);
  });

  it("erases the selected save after confirming", () => {
    setSaveSummaries([
      createSummary({ name: "20261011-151323" }),
      createSummary({ name: "20261106-090000" }),
    ]);
    const { world, hero, popup } = openSaves();
    const eraseGame = jest.fn();
    world.metadata.eraseGame = eraseGame;

    trigger(world, "left");
    advanceUntil(
      world,
      () => getTabSelections(world, popup).length === 1,
      1000
    );
    confirm(world, () => getSaveSummaries().length === 1);

    expect(eraseGame).toHaveBeenCalledWith("20261106-090000");
    expect(getSaveSummaries().map((save) => save.name)).toEqual([
      "20261011-151323",
    ]);
    expect(getTabSelections(world, popup)).toEqual([]);
    expect(hero[MOVABLE]).toBeDefined();
  });

  it("bounds the row immediately after erasing the last listed save", () => {
    setSaveSummaries([
      createSummary({ name: "a" }),
      createSummary({ name: "b" }),
    ]);
    const { world, popup } = openSaves();
    act(world, "down");
    act(world, "left");
    act(world, "right");
    expect(getSaveSummaries().map((save) => save.id)).toEqual(["b"]);
    expect(getVerticalIndex(world, popup)).toBe(0);
  });

  it("erases the confirmed save even if a newer save changes its row", () => {
    const original = createSummary({ name: "a" });
    setSaveSummaries([original]);
    const { world } = openSaves();
    const eraseGame = jest.fn();
    world.metadata.eraseGame = eraseGame;
    act(world, "left");
    setSaveSummaries([original, createSummary({ name: "b" })]);
    act(world, "right");
    expect(eraseGame).toHaveBeenCalledWith("a");
    expect(getSaveSummaries().map((save) => save.id)).toEqual(["b"]);
  });

  it("cancels erase confirmation if its save disappears", () => {
    const original = createSummary({ name: "b" });
    setSaveSummaries([original, createSummary({ name: "a" })]);
    const { world, popup } = openSaves();
    const eraseGame = jest.fn();
    world.metadata.eraseGame = eraseGame;
    act(world, "left");
    setSaveSummaries([createSummary({ name: "a" })]);
    step(world);
    expect(getTabSelections(world, popup)).toEqual([]);
    expect(eraseGame).not.toHaveBeenCalled();
  });

  it.each([undefined, "LEVEL_UNKNOWN"])(
    "loads a save when its summary has an unavailable level (%s)",
    (level) => {
      const save = createSummary({
        name: "20261106-090000",
        level: level as SaveSummary["level"],
      });
      setSaveSummaries([save]);
      const { world, hero } = openSaves();
      const loadGame = jest.fn();
      const setLoading = jest.fn();
      world.metadata.loadGame = loadGame;
      world.metadata.setLoading = setLoading;

      confirm(world, () => !hero[MOVABLE]);
      expect(setLoading).toHaveBeenCalledWith(worldLoading("save"));
      advanceUntil(world, () => loadGame.mock.calls.length > 0, 5000);

      expect(loadGame).toHaveBeenCalledWith(save.id);
    }
  );

  it("denies a newer save even when its level is unavailable", () => {
    setSaveSummaries([
      createSummary({
        name: "newer",
        version: "99.0.0",
        level: "LEVEL_FUTURE" as SaveSummary["level"],
      }),
    ]);
    const { world, hero } = openSaves();

    confirm(world, () => playedSounds.includes("deny"));

    expect(hero[MOVABLE]).toBeDefined();
  });

  it("steps into the portal and loads the selected save, latest first", () => {
    setSaveSummaries([
      createSummary({ name: "20261011-151323" }),
      createSummary({ name: "20261106-090000" }),
    ]);
    const { world, hero, popup } = openSaves();
    const loadGame = jest.fn();
    world.metadata.loadGame = loadGame;

    trigger(world, "down");
    advanceUntil(world, () => getVerticalIndex(world, popup) === 1, 1000);
    confirm(world, () => !hero[MOVABLE]);

    expect(hero[POSITION]).toEqual(portal);

    advance(world, 2400);
    expect(getSequence(world, hero, "vision")).toBeUndefined();
    expect(hero[MOVABLE]).toBeUndefined();
    expect(loadGame).not.toHaveBeenCalled();
    advance(world, 1100);

    expect(loadGame).toHaveBeenCalledTimes(1);
    expect(loadGame).toHaveBeenCalledWith("20261011-151323");
    expect(popup[POPUP].tabs).toEqual(["load"]);
  });

  it("loads a hero with all stats without replaying received stats", () => {
    const saved = createAreaWorld(area);
    const savedHero = saved.assertComponents(assertHero(saved), [
      STATS,
      PLAYER,
    ]);
    savedHero[STATS] = {
      ...savedHero[STATS],
      maxHp: 30,
      hp: 25,
      maxMp: 10,
      mp: 5,
    };
    // damage over time received before saving
    saved.assertComponents(savedHero, [AFFECTABLE])[AFFECTABLE].dot = 10;
    savedHero[PLAYER].receivedStats = {
      ...savedHero[PLAYER].receivedStats,
      hp: 20,
      maxHp: 20,
      mp: 5,
    };

    const world = restoreSnapshot(createSnapshot(saved));
    resetPlayedSounds();
    createSystems(world);
    preloadLevel(world);
    jest.advanceTimersByTime(2000);
    advance(world, 3000);

    const hero = world.assertComponents(assertHero(world), [STATS]);
    expect(hero[STATS]).toMatchObject({ maxHp: 30, hp: 25, mp: 5 });
    expect(playedSounds).not.toContain("pickup");
    expect(playedSounds).not.toContain("magic");
  });

  it("keeps stats of equipment when loading", () => {
    const saved = createAreaWorld(area);
    const savedHero = saved.assertComponents(assertHero(saved), [
      STATS,
      INVENTORY,
      POSITION,
    ]);
    const baseMaxHp = savedHero[STATS].maxHp;
    populateItems(saved, savedHero, [
      { accessory: "amulet", material: "iron", amount: 1, bound: true },
    ]);
    advance(saved, 1000);
    const { maxHp } = savedHero[STATS];

    const world = restoreSnapshot(createSnapshot(saved));
    createSystems(world);
    preloadLevel(world);
    jest.advanceTimersByTime(2000);
    advance(world, 1000);

    expect(maxHp).toBeGreaterThan(baseMaxHp);
    expect(
      world.assertComponents(assertHero(world), [STATS])[STATS].maxHp
    ).toBe(maxHp);
  });

  it("bursts bubbles of a loaded world", () => {
    const saved = createAreaWorld(water);
    createBubble(saved, findInArea(water, "~"), "water");
    advance(saved, 2000);
    createBubble(saved, findInArea(water, "~"), "water");
    step(saved);
    expect(saved.getEntities([LIQUID])).toHaveLength(1);

    const world = restoreSnapshot(createSnapshot(saved));
    createSystems(world);
    preloadLevel(world);
    advance(world, 2000);

    expect(world.getEntities([LIQUID])).toHaveLength(0);
  });

  it("restores vision and movement exactly as saved", () => {
    const saved = createAreaWorld(area);
    advance(saved, 3000);
    const savedHero = saved.assertComponents(assertHero(saved), [LIGHT]);

    // light set by a level instead of hero's vision, e.g. in dungeon rooms
    savedHero[LIGHT] = { ...savedHero[LIGHT], visibility: 23, brightness: 23 };
    advance(saved, 1000);
    expect(savedHero[LIGHT].visibility).toBe(23);

    const world = restoreSnapshot(createSnapshot(saved));
    createSystems(world);
    preloadLevel(world);
    const hero = world.assertComponents(assertHero(world), [LIGHT]);

    expect(hero[LIGHT]).toEqual(savedHero[LIGHT]);
    expect(hero[MOVABLE]).toBeDefined();

    advance(world, 1000);
    expect(getSequence(world, hero, "vision")).toBeUndefined();
    expect(hero[LIGHT]).toEqual(savedHero[LIGHT]);
  });
});
