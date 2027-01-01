import { castSpell } from "../systems/trigger";
import { assignQuickItem } from "../systems/popup";
import { skills } from "../components/item";
import { getIdentifier } from "../utils";
import { getFragment } from "../systems/enter";
import { createSequence } from "../systems/sequence";
import { BranchSequence } from "../components/sequencable";
import { queueMessage } from "../../game/assets/utils";
import { createText } from "../../game/assets/ui";
import { displayedStats } from "../systems/consume";
import { playedSounds } from "../../testing/env";
import { previewCast } from "../actionPreviews";
import { renderPresentations } from "../network/presentation";
import { getBrightness, presentations, predictedHealth } from "../presentation";
import { getBumpMotion, getCameraMotion } from "../motion";
import { isDisposed, moveEntity } from "../systems/map";
import { createShop } from "../../features/workstations/helpers";
import { openPopup, typeChat, getQuickSlot, getTab, getTabSelections, getVerticalIndex } from "../systems/popup";
import { connectServer } from "../network/client";
import { buildMapView } from "../../game/assets/sequences";
import { mapView } from "../mapPresentation";
import { castAs, createArea } from "../../features/spells/helpers";
import { getUnit, setupHero } from "../../features/skills/helpers";
import { advance, createAreaWorld, face, step, countItems, giveItems, createTestWorld, assertHero } from "../../testing/harness";
import * as codec from "../network/codec";
import { connectLocal } from "./memory";
import { systemsFrame } from "../../renderers/interface/clock";
import { setMovementOrientations } from "../systems/movement";
import { requestAction } from "../playerInput";
import { isRemote } from "../mode";
import { getLocalPlayer, selectViewable } from "../players";

it("keeps the active camera while the player becomes a ghost in the same realm", () => {
  const local = createAreaWorld("| ♀    |", { size: 64 });
  const hero = assertHero(local);
  const connection = connectLocal(local);
  try {
    const camera = getCameraMotion(connection.world);
    moveEntity(local, hero, { x: 8, y: 0 });
    hero.STATS.hp = 0;
    for (let frame = 0; frame < 60; frame++) connection.render(systemsFrame);
    expect(getLocalPlayer(connection.world, ["PLAYER"])!.PLAYER.ghost).toBe(true);
    expect(getCameraMotion(connection.world)).toBe(camera);
    expect(camera!.x).toBe(8);
  } finally { connection.close(); }
});

it("reveals the menu on every sight change during the opening animation", () => {
  const local = createTestWorld();
  const connection = connectLocal(local);
  const view = connection.world;
  try {
    const brightness = new Set<number>();
    for (let frame = 0; frame < 126; frame++) {
      connection.render(systemsFrame / 2);
      const actor = getLocalPlayer(view, ["LIGHT"])!;
      brightness.add(getBrightness(view, actor)!);
      expect(view.metadata.visibleCells).toEqual(local.metadata.visibleCells);
    }
    expect(brightness.size).toBeGreaterThan(100);
    expect(getBrightness(view, getLocalPlayer(view, ["LIGHT"]))).toBe(assertHero(local).LIGHT?.brightness);
  } finally { connection.close(); }
});

it("installs an isolated view and sends commands, decisions and acknowledged deltas through memory", () => {
  const local = createTestWorld();
  const messages: string[] = [];
  const connection = connectLocal(local, (direction, json) => {
    const message = JSON.parse(json);
    messages.push(direction + " " + message.type);
  });
  const world = connection.world;
  try {
    expect(messages[0]).toBe("client join");
    expect(messages[1]).toBe("server welcome");
    expect(messages[2]).toBe("server reset");
    expect(messages.at(-1)).toBe("client applied");
    expect(isRemote(world)).toBe(false);
    const hero = assertHero(world);
    const actor = assertHero(local);
    expect(hero).not.toBe(actor);
    expect(hero.POSITION).not.toBe(actor.POSITION);
    for (let frame = 0; frame < 12; frame++) connection.render(systemsFrame);
    const before = actor.POSITION.x;
    setMovementOrientations(world, hero, ["right"]);
    expect(actor.POSITION.x).toBe(before);
    connection.render(systemsFrame);
    expect(actor.POSITION.x).toBe(before + 1);
    expect(hero.POSITION).toEqual(actor.POSITION);
    expect(messages.slice(-5)).toEqual(["client cmd", "server receipt", "server outcome", "server delta", "client applied"]);
    connection.pause(true);
    expect(actor.MOVABLE.orientations).toEqual([]);
    connection.pause(false);
    requestAction(world, hero, { kind: "chat" });
    for (let i = 0; i < 12; i++) connection.render(systemsFrame);
    expect(actor.PLAYER.popup).toBeDefined();
    expect(hero.PLAYER.popup).toBe(actor.PLAYER.popup);
    expect(getLocalPlayer(world, ["PLAYER"])).toBe(hero);
    expect(messages).not.toContain("client resync");
  } finally { connection.close(); }
});

it.each([true, false])("samples only the direction still held after a moving dash, held %s", held => {
  const local = createAreaWorld(createArea(28, 12, { "♀": { x: 2, y: 1 } }), { size: 36 });
  advance(local, 2500);
  const actor = assertHero(local);
  const connection = connectLocal(local);
  const render = (frames: number) => {
    for (let i = 0; i < frames; i++) connection.render(systemsFrame);
  };
  try {
    connection.move(["right"]);
    render(3);
    connection.change(() => castAs(local, actor, { spell: "dash", material: "wood" }, "right"));
    connection.move(["down"]);
    render(4);
    expect(actor.MOVABLE).toBeUndefined();
    expect(connection.world.assertById(local.getEntityId(actor)).MOVABLE).toBeUndefined();
    if (!held) connection.move([]);
    const y = actor.POSITION.y;
    render(45);
    expect(actor.MOVABLE).toBeDefined();
    expect(actor.POSITION.y > y).toBe(held);
    expect(assertHero(connection.world).POSITION).toEqual(actor.POSITION);
  } finally { connection.close(); }
});

it("expires an input received while dashing without reporting a disconnect", () => {
  const local = createAreaWorld(createArea(28, 3, { "♀": { x: 2, y: 1 } }), { size: 36 });
  advance(local, 2500);
  const actor = assertHero(local);
  const outcomes: string[] = [];
  const connection = connectLocal(local, (_, data) => {
    const message = JSON.parse(data);
    if (message.type === "outcome") outcomes.push(message.reason);
  });
  try {
    connection.change(() => castAs(local, actor, { spell: "dash", material: "wood" }, "right"));
    for (let i = 0; i < 4; i++) connection.render(systemsFrame);
    expect(actor.MOVABLE).toBeUndefined();
    connection.action({ kind: "skill" });
    for (let i = 0; i < 4; i++) connection.render(systemsFrame);
    expect(outcomes).toEqual(["cooldown"]);
  } finally { connection.close(); }
});

it("uses the wire codec for both the initial view and deltas without a trace", () => {
  const local = createTestWorld();
  const encode = jest.spyOn(codec, "encodeWireState");
  const decode = jest.spyOn(codec, "decodeWireState");
  const connection = connectLocal(local);
  try {
    const actor = assertHero(local);
    const hero = assertHero(connection.world);
    expect(hero.POSITION).not.toBe(actor.POSITION);
    expect(hero.INVENTORY.items).not.toBe(actor.INVENTORY.items);
    expect(encode).toHaveBeenCalled();
    expect(decode).toHaveBeenCalled();
    encode.mockClear();
    decode.mockClear();
    const start = actor.POSITION.x;
    connection.render(systemsFrame);
    connection.move(["right"]);
    for (let frame = 0; frame < 12; frame++) connection.render(systemsFrame);
    expect(actor.POSITION.x).not.toBe(start);
    expect(hero.POSITION).toEqual(actor.POSITION);
    expect(hero.POSITION).not.toBe(actor.POSITION);
    expect(encode).toHaveBeenCalled();
    expect(decode).toHaveBeenCalled();
  } finally {
    connection.close();
    encode.mockRestore();
    decode.mockRestore();
  }
});

it.each([[16, 2], [39, 4]])("stops after releasing a door crossing at frame %i", (held, distance) => {
  const local = createAreaWorld("|         |\n|  ♀D     |\n|         |", {
    size: 36, legend: { D: "wood_door" },
  });
  const actor = assertHero(local);
  const start = actor.POSITION.x;
  step(local, 64);
  const connection = connectLocal(local);
  const { world } = connection;
  try {
    connection.render(0);
    requestAction(world, assertHero(world), { kind: "interact" });
    for (let frame = 0; frame < 48; frame++) connection.render(systemsFrame);
    connection.move(["right"]);
    for (let frame = 0; frame < held; frame++) connection.render(systemsFrame);
    expect(actor.POSITION.x).toBe(start + distance);
    connection.move([]);
    for (let frame = 0; frame < 20; frame++) connection.render(systemsFrame);
    expect(actor.POSITION.x).toBe(start + distance);
    expect(assertHero(world).POSITION).toEqual(actor.POSITION);
  } finally { connection.close(); }
});

it("shows an arrow hit before the short damage marker expires between updates", () => {
  const area = "|    ♀  A   |";
  const { world: local } = setupHero(area, [
    { skill: "bow", material: "wood", amount: 1 },
    { stackable: "arrow", amount: 4 },
  ], { size: 72, legend: { A: "dummy" } });
  step(local, 64);
  face(local, "right");
  const target = getUnit(local, area, "A");
  const id = local.getEntityId(target);
  const connection = connectLocal(local);
  const { world } = connection;
  try {
    connection.render(0);
    requestAction(world, assertHero(world), { kind: "skill" });
    for (let frame = 0; frame < 30 && !target.SHOOTABLE.shots; frame++)
      connection.render(systemsFrame);
    expect(target.SHOOTABLE.shots).toBe(1);
    expect(world.assertById(id).STATS?.hp).toBe(target.STATS.hp);
    connection.render(systemsFrame);
    expect(presentations.get(world)?.get(id)?.marker?.particles.marker).toBeDefined();
  } finally { connection.close(); }
});

it.each([
  ["wave", "spell", "castWave1"], ["beam", "spell", "castBeam1"],
  ["blast", "spell", "castBlast"], ["dash", "spell", "castDash"],
  ["trap", "aura", "trapAura"], ["bolt", "aura", "castBolt1"],
] as const)("adopts the native %s sequence and spends mana only once", (spell, slot, name) => {
  const local = createTestWorld();
  const actor = assertHero(local);
  giveItems(local, actor, [{ spell, material: "wood", amount: 1 }]);
  actor.STATS.mp = actor.STATS.maxMp = 10;
  advance(local, 2500);
  face(local, "right");
  local.assertByIdAndComponents(actor.MOVABLE.reference, ["REFERENCE"]).REFERENCE.delta = 0;
  let effect: number | undefined;
  const connection = connectLocal(local, (_, json) => {
    const message = JSON.parse(json);
    if (message.type === "outcome") effect = message.effectId;
  });
  const { world } = connection;
  const hero = assertHero(world);
  try {
    connection.render(0);
    requestAction(world, hero, { kind: "spell" });
    connection.render(10);
    const states = presentations.get(world)!;
    const pending = states.get(world.getEntityId(hero))?.previewSpell;
    expect(pending?.name).toBe(name);
    expect(displayedStats(hero, hero.STATS).mp).toBe(9);
    expect(hero.STATS.mp).toBe(10);
    expect(actor.STATS.mp).toBe(10);
    for (let frame = 0; frame < 12 && !effect; frame++) connection.render(systemsFrame);
    expect(effect).toBeDefined();
    expect(states.get(effect!)?.[slot]).toBe(pending);
    expect(actor.STATS.mp).toBe(9);
    expect(displayedStats(hero, hero.STATS).mp).toBe(9);
    for (let frame = 0; frame < 120; frame++) connection.render(systemsFrame);
    expect(states.get(world.getEntityId(hero))?.previewSpell).toBeUndefined();
  } finally { connection.close(); }
});

it.each([
  ["spell", "previewSpell", "spell"],
  ["skill", "previewSkill", "slash"],
] as const)("hands the local %s particles to the committed effect without replaying them", (kind, key, type) => {
  const local = createTestWorld();
  const actor = assertHero(local);
  giveItems(local, actor, [
    { weapon: "sword", material: "iron", amount: 1 },
    { skill: "slash", material: "iron", amount: 1 },
    { stackable: "charge", amount: 2 },
    { spell: "beam", material: "wood", amount: 1 },
  ]);
  actor.STATS.mp = actor.STATS.maxMp = 10;
  advance(local, 2500);
  // Give the prediction a real cooldown window before the authority can cast.
  local.assertByIdAndComponents(actor.MOVABLE.reference, ["REFERENCE"]).REFERENCE.delta = 0;
  let effect: number | undefined;
  const connection = connectLocal(local, (_, json) => {
    const message = JSON.parse(json);
    if (message.type === "outcome") effect = message.effectId;
  });
  const { world } = connection;
  const hero = assertHero(world);
  const remaining = () => kind === "spell" ? actor.STATS.mp :
    countItems(local, actor, { stackable: "charge" });
  try {
    connection.render(0);
    const before = remaining();
    const areas = world.getEntities(["EXERTABLE"]).length;
    requestAction(world, hero, { kind });
    connection.render(10);
    const states = presentations.get(world)!;
    expect(getBumpMotion(hero)).toBeUndefined();
    const pending = states.get(world.getEntityId(hero))![key];
    const particles = Object.values(pending.particles);
    expect(particles.length).toBeGreaterThan(0);
    expect(particles.every(id => id < 0)).toBe(true);
    expect(remaining()).toBe(before);
    expect(world.getEntities(["EXERTABLE"])).toHaveLength(areas);
    for (let frame = 0; frame < 12 && !effect; frame++) connection.render(systemsFrame);
    expect(effect).toBeDefined();
    expect(states.get(effect!)?.[type]).toBe(pending);
    expect(states.get(world.getEntityId(hero))?.[key]).toBeUndefined();
    expect(remaining()).toBe(before - 1);
    for (let frame = 0; frame < 120; frame++) connection.render(systemsFrame);
    expect(particles.every(id => !world.getEntityById(id))).toBe(true);
    expect(remaining()).toBe(before - 1);
  } finally { connection.close(); }
});

it("removes a predicted beam when the host runs out of mana before the cast", () => {
  const local = createTestWorld();
  const actor = assertHero(local);
  giveItems(local, actor, [{ spell: "beam", material: "wood", amount: 1 }]);
  actor.STATS.mp = actor.STATS.maxMp = 1;
  advance(local, 2500);
  // Give the prediction a real cooldown window before the authority can cast.
  local.assertByIdAndComponents(actor.MOVABLE.reference, ["REFERENCE"]).REFERENCE.delta = 0;
  const connection = connectLocal(local);
  const { world } = connection;
  const hero = assertHero(world);
  try {
    connection.render(0);
    requestAction(world, hero, { kind: "spell" });
    connection.render(10);
    const states = presentations.get(world)!.get(world.getEntityId(hero))!;
    const particles = Object.values(states.previewSpell.particles);
    expect(particles.length).toBeGreaterThan(0);
    actor.STATS.mp = 0;
    for (let frame = 0; frame < 12; frame++) connection.render(systemsFrame);
    expect(states.previewSpell).toBeUndefined();
    expect(particles.every(id => !world.getEntityById(id))).toBe(true);
    expect(world.getEntities(["CASTABLE"]).some(e => e.CASTABLE.caster === world.getEntityId(hero))).toBe(false);
  } finally { connection.close(); }
});

it("sends a submission and close in order even before the opening frame arrives", () => {
  const local = createTestWorld();
  advance(local, 2500);
  const commands: string[] = [];
  const outcomes: number[] = [];
  const connection = connectLocal(local, (_, json) => {
    const message = JSON.parse(json);
    if (message.type === "cmd") commands.push(message.verb.kind);
    if (message.type === "outcome") outcomes.push(message.seq);
  });
  const { world } = connection;
  try {
    const hero = assertHero(world);
    requestAction(world, hero, { kind: "chat", index: 2, tab: 0, offset: 0 });
    expect(hero.PLAYER.popup).toBeDefined();
    requestAction(world, hero, { kind: "right" });
    requestAction(world, hero, { kind: "close" });
    expect(hero.PLAYER.popup).toBeUndefined();
    expect(commands).toEqual(["chat"]);
    for (let frame = 0; frame < 36; frame++) connection.render(systemsFrame);
    expect(commands).toEqual(["chat", "right", "close"]);
    expect(new Set(outcomes).size).toBe(3);
    expect(hero.PLAYER.popup).toBeUndefined();
    expect(assertHero(local).PLAYER.popup).toBeUndefined();
  } finally { connection.close(); }
});

it("routes quick grid clicks through the same item command and local tabs as shortcuts", () => {
  const local = createTestWorld();
  advance(local, 2500);
  const actor = assertHero(local);
  giveItems(local, actor, [{ stackable: "apple", amount: 3 }]);
  actor.STATS.hp = 4;
  actor.STATS.maxHp = 20;
  actor.PLAYER.quickItems[1] = { stackable: "apple" };
  const verbs: string[] = [];
  const connection = connectLocal(local, (_, json) => {
    const message = JSON.parse(json);
    if (message.type === "cmd") verbs.push(message.verb.kind);
  });
  const { world } = connection;
  const render = () => {
    for (let frame = 0; frame < 18; frame++) connection.render(systemsFrame);
  };
  try {
    const hero = assertHero(world);
    requestAction(world, hero, { kind: "use" });
    render();
    const view = world.assertByIdAndComponents(hero.PLAYER.popup, ["POPUP"]);
    const amount = () => getQuickSlot(world, hero, 1).amount;
    const before = amount();
    requestAction(world, hero, { kind: "content", index: 0, offset: 1 });
    expect(amount()).toBe(before - 1);
    expect(actor.STATS.hp).toBe(4);
    expect(displayedStats(hero, hero.STATS).hp).toBe(6);
    render();
    expect(actor.STATS.hp).toBe(6);
    expect(displayedStats(hero, hero.STATS).hp).toBe(6);
    expect(amount()).toBe(before - 1);
    requestAction(world, hero, { kind: "content", index: 8, offset: 14 });
    expect(getTab(world, view)).toBe("use");
    const notice = () => presentations.get(world)?.get(world.getEntityId(hero))?.notice;
    connection.render(systemsFrame);
    expect(Object.keys(notice()!.particles)).toHaveLength(10);
    render();
    requestAction(world, hero, { kind: "content", index: 6, offset: 14 });
    expect(getTab(world, view)).toBe("stats");
    render();
    expect(getTab(world, view)).toBe("stats");
    expect(getTab(local, local.assertByIdAndComponents(actor.PLAYER.popup, ["POPUP"]))).toBe("use");
    expect(verbs).toEqual(["use", "use"]);
    render();
    expect(notice()).toBeUndefined();
  } finally { connection.close(); }
});

it("cancels a failed join on edit and goes back from an empty name in one step", () => {
  const local = createTestWorld();
  advance(local, 2500);
  const actor = assertHero(local);
  const portal = createShop(local, { x: 1, y: 0 }, { tabs: ["server"] });
  openPopup(local, actor, portal, true);
  portal.POPUP.server = { adding: true, address: "ws://localhost/" };
  local.metadata.connectServer = jest.fn(() => { local.metadata.serverError = "Join failed!"; });
  local.metadata.cancelServerJoin = jest.fn();
  const connection = connectLocal(local);
  const { world } = connection;
  const hero = assertHero(world);
  const view = world.assertByIdAndComponents(hero.PLAYER.popup, ["POPUP"]);
  const render = () => {
    for (let i = 0; i < 20; i++) connection.render(systemsFrame);
  };
  try {
    render();
    typeChat(world, hero, [0, 1]);
    requestAction(world, hero, { kind: "right" });
    render();
    expect(local.metadata.connectServer).toHaveBeenCalledWith("ws://localhost/", "qw");
    expect(getTabSelections(world, view)).toEqual([0, 1]);
    jest.mocked(local.metadata.cancelServerJoin).mockClear();
    requestAction(world, hero, { kind: "left" });
    expect(getTabSelections(world, view)).toEqual([]);
    expect(local.metadata.cancelServerJoin).toHaveBeenCalled();
    expect(world.metadata.serverError).toBe("");
    requestAction(world, hero, { kind: "left" });
    render();
    expect(view.POPUP.server).toEqual({ adding: true });
  } finally { connection.close(); }
});

it("keeps quick edits local until assigning or clearing a key", () => {
  const local = createTestWorld();
  advance(local, 2500);
  const actor = assertHero(local);
  giveItems(local, actor, [{ stackable: "apple", amount: 3 }]);
  const verbs: string[] = [];
  const connection = connectLocal(local, (_, json) => {
    const message = JSON.parse(json);
    if (message.type === "cmd") verbs.push(message.verb.kind);
  });
  const { world } = connection;
  const hero = assertHero(world);
  const render = () => {
    for (let frame = 0; frame < 18; frame++) connection.render(systemsFrame);
  };
  try {
    requestAction(world, hero, { kind: "use" });
    requestAction(world, hero, { kind: "right" });
    requestAction(world, hero, { kind: "content", index: 2, offset: 6 });
    const view = world.assertByIdAndComponents(hero.PLAYER.popup, ["POPUP"]);
    const path = () => getTabSelections(world, view);
    expect(path()).toEqual([0, 4]);
    render();
    expect(path()).toEqual([0, 4]);
    requestAction(world, hero, { kind: "left" });
    expect(path()).toEqual([0]);
    requestAction(world, hero, { kind: "use", index: 4 });
    expect(verbs).toEqual(["use"]);
    requestAction(world, hero, { kind: "right" });
    expect(actor.PLAYER.quickItems[4]).toBeUndefined();
    expect(getQuickSlot(world, hero, 4).item).toMatchObject({ stackable: "apple" });
    expect(path()).toEqual([]);
    render();
    expect(actor.PLAYER.quickItems[4]).toMatchObject({ stackable: "apple" });
    expect(path()).toEqual([]);
    requestAction(world, hero, { kind: "right" });
    requestAction(world, hero, { kind: "use", index: 4 });
    render();
    expect(actor.PLAYER.quickItems[4]).toBeUndefined();
    expect(path()).toEqual([0]);
    requestAction(world, hero, { kind: "left" });
    expect(path()).toEqual([]);
    expect(verbs).toEqual(["use", "right", "use"]);
  } finally { connection.close(); }
});

it("rolls back a predicted quick use when the host changes the quick slot", () => {
  const local = createTestWorld();
  advance(local, 2500);
  const actor = assertHero(local);
  giveItems(local, actor, [{ stackable: "apple", amount: 3 }]);
  actor.PLAYER.quickItems[1] = { stackable: "apple" };
  actor.STATS.hp = actor.STATS.maxHp - 1;
  const reasons: string[] = [];
  const connection = connectLocal(local, (_, json) => {
    const message = JSON.parse(json);
    if (message.type === "outcome") reasons.push(message.reason);
  });
  const { world } = connection;
  try {
    const hero = assertHero(world);
    const slot = () => getQuickSlot(world, hero, 1);
    const amount = slot().amount;
    requestAction(world, hero, { kind: "use", index: 1 });
    expect(slot().amount).toBe(amount - 1);
    actor.PLAYER.quickItems[1] = { stackable: "banana" };
    for (let frame = 0; frame < 12; frame++) connection.render(systemsFrame);
    expect(reasons).toEqual(["invalid-target"]);
    connection.change(() => { actor.PLAYER.quickItems[1] = { stackable: "apple" }; });
    connection.render(systemsFrame);
    expect(slot().amount).toBe(amount);
    expect(getQuickSlot(local, actor, 1).amount).toBe(amount);
  } finally { connection.close(); }
});

it("shows the oak arm one segment per change in both directions", () => {
  const world = createAreaWorld(Array.from({ length: 14 }, (_, y) =>
    `|       ${y === 2 ? "O" : y === 11 ? "♀" : " "}       |`).join("\n"), { size: 48 });
  step(world, 35);
  const oak = world.assertComponents(getIdentifier(world, "oak_boss")!, ["BEHAVIOUR", "STATS"]);
  oak.BEHAVIOUR.patterns = [];
  const stem = getFragment(world, { x: 7, y: 4 })!;
  createSequence<"branch", BranchSequence>(world, stem, "branch", "oakBranch", {
    grow: true, limbs: [], threshold: oak.STATS.hp - 5,
  });
  const connection = connectLocal(world);
  const counts: number[] = [];
  try {
    for (let frame = 1; frame <= 45; frame++) {
      if (frame === 18) oak.STATS.hp -= 6;
      connection.render(systemsFrame);
      const count = connection.world.getEntities(["FRAGMENT", "FOG"]).filter(part =>
        part.FRAGMENT.structure === world.getEntityId(oak) && part.FOG.visibility === "visible").length;
      if (count !== counts.at(-1)) counts.push(count);
    }
    expect(Math.max(...counts)).toBeGreaterThan(counts[0] + 3);
    expect(counts.at(-1)).toBe(counts[0]);
    counts.slice(1).forEach((value, i) => expect(Math.abs(value - counts[i])).toBe(1));
  } finally { connection.close(); }
});

it("publishes a displacement without waiting for input or the world tick", () => {
  const local = createTestWorld();
  advance(local, 2500);
  const actor = assertHero(local);
  const connection = connectLocal(local);
  try {
    connection.render(systemsFrame);
    const hero = assertHero(connection.world);
    connection.change(() => { moveEntity(local, actor, { ...actor.POSITION, x: actor.POSITION.x + 1 }); });
    connection.render(systemsFrame);
    expect(hero.POSITION).toEqual(actor.POSITION);
  } finally { connection.close(); }
});

it("coalesces quiet steps but publishes new feedback before the next world tick", () => {
  const local = createTestWorld();
  advance(local, 2500);
  const actor = assertHero(local);
  let deltas = 0;
  const connection = connectLocal(local, (_, data) => {
    if (JSON.parse(data).type === "delta") deltas++;
  });
  try {
    connection.render(systemsFrame);
    const before = deltas;
    for (let i = 0; i < 5; i++) connection.render(systemsFrame);
    expect(deltas - before).toBeLessThan(5);
    const hero = assertHero(connection.world);
    for (const text of ["First", "Second"]) {
      connection.change(() => queueMessage(local, actor, {
        line: createText(text), orientation: "up", fast: true, delay: 0,
      }));
      connection.render(systemsFrame);
      expect(hero.SEQUENCABLE?.states.message?.args.index)
        .toBe(actor.SEQUENCABLE?.states.message?.args.index);
    }
    expect(hero.SEQUENCABLE?.states.message?.args.index).toBeGreaterThanOrEqual(2);
  } finally { connection.close(); }
});

it("applies a multipart delta once and keeps the same actor and view", () => {
  const local = createTestWorld();
  const messages: string[] = [];
  const connection = connectLocal(local, (_, json) => messages.push(JSON.parse(json).type));
  try {
    const hero = assertHero(connection.world);
    messages.length = 0;
    connection.change(() => {
      local.metadata.gameEntity.LEVEL.serverPlayers =
        Array.from({ length: 4800 }, (_, i) => ({ id: String(i), status: "online" as const, admin: false }));
    });
    connection.render(systemsFrame);
    expect(messages.filter(type => type === "deltaPart").length).toBeGreaterThan(1);
    expect(messages.filter(type => type === "applied")).toHaveLength(1);
    expect(connection.world.metadata.gameEntity.LEVEL.serverPlayers).toHaveLength(4800);
    connection.render(systemsFrame);
    expect(messages.at(-2)).toBe("delta");
    expect(messages).not.toContain("reset");
    expect(assertHero(connection.world)).toBe(hero);
  } finally { connection.close(); }
});

it.each([false, true])("samples only the final tap in a burst without reconnecting (release %s)", release => {
  const local = createTestWorld();
  const replies: { type: string; reason?: string }[] = [];
  const connection = connectLocal(local, (direction, json) => {
    if (direction === "server") replies.push(JSON.parse(json));
  });
  try {
    const actor = assertHero(local);
    for (let frame = 0; frame < 12; frame++) connection.render(systemsFrame);
    const start = actor.POSITION.x;
    for (let i = 0; i < 13; i++) {
      connection.move([i % 2 ? "left" : "right"]);
      if (i < 12 || release) connection.move([]);
    }
    for (let frame = 0; frame < 15; frame++) connection.render(systemsFrame);
    expect(replies.filter(message => message.type === "welcome")).toHaveLength(1);
    expect(replies.filter(message => message.type === "outcome")).toHaveLength(release ? 1 : 2);
    expect(replies.some(message => message.reason === "busy" || message.reason === "rate")).toBe(false);
    expect(actor.POSITION.x).toBe(start + (release ? 1 : 2));
    expect(assertHero(connection.world).POSITION).toEqual(actor.POSITION);
  } finally { connection.close(); }
});

it("sends byte-identical gameplay messages over both adapters and probes only the WebSocket", () => {
  jest.useFakeTimers();
  const outgoing: string[] = [];
  const replies: string[] = [];
  const sent: string[] = [];
  const socket = {
    readyState: 1,
    bufferedAmount: 0,
    onopen: () => {},
    onmessage: (event: { data: string }) => {},
    send: (data: string) => sent.push(data),
    close: () => {},
  };
  const local = connectLocal(createTestWorld(), (direction, json) =>
    (direction === "client" ? outgoing : replies).push(json));
  const remote = connectServer("localhost:3001", {
    storage: { getItem: () => null, setItem: () => {} },
    socket: () => socket as unknown as WebSocket,
  });
  const flush = () => {
    for (const data of replies.splice(0)) socket.onmessage({ data });
    expect(sent.filter(data => JSON.parse(data).type !== "ping")).toEqual(outgoing);
  };
  const advance = (count: number) => {
    for (let frame = 0; frame < count; frame++) {
      jest.advanceTimersByTime(34);
      local.render(systemsFrame);
      remote.render(systemsFrame);
      flush();
    }
    const hero = assertHero(local.world);
    const other = assertHero(remote.world);
    expect(other.POSITION).toEqual(hero.POSITION);
    expect(other.MOVABLE).toEqual(hero.MOVABLE);
    expect(other.PLAYER.popup).toEqual(hero.PLAYER.popup);
  };
  try {
    socket.onopen();
    flush();
    expect(sent.map(data => JSON.parse(data).type)).toContain("ping");
    advance(12);
    for (const client of [local, remote]) client.move(["right"]);
    advance(8);
    for (const client of [local, remote]) client.move([]);
    advance(5);
    for (const client of [local, remote]) client.action({ kind: "chat" });
    advance(12);
    expect(assertHero(local.world).PLAYER.popup).toBeDefined();
    for (const client of [local, remote]) client.pause(true);
    flush();
    const types = sent.map(data => JSON.parse(data).type);
    expect(types).toEqual(expect.arrayContaining(["join", "applied", "cmd", "ping"]));
    expect(types).not.toContain("resync");
  } finally {
    local.close();
    remote.close();
    jest.useRealTimers();
  }
});

it("reads and scrolls the built-in release history without a repair or lost selection", () => {
  const local = createTestWorld();
  const sign = local.getEntities(["IDENTIFIABLE", "POSITION"]).find(
    entity => entity.IDENTIFIABLE.name === "updates_sign"
  )!;
  moveEntity(local, assertHero(local), { ...sign.POSITION, x: sign.POSITION.x - 1 });
  const messages: string[] = [];
  const connection = connectLocal(local, (_, json) => messages.push(JSON.parse(json).type));
  const { world } = connection;
  const advance = () => {
    for (let frame = 0; frame < 32; frame++) connection.render(systemsFrame);
  };
  try {
    advance();
    const hero = assertHero(world);
    requestAction(world, hero, { kind: "interact" });
    advance();
    const reader = world.assertByIdAndComponents(hero.PLAYER.popup, ["POPUP"]);
    expect(reader.POPUP.dialogs!.length).toBeGreaterThan(1);
    connection.move(["down"]);
    connection.move([]);
    requestAction(world, hero, { kind: "right" });
    advance();
    expect(getTabSelections(world, reader)).toEqual([1]);
    requestAction(world, hero, { kind: "left" });
    expect(getVerticalIndex(world, reader)).toBe(1);
    requestAction(world, hero, { kind: "close" });
    advance();
    expect(hero.PLAYER.popup).toBeUndefined();
    expect(messages.filter(type => type === "reset")).toHaveLength(1);
    expect(messages).not.toContain("resync");
  } finally { connection.close(); }
});

it("keeps the solo dungeon room centered when walking and closing gear", () => {
  const local = createTestWorld({ level: "LEVEL_TUTORIAL" });
  const connection = connectLocal(local);
  const { world } = connection;
  const advance = () => {
    for (let frame = 0; frame < 20; frame++) connection.render(systemsFrame);
  };
  const camera = (scene: typeof world) =>
    selectViewable(scene.getEntities(["VIEWABLE", "POSITION"]), scene)!;
  try {
    advance();
    const hero = assertHero(world);
    const room = camera(local);
    expect(room.SEQUENCABLE?.states.npc?.name).toBe("tutorialNpc");
    connection.move(["right"]);
    advance();
    connection.move([]);
    expect(hero.POSITION.x).not.toBe(room.POSITION.x);
    expect(world.getEntityId(camera(world))).toBe(local.getEntityId(room));
    requestAction(world, hero, { kind: "gear" });
    for (let frame = 0; frame < 20; frame++) {
      connection.render(systemsFrame);
      expect(camera(world).POSITION).toEqual(room.POSITION);
    }
    expect(hero.PLAYER.popup).toBeDefined();
    requestAction(world, hero, { kind: "close" });
    advance();
    expect(hero.PLAYER.popup).toBeUndefined();
    expect(world.getEntityId(camera(world))).toBe(local.getEntityId(room));
  } finally { connection.close(); }
});

it("binds explored terrain to a map opened outside the personal menu", () => {
  const local = createTestWorld();
  const actor = assertHero(local);
  advance(local, 2500);
  giveItems(local, actor, [{ accessory: "map", material: "gold", amount: 1 }]);
  const popup = createShop(local, { x: 1, y: 0 }, { tabs: ["map"] });
  openPopup(local, actor, popup, true);
  const connection = connectLocal(local);
  const { world } = connection;
  try {
    connection.render(systemsFrame);
    const view = world.assertByIdAndComponents(assertHero(world).PLAYER.popup, ["POPUP"]);
    const expected = buildMapView(local, popup).content;
    expect(expected.length).toBeGreaterThan(0);
    expect(buildMapView(world, view).content).toEqual(expected);
  } finally { connection.close(); }
});

it("zooms through every Map scale without commands or a host cursor change", () => {
  const local = createTestWorld();
  const actor = assertHero(local);
  advance(local, 2500);
  giveItems(local, actor, [{ accessory: "map", material: "gold", amount: 1 }]);
  const verbs: string[] = [];
  const connection = connectLocal(local, (_, json) => {
    const message = JSON.parse(json);
    if (message.type === "cmd") verbs.push(message.verb.kind);
  });
  const world = connection.world;
  const hero = assertHero(world);
  try {
    connection.render(systemsFrame);
    expect(mapView.has(world)).toBe(true);
    requestAction(world, hero, { kind: "gear" });
    for (let frame = 0; frame < 20; frame++) connection.render(systemsFrame);
    const view = world.assertByIdAndComponents(hero.PLAYER.popup, ["POPUP"]);
    const host = local.assertByIdAndComponents(actor.PLAYER.popup, ["POPUP"]);
    const gear = host.POPUP.horizontalIndex;
    expect(mapView.has(world)).toBe(true);
    requestAction(world, hero, { kind: "map" });
    expect(view.POPUP.tabs[view.POPUP.horizontalIndex]).toBe("map");
    for (let zoom = 0; zoom < 4; zoom++) {
      if (zoom) requestAction(world, hero, { kind: "down" });
      expect(getVerticalIndex(world, view)).toBe(zoom);
      const reference = { ...host, POPUP: { ...host.POPUP,
        horizontalIndex: view.POPUP.horizontalIndex,
        verticalIndezes: [...view.POPUP.verticalIndezes],
      } };
      expect(buildMapView(world, view).content).toEqual(buildMapView(local, reference).content);
      connection.render(systemsFrame);
      expect(getVerticalIndex(world, view)).toBe(zoom);
    }
    expect(host.POPUP.horizontalIndex).toBe(gear);
    expect(verbs).toEqual(["gear"]);
    requestAction(world, hero, { kind: "close" });
    for (let frame = 0; frame < 15; frame++) connection.render(systemsFrame);
    expect(hero.PLAYER.popup).toBeUndefined();
    expect(mapView.has(world)).toBe(true);
    expect(verbs).toEqual(["gear", "close"]);
  } finally { connection.close(); }
});

it.each(skills)("predicts %s from native equipment and retires its preview", skill => {
  const local = createTestWorld();
  const actor = assertHero(local);
  giveItems(local, actor, [
    ...(skill === "spear" || skill === "wand"
      ? [{ skill, weapon: skill, material: "iron" as const, amount: 1 }]
      : [{ weapon: "sword" as const, material: "iron" as const, amount: 1 },
         { skill, material: "iron" as const, amount: 1 }]),
    { stackable: "charge", amount: 3 }, { stackable: "arrow", amount: 3 },
  ]);
  advance(local, 2500);
  face(local, "right");
  local.assertByIdAndComponents(actor.MOVABLE.reference, ["REFERENCE"]).REFERENCE.delta = 0;
  const connection = connectLocal(local);
  const { world } = connection;
  const hero = assertHero(world);
  const id = world.getEntityId(hero);
  try {
    connection.render(0);
    requestAction(world, hero, { kind: "skill" });
    connection.render(10);
    const states = presentations.get(world)?.get(id);
    const key = skill === "zap" || skill === "block" ? "condition" : "previewSkill";
    const preview = states?.[key];
    expect(preview?.name).toBe({
      zap: "zapCondition", block: "blockCondition", wand: "castBolt1", spear: "chargeSpear",
      bow: "projectedLaunch", totem: "projectedLaunch", slash: "chargeSlash",
    }[skill]);
    expect(countItems(local, actor, { stackable: "charge" })).toBe(3);
    expect(countItems(local, actor, { stackable: "arrow" })).toBe(3);
    for (let frame = 0; frame < 20; frame++) connection.render(systemsFrame);
    expect(countItems(local, actor, { stackable: "charge" })).toBe(
      ["slash", "zap", "block", "totem"].includes(skill) ? 2 : 3);
    expect(countItems(local, actor, { stackable: "arrow" })).toBe(skill === "bow" ? 2 : 3);
    expect(presentations.get(world)?.get(id)?.previewSkill).toBeUndefined();
  } finally { connection.close(); }
});

it("shows a quick loadout change before the host and uses the new spell for the next action", () => {
  const local = createTestWorld();
  const actor = assertHero(local);
  giveItems(local, actor, [{ spell: "beam", material: "wood", amount: 1 },
    { spell: "wave", material: "iron", amount: 1 }]);
  actor.STATS.mp = actor.STATS.maxMp = 10;
  advance(local, 2500);
  const old = actor.EQUIPPABLE!.spell;
  const id = actor.INVENTORY!.items.find(id => local.getEntityById(id)?.ITEM?.spell === "wave")!;
  assignQuickItem(local, actor, local.assertByIdAndComponents(id, ["ITEM"]).ITEM, 4);
  const connection = connectLocal(local);
  const { world } = connection;
  try {
    connection.render(0);
    const hero = assertHero(world);
    requestAction(world, hero, { kind: "use", index: 4 });
    expect(hero.EQUIPPABLE?.spell).toBe(id);
    expect(hero.ACTIONABLE?.spell).toBe(id);
    expect(actor.EQUIPPABLE?.spell).toBe(old);
    requestAction(world, hero, { kind: "spell" });
    connection.render(10);
    expect(presentations.get(world)?.get(world.getEntityId(hero))?.previewSpell?.name).toBe("castWave1");
    for (let frame = 0; frame < 30; frame++) connection.render(systemsFrame);
    expect(actor.EQUIPPABLE?.spell).toBe(id);
    expect(hero.EQUIPPABLE).toEqual(actor.EQUIPPABLE);
    expect(hero.STATS.mp).toBe(9);
  } finally { connection.close(); }
});

it("rolls back a rejected equipment change and its dependent cast", () => {
  const local = createTestWorld();
  const actor = assertHero(local);
  giveItems(local, actor, [{ spell: "beam", material: "wood", amount: 1 },
    { spell: "wave", material: "iron", amount: 1 }]);
  actor.STATS.mp = actor.STATS.maxMp = 10;
  advance(local, 2500);
  const id = actor.INVENTORY!.items.find(id => local.getEntityById(id)?.ITEM?.spell === "wave")!;
  assignQuickItem(local, actor, local.assertByIdAndComponents(id, ["ITEM"]).ITEM, 4);
  const connection = connectLocal(local);
  const { world } = connection;
  try {
    connection.render(0);
    const hero = assertHero(world);
    const key = world.getEntityId(hero);
    requestAction(world, hero, { kind: "use", index: 4 });
    requestAction(world, hero, { kind: "spell" });
    expect(hero.EQUIPPABLE?.spell).toBe(id);
    expect(presentations.get(world)?.get(key)?.previewSpell?.name).toBe("castWave1");
    delete actor.PLAYER.quickItems[4];
    for (let frame = 0; frame < 30; frame++) connection.render(systemsFrame);
    expect(hero.EQUIPPABLE).toEqual(actor.EQUIPPABLE);
    expect(hero.EQUIPPABLE?.spell).not.toBe(id);
    expect(presentations.get(world)?.get(key)?.previewSpell).toBeUndefined();
    expect(displayedStats(hero, hero.STATS).mp).toBe(actor.STATS.mp);
    expect(world.getEntities(["SEQUENCABLE"]).some(e =>
      e.SEQUENCABLE.states.spell?.name === "castWave1")).toBe(false);
  } finally { connection.close(); }
});

it.each(["beam", "wave", "bolt", "wand"] as const)("retracts a provisional %s impact without modifying the victim", spell => {
  const area = "|       |\n|  ♀A   |\n|       |";
  const item = spell === "wand" ? { skill: spell, weapon: spell, material: "iron" as const } :
    { spell, material: "wood" as const };
  const { world: local, hero } = setupHero(area, [
    { ...item, amount: 1 }, { stackable: "charge", amount: 3 },
  ], { size: 48, legend: { A: "dummy" } });
  hero.STATS.mp = hero.STATS.maxMp = 10;
  step(local, 70);
  face(local, "right");
  const unit = getUnit(local, area, "A");
  const connection = connectLocal(local);
  const { world } = connection;
  try {
    connection.render(0);
    const target = world.assertByIdAndComponents(local.getEntityId(unit), ["STATS"]);
    const hp = target.STATS.hp;
    const reject = previewCast(world, spell === "wand" ? "skill" : "spell", "right");
    expect(reject).toBeDefined();
    for (let n = 0; n < 20 && !predictedHealth.has(target); n++)
      renderPresentations(world, world.metadata.elapsed + 500, 25, 500);
    const estimate = predictedHealth.get(target) ?? hp;
    // Plain Bolt has no player damage bonus. A wand uses the same
    // animation but carries the actual weapon damage.
    expect(estimate < hp).toBe(spell !== "bolt");
    const messages = presentations.get(world)?.get(world.getEntityId(target))?.message?.args.messages;
    expect(messages ?? []).toHaveLength(spell === "bolt" ? 0 : 1);
    expect(target.STATS.hp).toBe(hp);
    expect(unit.STATS.hp).toBe(hp);
    reject!(true);
    expect(presentations.get(world)?.get(world.getEntityId(target))?.message).toBeUndefined();
    expect(predictedHealth.has(target)).toBe(false);
    expect(target.STATS.hp).toBe(hp);
    expect(world.getEntities(["EXERTABLE"])).toHaveLength(0);
    const equipped = hero.EQUIPPABLE[spell === "wand" ? "weapon" : "spell"];
    castSpell(local, hero, local.assertByIdAndComponents(equipped, ["ITEM"]), "right");
    for (let n = 0; n < 20 && unit.STATS.hp === hp; n++) step(local);
    expect(unit.STATS.hp).toBe(estimate);
  } finally {
    connection.close();
  }
});

it("retracts lethal spell decay without removing the confirmed occupant or awarding drops", () => {
  const area = "|       |\n|  ♀A   |\n|       |";
  const { world: local, hero } = setupHero(area, [
    { spell: "beam", material: "wood", amount: 1 },
  ], { size: 48, legend: { A: "dummy" } });
  hero.STATS.mp = hero.STATS.maxMp = 10;
  step(local, 70);
  face(local, "right");
  const unit = getUnit(local, area, "A");
  unit.STATS.hp = 1;
  const id = local.getEntityId(unit);
  const connection = connectLocal(local);
  const { world } = connection;
  try {
    connection.render(0);
    const target = world.assertByIdAndComponents(id, ["STATS", "INVENTORY"]);
    const items = [...target.INVENTORY.items];
    playedSounds.length = 0;
    const reject = previewCast(world, "spell", "right", 0);
    expect(playedSounds).toEqual(["beam"]);
    for (let n = 0; n < 28; n++) renderPresentations(world, world.metadata.elapsed + 700, 25, 700);
    const decay = presentations.get(world)?.get(id)?.decay;
    expect(decay?.name).toBe("creatureDecay");
    expect(decay?.particles.decay).toBeLessThan(0);
    expect(predictedHealth.get(target)).toBe(0);
    const particle = decay!.particles.decay;
    const fibre = world.assertById(particle);
    reject!(true);
    expect(isDisposed(fibre)).toBe(true);
    expect(decay!.particles.decay).toBeUndefined();
    world.cleanup();
    expect(world.getEntityById(particle)).toBeUndefined();
    expect(presentations.get(world)?.get(id)?.decay).toBeUndefined();
    expect(predictedHealth.has(target)).toBe(false);
    expect(world.assertById(id)).toBe(target);
    expect(target.STATS.hp).toBe(1);
    expect(target.INVENTORY.items).toEqual(items);
    expect(playedSounds.filter(name => name === "magic")).toHaveLength(1);
  } finally { connection.close(); }
});

it.each([true, false])("replays consecutive shortcuts across the first result (rejected %s)", reject => {
  const local = createTestWorld();
  const actor = assertHero(local);
  giveItems(local, actor, [{ spell: "beam", material: "wood", amount: 1 },
    { spell: "wave", material: "iron", amount: 1 }, { spell: "bolt", material: "gold", amount: 1 }]);
  advance(local, 2500);
  const [wave, bolt] = ["wave", "bolt"].map((spell, index) => {
    const id = actor.INVENTORY!.items.find(id => local.getEntityById(id)?.ITEM?.spell === spell)!;
    assignQuickItem(local, actor, local.assertByIdAndComponents(id, ["ITEM"]).ITEM, 4 + index);
    return id;
  });
  const connection = connectLocal(local);
  const { world } = connection;
  try {
    connection.render(0);
    const hero = assertHero(world);
    requestAction(world, hero, { kind: "use", index: 4 });
    expect(hero.EQUIPPABLE?.spell).toBe(wave);
    requestAction(world, hero, { kind: "use", index: 5 });
    expect(hero.EQUIPPABLE?.spell).toBe(bolt);
    if (reject) delete actor.PLAYER.quickItems[4];
    for (let frame = 0; frame < 30; frame++) {
      connection.render(systemsFrame);
      expect(hero.EQUIPPABLE?.spell).toBe(bolt);
      expect(hero.ACTIONABLE?.spell).toBe(bolt);
    }
    expect(actor.EQUIPPABLE?.spell).toBe(bolt);
  } finally { connection.close(); }
});

it("stops sounding beam impacts when the trailing edge passes the target", () => {
  const area = "|               |\n|   ♀  A        |\n|               |";
  const { world, hero } = setupHero(area, [
    { spell: "beam", material: "wood", amount: 1 },
  ], { size: 48, legend: { A: "dummy" } });
  hero.STATS.mp = hero.STATS.maxMp = 10;
  step(world, 70);
  face(world, "right");
  const target = getUnit(world, area, "A");
  const hp = target.STATS.hp;
  const client = connectLocal(world);
  try {
    client.render(0);
    playedSounds.length = 0;
    client.action({ kind: "spell" });
    for (let i = 0; i < 125; i++) client.render(systemsFrame);
    expect(playedSounds.filter(sound => sound === "beam")).toHaveLength(1);
    expect(playedSounds.filter(sound => sound === "magic")).toHaveLength(3);
    expect(hp - target.STATS.hp).toBe(6);
  } finally { client.close(); }
});
