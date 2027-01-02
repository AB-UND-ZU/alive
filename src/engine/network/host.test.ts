import { colors } from "../../game/assets/colors";
import { playedSounds, resetPlayedSounds } from "../../testing/env";
import { requestAction } from "../playerInput";
import { getBumpMotion, getMotion } from "../motion";
import { deserialize, difference, project, serialize, Update } from "./protocol";
import * as music from "../../game/music/player";
import { stingEntity } from "../systems/spike";
import { CommandVerb } from "../protocol";
import { popupTarget } from "../systems/popupInput";
import { sendHostCommand } from "../../testing/hostCommands";
import {
  getIndexFromKey,
  keyboardSize,
  keyboardColumns,
} from "../../components/Keyboard";
import { setupHero } from "../../features/skills/helpers";
import { act, countItems, giveItems } from "../../testing/harness";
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
import { consumptionConfigs } from "../systems/consume";
import { createReplica } from "./replica";
import { PLAYER } from "../components/player";
import { POSITION } from "../components/position";
import { castAs, createSpellWorld, getUnit } from "../../features/spells/helpers";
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
    const own = new Map(host.frame("first").snapshot.entities);
    const other = new Map(host.frame("second").snapshot.entities);
    for (const view of [own, other]) {
      expect(view.has(first)).toBe(true);
      expect(view.has(second)).toBe(true);
    }
    for (const id of controls(first)) {
      expect(own.has(id)).toBe(true);
      expect(other.has(id)).toBe(false);
    }
    for (const id of controls(second)) {
      expect(own.has(id)).toBe(false);
      expect(other.has(id)).toBe(true);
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

it("advances past a queued input expiry between two microseconds", () => {
  const host = createHost();
  const id = host.join("walker");
  host.step(0, 0);
  host.step(750, 750);
  const player = host.world.assertByIdAndComponents(id, ["MOVABLE"]);
  const ref = host.world.assertByIdAndComponents(player.MOVABLE.reference, ["REFERENCE"]);
  ref.REFERENCE.delta = 0;
  const results: CommandOutcome[] = [];
  const session = host.openCommands("walker", 1, createCommandLedger(), message => {
    if (message.type === "outcome") results.push(message);
  });
  session.setReady(true);
  const timeline = createTimeline(750, () => host.nextEvent(), at => host.step(at, at));
  // A stalled input has 0.25 microseconds of its 750 ms lifetime left.
  timeline.enqueue(751, () => session.receive({
    type: "cmd", scope: session.scope, seq: 0, verb: { kind: "axes", dirs: ["left"] },
  }, 1.00025));
  timeline.drain(752);
  expect(results.map(result => result.reason)).toEqual(["cooldown"]);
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
  host.step(578);
  expect(hero.POSITION).toEqual({ x: 5, y: 1 });
});

it("starts a new view with input enabled even when the previous view was paused", () => {
  const host = createHost();
  host.join("first");
  const results: CommandOutcome[] = [];
  const session = host.openCommands("first", 1, createCommandLedger(), message => {
    if (message.type === "outcome") results.push(message);
  });
  session.setReady(true);
  session.receive({ type: "cmd", scope: session.scope, seq: 0, verb: { kind: "pause", paused: true } }, 0);
  host.step(0);
  session.invalidate(undefined, "transfer", 1);
  session.setReady(true);
  session.receive({ type: "cmd", scope: session.scope, seq: 1, verb: { kind: "gear" } }, 2);
  for (let n = 1; n < 20; n++) host.step(n * 34);
  expect(results.map(result => result.reason)).toEqual(["ok", "ok"]);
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

function observe(
  host: ReturnType<typeof createHost>, account: string, arrival?: () => number
) {
  let seq = 0;
  const replica = createReplica(() => seq++, arrival);
  let before: ReturnType<typeof project> | undefined;
  function publish(outcome: Partial<Update> = {}, defer = false) {
    const frame = host.frame(account, before?.tick);
    const next = project(frame, 1);
    const update = { ...difference(next, before), ...outcome, sounds: frame.sounds };
    replica.receive(deserialize(serialize(update)), defer);
    before = next;
  }
  publish();
  return Object.assign(replica, { publish });
}

function enterTutorial(...names: string[]) {
  const host = createHost();
  for (const name of names)
    host.world.metadata.warpPlayer!(host.join(name), "LEVEL_TUTORIAL", "rogue", colors.white, true);
  host.step(0, 0);
  const world = host.worldFor("first")!;
  const id = host.actorId("first")!;
  const hero = world.assertByIdAndComponents(id, ["STATS", "INVENTORY", POSITION]);
  return { host, world, id, hero };
}

it("applies equipped health and mana once across missed updates", () => {
  const { host, world, id, hero } = enterTutorial("first", "second");
  const owner = observe(host, "first");
  const peer = observe(host, "second");
  const { maxHp, maxMp } = hero.STATS;
  giveItems(world, hero, [
    { accessory: "amulet", material: "iron", amount: 1 },
    { accessory: "ring", material: "iron", amount: 1 },
  ]);
  for (let i = 0; i < 30; i++) host.step();
  expect(hero.STATS).toMatchObject({ maxHp: maxHp + 4, maxMp: maxMp + 2 });
  for (const client of [owner, peer]) {
    client.publish();
    client.render(380);
    expect(client.world.assertById(id).STATS).toMatchObject({
      maxHp: hero.STATS.maxHp, maxMp: hero.STATS.maxMp,
    });
  }
});

it("replays boot speed and torch radius consistently between equipment updates", () => {
  const { host, world, id, hero } = enterTutorial("first");
  for (let i = 0; i < 200; i++) host.step();
  giveItems(world, hero, [
    { accessory: "boots", material: "iron", amount: 1 },
    { accessory: "torch", material: "iron", amount: 1 },
  ]);
  const client = observe(host, "first");
  const tick = () => {
    const actor = client.world.assertByIdAndComponents(id, ["MOVABLE"]);
    return client.world.assertByIdAndComponents(actor.MOVABLE.reference, ["REFERENCE"]).REFERENCE.tick;
  };
  const radius = () => client.world.assertById(id).SEQUENCABLE?.states.vision?.args.light?.visibility;
  const base = tick();
  client.render(380);
  const fast = tick();
  const target = radius();
  expect(fast).toBeLessThan(base);
  expect(target).toBeGreaterThan(hero.LIGHT!.visibility);
  client.publish();
  expect(tick()).toBe(fast);
  expect(radius()).toBe(target);
});

it("continues an automatic potion cooldown on a late view and a restart", () => {
  const { host, world, hero } = enterTutorial("first");
  hero.STATS.hp = 5;
  const [potion] = giveItems(world, hero, [
    { consume: "potion", material: "wood", stat: "hp", amount: 3 },
  ]);
  const flask = world.getEntityId(potion);
  const generation = () => world.metadata.gameEntity.RENDERABLE.generation;
  const due = generation() + 1 + consumptionConfigs.potion!.wood!.hp!.cooldown * 3;
  for (let i = 0; i < 200 && generation() < due - 1; i++) host.step();
  const client = observe(host, "first");
  const restart = createHost(host.save());
  restart.join("first");
  const loaded = restart.worldFor("first")!;
  expect(potion.ITEM.amount).toBe(3);
  client.render(365);
  for (let i = 0; i < 20 && generation() < due; i++) host.step();
  for (let i = 0; i < 20 && loaded.metadata.gameEntity.RENDERABLE.generation < due; i++)
    restart.step();
  expect(potion.ITEM.amount).toBe(2);
  expect(client.world.assertById(flask).ITEM?.amount).toBe(2);
  expect(loaded.assertById(flask).ITEM?.amount).toBe(2);
});

it("shows an armed Bandit Mage trap, its warning and burst on a remote client", () => {
  const area = "|♀ M    |";
  const { world, hero } = createSpellWorld(area, undefined, {
    size: 32, legend: { M: "banditMage" },
  });
  const host = createHost(undefined, world);
  host.join("first");
  const mage = getUnit(world, area, "M");
  if (mage.BEHAVIOUR) mage.BEHAVIOUR.patterns = [];
  const center = { ...mage.POSITION };
  const spell = castAs(world, mage, { spell: "trap", material: "iron", element: "water" }, "left");
  const id = world.getEntityId(spell);
  moveEntity(world, mage, { x: center.x + 3, y: center.y });
  host.step();
  const peer = observe(host, "first");
  const particles = () => {
    peer.render(0);
    return getSequence(peer.world, peer.world.assertById(id), "aura")?.particles;
  };
  expect(particles()?.trap).toBeDefined();
  moveEntity(world, hero, center);
  host.step();
  peer.publish();
  expect(particles()?.warning).toBeDefined();
  const start = host.serverTime;
  while (host.serverTime < start + 1050) host.step();
  peer.publish();
  expect(particles()?.["border-0"]).toBeDefined();
  expect(peer.world.getEntities(["EXERTABLE"])).toHaveLength(world.getEntities(["EXERTABLE"]).length);
});

it.each(["skill", "spell", "gear", "inspect", "equip", "use"] as const)(
  "accepts the browser's %s shortcut with absent button coordinates", kind => {
    const host = createHost();
    const id = host.join("first");
    for (let n = 0; n < 30; n++) host.step();
    const owner = observe(host, "first");
    requestAction(owner.world, owner.world.assertById(id), {
      kind, index: undefined, offset: undefined, tab: undefined,
    });
    expect(owner.pending.map(entry => entry.verb.kind)).toEqual([kind]);
  }
);

it("retains the local slash draft when the server adopts the chat sequence", () => {
  const host = createHost();
  const id = host.join("first");
  for (let n = 0; n < 30; n++) host.step();
  const owner = observe(host, "first");
  const hero = owner.world.assertByIdAndComponents(id, [PLAYER]);
  const slash = getIndexFromKey("/")!;
  const draft = () => {
    const popup = owner.world.assertByIdAndComponents(hero.PLAYER.popup, [POPUP]).POPUP;
    return popup.selections[popup.horizontalIndex];
  };
  requestAction(owner.world, hero, { kind: "chat", index: slash.content, offset: slash.offset, tab: slash.tab });
  const initial = [...draft()];
  expect(initial).toHaveLength(1);
  expect(owner.pending[0].verb).toEqual({ kind: "chat" });
  sendHostCommand(host, "first", { kind: "chat" });
  for (let n = 0; n < 5; n++) host.step();
  owner.publish({ ok: [0] });
  expect(draft()).toEqual(initial);
});

it("applies the slash to a chat that must wait for the next player turn", () => {
  const host = createHost();
  const id = host.join("first");
  for (let n = 0; n < 30; n++) host.step();
  const owner = observe(host, "first");
  const hero = owner.world.assertByIdAndComponents(id, [PLAYER, "MOVABLE"]);
  const { REFERENCE } = owner.world.assertByIdAndComponents(hero.MOVABLE.reference, ["REFERENCE"]);
  REFERENCE.delta = REFERENCE.tick - 140;
  const slash = getIndexFromKey("/")!;
  requestAction(owner.world, hero, { kind: "chat", index: slash.content, offset: slash.offset, tab: slash.tab });
  expect(hero.PLAYER.popup).toBeUndefined();
  owner.render(150);
  const popup = owner.world.assertByIdAndComponents(hero.PLAYER.popup, [POPUP]).POPUP;
  expect(popup.tabs[popup.horizontalIndex]).toBe("chat");
  expect(popup.selections[popup.horizontalIndex]).toHaveLength(1);
});

it("keeps a close pressed before the host assigns the popup reference", () => {
  const host = createHost();
  const id = host.join("first");
  for (let n = 0; n < 35; n++) host.step();
  const owner = observe(host, "first");
  const hero = owner.world.assertByIdAndComponents(id, [PLAYER]);
  requestAction(owner.world, hero, { kind: "gear" });
  sendHostCommand(host, "first", { kind: "gear" });
  owner.render(90);
  requestAction(owner.world, hero, { kind: "close" });
  expect(owner.pending).toHaveLength(1);
  for (let n = 0; n < 5; n++) host.step();
  owner.publish({ ok: [0] });
  const close = owner.pending[0]?.verb;
  expect(close?.kind).toBe("close");
  if (close?.kind !== "close") throw Error("Missing close");
  expect(close.target.reference).toBeGreaterThan(0);
  sendHostCommand(host, "first", close);
  for (let n = 0; n < 12; n++) host.step();
  owner.publish({ ok: [1] });
  expect(hero.PLAYER.popup).toBeUndefined();
  expect(host.world.assertById(id).PLAYER?.popup).toBeUndefined();
});

it("rewinds only refused inputs and replays the later attack without playing it twice", () => {
  const { host, world, first, target } = stageContest();
  const sign = world.assertComponents(
    createCell(world, target, "help_sign", "visible", false).cell,
    [POSITION, "STATS"]
  );
  registerEntity(world, sign);
  giveItems(world, first, [{ weapon: "sword", material: "wood", amount: 1 }]);
  for (let n = 0; n < 24; n++) host.step();
  const owner = observe(host, "first");
  const hero = owner.world.assertById(world.getEntityId(first));
  const health = () => owner.world.assertByIdAndComponents(world.getEntityId(sign), ["STATS"]).STATS.hp;
  const initial = health();
  const move = (direction: "left" | "right") => {
    owner.world.metadata.network!.move([direction]);
    owner.world.metadata.network!.move([]);
    owner.render(0);
  };
  const reject = (seq: number) => {
    owner.publish({ reject: [seq] });
    owner.render(0);
    expect(owner.world.getEntityById(world.getEntityId(first))).toBe(hero);
  };
  resetPlayedSounds();
  move("left");
  expect(hero.POSITION?.x).toBe(target.x - 2);
  owner.render(340);
  move("right");
  owner.render(360);
  move("right");
  expect(health()).toBeLessThan(initial);
  reject(1);
  expect(health()).toBe(initial);
  expect(getSequence(owner.world, hero, "melee")).toBeUndefined();
  expect(owner.pending.map(entry => entry.seq)).toEqual([0, 2]);
  reject(0);
  expect(health()).toBeLessThan(initial);
  reject(2);
  expect(health()).toBe(initial);
  expect(hero.POSITION).toEqual(first.POSITION);
  expect(owner.pending).toHaveLength(0);
  expect(playedSounds.filter(sound => sound === "hit")).toHaveLength(1);
});

it("cancels the scheduled sparks of a refused attack", () => {
  const { world } = setupHero("|♀A   B     |", [
    { weapon: "sword", material: "wood", amount: 1 },
    { skill: "zap", material: "iron", amount: 1 },
    { stackable: "charge", amount: 2 },
  ], { size: 32, legend: { A: "dummy", B: "dummy" } });
  act(world, "skill");
  const host = createHost(undefined, world);
  host.join("first");
  for (let n = 0; n < 24; n++) host.step();
  const owner = observe(host, "first");
  resetPlayedSounds();
  owner.world.metadata.network!.move(["right"]);
  owner.world.metadata.network!.move([]);
  owner.render(50);
  expect(playedSounds).toContain("spark");
  const signal = owner.pending[0].scheduled!.signal;
  expect(signal.aborted).toBe(false);
  owner.publish({ reject: [0] });
  expect(signal.aborted).toBe(true);
});

function prepareAxes() {
  const scene = stageContest();
  const { host, world, first, second, target } = scene;
  const tree = world.assertComponents(
    createCell(world, target, "tree", "visible", false).cell,
    [POSITION, "HARVESTABLE"]
  );
  registerEntity(world, tree);
  for (const hero of [first, second]) giveItems(world, hero, [{ tool: "axe", material: "wood", amount: 1 }]);
  for (let i = 0; i < 24; i++) host.step();
  for (const account of ["first", "second"])
    sendHostCommand(host, account, { kind: "skill" });
  for (let i = 0; i < 20; i++) host.step();
  return { ...scene, tree };
}

it.each([
  { delay: 0, shared: true },
  { delay: 0, shared: false },
  { delay: 200, shared: false },
])("plays each axe impact once at $delay ms one-way delay (shared tree $shared)", ({ delay, shared }) => {
  const { host } = prepareAxes();
  const session = host.openCommands("first", 2, createCommandLedger(), () => {});
  session.setReady(true);
  const owner = observe(host, "first");
  resetPlayedSounds();
  owner.world.metadata.network!.move(["right"]);
  owner.world.metadata.network!.move([]);
  const arrival = host.serverTime + delay;
  while (host.nextEvent() <= arrival) host.step(host.nextEvent(), host.nextEvent());
  session.receive({
    type: "cmd", scope: session.scope, seq: 0, verb: { kind: "axes", dirs: ["right"] },
  }, arrival);
  if (shared) sendHostCommand(host, "second", ["left"], arrival);
  host.step(arrival, arrival);
  if (!delay) owner.publish({ ok: [0] });
  for (let n = 0; n < 52; n++) owner.render(1000 / 120);
  expect(playedSounds.filter(sound => sound === "harvest")).toHaveLength(shared ? 2 : 1);
  while (host.nextEvent() <= arrival + 420) host.step(host.nextEvent(), host.nextEvent());
  owner.publish(delay ? { ok: [0] } : {});
  owner.render(0);
  expect(playedSounds.filter(sound => sound === "harvest")).toHaveLength(shared ? 2 : 1);
});

it("brings both axes back after two players try to take the last cut", () => {
  const { host, world, first, second, send, tree } = prepareAxes();
  tree.HARVESTABLE.amount = 1;
  const players = [first, second];
  const peer = observe(host, "second");
  send("first");
  send("second");
  host.step();
  expect(players.map(hero => hero.CONDITIONABLE?.axe?.orientation)).toEqual(["right", "left"]);
  peer.publish();
  peer.render(0);
  for (let i = 0; i < 15; i++) host.step();
  peer.publish();
  peer.render(0);
  for (const hero of players) {
    expect(hero.CONDITIONABLE?.axe?.orientation).toBeUndefined();
    const actor = peer.world.assertById(world.getEntityId(hero));
    const tool = getSequence(peer.world, actor, "condition")?.particles.tool;
    expect(peer.world.getEntityById(tool)?.PARTICLE).toMatchObject({ offsetX: 0, offsetY: 0 });
  }
});

it.each([0, 75, 275])("shows a receipt once after the visible flight and confirmation (%i ms)", delay => {
  const { host, world, first, target, send } = stageContest();
  for (let i = 0; i < 24; i++) host.step();
  const coin = { stackable: "coin", amount: 3 } as const;
  placeDrop(world, target, [coin]);
  const client = observe(host, "first");
  const view = client.world;
  const actor = view.assertByIdAndComponents(world.getEntityId(first), ["INVENTORY", "POSITION"]);
  const flight = () => getSequence(view, actor, "collect")?.particles.loot;
  const letters = () => Object.keys(getSequence(view, actor, "message")?.particles ?? {});
  const initial = countItems(view, actor, coin);
  view.metadata.network!.move(["right"]);
  view.metadata.network!.move([]);
  client.render(0);
  expect(flight()).toBeDefined();
  send("first");
  host.step(host.serverTime, host.serverTime);
  let overlap = false;
  let appearances = 0;
  let wasVisible = false;
  let firstText = -1;
  for (let frame = 0; frame < 120; frame++) {
    const ms = frame * 1000 / 120;
    if (ms === delay) client.publish({ ok: [0] });
    client.render(frame ? 1000 / 120 : 0);
    const visible = letters().length > 0;
    if (visible && flight()) overlap = true;
    if (visible && !wasVisible) {
      firstText = ms;
      appearances++;
    }
    wasVisible = visible;
  }
  expect(appearances).toBe(1);
  expect(overlap).toBe(false);
  expect(firstText).toBeGreaterThanOrEqual(Math.max(delay, 200));
  expect(firstText).toBeLessThanOrEqual(Math.max(delay, 200) + 17);
  expect(countItems(view, actor, coin)).toBe(initial + 3);
});

it("withdraws a lost pickup without a reward sound, item or stale particle", () => {
  const { host, world, first, second, target, send } = stageContest();
  for (let i = 0; i < 24; i++) host.step();
  const boots = { accessory: "boots", material: "iron", amount: 1 } as const;
  const drop = placeDrop(world, target, [boots]);
  const [item] = drop.INVENTORY.items;
  const loser = observe(host, "first");
  const actor = loser.world.assertByIdAndComponents(world.getEntityId(first), ["INVENTORY"]);
  resetPlayedSounds();
  loser.world.metadata.network!.move(["right"]);
  loser.world.metadata.network!.move([]);
  loser.render(65);
  expect(getSequence(loser.world, actor, "collect")?.args.itemId).toBe(item);
  expect(playedSounds).not.toContain("pickup");
  send("second");
  send("first");
  host.step();
  expect(getSequence(world, second, "collect")?.args.itemId).toBe(item);
  loser.publish({ ok: [0] });
  loser.render(65);
  expect(getSequence(loser.world, actor, "collect")).toBeUndefined();
  for (let i = 0; i < 24; i++) {
    host.step();
    loser.publish();
    loser.render(1000 / 30);
  }
  expect(countItems(loser.world, actor, boots)).toBe(0);
  expect(countItems(world, second, boots)).toBe(1);
  expect(getSequence(loser.world, actor, "collect")).toBeUndefined();
});

function prepareSwing() {
  const contest = stageContest();
  const { host, world, first, target } = contest;
  const sign = world.assertComponents(
    createCell(world, target, "help_sign", "visible", false).cell, [POSITION, "STATS"]
  );
  registerEntity(world, sign);
  giveItems(world, first, [{ weapon: "sword", material: "wood", amount: 1 }]);
  for (let n = 0; n < 24; n++) host.step();
  return { ...contest, sign };
}

it.each([true, false])("waits for an uncertain impact beside a moving enemy (escaped %s)", escaped => {
  const { host, world, first, target } = stageContest();
  giveItems(world, first, [{ weapon: "sword", material: "wood", amount: 1 }]);
  for (let n = 0; n < 24; n++) host.step();
  const prism = world.assertComponents(
    createCell(world, target, "prism", "visible", false).cell, [POSITION, "MOVABLE", "STATS"]
  );
  registerEntity(world, prism);
  const clock = world.assertByIdAndComponents(prism.MOVABLE.reference, ["REFERENCE"]).REFERENCE;
  clock.delta = clock.tick - 35;
  const owner = observe(host, "first");
  owner.stats.ping = 125;
  resetPlayedSounds();
  owner.world.metadata.network!.move(["right"]);
  owner.world.metadata.network!.move([]);
  owner.render(0);
  const actor = owner.world.assertById(world.getEntityId(first));
  expect(getSequence(owner.world, actor, "melee")?.args.pose).toBe("right");
  expect(playedSounds).not.toContain("hit");
  if (escaped) moveEntity(world, prism, { ...target, y: target.y + 1 });
  sendHostCommand(host, "first", ["right"]);
  host.step();
  owner.publish({ ok: [0] });
  owner.render(0);
  owner.publish();
  expect(playedSounds.filter(sound => sound === "hit")).toHaveLength(escaped ? 0 : 1);
});

it("retains the next predicted swing across an update from before the first hit", () => {
  const { host, world, first } = prepareSwing();
  const owner = observe(host, "first");
  const actor = owner.world.assertById(world.getEntityId(first));
  const swing = () => getSequence(owner.world, actor, "melee")?.args.pose;
  resetPlayedSounds();
  owner.world.metadata.network!.move(["right"]);
  for (let i = 0; i < 30; i++) owner.render(10);
  owner.world.metadata.network!.move([]);
  expect(swing()).toBe("right");
  // The older frame shifts the next legal hit by one host update.
  host.step();
  owner.publish();
  owner.render(8);
  expect(swing()).toBe("right");
  owner.render(32);
  expect(swing()).toBe("right");
  owner.render(112);
  expect(swing()).toBeUndefined();
  expect(playedSounds.filter(sound => sound === "hit")).toHaveLength(2);
});

it("does not replay a completed hit when the outcome arrives 400 ms later", () => {
  const { host, world, first, sign } = prepareSwing();
  const session = host.openCommands("first", 1, createCommandLedger(), () => {});
  session.setReady(true);
  const owner = observe(host, "first");
  const peer = observe(host, "second");
  const swing = (client: typeof owner) => getSequence(client.world,
    client.world.assertById(world.getEntityId(first)), "melee")?.args.pose;
  const scratch = (client: typeof owner) => getSequence(client.world,
    client.world.assertById(world.getEntityId(sign)), "marker")?.particles.scratch;
  resetPlayedSounds();
  owner.world.metadata.network!.move(["right"]);
  owner.world.metadata.network!.move([]);
  owner.render(0);
  expect(swing(owner)).toBe("right");
  expect(scratch(owner)).toBeDefined();
  session.receive({
    type: "cmd", scope: session.scope, seq: 0, verb: { kind: "axes", dirs: ["right"] },
  }, host.serverTime);
  host.step(host.serverTime, host.serverTime);
  for (let n = 0; n < 48; n++) {
    owner.render(1000 / 120);
    peer.render(1000 / 120);
  }
  expect(swing(owner)).toBeUndefined();
  expect(scratch(owner)).toBeUndefined();
  owner.publish({ ok: [0] });
  owner.render(0);
  expect(swing(owner)).toBeUndefined();
  expect(scratch(owner)).toBeUndefined();
  expect(playedSounds.filter(sound => sound === "hit")).toHaveLength(1);
  peer.publish();
  peer.render(0);
  expect(swing(peer)).toBe("right");
  expect(scratch(peer)).toBeDefined();
});

it.each([0, 125, 600])("plays a peer's swing and scratch once after %i ms", delay => {
  const { host, world, first, sign, send } = prepareSwing();
  const owner = observe(host, "first");
  let arrival = host.serverTime;
  const peer = observe(host, "second", delay ? () => arrival : undefined);
  const attacker = (replica: typeof owner) => replica.world.assertById(world.getEntityId(first));
  const swing = (replica: typeof owner) => getSequence(replica.world, attacker(replica), "melee");
  const scratch = (replica: typeof owner) =>
    getSequence(replica.world, replica.world.assertById(world.getEntityId(sign)), "marker")?.particles.scratch;
  resetPlayedSounds();
  owner.world.metadata.network!.move(["right"]);
  owner.world.metadata.network!.move([]);
  owner.render(0);
  const bump = getBumpMotion(attacker(owner));
  const initial = scratch(owner);
  expect(swing(owner)?.args.pose).toBe("right");
  expect(initial).toBeDefined();
  expect(playedSounds.filter(sound => sound === "hit")).toHaveLength(1);
  send("first");
  host.step();
  owner.render(125);
  peer.render(125);
  owner.publish({ ok: [0] });
  owner.render(0);
  expect(scratch(owner)).toBe(initial);
  expect(getBumpMotion(attacker(owner))).toBe(bump);
  expect(playedSounds.filter(sound => sound === "hit")).toHaveLength(1);
  arrival = host.serverTime + delay;
  const batch = delay !== 125;
  peer.publish({}, batch);
  if (batch) {
    for (let i = 0; i < 7; i++) host.step();
    peer.publish({}, true);
  }
  peer.render(0);
  const contact = scratch(peer);
  expect(contact).toBeDefined();
  expect(swing(peer)?.args.pose).toBe("right");
  expect(swing(peer)?.elapsed).toBe(0);
  expect(playedSounds.filter(sound => sound === "hit")).toHaveLength(2);
  for (let i = 0; i < 12; i++) {
    arrival += 1000 / 120;
    peer.render(1000 / 120);
  }
  expect(swing(peer)?.elapsed).toBeCloseTo(100);
  expect(scratch(peer)).toBe(contact);
  for (let i = 0; i < 10; i++) {
    arrival += 1000 / 120;
    peer.render(1000 / 120);
  }
  expect(swing(peer)).toBeUndefined();
  expect(peer.world.getEntityById(contact)).toBeUndefined();
  expect(attacker(peer).MELEE?.hits).toBe(1);
});

it("predicts boarding and nearby labels only for the local hero", () => {
  const { host, world, first, target } = stageContest();
  const boat = createCell(world, { x: target.x - 2, y: target.y }, "boat", "visible", false).cell;
  const chest = createCell(world, { x: target.x - 1, y: target.y + 1 }, "potion_chest", "visible", false).cell;
  registerEntity(world, boat);
  registerEntity(world, chest);
  const owner = observe(host, "first");
  const peer = observe(host, "second");
  const board = (client: typeof owner) =>
    client.world.assertById(world.getEntityId(first)).ACTIONABLE?.mount;
  const label = (client: typeof owner) =>
    getSequence(client.world, client.world.assertById(world.getEntityId(chest)), "dialog");
  for (const client of [owner, peer]) client.render(380);
  expect(board(owner)).toBe(world.getEntityId(boat));
  expect(label(owner)).toBeDefined();
  expect(board(peer)).toBeUndefined();
  expect(label(peer)).toBeUndefined();
});

it("removes both private prompts when a sign is destroyed while in reach", () => {
  const { host, world, first, second, target } = stageContest();
  const sign = world.assertComponents(
    createCell(world, target, "help_sign", "visible", false).cell,
    [POSITION, "STATS"]
  );
  registerEntity(world, sign);
  for (let i = 0; i < 10; i++) host.step();
  const prompts = [first, second].map(hero => {
    const id = world.getEntityId(sign);
    expect(getInteraction(world, hero).active).toBe(id);
    const prompt = hero.PLAYER.interface!.prompts![id];
    expect(world.assertById(prompt).SEQUENCABLE?.states.interact?.args.text).toBe("READ");
    return prompt;
  });
  sign.STATS.hp = 0;
  for (let i = 0; i < 10; i++) host.step();
  for (const prompt of prompts) expect(world.getEntityById(prompt)).toBeUndefined();
});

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

it("gives only admins the completion roster and revokes it on the next update", () => {
  const host = createHost();
  host.join("first");
  host.join("second");
  host.identify("first", "Alice", true);
  const friend = { id: "second", username: "Friend", admin: false, status: "online" as const };
  host.roster([friend]);
  const first = observe(host, "first");
  const second = observe(host, "second");
  const players = () => first.world.metadata.gameEntity.LEVEL.serverPlayers;
  expect(players()).toEqual([friend]);
  expect(second.world.metadata.gameEntity.LEVEL.serverPlayers).toBeUndefined();
  host.roster([{ ...friend, username: "Changed" }]);
  first.publish();
  expect(players()?.[0].username).toBe("Changed");
  host.identify("first", "Alice", false);
  first.publish();
  expect(players()).toBeUndefined();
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

it.each([false, true])("keeps batched prism motion in phase, including a spawn between paints (%s)", spawned => {
  const host = createHost();
  host.join("watcher");
  const { world } = host;
  for (let i = 0; i < 5; i++) host.step();
  const smooth = observe(host, "watcher");
  const stalled = observe(host, "watcher");
  const mob = createCell(world, { x: 4, y: 1 }, "prism", "visible", false).cell!;
  const prism = world.assertComponents(mob, ["BEHAVIOUR", "ORIENTABLE", "POSITION"]);
  prism.BEHAVIOUR.patterns = prism.BEHAVIOUR.patterns.filter(pattern => pattern.name === "prism");
  prism.ORIENTABLE.facing = "left";
  registerEntity(world, prism);
  const id = world.getEntityId(prism);
  smooth.publish();
  smooth.render(0);
  stalled.publish({}, spawned);
  if (!spawned) stalled.render(0);
  let steps = 0;
  for (let i = 0; i < 35 && steps < 2; i++) {
    const x = prism.POSITION.x;
    host.step();
    if (prism.POSITION.x === x) continue;
    steps++;
    smooth.publish();
    smooth.render(0);
    stalled.publish({}, true);
  }
  expect(steps).toBe(2);
  stalled.render(0);
  const motion = getMotion(smooth.world.assertByIdAndComponents(id, [POSITION]));
  expect(motion).toBeDefined();
  expect(getMotion(stalled.world.assertByIdAndComponents(id, [POSITION]))).toEqual(motion);
});

it.each(["dot", "spike"])("reports %s damage to observers of the hit cell", kind => {
  const host = createHost();
  const id = host.join("watcher");
  const { world } = host;
  const hero = world.assertByIdAndComponents(id, [POSITION, "AFFECTABLE", "STATS"]);
  hero.STATS.hp = hero.STATS.maxHp = 20;
  const { x, y } = hero.POSITION;
  const peer = observe(host, "watcher");
  if (kind === "dot") hero.AFFECTABLE.dot++;
  else {
    const cactus = createCell(world, { x: x + 1, y }, "cactus", "visible", false).cell!;
    world.addSystem(() => ({
      onUpdate: () => stingEntity(world, world.assertComponents(cactus, [POSITION]), hero),
    }));
  }
  for (let i = 0; i < 12 && hero.STATS.hp === 20; i++) host.step();
  expect(hero.STATS.hp).toBeLessThan(20);
  peer.publish();
  expect(peer.world.assertByIdAndComponents(id, ["STATS"]).STATS.hp).toBe(hero.STATS.hp);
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
      replica.install(host.frame(seat));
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
  const seatFor = (id: string, conn: number) => {
    const messages: (CommandReceipt | CommandOutcome)[] = [];
    const session = host.openCommands(id, conn, createCommandLedger(), message => messages.push(message));
    session.setReady(true);
    let seq = 0;
    return {
      send: (verb: CommandVerb, at: number) =>
        session.receive({ type: "cmd", seq: seq++, scope: session.scope, verb }, at),
      sample: () => ({ messages: messages.splice(0) }),
    };
  };
  const seats = { first: seatFor("first", 1), second: seatFor("second", 2) };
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
    timeline.enqueue(900, () => world.metadata.warpPlayer!(host.actorId(winner)!, "LEVEL_TUTORIAL", "rogue", colors.white, true));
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
