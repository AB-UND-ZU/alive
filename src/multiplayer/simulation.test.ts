import createWorld, { World } from "../engine/ecs";
import { getBumpMotion, getCameraMotion, getMotion, updateCameraMotion } from "../engine/motion";
import { defaultLight } from "../engine/systems/consume";
import { getCell, moveEntity } from "../engine/systems/map";
import { isPassable } from "../engine/systems/movement";
import { selectTarget } from "../engine/systems/target";
import { countItems, findEntityAt, getMessages } from "../testing/harness";
import { placeDrop } from "../features/items/helpers";
import { getParticles } from "../engine/systems/sequence";
import { sleep1, sleep2 } from "../game/assets/ui";
import { playedSounds } from "../testing/env";
import { serverKey, serverUrl } from "./servers";
import { simulate, solo, startRoom, serverClock } from "./client";
import { applyUpdate, checkpoint, difference, project, restore, Update } from "./protocol";
import { createRoom, joinRoom, prepareRoom } from "./room";
import { anchors } from "./effects";
import { createSequence } from "../engine/systems/sequence";
import { Action, advanceTo, choiceOf, Command, nextDeadline, perform, readyIn, targetOf } from "./simulation";

it("infers the WebSocket protocol for a host or IP with an optional port", () => {
  expect(serverUrl("localhost:3101", false)).toBe("ws://localhost:3101/");
  expect(serverUrl("EXAMPLE.COM", true)).toBe("wss://example.com/");
  expect(serverUrl("127.0.0.1", false)).toBe("ws://127.0.0.1/");
  expect(serverUrl("[::1]:8443", true)).toBe("wss://[::1]:8443/");
  for (const host of ["", "ws://host", "user@host", "host?x", "host/path", "host:65536", "host:0"])
    expect(() => serverUrl(host, false)).toThrow();
});

function pair() {
  const room = createRoom();
  const w = room.world;
  const a = joinRoom(room, 0);
  const b = joinRoom(room, 1);
  const move = (id: number, x: number, y: number) => moveEntity(w, w.assertById(id), { x, y });
  const elapse = (ms = 350) => advanceTo(w, w.metadata.elapsed + ms);
  const action = (id: number, action: Action) => {
    elapse();
    return perform(w, id, {
      action,
      target: targetOf(w, id, action),
      choice: choiceOf(w, id, action),
    });
  };
  return { w, a, b, move, elapse, action };
}

function client(w: World, id: number) {
  const c = createWorld();
  c.metadata.controlled = id;
  prepareRoom(c, false);
  const sent: Command[] = [];
  const clock = { now: w.metadata.elapsed };
  let frame = project(w, id);
  const reset = { ...difference(frame), reset: { player: id, level: 1, view: 1 } };
  const local = simulate(
    c,
    applyUpdate(JSON.parse(JSON.stringify(reset))),
    1,
    (cmd) => sent.push(cmd),
    () => clock.now
  );
  function publish(result: Partial<Update> = {}) {
    const next = project(w, id);
    const diff = { ...difference(next, frame), ...result };
    local.receive(JSON.parse(JSON.stringify(diff)));
    frame = next;
    return diff;
  }
  return { c, clock, sent, local, publish };
}

it("plays a peer's full swing and impact without restarting the attacker's hit", () => {
  const { w, a, b, move, elapse } = pair();
  elapse(1400);
  move(a, 50, 31);
  move(b, 48, 31);
  const sender = client(w, a);
  const observer = client(w, b);
  const { c } = observer;
  const attacker = c.assertByIdAndComponents(a, ["EQUIPPABLE", "SEQUENCABLE"]);
  const target = findEntityAt(c, { x: 51, y: 31 }, ["NPC", "SEQUENCABLE", "STATS"])!;
  const weapon = c.assertByIdAndComponents(attacker.EQUIPPABLE.weapon!, ["ORIENTABLE"]);
  const advance = (ms: number) => {
    for (const peer of [sender, observer]) {
      peer.clock.now += ms;
      peer.local.controller.advance();
    }
  };
  sender.local.controller.act({ move: "right" });
  expect(perform(w, a, sender.sent[0])).toBe(true);
  advance(130);
  sender.publish({ ok: [1] });
  observer.publish();
  const bump = getBumpMotion(attacker);
  expect(bump?.startedAt).toBe(observer.clock.now);
  expect(getBumpMotion(sender.c.assertById(a))?.startedAt).toBe(1400);
  expect(weapon.ORIENTABLE.facing).toBe("right");
  expect(target.STATS.hp).toBe(0);
  expect(attacker.ACTIONABLE).toBeUndefined();
  expect(attacker.INVENTORY?.items).toEqual([]);
  const impact = c.getEntities(["SEQUENCABLE", "POSITION"]).find((e) => anchors.has(e))!;
  expect(impact.POSITION).toEqual(target.POSITION);
  const scratch = c.assertById(impact.SEQUENCABLE.states.marker!.particles.scratch);
  expect(getMotion(scratch)?.startedAt).toBe(observer.clock.now);

  elapse(100);
  advance(100);
  sender.publish();
  observer.publish();
  expect(sender.c.assertById(a).SEQUENCABLE?.states.melee).toBeUndefined();
  expect(sender.c.assertById(c.getEntityId(target)).SEQUENCABLE?.states.marker).toBeUndefined();
  expect(getBumpMotion(attacker)).toBe(bump);
  expect(weapon.ORIENTABLE.facing).toBe("right");
  expect(c.assertById(impact.SEQUENCABLE.states.marker!.particles.scratch)).toBe(scratch);
  advance(100);
  expect(c.getEntities(["POSITION"]).some((e) => anchors.has(e))).toBe(false);
  expect(weapon.ORIENTABLE.facing).toBeUndefined();
});

it("plays a lethal hit once even when its entire lifetime arrives in one batch", () => {
  const { w, a, b, move, elapse } = pair();
  elapse(1400);
  move(a, 50, 31);
  move(b, 48, 31);
  const { c, clock, local } = client(w, b);
  const base = project(w, b);
  perform(w, a, { move: "right" });
  const hit = project(w, b);
  const update = difference(hit, base);
  expect(update.effects?.map((e) => e.slot)).toEqual(["marker", "melee"]);
  expect(update.effects?.every((e) => e.at === 1400)).toBe(true);
  for (const effect of update.effects!) expect(hit.rows.has(effect.id)).toBe(false);
  elapse();
  const end = project(w, b);
  clock.now += 475;
  local.controller.advance();
  local.receive(update, difference(end, hit));
  const actor = c.assertByIdAndComponents(a, ["SEQUENCABLE", "MELEE"]);
  const swing = actor.SEQUENCABLE.states.melee!;
  expect(swing.elapsed).toBe(0);
  expect(actor.MELEE.hits).toBe(1);
  const impact = c.getEntities(["SEQUENCABLE"]).find((e) => anchors.has(e))!;
  const scratch = impact.SEQUENCABLE.states.marker!.particles.scratch;
  expect(c.getEntityById(scratch)).toBeDefined();
  const snapshot = checkpoint(c, end);
  for (const id of [swing.reference, scratch, c.getEntityId(impact)])
    expect(snapshot.rows.has(id)).toBe(false);
  clock.now += 100;
  local.controller.advance();
  local.receive({ t: end.t, next: end.next, effects: update.effects });
  expect(actor.SEQUENCABLE.states.melee).toBe(swing);
  expect(swing.elapsed).toBe(100);
  clock.now += 100;
  local.controller.advance();
  expect(actor.SEQUENCABLE.states.melee).toBeUndefined();
  expect(c.getEntityById(scratch)).toBeUndefined();
});

it("cancels the predicted swing and impact when the server rejects the command", () => {
  const { w, a, move, elapse } = pair();
  elapse(1400);
  move(a, 50, 31);
  const { c, local, publish } = client(w, a);
  const hero = c.assertByIdAndComponents(a, ["SEQUENCABLE", "EQUIPPABLE"]);
  const eye = findEntityAt(c, { x: 51, y: 31 }, ["NPC", "SEQUENCABLE", "STATS"])!;
  local.controller.act({ move: "right" });
  const scratch = eye.SEQUENCABLE.states.marker!.particles.scratch;
  expect(hero.SEQUENCABLE.states.melee).toBeDefined();
  publish({ reject: [1] });
  expect(hero.SEQUENCABLE.states.melee).toBeUndefined();
  expect(c.assertById(hero.EQUIPPABLE.weapon!).ORIENTABLE?.facing).toBeUndefined();
  expect(c.getEntityById(scratch)).toBeUndefined();
  expect(eye.STATS.hp).toBe(1);
});

it("starts a late flash at server phase and waits for a scheduled flash", () => {
  const { w, a, b, elapse } = pair();
  elapse(1400);
  const { c, clock, local, publish } = client(w, b);
  const peer = c.assertByIdAndComponents(a, ["SEQUENCABLE"]);
  createSequence(w, w.assertById(a), "flash", "lightningFlash", { targets: [] });
  clock.now += 125;
  local.controller.advance();
  const update = publish();
  expect(peer.SEQUENCABLE.states.flash?.elapsed).toBe(125);
  const flash = update.effects![0];
  local.receive({ t: update.t, next: update.next, effects: [
    { ...flash, id: flash.id + 1, at: clock.now + 100 },
  ] });
  expect(peer.SEQUENCABLE.states.flash?.particles).toEqual({});
  clock.now += 150;
  local.controller.advance();
  expect(peer.SEQUENCABLE.states.flash?.particles["flash-0"]).toBeDefined();
});

it("keeps arrival time and server time stable across a ping spike", () => {
  const now = jest.spyOn(performance, "now").mockReturnValue(1000);
  try {
    const clock = serverClock();
    clock.reset(500);
    clock.sample(1000, 625, 124);
    expect(clock.arrival()).toBe(625);
    expect(clock.now()).toBe(563);
    clock.sample(3000, 4000, 920);
    expect(clock.arrival()).toBe(625);
    expect(clock.now()).toBe(563);
    clock.sample(5000, 4629, 124);
    expect(clock.arrival()).toBe(626);
  } finally {
    now.mockRestore();
  }
});

it("plays a nearby player's axe swing and tree impact without harvesting twice", () => {
  const { w, a, b, move, elapse } = pair();
  elapse(1400);
  move(a, 31, 36);
  move(b, 32, 36);
  expect(perform(w, a, { action: "skill" })).toBe(true);
  elapse();
  const { c, clock, local, publish } = client(w, b);
  const peer = c.assertByIdAndComponents(a, ["SEQUENCABLE"]);
  const tree = findEntityAt(c, { x: 30, y: 36 }, ["HARVESTABLE", "BUMPABLE"])!;
  const tool = c.assertById(peer.SEQUENCABLE.states.condition!.particles.tool);
  expect(perform(w, a, { move: "left" })).toBe(true);
  clock.now += 130;
  local.controller.advance();
  publish();
  expect(tool.PARTICLE?.offsetX).toBe(-1);
  expect(getMotion(tool)?.startedAt).toBe(clock.now);
  expect(tree.HARVESTABLE.amount).toBe(5);
  clock.now += 200;
  local.controller.advance();
  expect(tool.PARTICLE?.offsetX).toBe(0);
  expect(tree.HARVESTABLE.amount).toBe(4);
  const bump = getBumpMotion(tree);
  expect(bump).toBeDefined();
  elapse(200);
  publish();
  expect(getBumpMotion(tree)).toBe(bump);
  expect(tree.HARVESTABLE.amount).toBe(4);
});

it("applies a late harvest immediately while the visible swing still plays", () => {
  const { w, a, b, move, elapse } = pair();
  elapse(1400);
  move(a, 31, 36);
  move(b, 32, 36);
  perform(w, a, { action: "skill" });
  elapse();
  const { c, clock, local, publish } = client(w, b);
  const peer = c.assertByIdAndComponents(a, ["SEQUENCABLE"]);
  const tool = c.assertById(peer.SEQUENCABLE.states.condition!.particles.tool);
  const tree = findEntityAt(c, { x: 30, y: 36 }, ["HARVESTABLE"])!;
  perform(w, a, { move: "left" });
  clock.now += 225;
  local.controller.advance();
  publish();
  expect(tree.HARVESTABLE.amount).toBe(4);
  expect(tool.PARTICLE?.offsetX).toBe(-1);
  const start = getMotion(tool)?.startedAt;
  elapse(200);
  clock.now += 100;
  local.controller.advance();
  publish();
  expect(getMotion(tool)?.startedAt).toBe(start);
  expect(tool.PARTICLE?.offsetX).toBe(-1);
  clock.now += 250;
  local.controller.advance();
  expect(tool.PARTICLE?.offsetX).toBe(0);
  expect(tree.HARVESTABLE.amount).toBe(4);
});

it("reconnects a silent socket without waiting for close or replacing the world", () => {
  const { w, a } = pair();
  const url = "ws://localhost:3198/";
  const sockets: Socket[] = [];
  class Socket {
    static OPEN = 1;
    readyState = Socket.OPEN;
    send = jest.fn();
    close = jest.fn();
    onopen?: () => void;
    onmessage?: (event: { data: string }) => void;
    onclose?: (event: { code: number }) => void;
    constructor() { sockets.push(this); }
    join(view: number) {
      this.onopen!();
      this.onmessage!({ data: JSON.stringify({ resume: "token" }) });
      const reset = { player: a, level: 1, view };
      this.onmessage!({ data: JSON.stringify({ ...difference(project(w, a)), reset }) });
    }
  }
  const original = globalThis.WebSocket;
  globalThis.WebSocket = Socket as unknown as typeof WebSocket;
  jest.useFakeTimers();
  const show = jest.fn();
  const status = jest.fn();
  const stop = startRoom(url, "Alice", show, status);
  try {
    sockets[0].join(1);
    const world: World = show.mock.calls[0][0];
    const actor = world.assertById(a);
    jest.advanceTimersByTime(4999);
    expect(status).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(sockets[0].close).toHaveBeenCalledTimes(1);
    expect(status).toHaveBeenCalledWith("Reconnecting...");
    jest.advanceTimersByTime(250);
    sockets[1].join(2);
    expect(JSON.parse(sockets[1].send.mock.calls[0][0])).toMatchObject({ resume: "token" });
    expect(show.mock.calls[1][0]).toBe(world);
    expect(world.assertById(a)).toBe(actor);
    sockets[0].onclose!({ code: 4003 });
    expect(status).toHaveBeenCalledTimes(1);
    stop();
    jest.advanceTimersByTime(6000);
    expect(sockets).toHaveLength(2);
  } finally {
    stop();
    globalThis.WebSocket = original;
    sessionStorage.removeItem(serverKey(url));
    jest.useRealTimers();
  }
});

const coins = (world: World, id: number) =>
  countItems(world, world.assertByIdAndComponents(id, ["INVENTORY"]), { stackable: "coin" });

it("uses the same legal turn in solo and online, crosses friends and stops at a wall", () => {
  const { w, a, b, move, elapse } = pair();
  const { c, clock, local } = client(w, a);
  const direct = solo(w, a);
  const due = readyIn(w, a);
  for (const control of [direct, local.controller]) control.move(["right"]);
  clock.now = due;
  local.controller.advance();
  direct.advance(due);
  expect(w.assertById(a).POSITION).toEqual(w.assertById(b).POSITION);
  expect(c.assertById(a).POSITION).toEqual(w.assertById(a).POSITION);
  expect(perform(w, a, { move: "right" })).toBe(false);
  direct.move([]);
  move(a, 40, 35);
  elapse();
  perform(w, a, { move: "right" });
  expect(w.assertById(a).POSITION).toEqual({ x: 40, y: 35 });
  move(a, 40, 36);
  elapse();
  expect(perform(w, a, { action: "interact", target: targetOf(w, a, "interact") })).toBe(true);
  elapse();
  perform(w, a, { move: "right" });
  expect(w.assertById(a).POSITION?.x).toBe(41);
});

it.each([false, true])(
  "reverses a lost pickup and keeps the later input (reverse winner %s)",
  (reverse) => {
    const { w, a, b, move, elapse } = pair();
    const [loser, winner] = reverse ? [a, b] : [b, a];
    move(loser, 36, 35);
    move(winner, 37, 34);
    elapse();
    const { c, clock, sent, local, publish } = client(w, loser);
    local.controller.act({ move: "up" });
    expect(sent[0]).toHaveProperty("take", expect.any(Number));
    expect(c.assertById(loser).SEQUENCABLE?.states.collect).toBeDefined();
    expect(perform(w, winner, { move: "left" })).toBe(true);
    clock.now += 350;
    local.controller.act({ move: "left" });
    expect(coins(c, loser)).toBe(101);
    expect(getMessages(c, c.assertById(loser)).join("")).not.toMatch(/Coin/);
    elapse(30);
    expect(perform(w, loser, sent[0])).toBe(false);
    publish({ reject: [1] });
    expect(local.controller.stats?.rollbacks).toBe(1);
    expect(coins(c, loser)).toBe(100);
    expect(c.assertById(loser).POSITION).toEqual({ x: 35, y: 35 });
    expect(local.pending()).toHaveLength(1);
    elapse(320);
    expect(perform(w, loser, sent[1])).toBe(true);
    publish({ ok: [2] });
    expect(local.pending()).toHaveLength(0);
    expect(local.controller.stats?.rollbacks).toBe(1);
    expect(coins(w, winner)).toBe(101);
    expect(coins(w, loser)).toBe(100);
    expect(c.assertById(loser).POSITION).toEqual(w.assertById(loser).POSITION);
  }
);

it("keeps an authoritative base, private bags and a moving strip across the seam", () => {
  const { w, a, b, move, elapse, action } = pair();
  action(b, "equip");
  const other = w.assertById(b);
  other.PLAYER!.username = "Alice";
  const first = project(w, a);
  expect(first.rows.has(other.PLAYER!.popup!)).toBe(false);
  for (const item of other.INVENTORY!.items) {
    expect(first.rows.has(item)).toBe(Object.values(other.EQUIPPABLE!).includes(item));
  }
  for (const stock of w.getEntities(["FISHABLE"]))
    expect(first.rows.has(w.getEntityId(stock))).toBe(false);
  const { c, publish } = client(w, a);
  expect(c.assertById(b).PLAYER?.username).toBe("Alice");
  expect(isPassable(c, { x: 0, y: 5 })).toBe(false);
  const before = checkpoint(c, first);
  const hero = w.assertByIdAndComponents(a, ["STATS"]);
  hero.STATS.hp--;
  const hp = publish();
  expect(hp.patch?.some(([id, , , value]) => id === a && value === 98)).toBe(true);
  expect(c.assertById(a).STATS?.hp).toBe(98);
  expect(() => applyUpdate({ ...hp, patch: [...hp.patch!, ...hp.patch!] }, first)).toThrow();
  restore(c, before);
  expect(c.assertById(a).STATS?.hp).toBe(99);
  restore(c, project(w, a));
  let seam;
  for (const x of [55, 71, 0, 1, 71, 54, 36]) {
    move(a, x, 36);
    elapse();
    const diff = publish();
    if (x === 0) seam = diff.cells?.add[0].slice(2);
    expect(c.metadata.gameEntity.LEVEL.initialized.flat().filter(Boolean)).toHaveLength(41 * 27);
    expect(c.assertById(a).POSITION).toEqual({ x, y: 36 });
    expect(c.getEntityById(b) !== undefined).toBe(x === 55 || x === 54 || x === 36);
  }
  expect(seam).toEqual([1, 27]);
});

it("keeps the landing and camera when a doorway entry arrives after the automatic turn", () => {
  const { w, a, move, action, elapse } = pair();
  move(a, 36, 32);
  action(a, "interact");
  elapse(700);
  const { c, local, clock, sent, publish } = client(w, a);
  const camera = updateCameraMotion(c, true);
  const player = c.assertById(a);
  const level = c.metadata.gameEntity.LEVEL;
  const cell = getCell(c, { x: 35, y: 30 });
  const walkable = level.walkable;
  const listener = jest.fn();
  c.metadata.listeners[0] = listener;
  for (const [move, landing] of [["up", 30], ["down", 32]] as const) {
    const count = sent.length;
    local.controller.move([move]);
    expect(player.POSITION?.y).toBe(31);
    elapse(180);
    expect(perform(w, a, sent[count])).toBe(true);
    clock.now += 340;
    local.controller.advance();
    local.controller.move([]);
    expect(sent).toHaveLength(count + 1);
    expect(player.POSITION?.y).toBe(landing);
    const { renderTime } = c.metadata;
    const target = camera!.y;
    listener.mockClear();
    publish({ ok: [sent[count].seq] });
    expect(listener).not.toHaveBeenCalledWith(true);
    expect(c.assertById(a)).toBe(player);
    expect(player.POSITION?.y).toBe(landing);
    expect(c.metadata.renderTime).toBe(renderTime);
    expect(getCameraMotion(c)).toBe(camera);
    expect(camera!.y).toBe(target);
    expect(level.walkable).toBe(walkable);
    expect(getCell(c, { x: 35, y: 30 })).toBe(cell);
    elapse(700);
    publish();
    clock.now = w.metadata.elapsed;
    expect(player.POSITION).toEqual(w.assertById(a).POSITION);
    expect(player.LAYER?.structure).toBe(w.assertById(a).LAYER?.structure);
    expect(local.controller.stats?.rollbacks).toBe(0);
  }
});

it("tracks the hero through the fenced room after collecting the item behind the door", () => {
  const { w, a, move, action, elapse } = pair();
  move(a, 45, 38);
  elapse(1400);
  perform(w, a, { move: "left" });
  action(a, "interact");
  elapse(700);
  const { c, local, clock, sent, publish } = client(w, a);
  const camera = updateCameraMotion(c, true)!;
  const player = c.assertById(a);
  for (const [direction, y] of [
    ["up", 37], ["up", 37], ["up", 36], ["down", 38], ["up", 36],
  ] as const) {
    local.controller.move([direction]);
    local.controller.move([]);
    const command = sent.at(-1)!;
    elapse(180);
    expect(perform(w, a, command)).toBe(true);
    clock.now += 340;
    local.controller.advance();
    expect(camera.y).toBe(y);
    const start = camera.startedAt;
    publish({ ok: [command.seq] });
    expect(camera.startedAt).toBe(start);
    expect(camera.y).toBe(y);
    expect(player.POSITION?.y).toBe(y);
    elapse(700);
    publish();
    clock.now = w.metadata.elapsed;
    expect(player.POSITION).toEqual(w.assertById(a).POSITION);
  }
  expect(sent).toHaveLength(5);
  expect(local.controller.stats?.rollbacks).toBe(0);
});

it("keeps a shop icon hidden during the prompt for both readers across updates", () => {
  const { w, a, b, move, elapse } = pair();
  move(a, 38, 28);
  move(b, 40, 28);
  elapse();
  const clients = [client(w, a), client(w, b)];
  for (let i = 0; i < 4; i++) {
    elapse();
    for (const { c, clock, local, publish } of clients) {
      clock.now += 350;
      local.controller.advance();
      const shop = c.assertByIdAndComponents(c.metadata.interact.active!, ["SEQUENCABLE"]);
      publish();
      const states = shop.SEQUENCABLE.states;
      expect(states.interact?.args.text).toBe("SHOP");
      const visible = getParticles(c, shop);
      expect(visible).toContain(c.assertById(states.interact!.particles.discovery));
      expect(visible).not.toContain(c.assertById(states.discovery!.particles.discovery));
      const trader = findEntityAt(c, { x: 39, y: 28 }, ["NPC", "SEQUENCABLE"])!;
      expect(trader.SEQUENCABLE.states.dialog).toBeUndefined();
    }
  }
});

it("does not shake for a predicted Eye hit when the other player kills it first", () => {
  const { w, a, b, move, elapse } = pair();
  move(a, 50, 31);
  move(b, 51, 30);
  elapse(700);
  const { c, clock, local, publish } = client(w, a);
  const hero = c.assertByIdAndComponents(a, ["PLAYER", "STATS"]);
  expect(hero.PLAYER.receivedStats.melee).toBe(1);
  clock.now += 350;
  local.controller.advance();
  expect(hero.STATS.hp).toBe(97);
  expect(hero.PLAYER.receivedStats.melee).toBe(1);
  expect(perform(w, b, { move: "down" })).toBe(true);
  publish();
  expect(hero.STATS.hp).toBe(98);
  expect(hero.PLAYER.receivedStats.melee).toBe(1);
});

it("reports each player's heart once through updates and reconnect", () => {
  const { w, a, b, move, elapse } = pair();
  const players = [a, b];
  for (const [i, id] of players.entries()) {
    move(id, 35 + i * 2, 35);
    w.assertByIdAndComponents(id, ["STATS"]).STATS.hp = 95;
    placeDrop(w, { x: 35 + i * 2, y: 34 }, [{ stat: "hp", amount: 1 }]);
  }
  elapse();
  const clients = players.map((id) => client(w, id));
  for (const [i, id] of players.entries()) {
    expect(perform(w, id, { move: "up" })).toBe(true);
    const counts = [0, 0];
    for (let j = 0; j < 8; j++) {
      elapse();
      for (const [index, { publish, clock, local }] of clients.entries()) {
        clock.now += 350;
        local.controller.advance();
        counts[index] += publish().events?.length ?? 0;
      }
      if (j === 3) clients[i] = client(w, id);
    }
    expect(counts).toEqual(i ? [0, 1] : [1, 0]);
    const hero = clients[i].c.assertByIdAndComponents(id, ["PLAYER", "SEQUENCABLE", "STATS"]);
    expect(hero.STATS.hp).toBe(96);
    expect(hero.PLAYER.receivedStats.hp).toBe(1);
    expect(hero.SEQUENCABLE.states.marker).toBeUndefined();
    expect(hero.SEQUENCABLE.states.message).toBeUndefined();
  }
});

it("keeps a single prompt through confirmation even for the second player", () => {
  const { w, b, move, elapse } = pair();
  move(b, 36, 33);
  elapse();
  const { c, local, clock, sent, publish } = client(w, b);
  local.controller.act({ move: "up" });
  const door = c.assertById(c.metadata.interact.active);
  const prompt = door.SEQUENCABLE!.states.interact!;
  const icon = c.assertById(prompt.particles.discovery);
  clock.now += 165;
  local.controller.advance();
  expect(perform(w, b, sent[0])).toBe(true);
  publish({ ok: [1] });
  expect(door.SEQUENCABLE!.states.interact).toBe(prompt);
  expect(c.assertById(prompt.particles.discovery)).toBe(icon);
  expect(prompt.args.generation).toBeGreaterThan(0);
  expect(playedSounds.filter((sound) => sound === "prompt")).toHaveLength(1);
});

it("reveals a nearby name on the local clock and keeps it across updates", () => {
  const { w, a, b, move, elapse } = pair();
  w.assertById(a).PLAYER!.username = "Alice";
  move(b, 38, 36);
  elapse();
  const { c, local, clock, sent, publish } = client(w, b);
  local.controller.act({ move: "left" });
  const other = c.assertById(a);
  const dialog = other.SEQUENCABLE!.states.dialog!;
  const first = c.assertById(dialog.particles["char-0"]);
  const blank = first.SPRITE!.id;
  clock.now += 90;
  local.controller.advance();
  expect(first.SPRITE!.id).not.toBe(blank);
  expect(perform(w, b, sent[0])).toBe(true);
  publish({ ok: [1] });
  expect(other.SEQUENCABLE!.states.dialog).toBe(dialog);
  expect(c.assertById(dialog.particles["char-0"])).toBe(first);
  expect(first.SPRITE!.id).not.toBe(blank);
});

it("keeps normal outdoor sight local when players separate and meet again", () => {
  const { w, a, b, move, elapse } = pair();
  move(a, 39, 39);
  move(b, 31, 36);
  elapse(2100);
  const { c, local, clock, publish } = client(w, a);
  clock.now += 700;
  local.controller.advance();
  expect(c.assertById(a).LIGHT).toEqual(defaultLight);
  expect(c.assertById(b).FOG?.visibility).toBe("fog");
  expect(c.metadata.visibleCells.has(31 * c.metadata.gameEntity.LEVEL.size + 36)).toBe(false);
  move(b, 37, 39);
  elapse(700);
  publish();
  expect(c.assertById(b).FOG?.visibility).toBe("visible");
});

it("surrounds the pond with beach, including diagonal corners", () => {
  const { w } = pair();
  const cells = w.metadata.gameEntity.LEVEL.cells;
  for (const { POSITION } of w.getEntities(["IMMERSIBLE", "POSITION"])) {
    for (let x = POSITION.x - 1; x <= POSITION.x + 1; x++) {
      for (let y = POSITION.y - 1; y <= POSITION.y + 1; y++) {
        if (findEntityAt(w, { x, y }, ["IMMERSIBLE"])) continue;
        expect(cells[x][y]).toBe("beach");
      }
    }
  }
});

it("shows every pond bubble stage between server turns", () => {
  const { w, a, elapse } = pair();
  // The habitat at (35, 42) bubbles on world generation 13.
  elapse(14 * 350);
  const bubble = findEntityAt(w, { x: 35, y: 42 }, ["LIQUID", "SEQUENCABLE"])!;
  const id = w.getEntityId(bubble);
  expect(bubble.SEQUENCABLE.states.splash?.elapsed).toBe(0);
  expect(nextDeadline(w)).toBe(350);
  const { c, local, clock, publish } = client(w, a);
  const start = clock.now;
  for (const [time, stage] of [[200, 0], [290, 1], [540, 2], [790, 3], [1040, undefined]] as const) {
    clock.now = start + time;
    local.controller.advance();
    if (time === 540 || time === 790) {
      elapse();
      publish();
    }
    expect(c.getEntityById(id)?.LIQUID?.amount).toBe(stage);
  }
});

it("alternates the visible Eye sleep glyph across delayed confirmations", () => {
  const { w, a, move, elapse } = pair();
  move(a, 44, 31);
  elapse(2450);
  const { c, local, clock, publish } = client(w, a);
  const eye = findEntityAt(c, { x: 51, y: 31 }, ["NPC", "SEQUENCABLE", "TOOLTIP"])!;
  for (const sprite of [sleep2, sleep1, sleep2, sleep1]) {
    elapse();
    clock.now = w.metadata.elapsed + 130;
    local.controller.advance();
    publish();
    clock.now += 100;
    local.controller.advance();
    const dialog = eye.SEQUENCABLE.states.dialog!;
    expect(c.assertById(dialog.particles["char-0"]).SPRITE?.id).toBe(sprite.id);
    expect(eye.TOOLTIP.nextDialog).toBe(0);
  }
});

it("keeps two independent selections and settles the last offer once", () => {
  const { w, a, b, move, elapse, action } = pair();
  move(a, 38, 28);
  move(b, 40, 28);
  elapse();
  action(a, "interact");
  action(b, "interact");
  const one = w.assertById(w.assertById(a).PLAYER!.popup!).POPUP!;
  const two = w.assertById(w.assertById(b).PLAYER!.popup!).POPUP!;
  expect(one).not.toBe(two);
  expect(one.deals[0].stock).toBe(1);
  action(b, "right");
  action(a, "right");
  expect([one.deals[0].stock, two.deals[0].stock]).toEqual([0, 0]);
  expect([coins(w, a), coins(w, b)]).toEqual([100, 99]);
  action(b, "tab");
  expect([one.horizontalIndex, two.horizontalIndex]).toEqual([0, 1]);
  for (let i = 0; i < 3; i++) action(b, "down");
  action(b, "right");
  expect(countItems(w, w.assertByIdAndComponents(b, ["INVENTORY"]), { stackable: "worm" })).toBe(9);
  expect(coins(w, b)).toBe(100);
  action(a, "close");
  move(a, 34, 28);
  elapse();
  action(a, "interact");
  action(a, "right");
  const hero = w.assertByIdAndComponents(a, ["INVENTORY"]);
  expect(countItems(w, hero, { stackable: "leaf" })).toBe(3);
  expect(countItems(w, hero, { stackable: "stick" })).toBe(11);
});

it("locks the Eye's switch for two turns after a repeated closer challenger", () => {
  const { w, a, b, move, elapse } = pair();
  move(a, 49, 31);
  move(b, 48, 31);
  elapse(1400);
  const eye = w.getEntities(["NPC", "BEHAVIOUR", "POSITION"]).find((e) => e.NPC.type === "eye")!;
  moveEntity(w, eye, { x: 51, y: 31 });
  eye.BEHAVIOUR.target = a;
  move(b, 50, 31);
  expect(selectTarget(w, eye, 11)).toBe(w.assertById(a));
  expect(selectTarget(w, eye, 12)).toBe(w.assertById(a));
  expect(eye.BEHAVIOUR.switchAt).toBe(14);
  move(b, 48, 31);
  expect(selectTarget(w, eye, 13)).toBe(w.assertById(a));
  expect(selectTarget(w, eye, 14)).toBe(w.assertById(b));
});

it("restores a missed lethal hit without another swing or sound", () => {
  const { w, a, move, elapse } = pair();
  move(a, 50, 31);
  elapse();
  const eye = findEntityAt(w, { x: 51, y: 31 }, ["NPC", "STATS", "POSITION"])!;
  const id = w.getEntityId(eye);
  const { c, local, publish } = client(w, a);
  local.controller.move(["right"]);
  expect(c.assertById(id).STATS?.hp).toBe(0);
  const sounds = playedSounds.length;
  expect(playedSounds).toContain("hit");
  local.controller.advance();
  expect(local.pending()).toHaveLength(1);
  moveEntity(w, eye, { x: 52, y: 31 });
  publish();
  expect(c.assertById(id).STATS?.hp).toBe(1);
  expect(playedSounds).toHaveLength(sounds);
  expect(c.assertById(a).POSITION?.x).toBe(51);
});

it("can resume and expire a beam cast by another player at the edge of a view", () => {
  const { w, a, b, move, elapse, action } = pair();
  move(b, 56, 36);
  w.assertById(b).ORIENTABLE!.facing = "right";
  action(b, "spell");
  elapse(450);
  const { c, clock, local, publish } = client(w, a);
  expect(c.getEntities(["CASTABLE"]).length).toBeGreaterThan(0);
  for (let i = 0; i < 10; i++) {
    clock.now += 250;
    local.controller.advance();
    elapse(250);
    publish();
  }
  const expected = project(w, a);
  expect(checkpoint(c, expected).rows).toEqual(expected.rows);
});

it.each([0, 400, 1000])(
  "presents one coin receipt after landing even when confirmation takes %i ms",
  (delay) => {
    const { w, a, move, elapse } = pair();
    move(a, 36, 35);
    elapse(2450);
    const { c, local, clock, publish, sent } = client(w, a);
    const hero = c.assertByIdAndComponents(a, ["SEQUENCABLE"]);
    local.controller.act({ move: "up" });
    expect(perform(w, a, sent[0])).toBe(true);
    clock.now += delay;
    local.controller.advance();
    expect(getMessages(c, hero)).toHaveLength(0);
    const update = publish({ ok: [1] });
    expect(update.events).toHaveLength(1);
    const text = hero.SEQUENCABLE.states.message!;
    expect(Object.keys(text.particles)).toHaveLength(0);
    clock.now += 250;
    local.controller.advance();
    expect(Object.keys(text.particles).length).toBeGreaterThan(0);
    elapse(350);
    expect(publish().events).toBeUndefined();
    expect(getMessages(c, hero)).toHaveLength(1);
    expect(coins(c, a)).toBe(101);
  }
);

it("loses a key and reverses an unlock while retaining the following step", () => {
  const { w, a, b, move, elapse } = pair();
  move(a, 45, 38);
  move(b, 43, 38);
  elapse(1400);
  const { c, local, sent, clock, publish } = client(w, a);
  const locked = () => findEntityAt(c, { x: 45, y: 37 }, ["LOCKABLE"])?.LOCKABLE.locked;
  local.controller.act({ move: "left" });
  clock.now += 350;
  local.controller.act({ action: "interact" });
  clock.now += 650;
  local.controller.advance();
  expect(locked()).toBe(false);
  local.controller.act({ move: "right" });
  expect(perform(w, b, { move: "right" })).toBe(true);
  elapse(100);
  expect(perform(w, a, sent[0])).toBe(false);
  publish({ reject: [1] });
  expect(locked()).toBe(true);
  expect(c.assertById(a).POSITION).toEqual({ x: 46, y: 38 });
  for (const command of sent.slice(1)) {
    elapse(350);
    expect(perform(w, a, command)).toBe(true);
    publish({ ok: [command.seq] });
  }
  expect(local.pending()).toHaveLength(0);
  expect(c.assertById(a).POSITION).toEqual(w.assertById(a).POSITION);
  expect(countItems(w, w.assertByIdAndComponents(b, ["INVENTORY"]), { consume: "key" })).toBe(1);
});

it("shows both axes and cancels the losing swing when two players fell a tree", () => {
  const { w, a, b, move, action, elapse } = pair();
  move(a, 31, 36);
  move(b, 29, 36);
  const clients = [client(w, a), client(w, b)];
  action(a, "skill");
  action(b, "skill");
  const axe = (world: World, id: number) => {
    const state = world.assertByIdAndComponents(id, ["SEQUENCABLE"]).SEQUENCABLE.states.condition!;
    return world.assertByIdAndComponents(state.particles.tool, ["PARTICLE", "SPRITE"]);
  };
  for (const { c, publish } of clients) {
    publish();
    for (const id of [a, b]) expect(axe(c, id).SPRITE).toEqual(axe(w, id).SPRITE);
  }
  for (let i = 0; i < 3; i++) {
    elapse();
    expect(perform(w, a, { move: "left" })).toBe(true);
    elapse(100);
    expect(perform(w, b, { move: "right" })).toBe(true);
    for (const { c, publish } of clients) {
      publish();
      expect(axe(c, a).PARTICLE.offsetX).toBe(-1);
      expect(axe(c, b).PARTICLE.offsetX).toBe(1);
    }
  }
  // The first axe has depleted the tree while the second is still swinging.
  elapse(100);
  expect(axe(w, a).PARTICLE.offsetX).toBe(0);
  expect(axe(w, b).PARTICLE.offsetX).toBe(1);
  elapse(700);
  for (const { c, publish } of clients) {
    publish();
    for (const id of [a, b]) {
      expect(axe(c, id).PARTICLE.offsetX).toBe(0);
      expect(c.assertById(id).CONDITIONABLE?.axe?.orientation).toBeUndefined();
    }
  }
  move(b, 26, 34);
  const next = findEntityAt(w, { x: 27, y: 34 }, ["HARVESTABLE"])!;
  const amount = next.HARVESTABLE.amount;
  elapse();
  expect(next.HARVESTABLE.amount).toBe(amount);
  expect(perform(w, b, { move: "right" })).toBe(true);
  elapse();
  expect(next.HARVESTABLE.amount).toBe(amount - 1);
});

it("shares one stump and mines the mountain with a tool selected through the bag", () => {
  const { w, a, b, move, action, elapse } = pair();
  move(a, 31, 36);
  move(b, 29, 36);
  action(a, "skill");
  action(b, "skill");
  for (let i = 0; i < 4; i++) {
    elapse();
    perform(w, a, { move: "left" });
    perform(w, b, { move: "right" });
  }
  elapse();
  expect(findEntityAt(w, { x: 30, y: 36 }, ["HARVESTABLE"])?.HARVESTABLE.resource).toBe("stump");
  move(a, 33, 38);
  action(a, "skill");
  action(a, "equip");
  action(a, "right");
  action(a, "skill");
  for (let i = 0; i < 8; i++) {
    elapse();
    perform(w, a, { move: "left" });
  }
  expect(findEntityAt(w, { x: 32, y: 38 }, ["HARVESTABLE"])?.HARVESTABLE.resource).toBe("rubble");
});

it("casts a bait from shore, reels in the catch and retrieves it once", () => {
  const { a, w, move, action, elapse } = pair();
  move(a, 37, 38);
  action(a, "equip");
  for (let i = 0; i < 2; i++) {
    elapse();
    perform(w, a, { move: "down" });
  }
  action(a, "right");
  action(a, "skill");
  elapse();
  perform(w, a, { move: "down" });
  for (let i = 0; i < 100 && !w.getEntities(["BAITABLE"]).some((e) => e.BAITABLE.caught); i++)
    elapse(100);
  expect(w.getEntities(["BAITABLE"])[0]?.BAITABLE.caught).toBeDefined();
  perform(w, a, { action: "skill" });
  elapse(720);
  perform(w, a, { move: "down" });
  elapse();
  const hero = w.assertByIdAndComponents(a, ["INVENTORY"]);
  expect(countItems(w, hero, { stackable: "worm" })).toBe(9);
  expect(countItems(w, hero, { stackable: "salmon" })).toBe(1);
});

it("keeps the last tap near readiness and does not repeat a released direction", () => {
  const { w, a, elapse } = pair();
  elapse();
  const { c, local, clock, sent } = client(w, a);
  local.controller.move(["right"]);
  const due = readyIn(c, a);
  clock.now += due - 20;
  local.controller.advance();
  local.controller.move(["left"]);
  local.controller.move([]);
  expect(sent).toHaveLength(1);
  clock.now += 20;
  local.controller.advance();
  expect(sent).toHaveLength(2);
  expect(c.assertById(a).POSITION).toEqual({ x: 36, y: 36 });
  clock.now += 500;
  local.controller.advance();
  expect(sent).toHaveLength(2);
});

it("holds a Prism at an unknown strip without picking a new direction", () => {
  const { w, a, move, elapse } = pair();
  elapse(1400);
  move(a, 51, 38);
  const prism = w
    .getEntities(["NPC", "POSITION", "ORIENTABLE"])
    .find((e) => e.NPC.type === "prism")!;
  const id = w.getEntityId(prism);
  moveEntity(w, prism, { x: 71, y: 38 });
  prism.ORIENTABLE.facing = "right";
  const { c, local, clock, publish } = client(w, a);
  clock.now += 350;
  local.controller.advance();
  expect(c.assertById(id).POSITION).toEqual({ x: 71, y: 38 });
  expect(c.assertById(id).ORIENTABLE?.facing).toBe("right");
  move(a, 52, 38);
  elapse();
  publish();
  expect(c.assertById(id).POSITION).toEqual({ x: 0, y: 38 });
  expect(c.assertById(id).ORIENTABLE).toEqual(prism.ORIENTABLE);
});

it("restores the shovel and dig result through a burst of delayed updates", () => {
  const { w, a, move, elapse } = pair();
  move(a, 35, 38);
  elapse();
  const { c, local, clock, sent } = client(w, a);
  let base = project(w, a);
  const updates: Update[] = [];
  for (const action of ["equip", "down", "right", "skill"] as const) {
    local.controller.act({ action });
    const command = sent[sent.length - 1];
    expect(perform(w, a, command)).toBe(true);
    elapse(300);
    const next = project(w, a);
    updates.push({ ...difference(next, base), ok: [command.seq] });
    base = next;
    clock.now += 300;
    local.controller.advance();
  }
  expect(local.pending()).toHaveLength(4);
  local.receive(...updates);
  expect(local.pending()).toHaveLength(0);
  expect(findEntityAt(c, { x: 35, y: 38 }, ["FARMABLE"])).toBeDefined();
  expect(c.assertById(a).EQUIPPABLE).toEqual(w.assertById(a).EQUIPPABLE);
  expect(c.metadata.ecs.deferredRemovals.entities.size).toBe(0);
});

it("restores the unresolved inventory and clock when a connection is interrupted", () => {
  const { w, a, move, elapse } = pair();
  move(a, 36, 35);
  elapse(2450);
  const { c, local, clock } = client(w, a);
  const time = c.metadata.elapsed;
  const before = checkpoint(c, project(w, a));
  local.controller.act({ move: "up" });
  clock.now += 350;
  local.controller.act({ move: "right" });
  expect(coins(c, a)).toBe(101);
  local.disconnect();
  expect(local.pending()).toHaveLength(0);
  expect(c.metadata.elapsed).toBe(time);
  expect(coins(c, a)).toBe(100);
  expect(checkpoint(c, before).rows).toEqual(before.rows);
});
