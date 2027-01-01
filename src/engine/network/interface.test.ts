import { saveProbe } from "../../testing/saves";
import { assertIdentifierAndComponents } from "../utils";
import { leverOff, leverOn, popupSelection } from "../../game/assets/sprites";
import { createCell } from "../../bindings/creation";
import { sendHostCommand } from "../../testing/hostCommands";
import { applyPopupTarget, popupInput, popupTarget } from "../systems/popupInput";
import { applySnow } from "../systems/freeze";
import { createActionPreviews } from "../actionPreviews";
import { selectNetworkView } from "./interest";
import { createReplica } from "./replica";
import { createHost } from "./host";
import { requestAction } from "../playerInput";
import { performTrade } from "../systems/trigger";
import { canTrade, closePopup, createPopup, getVerticalIndex, isPopupAvailable, openPopup, removePopup } from "../systems/popup";
import { createPopupControl } from "../systems/popupInput";
import {
  countItems,
  createAreaWorld,
  assertHero,
  advance,
  advanceUntil,
  giveItems,
  step,
} from "../../testing/harness";
import { createHero } from "../systems/fate";
import { getCell, registerEntity, moveEntity, unregisterEntity } from "../systems/map";
import { ensurePlayerInterface } from "../../bindings/interface";
import { createPlayerInput } from "../actorInput";
import { getInteraction, assertPlayerInterface } from "../players";
import { PLAYER } from "../components/player";
import { VIEWABLE } from "../components/viewable";
import { POSITION } from "../components/position";
import { POPUP } from "../components/popup";
import { SEQUENCABLE } from "../components/sequencable";
import { getMotion, sampleMotion, setPredictedPosition } from "../motion";
import { getParticles, getSequence } from "../systems/sequence";
import { PARTICLE } from "../components/particle";
import { createSnapshot, restoreSnapshot } from "../snapshot";

import { brewingRecipes } from "../../game/balancing/brewing";
import { harvestResource, queueBrew } from "../systems/harvest";
import { collectItem } from "../systems/collect";

it("shows only each brewer's pickups across shared and cached publications", () => {
  const host = createHost();
  const { world } = host;
  const first = host.join("first");
  host.join("second");
  const hero = world.assertByIdAndComponents(first, ["INVENTORY", POSITION]);
  const kettle = world.assertComponents(
    createCell(world, { x: 2, y: 1 }, "kettle", "visible", false).cell,
    ["BREWABLE", "INVENTORY", POSITION]
  );
  registerEntity(world, kettle);
  const recipe = brewingRecipes[0];
  giveItems(world, hero, recipe.options[0]);
  const checkpoint = saveProbe(world);
  queueBrew(world, hero, kettle, recipe, 0);
  checkpoint();
  const queued = host.frame("second").snapshot.entities.find(([id]) => id === world.getEntityId(kettle))!;
  expect(queued[1].BREWABLE).toBeDefined();
  for (let i = 0; i < 900 && kettle.BREWABLE.queue.length; i++) host.step();
  checkpoint();
  const [result] = kettle.INVENTORY.items;
  expect(result).toBeDefined();
  for (const seat of ["first", "second"]) {
    const player = world.assertByIdAndComponents(host.actorId(seat), [POSITION]);
    moveEntity(world, player, { x: 2, y: 0 });
    openPopup(world, player, kettle, true);
  }
  host.step();
  for (const split of [true, true, false]) {
    const end = host.beginPublication();
    for (const name of ["second", "first"]) {
      const frame = host.frame(name, -1, split);
      const rows = [...frame.snapshot.entities, ...frame.parts?.personal.entities ?? []];
      const reader = world.assertByIdAndComponents(host.actorId(name), [PLAYER]).PLAYER.popup;
      const display = rows.find(([id]) => id === reader)![1];
      expect(display.INVENTORY).toMatchObject({ items: name === "second" ? [] : [result] });
      const item = rows.find(([id]) => id === result)?.[1].ITEM;
      const inventory = rows.find(([id]) => id === world.getEntityId(kettle))![1].INVENTORY;
      expect(inventory).toMatchObject({ items: name === "second" ? [] : [result] });
      expect(item).toEqual(name === "second" ? undefined : expect.objectContaining({ bound: false }));
      expect(item ?? {}).not.toHaveProperty("brewer");
    }
    end();
  }
  expect(queued[1].BREWABLE).not.toHaveProperty("queue.0.item.brewer");
});

it("keeps identical brews separate and discards unclaimed results with the kettle", () => {
  const { world, first, second } = setup();
  const kettle = world.assertComponents(
    createCell(world, { x: 2, y: 1 }, "kettle", "visible", false).cell,
    ["BREWABLE", "INVENTORY", "POSITION"]
  );
  const recipe = brewingRecipes[0];
  for (const player of [first, second]) {
    giveItems(world, player, recipe.options[0]);
    queueBrew(world, player, kettle, recipe, 0);
  }
  advanceUntil(world, () => !kettle.BREWABLE.queue.length, 30000);
  const [a, b] = kettle.INVENTORY.items;
  expect(collectItem(world, second, kettle, "left", a)).toBe(false);
  expect(collectItem(world, first, kettle, "right")).toBe(true);
  expect(kettle.INVENTORY.items).toEqual([b]);
  harvestResource(world, kettle, 99);
  step(world, 40);
  expect(world.getEntityById(b)).toBeUndefined();
});

const setup = () => {
  const world = createAreaWorld(
    "|                |\n| ♀ ¾       ¾    |\n|                |",
    { size: 32 }
  );
  advance(world, 2500);
  const first = world.assertComponents(assertHero(world), [PLAYER, POSITION]);
  first[PLAYER].accountId = "first";
  ensurePlayerInterface(world, first);
  const second = createHero(world, first);
  second[PLAYER].accountId = "second";
  expect(second[VIEWABLE]).not.toBe(first[VIEWABLE]);
  expect(second[VIEWABLE].owner).toBe(world.getEntityId(second));
  // New joins do not inherit interface IDs; respawns do.
  second[PLAYER].interface = undefined;
  ensurePlayerInterface(world, second);
  registerEntity(world, second);
  moveEntity(world, second, { x: 10, y: 1 });
  return { world, first, second };
};

it("applies Stats then Map when both commands are received before a host update", () => {
  const { world, first } = setup();
  const [map] = giveItems(world, first, [
    { accessory: "map", material: "gold", amount: 1 },
  ]);
  first.EQUIPPABLE!.map = world.getEntityId(map);
  const id = world.getEntityId(first);
  const input = createPlayerInput(world, id);
  const popup = assertPlayerInterface(world, first, "use", [POPUP]);
  expect(popup.POPUP.tabs).toEqual(expect.arrayContaining(["stats", "map"]));
  expect(input.enqueueCommand({ kind: "stats" }, 0, Infinity, () => {})).toBe(true);
  expect(input.enqueueCommand({ kind: "map" }, 0, Infinity, () => {})).toBe(true);
  expect(first[PLAYER].popup).toBeUndefined();

  const observed: string[] = [];
  for (let frame = 0; frame < 20; frame++) {
    input.onUpdate();
    step(world);
    const { tabs, horizontalIndex } = popup.POPUP;
    const tab = tabs[horizontalIndex];
    if (first[PLAYER].popup === world.getEntityId(popup) && observed.at(-1) !== tab)
      observed.push(tab);
  }
  expect(observed).toEqual(["stats", "map"]);
});

it("opens independent personal tabs from simultaneous authoritative inputs", () => {
  const { world, first, second } = setup();
  const one = createPlayerInput(world, world.getEntityId(first));
  const two = createPlayerInput(world, world.getEntityId(second));
  one.enqueueCommand({ kind: "gear" }, 0, Infinity, () => {});
  two.enqueueCommand({ kind: "stats" }, 0, Infinity, () => {});
  one.onUpdate();
  two.onUpdate();
  advanceUntil(
    world,
    () => !!first[PLAYER].popup && !!second[PLAYER].popup,
    1000
  );
  const firstPopup = assertPlayerInterface(world, first, "use", [POPUP]);
  const secondPopup = assertPlayerInterface(world, second, "use", [POPUP]);
  expect(firstPopup).not.toBe(secondPopup);
  expect(firstPopup[POPUP].tabs[firstPopup[POPUP].horizontalIndex]).toBe(
    "gear"
  );
  expect(secondPopup[POPUP].tabs[secondPopup[POPUP].horizontalIndex]).toBe(
    "stats"
  );
  expect(first[PLAYER].popup).toBe(world.getEntityId(firstPopup));
  expect(second[PLAYER].popup).toBe(world.getEntityId(secondPopup));
});

it("maintains independent nearby interaction targets and hides foreign prompts", () => {
  const { world, first, second } = setup();
  moveEntity(world, first, { x: 2, y: 1 });
  advanceUntil(
    world,
    () =>
      !!getInteraction(world, first).active &&
      !!getInteraction(world, second).active,
    1000
  );
  const a = getInteraction(world, first),
    b = getInteraction(world, second);
  expect(a.active).not.toBe(b.active);
  const prompts = [first, second].map((player) =>
    world.assertByIdAndComponents(
      player[PLAYER].interface!.prompts![getInteraction(world, player).active!],
      [SEQUENCABLE]
    )
  );
  advance(world, 300);
  expect(getSequence(world, prompts[0], "interact")?.args.owner).toBe(
    world.getEntityId(first)
  );
  expect(getSequence(world, prompts[1], "interact")?.args.owner).toBe(
    world.getEntityId(second)
  );
  world.metadata.localPlayerId = world.getEntityId(first);
  expect(
    getParticles(world, prompts[0]).some(
      (p) => p[PARTICLE]?.owner === world.getEntityId(first)
    )
  ).toBe(true);
  expect(getParticles(world, prompts[1])).toEqual([]);
});

it.each(["dialog", "map"] as const)("dismisses %s and its camera without a movement or server frame", tab => {
  const host = createHost();
  const id = host.join("reader");
  const actor = host.world.assertByIdAndComponents(id, [PLAYER]);
  const sign = host.world.getEntities([POPUP]).find(e => e.POPUP.tabs.includes("info"))!;
  createPopup(host.world, sign, { tabs: [tab], dialogs: [{ title: "Guide", content: [] }] });
  openPopup(host.world, actor, sign);
  for (let frame = 0; frame < 20; frame++) host.step();
  const replica = createReplica();
  const { world } = replica;
  world.metadata.localPlayerId = id;
  replica.receive(host.frame("reader"));
  replica.render(500);
  const hero = world.assertByIdAndComponents(id, [PLAYER]);
  const view = world.assertByIdAndComponents(hero.PLAYER.popup, [POPUP]);
  const camera = world.assertByIdAndComponents(view.POPUP.viewpoint, [VIEWABLE]);
  const previews = createActionPreviews(world);
  const count = getParticles(world, view).length;
  expect(count).toBeGreaterThan(0);
  const redraw = jest.fn();
  world.metadata.listeners[1] = redraw;
  previews.start({ kind: "close", target: popupTarget(world, hero, view) }, 1);
  expect(camera.VIEWABLE.active).toBe(false);
  expect(getParticles(world, view)).toHaveLength(0);
  expect(redraw).toHaveBeenCalled();
  previews.outcome(1, null);
  expect(camera.VIEWABLE.active).toBe(true);
  expect(getParticles(world, view)).toHaveLength(count);
});

it("never targets a private reader after closing a shared popup", () => {
  const host = createHost();
  const { world } = host;
  const names = ["one", "two"];
  const players = names.map(name =>
    world.assertByIdAndComponents(host.join(name), [PLAYER, POSITION])
  );
  const sign = world.getEntities([POPUP, POSITION])
    .find(entity => entity.POPUP.tabs.includes("info"))!;
  const source = world.getEntityId(sign);
  const { x, y } = sign.POSITION;
  moveEntity(world, players[0], { x: x - 1, y });
  moveEntity(world, players[1], { x: x + 1, y });
  for (let i = 0; i < 20; i++) host.step();
  for (const name of names) sendHostCommand(host, name, { kind: "interact", focus: source });
  for (let i = 0; i < 20; i++) host.step();
  for (const player of players)
    closePopup(world, player, world.assertByIdAndComponents(player.PLAYER.popup, [POPUP]));
  for (let i = 0; i < 20; i++) host.step();
  for (const player of players) {
    expect(getInteraction(world, player).active).toBeUndefined();
    expect(player.ACTIONABLE?.popup).toBe(source);
  }
});

it("restores personal interface IDs and selections instead of sharing or duplicating them", () => {
  const { world, first, second } = setup();
  const original = assertPlayerInterface(world, second, "use", [POPUP]);
  original[POPUP].horizontalIndex = 4;
  const restored = restoreSnapshot(createSnapshot(world));
  const one = restored.assertByIdAndComponents(world.getEntityId(first), [
    PLAYER,
  ]);
  const two = restored.assertByIdAndComponents(world.getEntityId(second), [
    PLAYER,
  ]);
  const before = restored.getEntities([POPUP]).length;
  ensurePlayerInterface(restored, one);
  ensurePlayerInterface(restored, two);
  expect(restored.getEntities([POPUP])).toHaveLength(before);
  expect(
    assertPlayerInterface(restored, two, "use", [POPUP])[POPUP].horizontalIndex
  ).toBe(4);
  expect(one[PLAYER].interface!.use).not.toBe(two[PLAYER].interface!.use);
});

it("keeps a closed server reply out of nearby interactions and other players' views", () => {
  const host = createHost();
  const { world } = host;
  const hero = world.assertByIdAndComponents(host.join("first"), [PLAYER]);
  const other = world.assertById(host.join("second"));
  host.reply("first", ["First"]);
  const id = hero.PLAYER.popup!;
  host.reply("first", ["Second"]);
  expect(hero.PLAYER.popup).toBe(id);
  const output = world.assertByIdAndComponents(id, [POPUP]);
  closePopup(world, hero, output);
  expect(isPopupAvailable(world, output)).toBe(false);
  expect(openPopup(world, other, output)).toBe(false);
  expect(host.frame("second").snapshot.entities.some(([key]) => key === id)).toBe(false);
});

it("closes every reader when an NPC withdraws its popup but stays on the map", () => {
  const host = createHost();
  const { world } = host;
  const players = ["one", "two"].map(name =>
    world.assertByIdAndComponents(host.join(name), [PLAYER])
  );
  const source = world.getEntities([POPUP, POSITION]).find(entity => entity.POPUP.tabs.includes("info"))!;
  const readers = players.map(player => {
    openPopup(world, player, source, true);
    return player.PLAYER.popup!;
  });
  host.step();
  removePopup(world, source);
  host.step();
  expect(world.getEntityById(world.getEntityId(source))).toBe(source);
  for (const player of players) expect(player.PLAYER.popup).toBeUndefined();
  for (const reader of readers) expect(world.getEntityById(reader)).toBeUndefined();
});

it("drops a removed reader from the source without disturbing a teammate", () => {
  const host = createHost();
  const { world } = host;
  const first = host.join("first"), second = host.join("second");
  const source = world.getEntities([POPUP, POSITION]).find(entity => entity.POPUP.tabs.includes("info"))!;
  for (const id of [first, second]) openPopup(world, world.assertById(id), source, true);
  host.step();
  host.forget("first");
  expect(source.POPUP.viewers).toEqual({ [second]: world.assertById(second).PLAYER!.popup });
  expect(source.POPUP.owner).toBe(second);
});

it("reopens the hammer menu when its replica reader is no longer in the old cell", () => {
  const host = createHost();
  const id = host.join("builder");
  giveItems(host.world, host.world.assertByIdAndComponents(id, ["INVENTORY", POSITION]), [
    { tool: "hammer", material: "iron", amount: 1 },
  ]);
  for (let i = 0; i < 36; i++) host.step();
  const replica = createReplica();
  const { world } = replica;
  world.metadata.localPlayerId = id;
  replica.receive(host.frame("builder"));
  const hero = world.assertByIdAndComponents(id, [PLAYER]);
  const reader = assertPlayerInterface(world, hero, "use", [POSITION, POPUP]);
  unregisterEntity(world, reader);
  const previews = createActionPreviews(world);
  expect(previews.start({ kind: "skill" }, 1)).toBe(true);
  expect(reader.POPUP.tabs[reader.POPUP.horizontalIndex]).toBe("build");
  expect(getCell(world, reader.POSITION)[world.getEntityId(reader)]).toBe(reader);
});

it("moves a USE preview without writing the replica collision grid", () => {
  const host = createHost();
  const id = host.join("walker");
  const actor = host.world.assertByIdAndComponents(id, [POSITION]);
  for (let i = 0; i < 30; i++) host.step();
  const snow = applySnow(host.world, { x: actor.POSITION.x + 1, y: actor.POSITION.y + 6 });
  registerEntity(host.world, snow);
  host.step();
  const replica = createReplica(undefined, () => 1);
  const { world } = replica;
  world.metadata.localPlayerId = id;
  replica.receive(host.frame("walker"));
  replica.prediction.move(["right"]);
  replica.render(34);
  const previews = createActionPreviews(world);
  const before = world.metadata.gameEntity.LEVEL.walkable.map(column => [...column]);
  expect(previews.start({ kind: "use" }, 2)).toBe(true);
  previews.beforeFrame();
  expect(world.metadata.gameEntity.LEVEL.walkable).toEqual(before);
});

it("keeps local readers on their own row when shared stock changes", () => {
  const host = createHost();
  const ids = ["first", "second"].map(name => host.join(name));
  const world = host.world;
  const shop = world.getEntities([POPUP, POSITION]).find(entity => entity.POPUP.tabs.includes("info"))!;
  const deal = { item: { stackable: "stick", amount: 1 }, stock: 1 } as const;
  createPopup(world, shop, { tabs: ["buy", "sell"], deals: [0, 1, 2].map(() => ({ ...deal, prices: [{ stackable: "coin", amount: 1 }] })) });
  for (const id of ids) openPopup(world, world.getEntityById(id)!, shop, true);
  for (let frame = 0; frame < 20; frame++) host.step();
  const action = jest.fn();
  const readers = ["first", "second"].map((seat, index) => {
    const replica = createReplica();
    replica.world.metadata.localPlayerId = ids[index];
    replica.world.metadata.network = { action, move: jest.fn(), render: jest.fn(), pause: jest.fn() };
    replica.receive(host.frame(seat));
    replica.render(34);
    const hero = replica.world.assertByIdAndComponents(ids[index], [PLAYER]);
    const view = replica.world.assertByIdAndComponents(hero.PLAYER.popup, [POPUP]);
    const control = createPopupControl(replica.world);
    control.move("down");
    control.render(200); // A slow frame enclosing the press must not repeat it.
    expect(getVerticalIndex(replica.world, view)).toBe(1);
    if (index) control.render(200);
    control.stop();
    return { replica, seat, hero, view };
  });
  shop.POPUP.deals[0].stock = 0;
  host.step();
  readers.forEach(({ replica, seat, view }, index) => {
    replica.receive(host.frame(seat));
    expect(view.POPUP.deals[0].stock).toBe(0);
    expect(getVerticalIndex(replica.world, view)).toBe(index + 1);
  });
  const { replica, hero } = readers[0];
  requestAction(replica.world, hero, { kind: "tab" });
  requestAction(replica.world, hero, { kind: "backtab" });
  expect(action).not.toHaveBeenCalled();
  requestAction(replica.world, hero, { kind: "right" });
  expect(action).toHaveBeenCalledWith(expect.objectContaining({
    kind: "right", target: expect.objectContaining({ row: 1, tab: 0 }),
  }));
});

it("renders an anvil locally while only the host resolves its hit", () => {
  const host = createHost();
  const id = host.join("smith");
  const actor = host.world.assertByIdAndComponents(id, [PLAYER, POSITION, "INVENTORY", "STATS"]);
  // A missed swing can deal one point of damage.
  actor.STATS.maxHp = actor.STATS.hp = 10;
  const stepHost = (frames: number) => {
    for (let frame = 0; frame < frames; frame++) host.step();
  };
  stepHost(30);
  const anvil = host.world.assertComponents(
    createCell(host.world, { x: 1, y: 0 }, "anvil", "visible", false).cell,
    [POPUP, "FORGABLE"]
  );
  giveItems(host.world, actor, [
    { tool: "axe", material: "wood", amount: 1 },
    { stackable: "resource", material: "iron", amount: 5 },
  ]);
  openPopup(host.world, actor, anvil, true);
  stepHost(15);
  const view = host.world.assertByIdAndComponents(actor.PLAYER.popup, [POPUP, "FORGABLE"]);
  const replica = createReplica();
  const world = replica.world;
  world.metadata.localPlayerId = id;
  const receive = () => {
    replica.receive(host.frame("smith"));
    replica.render(34);
  };
  receive();
  const hero = world.assertByIdAndComponents(id, [PLAYER]);
  const local = world.assertByIdAndComponents(hero.PLAYER.popup, [POPUP, "FORGABLE"]);
  const confirm = (frames: number) => {
    sendHostCommand(host, "smith", { kind: "right", target: popupTarget(world, hero, local) });
    stepHost(frames);
    receive();
  };
  expect(popupInput(world, hero, { kind: "right" })).toBeUndefined();
  expect(local.POPUP.selections[0]).toEqual([0]);
  expect(view.POPUP.selections[0]).toEqual([]);
  createPopupControl(world).move("down");
  expect(getVerticalIndex(world, local)).toBe(1);
  expect(getVerticalIndex(host.world, view)).toBe(0);
  expect(popupInput(world, hero, { kind: "right" })).toBeUndefined();
  stepHost(2);
  receive();
  expect(local.POPUP.selections[0]).toEqual([0, 1]);
  expect(view.POPUP.selections[0]).toEqual([]);
  confirm(12);
  expect(local.FORGABLE.lastAction).toBe("swing");
  expect(getSequence(world, local, "popup")!.particles.hammer).toBeLessThan(0);
  const hammer = world.assertById(getSequence(world, local, "popup")!.particles.hammer);
  const shown = Math.round(sampleMotion(getMotion(hammer)!, world.metadata.renderTime).x + 8);
  const target = popupTarget(world, hero, local);
  stepHost(7);
  sendHostCommand(host, "smith", { kind: "right", target });
  stepHost(5);
  receive();
  expect(view.FORGABLE.hitIndex).toBe(shown);
  expect(view.FORGABLE.lastAction).toBe("trigger");
  const before = JSON.stringify(local.FORGABLE);
  replica.render(1000);
  expect(JSON.stringify(local.FORGABLE)).toBe(before);
  stepHost(60);
  receive();
  expect(local.FORGABLE).toEqual(view.FORGABLE);
  expect(local.FORGABLE.lastAction).not.toBe("trigger");
});

it("keeps menu selection and control switches on the device that moved", () => {
  const host = createHost();
  const join = (name: string, y: number) => {
    const id = host.join(name);
    moveEntity(host.world, host.world.assertById(id), { x: 7, y });
    const replica = createReplica();
    const { world } = replica;
    world.metadata.localPlayerId = id;
    world.metadata.network = { action: jest.fn(), move: jest.fn(), render: jest.fn(), pause: jest.fn() };
    world.metadata.setFlipped = jest.fn();
    return {
      world,
      show() {
        replica.receive(host.frame(name));
        replica.render(34);
        const arrows = world.getEntities(["MOVABLE", "POSITION", "SPRITE"])
          .filter(entity => entity.SPRITE.id === popupSelection.id);
        expect(arrows.map(entity => entity.POSITION.y)).toEqual([y]);
      },
    };
  };
  const alice = join("alice", 20);
  const bob = join("bob", 2);
  const controls = (world: typeof host.world) =>
    assertIdentifierAndComponents(world, "settings_controls", ["SPRITE", "TOOLTIP"]);
  const draw = () => {
    for (let frame = 0; frame < 12; frame++) host.step();
    alice.show();
    bob.show();
  };
  draw();
  sendHostCommand(host, "alice", ["right"]);
  draw();
  draw();
  expect(alice.world.metadata.setFlipped).toHaveBeenCalledTimes(1);
  expect(alice.world.metadata.setFlipped).toHaveBeenCalledWith(true);
  expect(bob.world.metadata.setFlipped).not.toHaveBeenCalled();
  expect(controls(alice.world).SPRITE.id).toBe(leverOff.id);
  expect(controls(bob.world).SPRITE.id).toBe(leverOn.id);
  expect(controls(host.world).SPRITE.id).toBe(leverOn.id);
});

it("discovers the sign at the predicted step and opens its offer before the host replies", () => {
  const { world, first } = setup();
  world.metadata.warpPlayer = jest.fn();
  const viewer = world.getEntityId(first);
  world.metadata.headless = true;
  const snapshot = () => createSnapshot(world, selectNetworkView(world, viewer, false, []));
  const replica = createReplica();
  const local = replica.world;
  local.metadata.localPlayerId = viewer;
  local.metadata.network = { action: jest.fn(), move: jest.fn(), render: jest.fn(), pause: jest.fn() };
  const sign = world.getEntities([POPUP, POSITION]).find(e => e.POSITION.x === 3 && isPopupAvailable(world, e))!;
  const id = world.getEntityId(sign);
  first.PLAYER.sight = { [3 * 32 + 1]: true };
  replica.receive({ sequence: 1, serverTime: world.metadata.elapsed, snapshot: snapshot() });
  const hero = local.assertByIdAndComponents(viewer, [PLAYER, POSITION]);
  setPredictedPosition(hero, { x: 2, y: 1 });
  replica.render(34);
  expect(getInteraction(local, hero).active).toBe(id);
  expect(hero.ACTIONABLE?.popup).toBeUndefined();
  const target = local.assertByIdAndComponents(id, [POPUP]);
  expect(getSequence(local, target, "interact")?.args.active).toBe(true);
  const previews = createActionPreviews(local);
  expect(previews.start({ kind: "interact", focus: id }, 1)).toBe(true);
  expect(hero.PLAYER.popup).toBe(id);
  replica.render(34);
  expect(getSequence(local, target, "popup")).toBeDefined();
  previews.outcome(1, null);
  setPredictedPosition(hero, undefined);
  replica.render(34);
  expect(getInteraction(local, hero).active).toBeUndefined();
  expect(hero.PLAYER.popup).toBeUndefined();
  expect(getSequence(local, target, "interact")).toBeUndefined();

  // Approach again and let the host confirm the same sign.
  setPredictedPosition(hero, { x: 2, y: 1 });
  replica.render(34);
  const pending = getSequence(local, target, "interact");
  expect(pending).toBeDefined();
  moveEntity(world, first, { x: 2, y: 1 });
  advance(world, 400);
  expect(first.PLAYER.interact?.active).toBe(id);
  replica.receive({ sequence: 2, serverTime: world.metadata.elapsed, snapshot: snapshot() });
  replica.render(34);
  const prompt = local.assertByIdAndComponents(first.PLAYER.interface!.prompts![id], [SEQUENCABLE]);
  expect(getSequence(local, prompt, "interact") === pending).toBe(true);
  expect(getSequence(local, target, "interact")).toBeUndefined();
});

it("decrements a finite offer for two open readers and refuses the stale purchase", () => {
  const { world, first, second } = setup();
  world.metadata.warpPlayer = jest.fn();
  const source = world.getEntities([POPUP, POSITION]).find(e => e.POSITION.x === 3 && isPopupAvailable(world, e))!;
  createPopup(world, source, { tabs: ["buy"], deals: [{
    item: { stackable: "coin", amount: 1 }, prices: [{ stackable: "apple", amount: 1 }], stock: 1,
  }] });
  const readers = [first, second].map((player, index) => {
    moveEntity(world, player, { x: 2 + index * 2, y: 1 });
    const hero = world.assertComponents(player, ["INVENTORY"]);
    giveItems(world, hero, [{ stackable: "apple", amount: 1 }]);
    openPopup(world, player, source, true);
    const reader = world.assertByIdAndComponents(player.PLAYER.popup, [POPUP, POSITION]);
    return { hero, reader };
  });
  const firstView = readers[0], other = readers[1];
  expect(canTrade(world, other.hero, other.reader)).toBe(true);
  const before = other.reader.RENDERABLE!.generation;
  const checkpoint = saveProbe(world);
  performTrade(world, firstView.hero, firstView.reader);
  expect(other.reader.RENDERABLE!.generation).toBeGreaterThan(before);
  expect(canTrade(world, other.hero, other.reader)).toBe(false);
  performTrade(world, other.hero, other.reader);
  checkpoint();
  expect(source.POPUP.deals[0].stock).toBe(0);
  expect(countItems(world, other.hero, { stackable: "apple" })).toBe(1);
});

it("browses the kettle locally and spends ingredients only for a validated submission", () => {
  const host = createHost();
  const id = host.join("cook");
  const actor = host.world.assertByIdAndComponents(id, [PLAYER, POSITION, "INVENTORY"]);
  const station = host.world.assertComponents(
    createCell(host.world, { x: 1, y: 0 }, "kettle", "visible", false).cell,
    [POPUP, "BREWABLE", POSITION]
  );
  registerEntity(host.world, station);
  giveItems(host.world, actor, brewingRecipes[0].options[0]);
  for (let i = 0; i < 30; i++) host.step();
  openPopup(host.world, actor, station, true);
  for (let i = 0; i < 15; i++) host.step();
  const reader = host.world.assertByIdAndComponents(actor.PLAYER.popup, [POPUP]);
  const replica = createReplica();
  const world = replica.world;
  world.metadata.localPlayerId = id;
  replica.receive(host.frame("cook"));
  const hero = world.assertByIdAndComponents(id, [PLAYER]);
  const local = world.assertByIdAndComponents(hero.PLAYER.popup, [POPUP]);
  const right = () => popupInput(world, hero, { kind: "right" });
  expect(right()).toBeUndefined();
  expect(right()).toBeUndefined();
  expect(local.POPUP.selections[0]).toEqual([0, 0]);
  expect(popupInput(world, hero, { kind: "left" })).toBeUndefined();
  expect(local.POPUP.selections[0]).toEqual([0]);
  expect(right()).toBeUndefined();
  host.step();
  replica.receive(host.frame("cook"));
  expect(local.POPUP.selections[0]).toEqual([0, 0]);
  expect(reader.POPUP.selections[0]).toEqual([]);
  const before = host.frame("cook").sequence;
  const submit = right()!;
  expect(submit.target?.path).toEqual([0, 0]);
  expect(applyPopupTarget(host.world, actor, { ...submit, target: { ...submit.target!, path: [0, 999] } })).toBe(false);
  expect(station.BREWABLE.queue).toHaveLength(0);
  expect(sendHostCommand(host, "cook", { kind: "right", target: submit.target! })).toBe(true);
  for (let i = 0; i < 14; i++) host.step();
  expect(station.BREWABLE.queue).toHaveLength(1);
  const cell = station.POSITION.x * world.metadata.gameEntity.LEVEL.size + station.POSITION.y;
  expect(host.nearbyActivity("cook", before, [cell], true)).toBe(true);
});

it("browses reward choices locally and confirms only the selected reward", () => {
  const host = createHost();
  const { world } = host;
  const id = host.join("guest");
  const actor = world.assertByIdAndComponents(id, [PLAYER, POSITION, "INVENTORY"]);
  for (let i = 0; i < 30; i++) host.step();
  const sign = world.getEntities([POPUP, POSITION]).find(entity => entity.POPUP.tabs.includes("info"))!;
  moveEntity(world, actor, { x: sign.POSITION.x, y: sign.POSITION.y + 1 });
  createPopup(world, sign, { tabs: ["quest"], choices: [
    { stackable: "stick", amount: 1 }, { stackable: "apple", amount: 1 },
  ] });
  openPopup(world, actor, sign, true);
  for (let i = 0; i < 10; i++) host.step();
  const replica = createReplica();
  const local = replica.world;
  local.metadata.localPlayerId = id;
  replica.receive(host.frame("guest"));
  const player = local.assertByIdAndComponents(id, [PLAYER]);
  const view = local.assertByIdAndComponents(player.PLAYER.popup, [POPUP]);
  expect(popupInput(local, player, { kind: "right" })).toBeUndefined();
  expect(view.POPUP.selections[0]).toEqual([0]);
  popupInput(local, player, { kind: "down" });
  const submit = popupInput(local, player, { kind: "right" })!;
  expect(submit.target?.row).toBe(1);
  expect(countItems(world, actor, { stackable: "apple" })).toBe(0);
  expect(sendHostCommand(host, "guest", { kind: "right", target: submit.target! })).toBe(true);
  for (let i = 0; i < 24; i++) host.step();
  expect(countItems(world, actor, { stackable: "apple" })).toBe(1);
  expect(countItems(world, actor, { stackable: "stick" })).toBe(0);
});
