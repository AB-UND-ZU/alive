import { colors } from "../../game/assets/colors";
import { serialize, deserialize } from "v8";
import { savePages } from "../journal";
import { restoreGraphs, SaveSegment } from "../saveGraph";
import { portalDuration, portalLight } from "../../game/assets/warp";
import { systemsFrame } from "../../renderers/interface/clock";
import { recordDefeat } from "../systems/cooperation";
import { openPopup } from "../systems/popup";
import { popupTarget } from "../systems/popupInput";
import { sendHostCommand } from "../../testing/hostCommands";
import { createCell } from "../../bindings/creation";
import { moveEntity, getCellEntities, registerEntity } from "../systems/map";
import { selectViewable } from "../players";
import { getIdentifier } from "../utils";
import { INVENTORY } from "../components/inventory";
import { SPAWNABLE } from "../components/spawnable";
import { hasUnlock } from "../../game/unlocks";
import { lifetime } from "../simulation";
import { createHost } from "./host";
import { LEVEL, LevelName } from "../components/level";
import { PLAYER } from "../components/player";
import { POPUP } from "../components/popup";
import { WARPABLE } from "../components/warpable";
import { STATS } from "../components/stats";
import { POSITION } from "../components/position";
import { EQUIPPABLE } from "../components/equippable";
import { ITEM } from "../components/item";
import { petKnockout } from "../systems/petCare";
import { getEntityVision } from "../systems/visibility";
import { initiateWarp, openDoor } from "../systems/trigger";
import { levelConfig } from "../../game/levels";
import { seedRandom } from "../../testing/env";
import { countItems, giveItems, getItems } from "../../testing/harness";
import { getEntityGeneration } from "../systems/renderer";
import { createReplica } from "./replica";

type Host = ReturnType<typeof createHost>;
const player = (host: Host, account: string) =>
  host
    .worldFor(account)!
    .assertByIdAndComponents(host.actorId(account), [
      PLAYER,
      STATS,
      POSITION,
      EQUIPPABLE,
      INVENTORY,
      SPAWNABLE,
    ]);
const menuPortal = (host: Host) => host.world
  .getEntities([WARPABLE, POPUP, POSITION])
  .find((portal) => portal[POPUP].tabs.includes("warp"))!;

const selectDestination = (portal: ReturnType<typeof menuPortal>, level: LevelName) => {
  portal[POPUP].horizontalIndex = portal[POPUP].tabs.indexOf("warp");
  portal[POPUP].verticalIndezes[portal[POPUP].horizontalIndex] =
    levelConfig[level].mapOffsetY;
};
const warp = (host: Host, account: string, level: LevelName) => {
  const source = menuPortal(host);
  selectDestination(source, level);
  initiateWarp(host.world, source, player(host, account));
  const portal = player(host, account).SEQUENCABLE!.states.portal!;
  portal.elapsed = portalDuration;
  host.step();
};

it("transfers one character through a native portal while another remains in the multiplayer menu", () => {
  const host = createHost();
  host.join("first");
  host.join("second");
  const second = player(host, "second");
  player(host, "first")[PLAYER].defeatedUnits.fireNomad = 1;
  host.identify("first", "Alice", true);
  for (let tick = 0; tick < 70; tick++) host.step();
  const traveler = player(host, "first");
  const brightness = traveler.LIGHT!.brightness;
  const source = menuPortal(host);
  moveEntity(host.world, traveler, { x: source.POSITION.x - 1, y: source.POSITION.y });
  openPopup(host.world, traveler, source, true);
  const view = host.world.assertByIdAndComponents(traveler.PLAYER.popup, [WARPABLE, POPUP, POSITION]);
  selectDestination(view, "LEVEL_TUTORIAL");
  for (let tick = 0; tick < 25; tick++) host.step();
  sendHostCommand(host, "first", { kind: "right", target: popupTarget(host.world, traveler, view) });
  host.step();
  expect(traveler.PLAYER.popup).toBeUndefined();
  expect(traveler.POSITION).toEqual(source.POSITION);
  expect(traveler.MOVABLE).toBeUndefined();
  expect(traveler.SEQUENCABLE?.states.dialog?.args.text.length).toBeGreaterThan(0);
  expect(traveler.LIGHT!.brightness).toBeLessThan(brightness);
  expect(second.MOVABLE).toBeDefined();
  const observed = host.frame("second").snapshot.entities.find(([id]) => id === host.actorId("first"));
  expect(observed?.[1].SEQUENCABLE).toBeDefined();
  expect(observed?.[1].SEQUENCABLE).not.toHaveProperty("states.portal");
  expect(observed?.[1].SEQUENCABLE).not.toHaveProperty("states.dialog");
  expect(observed?.[1].TOOLTIP).toMatchObject({ dialogs: [] });
  expect(observed?.[1].PLAYER).not.toHaveProperty("visitedLevels");
  for (let tick = 1; tick < Math.round(portalDuration / systemsFrame) - 1; tick++) host.step();
  expect(host.worldFor("first")).toBe(host.world);
  expect(traveler.LIGHT).toEqual(portalLight);
  // A late destination packet must not enable movement in the old realm.
  const waiting = createReplica();
  waiting.install(host.frame("first"));
  waiting.render(400);
  expect(waiting.world.assertById(host.actorId("first")).MOVABLE).toBeUndefined();
  waiting.close();
  host.step();
  const arriving = player(host, "first");
  for (const account of ["first", "second"]) {
    const { epoch, commit, elapsed } = host.worldFor(account)!.metadata;
    expect(host.progress).toMatchObject({ epoch, commit });
    expect(elapsed).toBe(account === "first" ? 0 : host.serverTime);
  }
  expect(arriving.MOVABLE).toBeDefined();
  expect(traveler.PLAYER.explored?.LEVEL_MENU).toBeDefined();
  expect(arriving.PLAYER.explored?.LEVEL_MENU).toEqual(traveler.PLAYER.explored?.LEVEL_MENU);
  expect(arriving.PLAYER.sight).not.toBe(traveler.PLAYER.sight);
  expect(arriving.LIGHT).toEqual(portalLight);
  expect(arriving.SEQUENCABLE?.states.vision).toBeDefined();
  expect(host.worldFor("first")!.metadata.gameEntity[LEVEL].name).toBe(
    "LEVEL_TUTORIAL"
  );
  expect(host.worldFor("second")).toBe(host.world);
  expect(player(host, "second")).toBe(second);
  expect(host.world.getEntities([PLAYER])).toEqual([second]);
  expect(player(host, "first")[PLAYER]).toMatchObject({
    accountId: "first",
    username: "Alice",
    admin: true,
  });
  expect(hasUnlock("knight", player(host, "first"))).toBe(true);
  expect(hasUnlock("knight", second)).toBe(false);
  const third = host.join("third");
  expect(
    host.world.assertByIdAndComponents(third, [PLAYER])[PLAYER].accountId
  ).toBe("third");
  warp(host, "second", "LEVEL_TUTORIAL");
  expect(host.worldFor("second")).toBe(host.worldFor("first"));
  expect(host.worldFor("first")!.getEntities([PLAYER])).toHaveLength(2);
  expect(player(host, "second").SEQUENCABLE?.states.vision).toBeDefined();
  for (let tick = 0; tick < 40; tick++) host.step();
});

it("carries equipment, stats, private quick items and an owned pet into another realm", () => {
  const host = createHost();
  host.join("first");
  host.join("second");
  warp(host, "first", "LEVEL_TUTORIAL");
  warp(host, "second", "LEVEL_TUTORIAL");
  const world = host.worldFor("first")!;
  const hero = player(host, "first");
  const teammate = player(host, "second");
  const addPet = (owner: typeof hero) => {
    const pet = world.assertComponents(
      createCell(world, owner.POSITION, "pet", "visible", false).cell,
      ["TAMEABLE", "POSITION", "INVENTORY", "EQUIPPABLE", "STATS", "SPRITE"]
    );
    pet.TAMEABLE.owner = world.getEntityId(owner);
    pet.TAMEABLE.skills = ["attack"];
    pet.STATS.xp = 2;
    giveItems(world, pet, [{ weapon: "sword", material: "iron", amount: 0, bound: true }]);
    registerEntity(world, pet);
    return pet;
  };
  const pet = addPet(hero);
  const ghost = addPet(hero);
  const otherPet = addPet(teammate);
  giveItems(world, hero, [
    { weapon: "sword", material: "iron", amount: 1 },
    { accessory: "torch", material: "gold", amount: 1 },
    { accessory: "boots", material: "iron", amount: 1 },
    { accessory: "amulet", material: "iron", amount: 1 },
    { consume: "potion", material: "wood", stat: "hp", amount: 10 },
  ]);
  for (let tick = 0; tick < 30; tick++) host.step();
  hero[STATS].xp = 23;
  hero[PLAYER].receivedStats.mp = 4;
  hero[PLAYER].quickItems = { "1": { weapon: "sword", material: "iron" } };
  const maxHp = hero[STATS].maxHp;
  const inventory = getItems(world, hero).map(({ carrier, ...item }) => item);
  ghost.STATS.hp = 0;
  petKnockout(world, ghost);
  // A queued native server warp is validated against the current level's exits.
  world.metadata.warpPlayer!(
    world.getEntityId(hero),
    "LEVEL_ISLAND",
    hero.SPAWNABLE.classKey,
    hero.SPAWNABLE.hairColor,
    false
  );
  seedRandom(42);
  host.step();
  const nextWorld = host.worldFor("first")!,
    next = player(host, "first");
  expect(nextWorld.metadata.gameEntity[LEVEL].name).toBe("LEVEL_ISLAND");
  expect(next.SEQUENCABLE?.states.vision?.args.light).toEqual(getEntityVision(nextWorld, next));
  expect(getItems(nextWorld, next).map(({ carrier, ...item }) => item)).toEqual(
    inventory
  );
  expect(
    getItems(nextWorld, next).every(
      (item) => item.carrier === nextWorld.getEntityId(next)
    )
  ).toBe(true);
  expect(
    nextWorld.assertByIdAndComponents(next[EQUIPPABLE].weapon, [ITEM])[ITEM]
      .material
  ).toBe("iron");
  for (let tick = 0; tick < 30; tick++) host.step();
  expect(next[STATS].xp).toBe(23);
  expect(next[PLAYER].receivedStats.mp).toBe(0);
  expect(next[STATS].maxHp).toBe(maxHp);
  expect(next[PLAYER].quickItems).toEqual({
    "1": { weapon: "sword", material: "iron" },
  });
  expect(host.worldFor("second")).toBe(world);
  expect(world.getEntities(["TAMEABLE"])).toEqual([otherPet]);
  const companions = nextWorld.getEntities(["TAMEABLE", "STATS", "SPRITE", "EQUIPPABLE"])
    .filter(entity => entity.TAMEABLE.owner === nextWorld.getEntityId(next));
  expect(companions).toHaveLength(2);
  const companion = companions.find(entity => !entity.TAMEABLE.ghost)!;
  const travelingGhost = companions.find(entity => entity.TAMEABLE.ghost)!;
  expect(travelingGhost.TAMEABLE.ghost?.id).toBe(ghost.TAMEABLE.ghost?.id);
  expect(travelingGhost.MOVABLE?.flying).toBe(true);
  expect(travelingGhost.ATTACKABLE).toBeUndefined();
  expect(companion.TAMEABLE).toMatchObject({ skills: ["attack"], favourites: pet.TAMEABLE.favourites });
  expect(companion.STATS.xp).toBe(2);
  expect(companion.SPRITE.id).toBe(pet.SPRITE.id);
  const sword = nextWorld.assertByIdAndComponents(companion.EQUIPPABLE.weapon, [ITEM]);
  expect(sword.ITEM).toMatchObject({
    carrier: nextWorld.getEntityId(companion), weapon: "sword", bound: true,
  });
  const origin = { ...next.POSITION };
  const checkpoint = getIdentifier(nextWorld, "spawn")!;
  checkpoint.POSITION = { ...getIdentifier(nextWorld, "earth_town")!.POSITION! };
  world.metadata.warpPlayer!(world.getEntityId(teammate), "LEVEL_ISLAND",
    teammate.SPAWNABLE.classKey, teammate.SPAWNABLE.hairColor, false);
  for (let tick = 0; tick < 25; tick++) host.step();
  const arrived = player(host, "second");
  expect(arrived.POSITION).toEqual(origin);
  for (const visitor of [next, arrived]) {
    const focus = nextWorld.assertByIdAndComponents(visitor.PLAYER.interface!.focus, ["FOCUSABLE"]);
    expect(focus.FOCUSABLE.target).toBe(nextWorld.getEntityId(getIdentifier(nextWorld, "spawn_sign")!));
  }
  const restored = createHost(host.save());
  const savedPet = restored.worldFor("first")!.getEntities(["TAMEABLE", "STATS"])
    .find(entity => entity.TAMEABLE.owner === restored.actorId("first"));
  expect(savedPet?.STATS.xp).toBe(2);
  nextWorld.metadata.warpPlayer!(nextWorld.getEntityId(next), "LEVEL_TUTORIAL",
    next.SPAWNABLE.classKey, next.SPAWNABLE.hairColor, false);
  host.step();
  const returning = player(host, "first");
  expect(host.worldFor("first")).toBe(world);
  expect(returning.SEQUENCABLE?.states.vision).toBeUndefined();
  expect(returning.EQUIPPABLE.torch).toBeDefined();
  expect(returning.LIGHT).toEqual(getEntityVision(world, returning));
});

it("persists separate realms and reconnects each character to its own progressed world", () => {
  const host = createHost();
  host.join("first");
  host.join("second");
  warp(host, "first", "LEVEL_TUTORIAL");
  player(host, "first")[STATS].xp = 37;
  const loaded = createHost(host.save());
  expect(loaded.worldFor("first")!.metadata.gameEntity[LEVEL].name).toBe(
    "LEVEL_TUTORIAL"
  );
  expect(loaded.worldFor("second")!.metadata.gameEntity[LEVEL].name).toBe(
    "LEVEL_MENU"
  );
  const first = loaded.join("first");
  expect(
    loaded.worldFor("first")!.assertByIdAndComponents(first, [STATS])[STATS].xp
  ).toBe(37);
  expect(loaded.world.getEntities([PLAYER])).toHaveLength(1);
});

it("replaces colliding replica IDs when changing realms while keeping increasing server timestamps", () => {
  const host = createHost();
  host.join("first");
  const replica = createReplica();
  replica.install(host.frame("first"));
  const original = replica.world.getEntityById(host.actorId("first"));
  warp(host, "first", "LEVEL_TUTORIAL");
  const next = createReplica();
  next.install(host.frame("first"));
  expect(next.world.metadata.gameEntity[LEVEL].name).toBe("LEVEL_TUTORIAL");
  expect(next.world.getEntityById(host.actorId("first"))).not.toBe(original);
  expect(next.world.getEntities([PLAYER])).toHaveLength(1);
});

it("brings a late teammate to the shared checkpoint without copying personal kills", () => {
  const host = createHost();
  host.join("first");
  host.join("second");
  warp(host, "first", "LEVEL_TUTORIAL");
  const world = host.worldFor("first")!;
  const spawn = getIdentifier(world, "spawn")!;
  spawn.POSITION = { x: 0, y: 71 };
  player(host, "first")[PLAYER].defeatedUnits.banditKnight = 4;
  recordDefeat(world, "giantBoss");
  expect(host.worldFor("second")!.metadata.gameEntity.LEVEL.defeatedBosses?.giantBoss).toBe(true);
  warp(host, "second", "LEVEL_TUTORIAL");
  const arriving = player(host, "second");
  expect(arriving[POSITION]).toEqual({ x: 0, y: 71 });
  expect(arriving[PLAYER].defeatedUnits.banditKnight).toBeUndefined();
  expect(arriving[PLAYER].defeatedUnits.giantBoss).toBeUndefined();
  expect(world.metadata.gameEntity.LEVEL.defeatedBosses?.giantBoss).toBe(true);
});

it("keeps worn items available when another player finishes respawning between updates", () => {
  const host = createHost();
  for (const name of ["first", "second"]) {
    host.join(name);
    warp(host, name, "LEVEL_TUTORIAL");
  }
  const world = host.worldFor("first")!;
  const hero = player(host, "first");
  giveItems(world, hero, [{ weapon: "sword", material: "wood", amount: 1 }]);
  for (let i = 0; i < 30; i++) host.step();
  const weapon = hero.EQUIPPABLE.weapon;
  expect(weapon).toBeDefined();
  hero.STATS.hp = 0;
  for (let i = 0; i < 250 && !world.getEntityById(host.actorId("first"))?.ACTIONABLE?.spawn; i++)
    host.step();
  const ghost = world.assertByIdAndComponents(host.actorId("first"), ["SOUL"]);
  sendHostCommand(host, "first", { kind: "interact" });
  const owner = createReplica();
  const teammate = createReplica();
  const id = host.actorId("first")!;
  for (let i = 0; i < 200 && world.getEntityId(ghost); i++) {
    host.step();
    if (i % 8 || host.actorId("first") !== id) continue;
    owner.install(host.frame("first"));
    owner.render(500);
    expect(owner.world.assertById(id).SOUL).toBeDefined();
    teammate.install(host.frame("second"));
    teammate.render(500);
    expect(teammate.world.assertById(id).INVENTORY?.items).toContain(weapon);
  }
  const revived = host.actorId("first")!;
  expect(revived).not.toBe(id);
  teammate.install(host.frame("second"));
  const other = teammate.world.assertById(revived);
  expect(other.EQUIPPABLE?.weapon).toBe(weapon);
  expect(getEntityGeneration(teammate.world, other)).toBeGreaterThanOrEqual(0);
});

it("tracks a predicted dungeon doorway in both directions only for the crossing player", () => {
  const host = createHost();
  for (const name of ["first", "second"]) {
    host.join(name);
    warp(host, name, "LEVEL_TUTORIAL");
  }
  const level = host.worldFor("first")!;
  openDoor(level, getIdentifier(level, "center:door")!);
  const hero = player(host, "first");
  const camera = (name: string) =>
    level.assertByIdAndComponents(player(host, name).PLAYER.interface!.camera, [POSITION]);
  const stand = (y: number) => {
    moveEntity(level, hero, { x: 0, y });
    for (let i = 0; i < 12; i++) host.step();
  };
  stand(67);
  expect(camera("first").POSITION.y).toBe(0);
  const replica = createReplica(() => 1);
  replica.world.metadata.localPlayerId = host.actorId("first");
  replica.install(host.frame("first"));
  const view = replica.world.assertByIdAndComponents(hero.PLAYER.interface!.camera, [POSITION]);
  const local = replica.world.assertByIdAndComponents(host.actorId("first"), [POSITION]);
  replica.world.metadata.network!.move(["up"]);
  replica.render(systemsFrame);
  expect(local.POSITION.y).toBe(66);
  const covers = () => getCellEntities(replica.world, { x: 0, y: 55 })
    .some(tile => tile.IDENTIFIABLE?.name === "north1:float");
  expect(covers()).toBe(false);
  expect(replica.world.getEntities(["VIEWABLE"]).filter(entity => !entity.PLAYER &&
    entity.VIEWABLE.owner && entity.VIEWABLE.owner !== host.actorId("first"))).toHaveLength(0);
  expect(hero.PLAYER.explored?.LEVEL_TUTORIAL?.rooms.north1).toBeUndefined();
  expect(view.POSITION.y).toBe(60);
  replica.install(host.frame("first"), [], [1]);
  expect(local.POSITION.y).toBe(67);
  expect(covers()).toBe(true);
  expect(view.POSITION.y).toBe(0);

  stand(66);
  expect(camera("first").POSITION.y).toBe(60);
  expect(camera("second").POSITION.y).toBe(0);
  replica.install(host.frame("first"));
  replica.render(350);
  expect(covers()).toBe(false);
  const second = createReplica();
  second.install(host.frame("second"));
  expect(getCellEntities(second.world, { x: 0, y: 60 })
    .some(tile => tile.IDENTIFIABLE?.name === "north1:float")).toBe(true);
  stand(65);
  stand(66);
  expect(camera("first").POSITION.y).toBe(0);
  expect(player(host, "second").PLAYER.explored?.LEVEL_TUTORIAL?.rooms.north1).toBeUndefined();
});

it("reconnects a saved ghost and restores its owned camera and interfaces after native revival", () => {
  let host = createHost();
  host.join("first");
  host.join("second");
  warp(host, "first", "LEVEL_TUTORIAL");
  warp(host, "second", "LEVEL_TUTORIAL");
  const level = host.worldFor("first")!;
  const identity = () => lifetime(host.progress,
    host.worldFor("first")!.metadata.gameEntity.LEVEL.name, host.actorId("first")!);
  const alive = identity();
  moveEntity(level, player(host, "first"), { x: 0, y: 60 });
  for (let frame = 0; frame < 5; frame++) host.step();
  expect(player(host, "first").PLAYER.explored?.LEVEL_TUTORIAL?.rooms.north1).toBe(true);
  expect(player(host, "second").PLAYER.explored?.LEVEL_TUTORIAL?.rooms.north1).toBeUndefined();
  player(host, "first").PLAYER.completedQuests = { compass: true };
  player(host, "first").PLAYER.questDrops = { LEVEL_TUTORIAL: { 55: true } };
  player(host, "first")[STATS].hp = 0;
  const until = (predicate: () => boolean) => {
    for (let frame = 0; frame < 600 && !predicate(); frame++) host.step();
    expect(predicate()).toBe(true);
  };
  const actor = () =>
    host
      .worldFor("first")!
      .assertByIdAndComponents(host.actorId("first"), [PLAYER]);
  until(() => actor()[PLAYER].ghost);
  const dead = identity();
  expect(dead).not.toEqual(alive);
  host = createHost(host.save());
  host.join("first");
  host.join("second");
  const ghost = actor();
  expect(identity()).toEqual(dead);
  expect(ghost.PLAYER.explored?.LEVEL_TUTORIAL?.rooms.north1).toBe(true);
  const world = host.worldFor("first")!;
  until(
    () => !!world.getEntityById(ghost.SOUL!.tombstoneId)?.REVIVABLE?.available
  );
  until(() => !!ghost.ACTIONABLE?.spawn);
  sendHostCommand(host, "first", { kind: "interact" });
  until(() => !actor()[PLAYER].ghost);
  expect(identity()).not.toEqual(dead);
  expect(identity()).not.toEqual(alive);
  const revived = actor(),
    owner = world.getEntityId(revived);
  expect(revived.PLAYER.completedQuests).toEqual({ compass: true });
  expect(revived.PLAYER.questDrops?.LEVEL_TUTORIAL?.[55]).toBe(true);
  expect(revived.PLAYER.explored?.LEVEL_TUTORIAL?.rooms.north1).toBe(true);
  expect(player(host, "second").PLAYER.explored?.LEVEL_TUTORIAL?.rooms.north1).toBeUndefined();
  expect(revived.VIEWABLE!.owner).toBe(owner);
  expect(
    selectViewable(world.getEntities(["VIEWABLE", POSITION]), world, owner)
  ).toBe(revived);
  expect(
    world.assertByIdAndComponents(revived[PLAYER].interface!.use, [POPUP])[
      POPUP
    ].owner
  ).toBe(owner);
  const ui = revived[PLAYER].interface!;
  expect(host.frame("second").snapshot.entities.some(([id]) => id === ui.use)).toBe(false);
  expect(host.actorId("second")).not.toBe(owner);
});

it("shares the Guide’s one dungeon key even if the buyer disconnects", () => {
  const host = createHost();
  host.join("first");
  host.join("second");
  warp(host, "first", "LEVEL_TUTORIAL");
  warp(host, "second", "LEVEL_TUTORIAL");
  const world = host.worldFor("second")!;
  const guide = world.assertComponents(getIdentifier(world, "guide")!, [
    POSITION,
    POPUP,
  ]);
  expect(getCellEntities(world, guide[POSITION])).toContain(guide);
  const shopper = player(host, "second");
  moveEntity(world, shopper, {
    x: guide[POSITION].x - 1,
    y: guide[POSITION].y,
  });
  giveItems(world, shopper, [{ stackable: "coin", amount: 1 }]);
  for (let frame = 0; frame < 90; frame++) host.step();
  sendHostCommand(host, "second", { kind: "interact" });
  for (let frame = 0; frame < 30; frame++) host.step();
  const view = world.assertByIdAndComponents(shopper[PLAYER].popup, [POPUP]);
  expect(view[POPUP].source).toBe(world.getEntityId(guide));
  expect(view[POPUP].owner).toBe(world.getEntityId(shopper));
  expect(guide[POPUP].owner).toBe(world.getEntityId(shopper));
  const first = player(host, "first");
  expect(first.PLAYER.popup).toBeUndefined();
  moveEntity(world, first, { x: guide.POSITION.x + 1, y: guide.POSITION.y });
  giveItems(world, first, [{ stackable: "coin", amount: 1 }]);
  openPopup(world, first, guide, true);
  const other = world.assertByIdAndComponents(first.PLAYER.popup, [POPUP]);
  expect(other.POPUP.deals[0].stock).toBe(1);
  sendHostCommand(host, "second", { kind: "right", target: popupTarget(world, shopper, view) });
  for (let frame = 0; frame < 30; frame++) host.step();
  expect(view.POPUP.deals[0].stock).toBe(0);
  expect(guide.POPUP.deals[0].stock).toBe(0);
  expect(other.POPUP.deals[0].stock).toBe(0);
  const stock = (seat: string) => {
    const replica = createReplica();
    replica.world.metadata.localPlayerId = host.actorId(seat);
    replica.install(host.frame(seat));
    return replica.world.assertByIdAndComponents(world.getEntityId(guide), [POPUP]).POPUP.deals[0].stock;
  };
  expect(stock("second")).toBe(0);
  expect(stock("first")).toBe(0);
  host.disconnect("second");
  sendHostCommand(host, "first", { kind: "right", target: popupTarget(world, first, other) });
  for (let frame = 0; frame < 30; frame++) host.step();
  expect(guide.POPUP.deals[0].stock).toBe(0);
  const key = { consume: "key", material: "iron" } as const;
  const coin = { stackable: "coin" } as const;
  expect(countItems(world, first, key)).toBe(0);
  expect(countItems(world, first, coin)).toBe(1);
  host.join("second");
  const returning = player(host, "second");
  expect(countItems(world, returning, key)).toBe(1);
  expect(countItems(world, returning, coin)).toBe(0);
});

it("prepares realms independently of order and leaves unseen realms asleep through restore", () => {
  const saved = { epoch: 7301, elapsed: 0, commit: 0, realms: [] };
  const prepare = (names: LevelName[]) => {
    const host = createHost(saved);
    host.prepare(names);
    return host;
  };
  const names: LevelName[] = ["LEVEL_GLACIER", "LEVEL_TUTORIAL"];
  const host = prepare(names);
  const glacier = (source: typeof host) => source.save().realms.find(realm =>
    realm.snapshot.entities.some(([, row]) => (row.LEVEL as { name?: string })?.name === "LEVEL_GLACIER")
  );
  const before = glacier(host);
  expect(before?.dormant).toBe(true);
  expect(glacier(prepare([...names].reverse()))).toEqual(before);
  host.join("visitor");
  for (let i = 0; i < 12; i++) host.step(i * 34);
  expect(glacier(host)).toEqual(before);
  const restarted = createHost(host.save());
  restarted.step(1000);
  expect(glacier(restarted)).toEqual(before);
});

it("keeps a portal transfer atomic when a clean save is still reading the source and destination", () => {
  seedRandom(35);
  const host = createHost();
  host.prepare(["LEVEL_TUTORIAL"]);
  host.join("first");
  host.join("second");
  const source = menuPortal(host);
  selectDestination(source, "LEVEL_TUTORIAL");
  const traveler = player(host, "first");
  initiateWarp(host.world, source, traveler);
  traveler.SEQUENCABLE!.states.portal!.elapsed = portalDuration;
  const chain: SaveSegment[] = [];
  const seal = () => {
    const { cuts, progress, realms } = host.captureSave(!chain.length);
    const expected = deserialize(serialize(host.save()));
    return () => {
      const pages = savePages(cuts);
      cuts.forEach(cut => cut.finish());
      chain.push(deserialize(serialize({
        parent: chain.length || null, commit: chain.length + 1,
        headers: cuts.map(cut => cut.header), pages,
      })));
      const snapshots = restoreGraphs(chain);
      const restored = {
        ...progress,
        realms: realms.map(({ spawn, dormant, elapsed }, i) => ({
          spawn, elapsed, ...(dormant && { dormant }), snapshot: snapshots[i],
        })),
      };
      expect(restored).toEqual(expected);
      return restored;
    };
  };
  const before = seal();
  host.step();
  expect(host.worldFor("first")).not.toBe(host.world);
  const previous = createHost(before());
  expect(previous.worldFor("first")).toBe(previous.world);
  const after = seal();
  host.step();
  const resumed = createHost(after());
  expect(resumed.worldFor("first")!.metadata.gameEntity.LEVEL.name).toBe("LEVEL_TUTORIAL");
  expect(resumed.worldFor("second")).toBe(resumed.world);
  expect(resumed.world.getEntities([PLAYER])).toHaveLength(1);
  expect(resumed.worldFor("first")!.getEntities([PLAYER])).toHaveLength(1);
});

it.each([1, 10])("prepares the four entry views before transferring %i players together", count => {
  const host = createHost({ epoch: 42, elapsed: 0, commit: 0, realms: [] });
  host.prepare();
  const initial = host.captureSave(true);
  expect(initial.realms).toHaveLength(Object.keys(levelConfig).length);
  savePages(initial.cuts);
  initial.cuts.forEach(cut => cut.finish());
  const accounts = Array.from({ length: count }, (_, i) => "visitor-" + i);
  accounts.forEach(id => host.join(id));
  while (host.serverTime < 20000) {
    const due = host.nextEvent();
    host.step(due, due);
  }
  const islandStarts: (number | undefined)[] = [];
  for (const name of ["LEVEL_TUTORIAL", "LEVEL_ISLAND", "LEVEL_GLACIER", "LEVEL_ISLAND"] as const) {
    for (const id of accounts) {
      const source = host.worldFor(id)!;
      source.metadata.warpPlayer!(host.actorId(id)!, name, "rogue", colors.white, true);
    }
    host.step(host.serverTime, host.serverTime);
    const world = host.worldFor(accounts[0])!;
    const level = world.metadata.gameEntity.LEVEL;
    expect(level.name).toBe(name);
    const fountains = world.getEntities(["SEQUENCABLE", "SEQUENCABLE_ACTIVE"])
      .flatMap(entity => Object.values(entity.SEQUENCABLE.states))
      .filter(s => s?.name === "fountainSplash");
    expect(fountains.length).toBeGreaterThan(0);
    for (const state of fountains)
      expect(state!.started).toBeCloseTo(world.metadata.elapsed - state!.elapsed, 3);
    if (name === "LEVEL_ISLAND") islandStarts.push(fountains[0]!.started);
    expect(level.walkable.length).toBe(level.size * 2);
    for (const id of accounts) {
      expect(host.worldFor(id)).toBe(world);
      const { x, y } = player(host, id).POSITION;
      expect(level.initialized[x][y]).toBe(true);
    }
    const initialized = level.initialized.flat().filter(Boolean).length;
    const at = host.nextEvent();
    host.step(at, at);
    expect(level.initialized.flat().filter(Boolean)).toHaveLength(initialized);
  }
  expect(islandStarts).toEqual([expect.any(Number), islandStarts[0]]);
});
