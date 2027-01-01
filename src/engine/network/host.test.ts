import * as music from "../../game/music/player";
import { stingEntity } from "../systems/spike";
import { noteEffect } from "../effectEvents";
import { CommandVerb } from "../protocol";
import { popupTarget } from "../systems/popupInput";
import { replaySeat } from "../../testing/replay";
import { sendHostCommand } from "../../testing/hostCommands";
import {
  getIndexFromKey,
  keyboardSize,
  keyboardColumns,
} from "../../components/Keyboard";
import { countItems, giveItems } from "../../testing/harness";
import { createCell } from "../../bindings/creation";
import { getCellEntities, moveEntity, registerEntity } from "../systems/map";
import { canMount, mountVessel } from "../systems/vessel";
import { isWalkable } from "../systems/movement";
import { getClosestPlayer, getInteraction } from "../players";
import { submitChat } from "../systems/popup";
import { createPopup, openPopup } from "../systems/popup";
import { POPUP } from "../components/popup";
import { createTimeline } from "../timeline";
import { createHost } from "./host";
import { createReplica } from "./replica";
import { PLAYER } from "../components/player";
import { POSITION } from "../components/position";
import { placeDrop } from "../../features/items/helpers";
import { getSequence } from "../systems/sequence";
import { createCommandLedger, CommandOutcome, CommandReceipt } from "./commandLedger";

it("keeps device settings out of the first hosted menu update", () => {
  const preference = jest.spyOn(music, "isMusicEnabled");
  try {
    const host = createHost();
    host.join("first");
    host.step();
    expect(preference).not.toHaveBeenCalled();
  } finally {
    preference.mockRestore();
  }
});

it("sends cameras, prompts and focus rings only to their owner while sharing both avatars", () => {
  const host = createHost();
  const first = host.join("first");
  const second = host.join("second");
  for (let i = 0; i < 10; i++) host.step();
  const controls = (id: number) => {
    const ui = host.world.assertByIdAndComponents(id, [PLAYER]).PLAYER.interface!;
    return [ui.inspect, ui.use, ui.camera!, ui.focus!, ...Object.values(ui.prompts || {})];
  };
  const done = host.beginPublication();
  try {
    const a = host.frame("first", -1, true);
    const b = host.frame("second", -1, true);
    const shared = new Map(a.snapshot.entities);
    expect(shared.has(first)).toBe(true);
    expect(shared.has(second)).toBe(true);
    const own = new Map(a.parts!.personal.entities);
    const other = new Map(b.parts!.personal.entities);
    const combined = new Map(host.frame("first").snapshot.entities);
    for (const id of controls(first)) {
      expect(shared.has(id)).toBe(false);
      expect(own.has(id)).toBe(true);
      expect(other.has(id)).toBe(false);
      expect(combined.has(id)).toBe(true);
    }
    for (const id of controls(second)) {
      expect(shared.has(id)).toBe(false);
      expect(own.has(id)).toBe(false);
      expect(other.has(id)).toBe(true);
      expect(combined.has(id)).toBe(false);
    }
  } finally { done(); }
});

it("preserves the owner's reference phase without leaking it to other viewers", () => {
  const host = createHost();
  const id = host.join("walker");
  host.join("watcher");
  const actor = host.world.assertByIdAndComponents(id, ["MOVABLE"]);
  const ref = actor.MOVABLE.reference;
  sendHostCommand(host, "walker", ["right"]);
  host.step();
  const phase = host.world.assertByIdAndComponents(ref, ["REFERENCE"]).REFERENCE.delta;
  expect(phase).toBeGreaterThan(0);
  const done = host.beginPublication();
  try {
    const clock = (seat: string) => host.frame(seat).snapshot.entities
      .find(([entity]) => entity === ref)?.[1].REFERENCE;
    expect(clock("watcher")).toMatchObject({ delta: 0 });
    expect(clock("walker")).toMatchObject({ delta: phase });
  } finally { done(); }
});

it("accepts a pause, resume and fresh step arriving in a single turn", () => {
  const host = createHost();
  const id = host.join("walker");
  const hero = host.world.assertByIdAndComponents(id, [POSITION]);
  moveEntity(host.world, hero, { x: 4, y: 1 });
  const results: CommandOutcome[] = [];
  const session = host.openCommands("walker", 1, createCommandLedger(), message => {
    if (message.type === "outcome") results.push(message);
  });
  session.setReady(true);
  for (let frame = 0; frame < 15; frame++) host.step(frame * 34);
  const verbs: CommandVerb[] = [
    { kind: "axes", dirs: ["left"] },
    { kind: "pause", paused: true },
    { kind: "pause", paused: false },
    { kind: "axes", dirs: ["right"] },
  ];
  verbs.forEach((verb, seq) => session.receive({
    type: "cmd", scope: session.scope, seq, verb,
  }, 510));
  host.step(544);
  expect(results.map(result => result.reason)).toEqual(["paused", "ok", "ok", "ok"]);
  expect(hero.POSITION).toEqual({ x: 5, y: 1 });
  expect(host.urgentThisTick).toBe(true);
  host.step(578);
  expect(host.urgentThisTick).toBe(false);
});

it("bounds a burst of steps and consumes each only once on a native turn", () => {
  const host = createHost();
  const id = host.join("walker");
  const hero = host.world.assertByIdAndComponents(id, [POSITION, "MOVABLE"]);
  moveEntity(host.world, hero, { x: 4, y: 1 });
  const results: CommandOutcome[] = [];
  const session = host.openCommands("walker", 1, createCommandLedger(), message => {
    if (message.type === "outcome") results.push(message);
  });
  session.setReady(true);
  for (let frame = 0; frame < 15; frame++) host.step(frame * 34);
  for (let seq = 0; seq < 100; seq++) session.receive({
    type: "cmd", scope: session.scope, seq,
    verb: { kind: "axes", dirs: [seq % 2 ? "left" : "right"] },
  }, 510);
  expect(results.filter(result => result.reason === "busy")).toHaveLength(97);
  const positions: number[] = [];
  for (let frame = 15; frame <= 55; frame++) {
    host.step(frame * 34);
    if (positions.at(-1) !== hero.POSITION.x) positions.push(hero.POSITION.x);
  }
  expect(positions).toEqual([5, 4, 5]);
  expect(hero.MOVABLE.orientations).toEqual([]);
  const applied = results.filter(result => result.status === "applied");
  expect(applied.map(result => result.seq)).toEqual([0, 1, 2]);
  expect(applied[2].commitTick! - applied[0].commitTick!).toBeGreaterThanOrEqual(16);
});

it("keeps the first movement tap ready after inspecting gear from rest", () => {
  const host = createHost();
  const id = host.join("walker");
  const { world } = host;
  const hero = world.assertByIdAndComponents(id, [PLAYER, POSITION, "MOVABLE"]);
  const { REFERENCE: clock } = world.assertByIdAndComponents(hero.MOVABLE.reference, ["REFERENCE"]);
  const advanceHost = () => { for (let i = 0; i < 20; i++) host.step(); };
  advanceHost();
  sendHostCommand(host, "walker", { kind: "gear" });
  advanceHost();
  const gear = world.assertByIdAndComponents(hero.PLAYER.popup, [POPUP]);
  sendHostCommand(host, "walker", { kind: "close", target: popupTarget(world, hero, gear) });
  advanceHost();
  expect(hero.PLAYER.popup).toBeUndefined();
  expect(clock.suspended).toBe(true);
  const x = hero.POSITION.x;
  sendHostCommand(host, "walker", ["right"]);
  host.step();
  expect(hero.POSITION.x).toBe(x + 1);
});

const stageContest = () => {
  const host = createHost();
  const { world } = host;
  const first = world.assertByIdAndComponents(host.join("first"), [
    POSITION,
    "MOVABLE",
    "INVENTORY",
  ]);
  const second = world.assertByIdAndComponents(host.join("second"), [
    POSITION,
    "MOVABLE",
    "INVENTORY",
  ]);
  for (let frame = 0; frame < 10; frame++) host.step();
  const size = world.metadata.gameEntity.LEVEL.size;
  const target = Array.from({ length: size * size }, (_, i) => ({
    x: Math.floor(i / size),
    y: i % size,
  })).find(
    ({ x, y }) =>
      x > 1 && x < size - 1 && y > 0 && y < size - 2 &&
      [{ x, y }, { x: x - 1, y }, { x: x + 1, y },
        { x, y: y - 1 }, { x, y: y + 1 }, { x: x - 2, y },
        { x, y: y + 2 }].every((position) =>
        isWalkable(world, position, first))
  )!;
  expect(target).toBeDefined();
  moveEntity(world, first, { x: target.x - 1, y: target.y });
  moveEntity(world, second, { x: target.x + 1, y: target.y });
  const send = (seat: string) =>
    expect(sendHostCommand(host, seat, [seat === "first" ? "right" : "left"])).toBe(true);
  return { host, world, first, second, target, send };
};

it.each(["first", "second"])(
  "starts the native collection for %s when that seat reaches the host first",
  (winner) => {
    const { host, world, first, second, target, send } = stageContest();
    const drop = placeDrop(world, target, [
      { accessory: "boots", material: "iron", amount: 1 },
    ]);
    const [item] = drop.INVENTORY.items;
    const boots = world.assertByIdAndComponents(item, ["ITEM"]);
    const recipient = winner === "first" ? first : second;
    const other = recipient === first ? second : first;
    send(winner);
    send(winner === "first" ? "second" : "first");
    expect(drop.INVENTORY.items).toEqual([item]);
    for (let frame = 0; frame < 20 && drop.INVENTORY.items.length; frame++)
      host.step();
    expect(drop.INVENTORY.items).toEqual([]);
    expect(boots.ITEM.carrier).toBe(world.getEntityId(recipient));
    expect(getSequence(world, recipient, "collect")?.args.itemId).toBe(item);
    expect(getSequence(world, other, "collect")).toBeUndefined();
  }
);

it.each([
  ["first", true, "first"],
  ["second", true, "second"],
  ["second", false, "first"],
] as const)("orders held loot: %s arrives first, ready=%s, winner=%s", (early, ready, winner) => {
  const { host, world, first, second, target } = stageContest();
  const actors = { first, second };
  for (const [seat, actor] of Object.entries(actors)) {
    const { REFERENCE: clock } = world.assertByIdAndComponents(actor.MOVABLE.reference, ["REFERENCE"]);
    clock.delta = seat === early && !ready ? 0 : clock.tick;
    clock.suspended = true;
  }
  const drop = placeDrop(world, target, [{ accessory: "boots", material: "iron", amount: 1 }]);
  const [id] = drop.INVENTORY.items;
  for (const seat of [early, early === "first" ? "second" : "first"]) {
    expect(sendHostCommand(host, seat, [seat === "first" ? "right" : "left"])).toBe(true);
  }
  expect(drop.INVENTORY.items).toEqual([id]);
  host.step();
  expect(world.assertByIdAndComponents(id, ["ITEM"]).ITEM.carrier).toBe(world.getEntityId(actors[winner]));
});

it.each(["first", "second"] as const)("latches ordered held edges at the native loot gate: %s", (winner) => {
  const { host, world, first, second, target } = stageContest();
  const actors = { first, second };
  const messages: (CommandOutcome | CommandReceipt)[] = [];
  const sessions = Object.fromEntries((["first", "second"] as const).map((seat, index) => {
    const session = host.openCommands(seat, index + 1, createCommandLedger(), (message) => messages.push(message));
    session.setReady(true);
    const { REFERENCE: clock } = world.assertByIdAndComponents(actors[seat].MOVABLE.reference, ["REFERENCE"]);
    clock.delta = clock.tick;
    clock.suspended = true;
    return [seat, session] as const;
  }));
  const drop = placeDrop(world, target, [{ accessory: "boots", material: "iron", amount: 1 }]);
  const [id] = drop.INVENTORY.items;
  [winner, winner === "first" ? "second" : "first"].forEach((seat, index) => {
    const session = sessions[seat];
    expect(session.receive({ type: "cmd", scope: session.scope, seq: 0, verb: {
      kind: "axes", dirs: [seat === "first" ? "right" : "left"],
    }}, 100 + index)).toBe(true);
  });
  expect(messages.map((message) => message.type)).toEqual(["receipt", "receipt"]);
  expect(drop.INVENTORY.items).toEqual([id]);
  host.step(120);
  expect(world.assertByIdAndComponents(id, ["ITEM"]).ITEM.carrier).toBe(world.getEntityId(actors[winner]));
  const outcomes = messages.filter((message): message is CommandOutcome => message.type === "outcome");
  expect(outcomes.map(({ status, commitTick }) => [status, commitTick])).toEqual([["applied", 11], ["applied", 11]]);
});

it("reports Stats then Map only after each native tab changes, without replaying duplicate Stats", () => {
  const { host, world, first } = stageContest();
  const [map] = giveItems(world, first, [{ accessory: "map", material: "gold", amount: 1 }]);
  first.EQUIPPABLE!.map = world.getEntityId(map);
  const applied: [number, string | undefined, number | null][] = [];
  const session = host.openCommands("first", 1, createCommandLedger(), (message) => {
    if (message.type !== "outcome" || message.status !== "applied") return;
    const popup = world.getEntityById(first.PLAYER?.popup)?.POPUP;
    applied.push([message.seq, popup?.tabs[popup.horizontalIndex], message.commitTick]);
  });
  session.setReady(true);
  const stats = { type: "cmd", seq: 0, scope: session.scope, verb: { kind: "stats" } } as const;
  expect(session.receive(stats, 100)).toBe(true);
  expect(session.receive(stats, 101)).toBe(true);
  expect(session.receive({ ...stats, seq: 1, verb: { kind: "map" } }, 102)).toBe(true);
  expect(applied).toEqual([]);
  for (let frame = 0; frame < 20; frame++) host.step(120 + frame * 30);
  expect(applied).toEqual([[0, "stats", expect.any(Number)], [1, "map", expect.any(Number)]]);
  expect(applied[0][2]!).toBeLessThan(applied[1][2]!);
});

it("links a spell outcome to the native cast and rejects the same cast without mana", () => {
  const { host, world, first } = stageContest();
  const [book] = giveItems(world, first, [{ spell: "bolt", material: "wood", amount: 1 }]);
  const id = world.getEntityId(first);
  first.ACTIONABLE!.spell = world.getEntityId(book);
  first.EQUIPPABLE!.spell = world.getEntityId(book);
  first.STATS!.mp = 1;
  const outcomes: CommandOutcome[] = [];
  const session = host.openCommands("first", 1, createCommandLedger(), (message) => {
    if (message.type === "outcome") outcomes.push(message);
  });
  session.setReady(true);
  let now = 100;
  const send = (seq: number) => session.receive({ type: "cmd",
    seq, scope: session.scope, verb: { kind: "spell", direction: "left" },
  }, now);
  const advance = (count: number) => {
    for (let frame = 0; frame < 20 && outcomes.length < count; frame++) host.step(now += 34);
  };
  send(0);
  expect(outcomes).toEqual([]);
  expect(first.STATS!.mp).toBe(1);
  advance(1);
  expect(first.ORIENTABLE?.facing).toBe("left");
  const effect = outcomes[0];
  expect(effect).toMatchObject({ status: "started", effectId: expect.any(Number) });
  expect(first.STATS!.mp).toBe(0);
  expect(world.getEntityById("effectId" in effect ? effect.effectId : undefined)?.CASTABLE?.caster).toBe(id);
  send(1);
  advance(2);
  expect(outcomes[1]).toMatchObject({ status: "blocked", commitTick: null });
  expect(first.STATS!.mp).toBe(0);
});

it.each(["spell", "forge"] as const)(
  "does not spend a teammate's walking turn on a %s action",
  kind => {
    const { host, world, first, second, target } = stageContest();
    if (kind === "spell") {
      giveItems(world, first, [{ spell: "bolt", material: "wood", amount: 1 }]);
      first.STATS!.mp = first.STATS!.maxMp = 5;
    } else {
      const anvil = world.assertComponents(
        createCell(world, { x: target.x - 2, y: target.y }, "anvil", "visible", false).cell,
        [POPUP]
      );
      giveItems(world, first, [
        { tool: "axe", material: "wood", amount: 1 },
        { stackable: "resource", material: "iron", amount: 5 },
      ]);
      openPopup(world, first, anvil, true);
    }
    for (let frame = 0; frame < 20; frame++) host.step();
    for (const actor of [first, second]) {
      const { REFERENCE: ref } = world.assertByIdAndComponents(actor.MOVABLE.reference, ["REFERENCE"]);
      ref.delta = ref.tick;
      ref.suspended = true;
    }
    const hero = world.assertComponents(first, [PLAYER]);
    if (kind === "forge") {
      const view = world.assertByIdAndComponents(hero.PLAYER.popup, [POPUP]);
      const selection = popupTarget(world, hero, view);
      const items = world.assertComponents(hero, ["INVENTORY"]).INVENTORY.items.slice(0, 2);
      sendHostCommand(host, "first", { kind: "right", target: { ...selection, path: [0, 1], items } });
    } else {
      sendHostCommand(host, "first", { kind: "spell" });
    }
    sendHostCommand(host, "second", ["left"]);
    host.step();
    expect(second.POSITION).toEqual(target);
    const acted = kind === "spell"
      ? first.STATS!.mp < 5
      : world.assertByIdAndComponents(hero.PLAYER.popup, ["FORGABLE"]).FORGABLE.lastAction === "swing";
    expect(acted).toBe(true);
  }
);

it("resolves native moves in receive order without blocking overlapping players", () => {
  const { host, world, first, second, target, send } = stageContest();
  const ids: number[] = [second, first].map((player) => world.getEntityId(player));
  send("second");
  send("first");
  host.step();
  expect(second.POSITION).toEqual(target);
  expect(first.POSITION).toEqual(target);
  expect(host.frame("first").sounds.filter((event) => event.preset === "move")
    .map((event) => event.source?.entity)
    .filter((id) => id !== undefined && ids.includes(id))).toEqual(ids);
});

it("captures a completed movement reference without mutating actor controls", () => {
  const { host, first, target, send } = stageContest();
  send("first");
  for (let frame = 0; frame < 20 && first.POSITION.x !== target.x; frame++)
    host.step();
  expect(first.POSITION).toEqual(target);
  const before = { ...first.MOVABLE, orientations: [...first.MOVABLE.orientations] };
  expect(host.frame("first").motion?.axisSeq).toBe(0);
  expect(first.MOVABLE).toEqual(before);
});

it.each(["first", "second"])(
  "moves the shared box in the direction of %s when received first",
  (winner) => {
    const { host, world, second, target, send } = stageContest();
    const { x, y } = target;
    moveEntity(world, second, { x, y: y + 1 });
    const box = world.assertComponents(
      createCell(world, target, "box_empty", "visible", false).cell,
      [POSITION, "MOVABLE", "DISPLACABLE"]
    );
    registerEntity(world, box);
    const sendUp = () => expect(sendHostCommand(host, "second", ["up"])).toBe(true);
    if (winner === "first") {
      send("first");
      sendUp();
    } else {
      sendUp();
      send("first");
    }
    for (let frame = 0; frame < 20 && box.POSITION.x === x && box.POSITION.y === y; frame++)
      host.step();
    expect(box.POSITION).toEqual(winner === "first" ? { x: x + 1, y } : { x, y: y - 1 });
    expect(host.motion(winner)).toMatchObject({ axisSeq: 0, result: "moved" });
  }
);

it.each(["first", "second"].flatMap(winner => [false, true].map(blocked => ({ winner, blocked }))))(
  "gives the last item of shared stock to $winner when received first (blocked $blocked)",
  ({ winner, blocked }) => {
    const { host, world, first, second, target } = stageContest();
    const shop = world.getEntities([POPUP, POSITION]).find((stock) =>
      stock[POPUP].tabs.includes("info")
    )!;
    expect(shop).toBeDefined();
    moveEntity(world, shop, target);
    const item = { accessory: "boots", material: "iron", amount: 1 } as const;
    const price = { stackable: "coin", amount: 1 } as const;
    createPopup(world, shop, {
      tabs: ["buy"],
      deals: [{ item, stock: 1, prices: [price] }],
    });
    for (const actor of [first, second]) {
      giveItems(world, actor, [price]);
      expect(openPopup(world, actor, shop, true)).not.toBe(false);
      expect(world.assertByIdAndComponents(actor.PLAYER!.popup, [POPUP])
        .POPUP.source).toBe(world.getEntityId(shop));
    }
    for (let frame = 0; frame < 20; frame++) host.step();
    for (const actor of [first, second]) {
      const { REFERENCE: ref } = world.assertByIdAndComponents(actor.MOVABLE.reference, ["REFERENCE"]);
      ref.delta = ref.tick;
      ref.suspended = true;
    }
    const outcomes: [string, string, number][] = [];
    const origin = host.serverTime;
    const timeline = createTimeline(0, () => host.nextEvent(host.serverTime - origin),
      at => host.step(at, origin + at));
    const order = [winner, winner === "first" ? "second" : "first"];
    order.forEach((seat, index) => {
      const session = host.openCommands(seat, index + 1, createCommandLedger(), (message) => {
        if (message.type === "outcome") outcomes.push([seat, message.status, shop.POPUP.deals[0].stock]);
      });
      session.setReady(true);
      const actor = seat === "first" ? first : second;
      const view = world.assertByIdAndComponents(actor.PLAYER!.popup, [POPUP]);
      const target = popupTarget(world, actor, view);
      timeline.enqueue(100, () => {
        expect(session.receive({ type: "cmd", scope: session.scope,
          seq: 0, verb: { kind: "right", target } }, 100)).toBe(true);
      });
    });
    expect(shop.POPUP.deals[0].stock).toBe(1);
    expect(outcomes).toEqual([]);
    if (!blocked) timeline.drain(100);
    while (!timeline.drain(1100, () => blocked)) { /* resume between overdue events */ }
    expect(shop.POPUP.deals[0].stock).toBe(0);
    expect(countItems(world, first, item)).toBe(winner === "first" ? 1 : 0);
    expect(countItems(world, second, item)).toBe(winner === "second" ? 1 : 0);
    expect(outcomes).toEqual([[winner, "applied", 0], [order[1], "blocked", 0]]);
  }
);

it.each(["first", "second"])(
  "lets %s move their box first when the push destinations contend",
  (winner) => {
    const { host, world, first, second, target, send } = stageContest();
    const { x, y } = target;
    const placeBox = (position: { x: number; y: number }) => {
      const box = world.assertComponents(
        createCell(world, position, "box_empty", "visible", false).cell,
        [POSITION, "MOVABLE", "DISPLACABLE"]
      );
      registerEntity(world, box);
      return box;
    };
    moveEntity(world, first, { x: x - 2, y });
    moveEntity(world, second, { x, y: y + 2 });
    const left = placeBox({ x: x - 1, y });
    const below = placeBox({ x, y: y + 1 });
    const sendUp = () => expect(sendHostCommand(host, "second", ["up"])).toBe(true);
    if (winner === "first") { send("first"); sendUp(); }
    else { sendUp(); send("first"); }
    for (let frame = 0; frame < 20; frame++) host.step();
    expect((winner === "first" ? left : below).POSITION).toEqual(target);
    expect((winner === "first" ? below : left).POSITION).not.toEqual(target);
  }
);

it.each(["walk", "open"])(
  "honors %s when it arrives first across native trigger and movement phases",
  (winner) => {
    const { host, world, first, second, target } = stageContest();
    const send = () => expect(sendHostCommand(host, "first", ["right"], 1000)).toBe(true);
    const origin = { ...first.POSITION };
    const gate = world.assertComponents(
      createCell(world, target, "palisade_door", "visible", false).cell,
      [POSITION, "LOCKABLE"]
    );
    registerEntity(world, gate);
    for (let frame = 0; frame < 10; frame++) host.step();
    const id = world.getEntityId(gate);
    expect(second.ACTIONABLE?.unlock).toBe(id);
    expect(getInteraction(world, second).active).toBe(id);
    expect(gate.LOCKABLE.locked).toBe(true);
    for (const actor of [first, second]) {
      const { REFERENCE: reference } = world.assertByIdAndComponents(
        actor.MOVABLE.reference, ["REFERENCE"]
      );
      reference.delta = reference.tick;
      reference.suspended = true;
    }
    const open = () => expect(sendHostCommand(host, "second", { kind: "interact" }, 1000)).toBe(true);
    if (winner === "walk") { send(); open(); }
    else { open(); send(); }
    let walked: number | undefined, opened: number | undefined;
    for (let frame = 0; frame < 20; frame++) {
      host.step(1001 + frame * 10);
      if (!gate.LOCKABLE.locked) opened ??= frame;
      if (walked === undefined && host.frame("first").motion?.axisSeq === 0) {
        walked = frame;
      }
    }
    expect(gate.LOCKABLE.locked).toBe(false);
    expect(walked).toBeDefined();
    expect(opened).toBeDefined();
    expect(winner === "open" ? opened : walked).toBeLessThan(
      (winner === "open" ? walked : opened)!
    );
    expect(first.POSITION).toEqual(winner === "open" ? target : origin);
  }
);

it("owns independent actors and keeps them available for authenticated reconnects", () => {
  const host = createHost();
  const first = host.join("first");
  const second = host.join("second");
  expect(first).not.toBe(second);
  expect(
    host.world.getEntityByIdAndComponents(first, [PLAYER])?.PLAYER.accountId
  ).toBe("first");
  host.closeCommands("first", performance.now());
  expect(host.join("first")).toBe(first);
  expect(host.actorId("second")).toBe(second);
  expect(host.world.getEntities([PLAYER])).toHaveLength(2);
});

it("detaches the full server snapshot before play continues", () => {
  const host = createHost();
  const id = host.join("first");
  host.identify("first", "Alice", true);
  const player = host.world.assertByIdAndComponents(id, [PLAYER, POSITION]);
  for (let frame = 0; frame < 5; frame++) host.step();
  const durable = host.save();
  const level = durable.realms[0].snapshot.entities.find(([id]) => id === durable.realms[0].snapshot.game)![1].LEVEL;
  expect((level as { cells: unknown }).cells).not.toBe(host.world.metadata.gameEntity.LEVEL.cells);
  expect(player.PLAYER.admin).toBe(true);
  const before = { ...player.POSITION };
  sendHostCommand(host, "first", ["right"]);
  for (let frame = 0; frame < 20; frame++) host.step();
  expect(player.POSITION).not.toEqual(before);
  const loaded = createHost(durable);
  expect(loaded.world.assertById(id).POSITION).toEqual(before);
});

it("preserves owned actor IDs, server time and positions through a server save", () => {
  const host = createHost();
  const id = host.join("first");
  expect(sendHostCommand(host, "first", ["right"])).toBe(true);
  for (let frame = 0; frame < 20; frame++) host.step();
  host.closeCommands("first", performance.now());
  const saved = host.save();
  const { snapshot } = saved.realms[0];
  const level = snapshot.entities.find(([id]) => id === snapshot.game)![1].LEVEL;
  expect(level).toMatchObject({ walkable: [] });
  expect((level as { map: object }).map).toEqual({});
  const loaded = createHost(saved);
  expect(loaded.progress).toEqual(host.progress);
  expect(loaded.progress.commit).toBe(20);
  const restored = loaded.world.metadata.gameEntity.LEVEL;
  const actor = loaded.world.assertByIdAndComponents(id, [POSITION]);
  expect(getCellEntities(loaded.world, actor[POSITION])).toContain(actor);
  expect(restored.walkable.length).toBe(restored.size * 2);
  expect(host.world.metadata.gameEntity.LEVEL.walkable.length).toBe(restored.size * 2);
  expect(loaded.actorId("first")).toBe(id);
  expect(
    loaded.world.getEntityByIdAndComponents(id, [POSITION])?.POSITION
  ).toEqual(host.world.getEntityByIdAndComponents(id, [POSITION])?.POSITION);
  expect(loaded.world.metadata.elapsed).toBe(host.world.metadata.elapsed);
});

it("releases a forgotten passenger's boat and removes only their pets", () => {
  const host = createHost();
  const { world } = host;
  const first = host.join("first"), second = host.join("second");
  const owner = world.assertByIdAndComponents(first, ["MOVABLE", POSITION]);
  const pets = [first, second].map((id, x) => {
    const pet = world.assertComponents(
      createCell(world, { x, y: 1 }, "pet", "visible", false).cell,
      ["TAMEABLE", POSITION]
    );
    pet.TAMEABLE.owner = id;
    registerEntity(world, pet);
    return world.getEntityId(pet);
  });
  const boat = world.assertComponents(
    createCell(world, { x: 2, y: 1 }, "boat", "visible", false).cell,
    ["MOUNTABLE", POSITION]
  );
  registerEntity(world, boat);
  mountVessel(world, owner, boat);
  host.disconnect("first");
  expect(boat.MOUNTABLE.passenger).toBe(first);
  expect(world.getEntityById(pets[0])).toBeDefined();
  host.forget("first");
  expect(canMount(world, world.assertById(second), boat)).toBe(true);
  expect(world.getEntityById(pets[0])).toBeUndefined();
  expect(world.getEntityById(pets[1])?.TAMEABLE?.owner).toBe(second);
  const loaded = createHost(host.save());
  expect(loaded.world.getEntities(["TAMEABLE"]).map(pet => pet.TAMEABLE.owner)).toEqual([second]);
});

it("removes actors from interrupted unauthenticated joins", () => {
  const host = createHost();
  host.join("first");
  const abandoned = host.join("abandoned");
  host.forget("abandoned");
  expect(host.join("replacement")).not.toBe(abandoned);
  expect(host.actorId("abandoned")).toBeUndefined();
  expect(host.world.getEntities([PLAYER])).toHaveLength(2);
});

it("does not inherit another player's private quick items, chat or camera state", () => {
  const host = createHost();
  const first = host.join("first");
  const original = host.world.assertByIdAndComponents(first, [PLAYER]);
  original[PLAYER].kills = 7;
  original[PLAYER].chatHistory = [[1, 2]];
  original[PLAYER].quickItems = { "1": { weapon: "sword", material: "wood" } };
  const second = host.join("second");
  const created = host.world.assertByIdAndComponents(second, [PLAYER]);
  expect(created[PLAYER].kills).toBe(0);
  expect(created[PLAYER].chatHistory).toEqual([]);
  expect(created[PLAYER].quickItems).toEqual({});
  expect(
    host.world.assertByIdAndComponents(first, ["VIEWABLE"]).VIEWABLE
  ).not.toBe(host.world.assertByIdAndComponents(second, ["VIEWABLE"]).VIEWABLE);
});

it("cancels pending commands and releases the old session on disconnect", () => {
  const host = createHost();
  const id = host.join("walker");
  const actor = host.world.assertByIdAndComponents(id, [POSITION, "MOVABLE"]);
  const results: CommandOutcome[] = [];
  const session = host.openCommands("walker", 1, createCommandLedger(), message => {
    if (message.type === "outcome") results.push(message);
  });
  session.setReady(true);
  const scope = session.scope;
  session.receive({ type: "cmd", scope, seq: 0,
    verb: { kind: "axes", dirs: ["right"] } }, 0);
  host.step(10);
  expect(actor.MOVABLE.orientations).toEqual(["right"]);
  session.receive({ type: "cmd", scope, seq: 1, verb: { kind: "stats" } }, 15);
  host.disconnect("walker", 20);
  expect(results.at(-1)).toMatchObject({ seq: 1, status: "canceled", reason: "disconnect" });
  expect(actor.MOVABLE.orientations).toEqual([]);
  expect(host.join("walker")).toBe(id);
  expect(session.receive({ type: "cmd", scope, seq: 2, verb: { kind: "stats" } }, 30)).toBe(false);
  host.step(40);
  expect(actor.PLAYER?.popup).toBeUndefined();
});

it("keeps disconnected characters owned without blocking paths or attracting enemies", () => {
  const host = createHost();
  const first = host.join("first"),
    second = host.join("second");
  const hero = host.world.assertByIdAndComponents(first, [
    PLAYER,
    POSITION,
    "STATS",
    "AFFECTABLE",
  ]);
  moveEntity(host.world, hero, { x: 1, y: 0 });
  expect(isWalkable(host.world, hero[POSITION])).toBe(false);
  hero.STATS.hp = 20;
  hero.STATS.maxHp = 20;
  hero.STATS.xp = 19;
  host.disconnect("first");
  expect(hero[PLAYER].connected).toBe(false);
  expect(isWalkable(host.world, hero[POSITION])).toBe(true);
  expect(getClosestPlayer(host.world, hero[POSITION], [PLAYER])).toBe(
    host.world.getEntityById(second)
  );
  hero.AFFECTABLE.dot += 5;
  host.step();
  expect(hero.STATS.hp).toBe(20);
  expect(host.join("first")).toBe(first);
  host.step();
  expect(hero[PLAYER].connected).toBe(true);
  expect(hero.STATS.hp).toBe(20);
  expect(hero.STATS.xp).toBe(19);
  expect(isWalkable(host.world, hero[POSITION])).toBe(false);
});

it("releases an NPC dialog on disconnect and restores saved characters offline until authenticated", () => {
  const host = createHost();
  const first = host.join("first"),
    second = host.join("second");
  const hero = host.world.assertByIdAndComponents(first, [PLAYER]);
  const other = host.world.assertByIdAndComponents(second, [PLAYER]);
  const sign = host.world
    .getEntities([POPUP, "POSITION"])
    .find((entity) => entity[POPUP].tabs.includes("info"))!;
  openPopup(host.world, hero, sign, true);
  expect(openPopup(host.world, other, sign, true)).not.toBe(false);
  expect(hero[PLAYER].popup).not.toBe(other[PLAYER].popup);
  host.disconnect("first");
  expect(openPopup(host.world, other, sign, true)).not.toBe(false);
  const restored = createHost(host.save());
  expect(
    restored.world
      .getEntities([PLAYER])
      .every((player) => player[PLAYER].connected === false)
  ).toBe(true);
  expect(
    getClosestPlayer(restored.world, { x: 0, y: 0 }, [PLAYER])
  ).toBeUndefined();
  restored.join("second");
  expect(
    restored.world.assertByIdAndComponents(second, [PLAYER])[PLAYER].connected
  ).toBe(true);
});

it("treats slash commands as ordinary chat instead of allowing clients to grant equipment", () => {
  const host = createHost();
  const id = host.join("first");
  const hero = host.world.assertByIdAndComponents(id, [
    "INVENTORY",
    PLAYER,
    "TOOLTIP",
  ]);
  const before = [...hero.INVENTORY.items];
  submitChat(host.world, hero, "/give sword 10 gold");
  expect(hero.INVENTORY.items).toEqual(before);
  expect(hero.TOOLTIP.enemy).toBe(false);
  expect(hero.TOOLTIP.dialogs).toHaveLength(1);
});

it("keeps bounded server chat history separate from browser history and other characters", () => {
  localStorage.setItem("alive.chatHistory", JSON.stringify([[1, 2, 3]]));
  const host = createHost();
  const first = host.world.assertByIdAndComponents(host.join("first"), [
    PLAYER,
  ]);
  const second = host.world.assertByIdAndComponents(host.join("second"), [
    PLAYER,
  ]);
  for (let line = 0; line < 40; line++)
    submitChat(host.world, first, `Hello ${line}`);
  expect(first[PLAYER].chatHistory).toHaveLength(32);
  submitChat(host.world, second, "Hi");
  expect(second[PLAYER].chatHistory).toHaveLength(1);
  expect(JSON.parse(localStorage.getItem("alive.chatHistory")!)).toEqual([
    [1, 2, 3],
  ]);
  localStorage.removeItem("alive.chatHistory");
});

it("opens and submits private chat through authoritative intents in normal play", () => {
  const host = createHost();
  const id = host.join("first");
  host.join("second");
  const advance = () => {
    for (let frame = 0; frame < 20; frame++) host.step();
  };
  sendHostCommand(host, "first", { kind: "chat" });
  advance();
  const hero = host.world.assertByIdAndComponents(id, [PLAYER, "TOOLTIP"]);
  const popup = host.world.assertByIdAndComponents(hero[PLAYER].popup, [POPUP]);
  expect(popup[POPUP].tabs[popup[POPUP].horizontalIndex]).toBe("chat");
  const indices = [..."hello"].map(character => {
    const key = getIndexFromKey(character)!;
    return key.tab * keyboardSize + key.offset * keyboardColumns + key.content;
  });
  sendHostCommand(host, "first", { kind: "right", target: popupTarget(host.world, hero, popup), indices });
  advance();
  expect(hero[PLAYER].popup).toBeUndefined();
  expect(hero[PLAYER].chatHistory).toHaveLength(1);
  expect(
    host.world.assertByIdAndComponents(host.actorId("second"), [PLAYER])[PLAYER]
      .chatHistory
  ).toHaveLength(0);
  expect(hero.TOOLTIP.dialogs).toHaveLength(1);
});

it("closes a personal dialog without any movement commands", () => {
  const host = createHost();
  const id = host.join("first");
  host.join("second");
  const step = () => {
    for (let frame = 0; frame < 30; frame++) {
      host.step();
    }
  };
  step();
  sendHostCommand(host, "first", { kind: "stats" });
  step();
  const hero = host.world.assertByIdAndComponents(id, [PLAYER]);
  expect(hero[PLAYER].popup).toBeDefined();
  const view = host.world.assertByIdAndComponents(hero.PLAYER.popup, [POPUP]);
  sendHostCommand(host, "first", { kind: "close", target: popupTarget(host.world, hero, view) });
  step();
  expect(hero[PLAYER].popup).toBeUndefined();
});

it("keeps a close through a host stall but refuses it on a later opening of the same view", () => {
  const host = createHost();
  const id = host.join("first");
  const hero = host.world.assertByIdAndComponents(id, [PLAYER]);
  let time = 0;
  const step = () => {
    for (let frame = 0; frame < 20; frame++) host.step(time += 34);
  };
  step();
  sendHostCommand(host, "first", { kind: "stats" }, time);
  step();
  const view = host.world.assertByIdAndComponents(hero.PLAYER.popup, [POPUP]);
  const target = popupTarget(host.world, hero, view);
  sendHostCommand(host, "first", { kind: "close", target }, time);
  time += 1000;
  step();
  expect(hero.PLAYER.popup).toBeUndefined();
  sendHostCommand(host, "first", { kind: "close", target }, time);
  step();
  expect(hero.PLAYER.actionTriggered).toBeUndefined();
  sendHostCommand(host, "first", { kind: "chat" }, time);
  step();
  expect(hero.PLAYER.popup).toBe(target.popup);
  sendHostCommand(host, "first", { kind: "close", target }, time);
  step();
  expect(hero.PLAYER.popup).toBe(target.popup);
  expect(view.POPUP.tabs[view.POPUP.horizontalIndex]).toBe("chat");
});

it("opens independent personal windows after reconnecting to a restarted server", () => {
  let host = createHost();
  const first = host.join("first");
  const second = host.join("second");
  for (let frame = 0; frame < 100; frame++) host.step();
  host.disconnect("first");
  host.disconnect("second");
  host = createHost(host.save());
  expect(host.join("first")).toBe(first);
  expect(host.join("second")).toBe(second);
  sendHostCommand(host, "first", { kind: "gear" });
  sendHostCommand(host, "second", { kind: "stats" });
  for (let frame = 0; frame < 30; frame++) host.step();
  for (const [id, tab] of [
    [first, "gear"],
    [second, "stats"],
  ] as const) {
    const player = host.world.assertByIdAndComponents(id, [PLAYER]);
    const popup = host.world.assertByIdAndComponents(player[PLAYER].popup, [
      POPUP,
    ]);
    expect(popup[POPUP].owner).toBe(id);
    expect(popup[POPUP].tabs[popup[POPUP].horizontalIndex]).toBe(tab);
  }
});

it("keeps username but derives admin permissions and roster afresh after a save", () => {
  const host = createHost();
  host.join("first");
  host.identify("first", "Alice", true);
  host.roster([
    { id: "first", username: "Alice", admin: true, status: "online" },
  ]);
  const loaded = createHost(host.save());
  const player = loaded.world.assertByIdAndComponents(loaded.actorId("first"), [
    PLAYER,
  ]);
  expect(player[PLAYER].username).toBe("Alice");
  expect(player[PLAYER].admin).toBe(false);
  expect(loaded.world.metadata.gameEntity.LEVEL.serverPlayers).toEqual([]);
  expect(
    host.world.assertByIdAndComponents(host.actorId("first"), [PLAYER])[PLAYER]
      .admin
  ).toBe(true);
});

it("reconnects after saving while several players read the same NPC without stale dialog IDs", () => {
  const host = createHost();
  host.join("a");
  host.join("b");
  const source = host.world
    .getEntities([POPUP])
    .find((entity) => entity[POPUP].tabs.includes("info"))!;
  for (const account of ["a", "b"])
    openPopup(
      host.world,
      host.world.assertByIdAndComponents(host.actorId(account), [PLAYER]),
      source,
      true
    );
  const restored = createHost(host.save());
  for (const account of ["a", "b"]) {
    restored.join(account);
    expect(
      restored.world.assertByIdAndComponents(restored.actorId(account), [
        PLAYER,
      ])[PLAYER].popup
    ).toBeUndefined();
    expect(sendHostCommand(restored, account, ["right"])).toBe(
      true
    );
  }
  expect(
    restored.world.getEntities([POPUP]).some((entity) => entity[POPUP].source)
  ).toBe(false);
});

it("publishes visible prism turns and retains steps since the viewer's last update", () => {
  const host = createHost();
  host.join("watcher");
  const { world } = host;
  for (let i = 0; i < 5; i++) host.step();
  const mob = createCell(world, { x: 4, y: 1 }, "prism", "visible", false).cell!;
  const prism = world.assertComponents(mob, ["BEHAVIOUR", "ORIENTABLE", "POSITION"]);
  prism.BEHAVIOUR.patterns = prism.BEHAVIOUR.patterns.filter(pattern => pattern.name === "prism");
  prism.ORIENTABLE.facing = "left";
  registerEntity(world, prism);
  const id = world.getEntityId(prism);
  const before = host.tick;
  const steps = [];
  for (let i = 0; i < 35 && steps.length < 2; i++) {
    const x = prism.POSITION.x;
    host.step();
    if (prism.POSITION.x === x) continue;
    const cell = prism.POSITION.x * world.metadata.gameEntity.LEVEL.size + prism.POSITION.y;
    expect(host.urgentThisTick).toBe(true);
    expect(host.nearbyActivity("watcher", host.tick - 1, [cell], true)).toBe(true);
    expect(host.nearbyActivity("watcher", host.tick - 1, [cell + 1], true)).toBe(false);
    steps.push([host.tick, id, cell, host.serverTime]);
  }
  expect(steps).toHaveLength(2);
  expect(host.frame("watcher").waypoints).toBeUndefined();
  expect(host.frame("watcher", before).waypoints).toEqual(steps);
  expect(host.frame("watcher", steps[0][0]).waypoints).toEqual(steps.slice(1));
});

it.each(["dot", "spike"])("reports %s damage to observers of the hit cell", kind => {
  const host = createHost();
  const id = host.join("watcher");
  const { world } = host;
  const hero = world.assertByIdAndComponents(id, [POSITION, "AFFECTABLE", "STATS"]);
  hero.STATS.hp = hero.STATS.maxHp = 20;
  const { x, y } = hero.POSITION;
  const cell = x * world.metadata.gameEntity.LEVEL.size + y;
  const before = host.tick;
  if (kind === "dot") hero.AFFECTABLE.dot++;
  else {
    const cactus = createCell(world, { x: x + 1, y }, "cactus", "visible", false).cell!;
    world.addSystem(() => ({
      onUpdate: () => stingEntity(world, world.assertComponents(cactus, [POSITION]), hero),
    }));
  }
  for (let i = 0; i < 12 && hero.STATS.hp === 20; i++) host.step();
  expect(hero.STATS.hp).toBeLessThan(20);
  expect(host.urgentThisTick).toBe(true);
  expect(host.frame("watcher", before).effects).toContainEqual(
    expect.objectContaining({ effect: "impact", cells: [cell], targets: [id] })
  );
});

it("publishes nearby effects promptly even when distant activity finishes the tick", () => {
  const host = createHost();
  const id = host.join("watcher");
  const { world } = host;
  const before = host.tick;
  world.addSystem(() => ({
    onUpdate: () => {
      noteEffect(world, "impact", id, { x: 0, y: 1 });
      noteEffect(world, "terrain", null, { x: 0, y: 2 });
    },
  }));
  host.step();
  expect(host.nearbyActivity("watcher", before, [1])).toBe(true);
  expect(host.nearbyActivity("watcher", before, [2])).toBe(true);
  expect(host.nearbyActivity("watcher", before, [3])).toBe(false);
  expect(host.nearbyActivity("watcher", host.tick, [1])).toBe(false);
});

it("lets lethal hits bypass the nearby publication interval for observers of the hit cell", () => {
  const host = createHost();
  const id = host.join("watcher");
  const { world } = host;
  const before = host.tick;
  world.addSystem(() => ({
    onUpdate: () => noteEffect(world, "impact", null, { x: 0, y: 1 }, [id]),
  }));
  host.step();
  expect(host.nearbyActivity("watcher", before, [1], true)).toBe(false);
  world.assertByIdAndComponents(id, ["STATS"]).STATS.hp = 0;
  expect(host.nearbyActivity("watcher", before, [1], true)).toBe(true);
  expect(host.nearbyActivity("watcher", before, [2], true)).toBe(false);
  expect(host.nearbyActivity("watcher", host.tick, [1], true)).toBe(false);
});

it("shows the key flight, keyhole and opening on both sides of a hosted unlock", () => {
  const { host, world, first, target } = stageContest();
  const gate = createCell(world, target, "iron_door", "visible", false).cell;
  registerEntity(world, gate);
  giveItems(world, first, [{ consume: "key", material: "iron", amount: 1 }]);
  const id = world.getEntityId(gate);
  const viewers = ["first", "second"].map(seat => {
    const replica = createReplica();
    replica.world.metadata.localPlayerId = host.actorId(seat);
    return { seat, replica, phases: new Set<string>() };
  });
  let sent = false;
  for (let frame = 0; frame < 60; frame++) {
    if (frame === 12) sent = !!sendHostCommand(host, "first", { kind: "interact", focus: id });
    host.step();
    for (const { seat, replica, phases } of viewers) {
      if (frame % 10 === 0 || host.nearbyActivity(seat, replica.sequence,
        [target.x * world.metadata.gameEntity.LEVEL.size + target.y], true))
        replica.receive(host.frame(seat));
      replica.render(1000 / 30);
      const door = replica.world.assertByIdAndComponents(id, ["LOCKABLE"]);
      const sequence = getSequence(replica.world, door, "unlock");
      if (sequence?.particles.key) phases.add("key");
      if (sequence?.particles.hole) phases.add("hole");
      if (!door.LOCKABLE.locked && !sequence) phases.add("open");
    }
  }
  expect(sent).toBe(true);
  for (const { phases } of viewers) expect([...phases]).toEqual(["key", "hole", "open"]);
});

it.each(["first", "second"] as const)("records the contested key and its dependent unlock for %s", winner => {
  const { host, world, first, second, target } = stageContest();
  const seats = { first: replaySeat(host, "first", 1), second: replaySeat(host, "second", 2) };
  const other = winner === "first" ? "second" : "first";
  const actors = { first, second };
  const key = { consume: "key", material: "iron", amount: 1 } as const;
  placeDrop(world, target, [key]);
  const gate = createCell(world, { ...actors[winner].POSITION, y: target.y - 1 }, "iron_door", "visible", false).cell;
  registerEntity(world, gate);
  for (const seat of [winner, other] as const) {
    const { REFERENCE: clock } = world.assertByIdAndComponents(actors[seat].MOVABLE.reference, ["REFERENCE"]);
    clock.delta = clock.tick;
    clock.suspended = true;
    seats[seat].send({ kind: "axes", dirs: [seat === "first" ? "right" : "left"] }, 100);
  }
  const trace = Array.from({ length: 75 }, (_, i) => {
    const now = 110 + i * 1000 / 30;
    if (i === 25) seats[winner].send({ kind: "interact", focus: world.getEntityId(gate) }, now);
    host.step(now);
    return {
      win: seats[winner].sample(), lose: seats[other].sample(),
      keys: countItems(world, actors[winner], key),
      otherKeys: countItems(world, actors[other], key),
    };
  });
  expect(trace[0].win.messages[0]).toMatchObject({ type: "receipt", ordinal: 1 });
  expect(trace[0].lose.messages[0]).toMatchObject({ type: "receipt", ordinal: 2 });
  expect(trace.some(t => t.keys === 1)).toBe(true);
  expect(trace.every(t => t.otherKeys === 0)).toBe(true);
  expect(trace.flatMap(t => t.win.messages)).toContainEqual(expect.objectContaining({
    type: "outcome", seq: 1, reason: "ok",
  }));
  expect(gate.LOCKABLE?.locked).toBe(false);
  expect(trace[trace.length - 1].keys).toBe(0);
});

it.each(["first", "second"] as const)("preserves %s's loot through a stall, departure and warp", winner => {
  const run = (blocked: boolean) => {
    const { host, world, first, second, target } = stageContest();
    const other = winner === "first" ? "second" : "first";
    const key = { consume: "key", material: "iron", amount: 1 } as const;
    placeDrop(world, target, [key]);
    const origin = host.serverTime;
    const trace: number[][] = [];
    const timeline = createTimeline(0, () => host.nextEvent(host.serverTime - origin), at => {
      host.step(at, origin + at);
      if (at < 900) trace.push([at, countItems(world, first, key), countItems(world, second, key)]);
    });
    for (const name of [winner, other]) {
      const actor = name === "first" ? first : second;
      const ref = world.assertByIdAndComponents(actor.MOVABLE.reference, ["REFERENCE"]).REFERENCE;
      Object.assign(ref, { suspended: true, delta: ref.tick });
      timeline.enqueue(100, () => sendHostCommand(host, name, [name === "first" ? "right" : "left"], 100));
    }
    timeline.enqueue(800, () => host.disconnect(other, 800));
    timeline.enqueue(900, () => world.metadata.warpPlayer!(host.actorId(winner)!, "LEVEL_TUTORIAL", "rogue", "black", true));
    if (!blocked) for (const cutoff of [100, 800, 900]) timeline.drain(cutoff);
    while (!timeline.drain(1100, () => blocked)) { /* yield */ }
    const destination = host.worldFor(winner)!;
    expect(destination.metadata.gameEntity.LEVEL.name).toBe("LEVEL_TUTORIAL");
    expect(countItems(destination, destination.assertByIdAndComponents(host.actorId(winner), ["INVENTORY"]), key)).toBe(1);
    expect(trace.every(row => row[other === "first" ? 1 : 2] === 0)).toBe(true);
    return trace;
  };
  expect(run(true)).toEqual(run(false));
});
