import { countItems, giveItems } from "../../testing/harness";
import { requestAction } from "../playerInput";
import { getQuickSlot } from "../systems/popup";
import { moveEntity } from "../systems/map";
import { mapView } from "../mapPresentation";
import { getRenderedPosition } from "../motion";
import { createRng } from "../../game/math/rng";
import { createHost } from "../network/host";
import { createCommandLedger, type CommandOutcome } from "../network/commandLedger";
import { createClient } from "./client";
import { createMessageReader, createPeer } from "./peer";
import type { Channel, Receiver, ReplyChannel } from ".";

// WebSocket retries lost packets in order. Delay the whole queue for a radio
// stall, and separately omit selected game messages to exercise repair paths.
const mobile = (fixedLatency?: number, split = false) => {
  const host = createHost();
  const id = "mobile";
  const actor = host.join(id);
  host.identify(id, "Walker", false);
  const ledger = createCommandLedger();
  const random = createRng(42);
  const clock = () => performance.now();
  const outcomes: CommandOutcome[] = [];
  const sent: string[] = [];
  const resets: { reason: string; baseTick?: number }[] = [];
  const losses: string[] = [];
  let conn = 0, view = 0;
  let peer: ReturnType<typeof createPeer> | undefined;
  let stalledUntil = 0;

  const transport = (): Channel => {
    let receiver: Receiver;
    let open = true;
    const read = createMessageReader();
    const link = () => {
      let tail = 0;
      return (kind: string, deliver: () => void) => {
        if (losses[0] === kind) {
          losses.shift();
          return;
        }
        const latency = fixedLatency ?? 30 + Math.floor(random() * 340);
        tail = Math.max(tail, clock() + latency, stalledUntil);
        setTimeout(() => { if (open) deliver(); }, tail - clock());
      };
    };
    const up = link(), down = link();
    const close = (code = 1000) => {
      if (!open) return;
      open = false;
      peer = undefined;
      host.disconnect(id, clock());
      receiver.close(code);
    };
    const server: ReplyChannel = {
      get open() { return open; },
      bufferedAmount: 0,
      send(data, compress, done) {
        const message = JSON.parse(data);
        if (message.type === "reset") resets.push(message);
        down(message.type, () => receiver.message(data));
        setTimeout(done, 1);
      },
      close: code => down("close", () => close(code)),
    };
    return {
      get open() { return open; },
      bufferedAmount: 0,
      listen(next) { receiver = next; receiver.open(); },
      send(data) {
        const kind = JSON.parse(data).type;
        sent.push(kind);
        up(kind, () => {
          const message = read(data, clock());
          if (typeof message === "string") throw Error(message);
          if (message.type !== "join") return peer!.receive(message, clock());
          if (message.claim) expect(host.join(id)).toBe(actor);
          peer = createPeer({
            simulation: host, channel: server, conn: ++conn, id, ledger, clock,
            nextView: () => ++view, reason: message.claim ? "resume" : "join",
          });
          peer.welcome(message.claim ? undefined : "a".repeat(43));
        });
      },
      close,
    };
  };
  const client = createClient(transport, { onOutcome: result => outcomes.push(result) });
  const advance = (ms: number, interval = 250) => {
    for (let elapsed = 0; elapsed < ms; elapsed += 34) {
      jest.advanceTimersByTime(34);
      host.step(clock());
      const finish = split && host.beginPublication();
      peer?.publish(undefined, interval);
      if (finish) finish();
      client.render(34);
    }
  };
  return {
    host, client, sent, outcomes, advance, losses, resets,
    hostHero: host.world.assertByIdAndComponents(actor, ["PLAYER", "POSITION", "STATS", "INVENTORY"]),
    hero: () => client.world.assertByIdAndComponents(actor, ["PLAYER", "POSITION", "STATS", "INVENTORY"]),
    stall(ms: number) { stalledUntil = clock() + ms; },
  };
};

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

it("reuses the previous scene when a player becomes a ghost and comes back", () => {
  const { client, host, advance, hostHero, resets, sent } = mobile(2);
  try {
    advance(1200);
    hostHero.STATS.hp = 0;
    const local = () => client.world.assertByIdAndComponents(client.world.metadata.localPlayerId, ["PLAYER", "POSITION"]);
    for (let tick = 0; tick < 180 && !local().ACTIONABLE?.spawn; tick++) advance(34);
    expect(local().ACTIONABLE?.spawn).toBeDefined();
    expect(local().PLAYER.ghost).toBe(true);
    expect(resets.at(-1)).toMatchObject({ reason: "transfer", baseTick: expect.any(Number) });
    requestAction(client.world, local(), { kind: "interact" });
    for (let tick = 0; tick < 240 && local().PLAYER.ghost; tick++) advance(34);
    expect(local().PLAYER.ghost).toBe(false);
    expect(client.world.metadata.localPlayerId).toBe(host.actorId("mobile"));
    expect(local().POSITION).toEqual(host.world.assertById(host.actorId("mobile")).POSITION);
    expect(resets.map(reset => reset.reason)).toEqual(["join", "transfer", "transfer"]);
    expect(resets.at(-1)?.baseTick).toBeGreaterThan(resets[1].baseTick!);
    expect(sent).not.toContain("resync");
  } finally { client.close(); }
});

it("keeps walking just below two ticks of latency when every update has a delta to send", () => {
  const { client, host, hostHero, advance } = mobile(270);
  try {
    advance(2500);
    host.world.metadata.warpPlayer!(host.world.getEntityId(hostHero), "LEVEL_TUTORIAL", "rogue", "silver", true);
    advance(34);
    const world = host.worldFor("mobile")!;
    const actor = world.getEntities(["PLAYER", "POSITION"]).find(e => e.PLAYER.accountId === "mobile")!;
    moveEntity(world, actor, { x: 1, y: 0 });
    advance(3000);
    const hero = client.world.assertByIdAndComponents(client.world.metadata.localPlayerId, ["POSITION", "MOVABLE"]);
    const tick = client.world.assertByIdAndComponents(hero.MOVABLE.reference, ["REFERENCE"]).REFERENCE.tick;
    expect(tick).toBeGreaterThan(270);
    let x = hero.POSITION.x;
    const changes: number[] = [];
    client.move(["right"]);
    for (let frame = 0; frame < 160; frame++) {
      advance(34, 0);
      const next = getRenderedPosition(hero).x;
      if (next === x) continue;
      expect(Math.abs(next - x)).toBe(1);
      changes.push(frame);
      x = next;
      if (x === 8) client.move(["left"]);
      if (x === 1) client.move(["right"]);
    }
    expect(changes.length).toBeGreaterThan(17);
    for (let i = 1; i < changes.length; i++)
      expect((changes[i] - changes[i - 1]) * 34).toBeLessThan(tick + 68);
    client.move([]);
    advance(1500);
    expect(getRenderedPosition(hero)).toEqual(actor.POSITION);
  } finally { client.close(); }
});

it("recovers a lost full acknowledgment and a missing delta without replacing the connection", () => {
  const { client, advance, losses, hero, hostHero, sent, stall } = mobile();
  try {
    losses.push("applied");
    advance(3000);
    expect(sent.filter(type => type === "applied").length).toBeGreaterThan(1);
    stall(900);
    losses.push("delta");
    hostHero.STATS.hp = 7;
    advance(3800);
    expect(losses).toEqual([]);
    expect(sent).toContain("resync");
    expect(sent.filter(type => type === "join")).toHaveLength(1);
    expect(hero().STATS.hp).toBe(hostHero.STATS.hp);
    expect(hero().POSITION).toEqual(hostHero.POSITION);
  } finally { client.close(); }
});

it("publishes health, mana, XP and freeze changes on the next quiet update", () => {
  const { host, client, advance, hero, hostHero } = mobile(2);
  try {
    Object.assign(hostHero.STATS, { hp: 10, maxHp: 10, mp: 5, maxMp: 5 });
    advance(6000);
    for (const stat of ["hp", "mp", "xp"] as const) {
      hostHero.STATS[stat] += stat === "xp" ? 0.25 : -1;
      advance(68);
      expect(hero().STATS[stat]).toBe(hostHero.STATS[stat]);
    }
    const affected = host.world.assertComponents(hostHero, ["AFFECTABLE"]);
    affected.AFFECTABLE.freeze = 5;
    advance(68);
    expect(hero().AFFECTABLE?.freeze).toBeGreaterThan(0);
    affected.AFFECTABLE.freeze = 0;
    advance(68);
    expect(hero().AFFECTABLE?.freeze).toBe(0);
  } finally { client.close(); }
});

it("spends one apple when the outcome and first status query are lost", () => {
  const { host, client, advance, losses, hero, hostHero, sent, outcomes } = mobile();
  try {
    giveItems(host.world, hostHero, [{ stackable: "apple", amount: 3 }]);
    hostHero.PLAYER.quickItems[1] = { stackable: "apple" };
    hostHero.STATS.maxHp = 10;
    hostHero.STATS.hp = 5;
    advance(1500);
    losses.push("outcome", "status");
    requestAction(client.world, hero(), { kind: "use", index: 1 });
    advance(6500);
    expect(losses).toEqual([]);
    expect(outcomes).toHaveLength(1);
    expect(outcomes[0].commitTick).not.toBeNull();
    expect(sent.filter(type => type === "cmd")).toHaveLength(1);
    expect(countItems(host.world, hostHero, { stackable: "apple" })).toBe(2);
    expect(getQuickSlot(client.world, hero(), 1).amount).toBe(2);
    expect(hero().STATS.hp).toBe(hostHero.STATS.hp);
    expect(sent.filter(type => type === "join")).toHaveLength(1);
  } finally { client.close(); }
});

it("recovers an upstream command gap without executing later input against the wrong state", () => {
  const { client, advance, losses, hero, hostHero, sent, outcomes } = mobile();
  try {
    advance(1500);
    losses.push("cmd");
    client.action({ kind: "gear" });
    client.action({ kind: "stats" });
    advance(4500);
    expect(sent.filter(type => type === "join")).toHaveLength(2);
    expect(outcomes.map(result => result.status)).toEqual(["unknown", "unknown"]);
    expect(sent.filter(type => type === "cmd")).toHaveLength(2);
    expect(hostHero.PLAYER.popup).toBeUndefined();
    client.action({ kind: "gear" });
    advance(2000);
    expect(hostHero.PLAYER.popup).toBeDefined();
    expect(hero().PLAYER.popup).toBe(hostHero.PLAYER.popup);
  } finally { client.close(); }
});

it("repairs an incomplete snapshot on the same connection", () => {
  const { client, advance, losses, sent, hero, hostHero } = mobile();
  try {
    losses.push("fullPart");
    advance(4200);
    expect(losses).toEqual([]);
    expect(sent).toContain("resync");
    expect(sent.filter(type => type === "join")).toHaveLength(1);
    expect(hero().POSITION).toEqual(hostHero.POSITION);
  } finally { client.close(); }
});

it("retires an unreceived final action and lets fresh input through after resuming", () => {
  const { client, advance, losses, sent, hero, hostHero, outcomes } = mobile();
  try {
    advance(1500);
    losses.push("cmd");
    client.action({ kind: "gear" });
    advance(5000);
    expect(outcomes.map(result => result.status)).toEqual(["unknown"]);
    expect(hero().PLAYER.popup).toBeUndefined();
    expect(sent.filter(type => type === "cmd")).toHaveLength(1);
    client.action({ kind: "stats" });
    advance(2000);
    expect(outcomes[1].commitTick).not.toBeNull();
    expect(hero().PLAYER.popup).toBe(hostHero.PLAYER.popup);
  } finally { client.close(); }
});

it("settles movement and inventory after a burst of lost updates and a dropped repair request", () => {
  const { client, advance, losses, hostHero, hero, sent, stall, host } = mobile();
  try {
    moveEntity(host.world, hostHero, { x: 4, y: 1 });
    advance(1500);
    stall(1250);
    losses.push("delta", "delta", "resync");
    client.move(["right"]);
    advance(680);
    client.move([]);
    giveItems(host.world, hostHero, [{ stackable: "apple", amount: 3 }]);
    advance(7000);
    expect(losses).toEqual([]);
    expect(sent.filter(type => type === "join")).toHaveLength(2);
    expect(hostHero.POSITION.x).not.toBe(4);
    expect(getRenderedPosition(hero())).toEqual(hostHero.POSITION);
    expect(hero().POSITION).toEqual(hostHero.POSITION);
    expect(countItems(client.world, hero(), { stackable: "apple" })).toBe(3);
  } finally { client.close(); }
});

it("recovers a missing map even while ordinary world updates keep arriving", () => {
  const { host, hostHero, client, advance, sent, losses } = mobile();
  try {
    advance(1500);
    losses.push("mapPart");
    giveItems(host.world, hostHero, [{ accessory: "map", material: "gold", amount: 1 }]);
    const actor = client.world.getEntityById(client.world.metadata.localPlayerId);
    expect(actor).toBeDefined();
    advance(8000);
    expect(losses).toEqual([]);
    expect(client.world.getEntityById(client.world.metadata.localPlayerId)).toBe(actor);
    const expected = host.mapProjection("mobile");
    expect(expected).toBeDefined();
    expect(mapView.get(client.world)?.terrain).toEqual(expected?.terrain);
    expect(sent.filter(type => type === "join")).toHaveLength(1);
  } finally { client.close(); }
});

it("retries a resume whose welcome was lost without duplicating an earlier decision", () => {
  const { client, advance, losses, hero, hostHero, outcomes, sent } = mobile();
  try {
    advance(1500);
    losses.push("outcome");
    client.action({ kind: "gear" });
    advance(1000);
    expect(hostHero.PLAYER.popup).toBeDefined();
    losses.push("welcome", "status");
    client.reconnect();
    advance(6500);
    expect(losses).toEqual([]);
    expect(outcomes).toHaveLength(1);
    expect(outcomes[0].commitTick).not.toBeNull();
    expect(sent.filter(type => type === "cmd")).toHaveLength(1);
    expect(hero().PLAYER.popup).toBe(hostHero.PLAYER.popup);
  } finally { client.close(); }
});

it("resolves a missing pause decision and still accepts input after unpausing", () => {
  const { client, advance, losses, sent, hero, hostHero } = mobile();
  try {
    advance(1500);
    losses.push("outcome");
    client.pause(true);
    advance(3500);
    expect(sent).toContain("status");
    client.pause(false);
    client.action({ kind: "gear" });
    advance(2000);
    expect(sent.filter(type => type === "status")).toHaveLength(1);
    expect(hostHero.PLAYER.popup).toBeDefined();
    expect(hero().PLAYER.popup).toBe(hostHero.PLAYER.popup);
  } finally { client.close(); }
});

it("moves items between personal and shared rows without a repair or a temporary unequip", () => {
  const { client, host, advance, hostHero, hero, sent } = mobile(65, true);
  try {
    giveItems(host.world, hostHero, [
      { spell: "beam", material: "wood", amount: 1 },
      { spell: "wave", material: "iron", amount: 1 },
    ]);
    const item = hostHero.INVENTORY.items.find(id => host.world.getEntityById(id)?.ITEM?.spell === "wave")!;
    hostHero.PLAYER.quickItems[4] = { ...host.world.assertByIdAndComponents(item, ["ITEM"]).ITEM };
    advance(2400);
    expect(hero().EQUIPPABLE?.spell).not.toBe(item);
    requestAction(client.world, hero(), { kind: "use", index: 4 });
    for (let i = 0; i < 36; i++) {
      expect(hero().EQUIPPABLE?.spell).toBe(item);
      advance(34);
    }
    expect(hostHero.EQUIPPABLE?.spell).toBe(item);
    expect(sent).not.toContain("resync");
  } finally { client.close(); }
});
