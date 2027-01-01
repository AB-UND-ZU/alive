import { playedSounds } from "../../testing/env";
import { createCell } from "../../bindings/creation";
import { createTimeline } from "../timeline";
import { giveItems } from "../../testing/harness";
import { signKeys } from "../../game/assets/signContent";
import { entities } from "..";
import { resolveSprite, spriteRef } from "../../game/assets/spriteIds";
import { createSequence } from "../systems/sequence";
import { queueMessage } from "../../game/assets/utils";
import { createText, rage, sleep1 } from "../../game/assets/ui";
import {
  createPopup,
  openPopup,
  closePopup,
  submitChat,
} from "../systems/popup";
import { createHost } from "./host";
import { createReplica } from "./replica";
import { presentationNames, presentations } from "../presentation";
import { moveEntity, registerEntity } from "../systems/map";
import { bubble, none } from "../../game/assets/sprites";
import { getParticles, getSequence } from "../systems/sequence";
import { getEntityGeneration } from "../systems/renderer";
import { getCameraMotion, getMotion, sampleMotion, setPredictedPosition } from "../motion";
import { getSceneFrame } from "../../renderers/interface/frame";
import { normalize, signedDistance } from "../../game/math/std";

it("filters the captured message queue even when the live queue changes between viewers", () => {
  const host = createHost();
  const id = host.join("a");
  host.join("b");
  for (let i = 0; i < 20; i++) host.step();
  const actor = host.world.assertByIdAndComponents(id, ["SEQUENCABLE"]);
  const view = (account: string) => {
    const replica = createReplica();
    replica.world.metadata.localPlayerId = host.actorId(account);
    replica.receive(host.frame(account));
    return replica.world.assertByIdAndComponents(id, ["SEQUENCABLE"]).SEQUENCABLE.states.message;
  };
  const first = host.beginPublication();
  expect(view("a")).toBeUndefined();
  queueMessage(host.world, actor, {
    line: createText("Equipped"), orientation: "up", fast: true, delay: 0,
  });
  expect(view("b")).toBeUndefined();
  first();
  host.step();
  const second = host.beginPublication();
  expect(view("a")).toBeDefined();
  delete actor.SEQUENCABLE.states.message;
  expect(view("b")).toBeUndefined();
  second();
});

it("shares damage text without sending a teammate's equipment feedback", () => {
  const host = createHost();
  const id = host.join("a");
  host.join("b");
  for (let i = 0; i < 20; i++) host.step();
  const actor = host.world.assertById(id);
  queueMessage(host.world, actor, {
    line: createText("Equipped"), orientation: "up", fast: true, delay: 0,
  });
  queueMessage(host.world, actor, {
    line: createText("-1"), orientation: "up", fast: true, delay: 0, shared: true,
  });
  host.step();
  const finish = host.beginPublication();
  const messages = (player: string) => {
    const replica = createReplica();
    replica.world.metadata.localPlayerId = host.actorId(player);
    replica.receive(host.frame(player));
    return replica.world.assertByIdAndComponents(id, ["SEQUENCABLE"])
      .SEQUENCABLE.states.message!.args.messages.map(message => message.line.length);
  };
  expect(messages("b")).toEqual([2]);
  expect(messages("a")).toEqual([8, 2]);
  finish();
});

it("renders each confirmed message locally once, including additions to the same queue", () => {
  const host = createHost();
  const id = host.join("a");
  for (let i = 0; i < 20; i++) host.step();
  const actor = host.world.assertByIdAndComponents(id, ["SEQUENCABLE"]);
  const replica = createReplica();
  replica.world.metadata.localPlayerId = id;
  const show = (text: string) => {
    queueMessage(host.world, actor, {
      line: createText(text), orientation: "up", fast: true, delay: 0,
    });
    host.step();
    const frame = host.frame("a");
    expect(actor.SEQUENCABLE.states.message!.particles).toEqual({});
    replica.receive(frame);
    replica.render(34);
  };
  const letters = () => Object.values(presentations.get(replica.world)!.get(id)!.message.particles);
  show("AB");
  const first = letters();
  expect(first).toHaveLength(2);
  expect(first.every(id => id < 0)).toBe(true);
  show("CD");
  expect(letters()).toHaveLength(4);
  expect(letters()).toEqual(expect.arrayContaining(first));
  replica.render(34);
  expect(letters()).toHaveLength(4);
  replica.render(650);
  expect(letters()).toHaveLength(0);
  expect(actor.SEQUENCABLE.states.message!.args.messages).toHaveLength(2);
  // A line added after local expiration still belongs to the same host queue.
  for (let i = 0; i < 15; i++) host.step();
  for (let i = 0; i < 8; i++)
    queueMessage(host.world, actor, {
      line: createText("F"), orientation: "up", fast: true, delay: 0,
    });
  show("E");
  expect(letters()).toHaveLength(9);
  // Expiring stack 1 must leave the line in stack 10 alone.
  host.step();
  host.step();
  expect(actor.SEQUENCABLE.states.message!.args.messages).toHaveLength(9);
  expect(actor.SEQUENCABLE.states.message!.particles).toEqual({});
});

it("keeps staggered reward lines apart when they arrive in one snapshot", () => {
  const host = createHost();
  const id = host.join("a");
  const actor = host.world.assertByIdAndComponents(id, ["SEQUENCABLE"]);
  const replica = createReplica();
  replica.world.metadata.localPlayerId = id;
  for (const text of ["A", "B"])
    queueMessage(host.world, actor, {
      line: createText(text), orientation: "up", fast: false, delay: 0,
    });
  for (let i = 0; i < 10; i++) host.step();
  replica.receive(host.frame("a"));
  replica.render(16);
  const state = presentations.get(replica.world)!.get(id)!.message;
  expect(Object.keys(state.particles)).toHaveLength(1);
  replica.render(250);
  expect(Object.keys(state.particles)).toHaveLength(2);
});

it("runs decorative particles locally without advancing authoritative systems or allocating server IDs", () => {
  const host = createHost();
  const id = host.join("a");
  host.identify("a", "Alice", false);
  for (let i = 0; i < 20; i++) host.step();
  const replica = createReplica();
  replica.world.metadata.localPlayerId = id;
  replica.receive(host.frame("a"));
  const world = replica.world;
  const authoritative = host.world.metadata.elapsed;
  const nextId = (world.metadata.ecs as unknown as { nextId: number }).nextId;
  for (let i = 0; i < 15; i++) replica.render(1000 / 30);
  expect(host.world.metadata.elapsed).toBe(authoritative);
  expect((world.metadata.ecs as unknown as { nextId: number }).nextId).toBe(
    nextId
  );
  expect(presentations.get(world)!.size).toBeGreaterThan(0);
  const particles = world
    .getEntities(["PARTICLE"])
    .filter((particle) => world.getEntityId(particle) < 0);
  expect(particles.length).toBeGreaterThan(0);
  for (const entity of world.getEntities(["SEQUENCABLE", "RENDERABLE"])) {
    expect(() => getEntityGeneration(world, entity)).not.toThrow();
  }
  for (const entity of world
    .getEntities(["SEQUENCABLE", "RENDERABLE"])
    .filter((entity) =>
      Object.values(entity.SEQUENCABLE.states).some(
        (state) => state && presentationNames.has(state.name)
      )
    )) {
    expect(
      getParticles(world, entity).every(
        (particle) => world.getEntityId(particle) < 0
      )
    ).toBe(true);
  }
  const packetIds = new Set(
    host.frame("a").snapshot.entities.map(([entityId]) => entityId)
  );
  expect([...packetIds].every((entityId) => entityId > 0)).toBe(true);
});

it("animates targeted drops between packets without scheduling impacts on replicas", () => {
  const host = createHost();
  const first = host.join("storm"),
    second = host.join("observer");
  const world = host.world;
  const position = { x: 3, y: 1 };
  const anchor = entities.createAnchor(world, {
    POSITION: position,
    RENDERABLE: { generation: 0 },
    SEQUENCABLE: { states: {} },
    SPRITE: spriteRef(none),
  });
  registerEntity(world, anchor);
  createSequence(world, anchor, "weather", "weatherStorm", {
    local: { targets: [position], perTick: 1 },
    position,
    generation: -1,
    intensity: 1,
    drops: [],
    type: "rain",
    start: 0,
    end: Infinity,
  });
  for (let tick = 0; tick < 12; tick++) host.step();
  const anchorId = world.getEntityId(anchor);
  const weather = getSequence(world, anchor, "weather")!;
  expect(weather.args.drops).toHaveLength(1);
  expect(weather.particles).toEqual({});

  for (const [account, id] of [["storm", first], ["observer", second]] as const) {
    const replica = createReplica();
    replica.world.metadata.localPlayerId = id;
    replica.receive(host.frame(account));
    replica.render(100);
    const replicaAnchor = replica.world.assertById(anchorId);
    expect(replicaAnchor.POSITION).toEqual({ x: 3, y: 1 });
    const drop = getParticles(replica.world, replicaAnchor)[0];
    expect(replica.world.getEntityId(drop)).toBeLessThan(0);
    const y = drop.PARTICLE.offsetY;
    replica.render(50);
    expect(drop.PARTICLE.offsetY).toBeGreaterThan(y);
    expect(weather.args.drops[0].position).toEqual(position);
  }
});

it("removes local dialog particles and invalidates the rendered entity when its owner closes it", () => {
  const host = createHost();
  const actorId = host.join("a");
  host.requestUsername("a");
  for (let i = 0; i < 20; i++) host.step();
  const hero = host.world.assertByIdAndComponents(actorId, ["PLAYER"]);
  const popupId = hero.PLAYER.popup!;
  const replica = createReplica();
  replica.world.metadata.localPlayerId = actorId;
  replica.receive(host.frame("a"));
  replica.render(100);
  const popup = replica.world.assertByIdAndComponents(popupId, ["RENDERABLE"]);
  expect(getParticles(replica.world, popup).length).toBeGreaterThan(0);
  closePopup(host.world, hero, host.world.assertById(popupId));
  host.step();
  replica.receive(host.frame("a"));
  const generation = getEntityGeneration(replica.world, popup);
  replica.render(100);
  expect(getParticles(replica.world, popup)).toEqual([]);
  expect(getEntityGeneration(replica.world, popup)).toBeGreaterThan(generation);
});

it("animates burning without applying local damage, consuming mana or advancing gameplay clocks", () => {
  const host = createHost();
  const id = host.join("a");
  host.identify("a", "Alice", false);
  const hero = host.world.assertByIdAndComponents(id, ["AFFECTABLE", "STATS"]);
  hero.AFFECTABLE.burn = 10;
  createSequence(host.world, hero, "burn", "fireBurn", { generation: 0 });
  const replica = createReplica();
  replica.world.metadata.localPlayerId = id;
  replica.receive(host.frame("a"));
  const actor = replica.world.assertByIdAndComponents(id, [
    "STATS",
    "AFFECTABLE",
  ]);
  const before = {
    stats: { ...actor.STATS },
    effects: { ...actor.AFFECTABLE },
    time: replica.world.metadata.elapsed,
  };
  for (let frame = 0; frame < 100; frame++) replica.render(1000 / 30);
  expect(actor.STATS).toEqual(before.stats);
  expect(actor.AFFECTABLE).toEqual(before.effects);
  expect(replica.world.metadata.elapsed).toBe(before.time);
  expect(getParticles(replica.world, actor).length).toBeGreaterThan(0);
});

it("renders fresh menu weather with complete initial arguments and leaves its source unchanged", () => {
  const host = createHost();
  const id = host.join("weather");
  host.identify("weather", "Alice", false);
  const replica = createReplica();
  replica.world.metadata.localPlayerId = id;
  replica.receive(host.frame("weather"));
  const weather = replica.world
    .getEntities(["SEQUENCABLE"])
    .find((entity) => entity.SEQUENCABLE.states.weather)!;
  const initial = weather.SEQUENCABLE.states.weather!.args;
  for (let i = 0; i < 20; i++) {
    host.step();
    replica.receive(host.frame("weather"));
    replica.render(1000 / 30);
  }
  expect(initial.drops).toEqual([]);
  expect(
    replica.world
      .getEntities(["PARTICLE"])
      .filter((entity) => replica.world.getEntityId(entity) < 0).length
  ).toBeGreaterThan(0);
});

it("keeps the confirmed weather anchor in place while centering cosmetic flakes on the local actor", () => {
  const host = createHost();
  const first = host.join("near"), second = host.join("far");
  const hero = host.world.assertByIdAndComponents(second, ["POSITION"]);
  moveEntity(host.world, hero, { x: 8, y: 1 });
  host.step();
  const weather = host.world.getEntities(["POSITION", "SEQUENCABLE"])
    .find((anchor) => anchor.SEQUENCABLE.states.weather?.name === "weatherStorm")!;
  const id = host.world.getEntityId(weather);
  const replica = createReplica();
  replica.world.metadata.localPlayerId = second;
  replica.receive(host.frame("far"));
  const localAnchor = replica.world.assertByIdAndComponents(id, ["POSITION"]);
  expect(host.world.getEntityById(first)?.POSITION).not.toEqual(hero.POSITION);
  expect(localAnchor.POSITION).not.toEqual(hero.POSITION);
  const confirmed = { ...localAnchor.POSITION };
  for (let i = 0; i < 10; i++) replica.render(100);
  expect(localAnchor.POSITION).toEqual(confirmed);
  expect(presentations.get(replica.world)?.get(id)?.weather).toBeDefined();
});

it.each([false, true])("keeps visible flakes over their world cells as an anchor moves (remote: %s)", (remote) => {
  const host = createHost();
  const first = remote ? host.join("anchor-owner") : undefined;
  if (remote) host.identify("anchor-owner", "Neighbor", false);
  const actor = host.join("snow");
  host.identify("snow", "Traveler", false);
  const replica = createReplica();
  const world = replica.world;
  world.metadata.localPlayerId = actor;
  const hero = () => world.assertByIdAndComponents(actor, ["POSITION"]);
  const walker = host.world.assertByIdAndComponents(first ?? actor, ["POSITION"]);
  const levelSize = host.world.metadata.gameEntity.LEVEL.size;
  if (remote) moveEntity(host.world, walker, { x: 24, y: levelSize - 1 });
  const receive = () => replica.receive(host.frame("snow"));
  const flakes = () => {
    const camera = sampleMotion(getCameraMotion(world)!, world.metadata.renderTime);
    return new Map(getSceneFrame(world, 33, 25)
      .filter(({ particle }) => particle?.SPRITE?.id === "snowflake")
      .map(({ x, y, particle }) => [world.getEntityId(particle!), {
        x: normalize(x + camera.x - 16, levelSize),
        y: normalize(y + camera.y - 12, levelSize),
      }]));
  };
  for (let i = 0; i < 80; i++) {
    host.step();
    if (i % 3 === 0) receive();
    replica.render(1000 / 30);
  }
  const before = flakes();
  expect(before.size).toBeGreaterThan(0);
  const previous = { ...hero().POSITION };
  const moved = { x: normalize(walker.POSITION.x + 1, levelSize),
    y: remote ? 0 : walker.POSITION.y };
  moveEntity(host.world, walker, moved);
  host.step();
  receive();
  expect(hero().POSITION).toEqual(remote ? previous : moved);
  const after = flakes();
  const common = [...before.keys()].filter((id) => after.has(id));
  expect(common.length).toBeGreaterThan(0);
  for (const id of common) {
    expect(signedDistance(before.get(id)!.x, after.get(id)!.x, levelSize)).toBeCloseTo(0);
    expect(signedDistance(before.get(id)!.y, after.get(id)!.y, levelSize)).toBeCloseTo(0);
  }
  expect(hero().POSITION).toEqual(host.world.getEntityById(actor)?.POSITION);
});

it("reveals complete dialog content without invalidating its own authoritative input generation", () => {
  const host = createHost();
  const id = host.join("dialog");
  host.identify("dialog", "Alice", false);
  const world = host.world;
  const player = world.assertByIdAndComponents(id, ["PLAYER"]);
  const source = world
    .getEntities(["POPUP"])
    .find((entity) => entity.POPUP.tabs.includes("info"))!;
  createPopup(world, source, {
    tabs: ["info"],
    lines: [[createText("VISIBLE CONTENT")]],
  });
  openPopup(world, player, source);
  const popupId = player.PLAYER.popup!;
  const replica = createReplica();
  replica.world.metadata.localPlayerId = id;
  for (let i = 0; i < 180; i++) {
    host.step();
    if (i % 3 === 0) replica.receive(host.frame("dialog"));
    replica.render(1000 / 30);
  }
  const popup = replica.world.assertByIdAndComponents(popupId, ["RENDERABLE"]);
  const state = presentations.get(replica.world)!.get(popupId)!.popup;
  const text = Array.from(
    { length: 15 },
    (_, column) =>
      resolveSprite(replica.world
        .assertById(state.particles[`popup-content-0-${column}`])
        .SPRITE!).layers.slice(-1)[0].char
  ).join("");
  expect(text.trim()).toBe("VISIBLE CONTENT");
  expect(world.assertByIdAndComponents(popupId, ["SEQUENCABLE"]).SEQUENCABLE.states.popup!.particles).toEqual({});
  const generation = popup.RENDERABLE.generation;
  replica.render(16);
  expect(popup.RENDERABLE.generation).toBe(generation);
  expect(state.args.contentIndex).toBeGreaterThan(20);
});

it.each(["hp", "mp"] as const)("plays an automatic %s dose between updates and credits it only on confirmation", stat => {
  const host = createHost();
  const id = host.join("drinker");
  const viewer = host.join("observer");
  const hero = host.world.assertByIdAndComponents(id, ["STATS", "POSITION", "SEQUENCABLE", "INVENTORY"]);
  Object.assign(hero.STATS, { hp: 6, maxHp: 10, mp: 6, maxMp: 10 });
  const dose = { consume: "potion", material: "wood", stat } as const;
  giveItems(host.world, hero, [{ ...dose, amount: 1 }]);
  const item = hero.INVENTORY.items[0];
  const timeline = createTimeline(0, () => host.nextEvent(host.serverTime), at => host.step(at, at));
  for (let i = 0; i < 200 && !hero.SEQUENCABLE.states.consume; i++) timeline.drain(timeline.next);
  const start = host.serverTime;
  expect(hero.SEQUENCABLE.states.consume?.started).toBe(start);

  expect(hero.SEQUENCABLE.states.consume?.particles).toEqual({});
  expect(hero.INVENTORY.items).toEqual([]);
  expect(host.world.getEntityById(item)).toBeUndefined();
  const { x, y } = hero.POSITION;
  const cell = x * host.world.metadata.gameEntity.LEVEL.size + y;
  expect(host.urgentThisTick).toBe(true);
  expect(host.nearbyActivity("observer", host.tick - 1, [cell], true)).toBe(true);

  const replica = createReplica();
  const view = replica.world;
  view.metadata.localPlayerId = viewer;
  const publish = () => {
    const finish = host.beginPublication();
    try {
      const frame = host.frame("observer");
      expect(frame.effects.some(event => event.effect === "presentation")).toBe(false);
      replica.receive(frame);
    } finally {
      finish();
    }
  };
  publish();
  replica.render(0);
  const actor = view.assertByIdAndComponents(id, ["STATS", "SEQUENCABLE"]);
  const confirmed = actor.SEQUENCABLE.states.consume!;
  expect(confirmed).toMatchObject({ elapsed: 0, args: dose, particles: {} });
  expect(confirmed.initialArgs).toBeUndefined();
  const particles = () => getSequence(view, actor, "consume")!.particles;
  const flask = particles().consumable;
  expect(flask).toBeLessThan(0);
  const height = (particle: number) =>
    sampleMotion(getMotion(view.assertById(particle))!, view.metadata.renderTime).y;
  replica.render(250);
  expect(height(flask)).toBeCloseTo(-1);
  expect(particles().countable).toBeUndefined();

  // Resume in the return flight after missing the midpoint.
  // An unrelated update can publish partway through the second leg.
  timeline.enqueue(start + 733.333, () => {});
  timeline.drain(start + 733.333);
  publish();
  replica.render(0);
  expect(particles().consumable).toBe(flask);
  expect(height(flask)).toBeCloseTo(-2);
  expect(particles().countable).toBeLessThan(0);
  expect(height(particles().countable)).toBeCloseTo(-1.067);
  expect(actor.SEQUENCABLE.states.consume).toEqual(confirmed);
  replica.render(400);
  replica.render(100);
  expect(particles()).toEqual({});
  expect(view.getEntityById(flask)).toBeUndefined();
  expect(actor.STATS[stat]).toBe(6);

  timeline.drain(start + 999.999);
  expect(hero.STATS[stat]).toBe(6);
  timeline.drain(start + 1000);
  expect(hero.SEQUENCABLE.states.consume).toBeUndefined();
  expect(hero.STATS[stat]).toBe(stat === "hp" ? 8 : 7);
  publish();
  replica.render(1000);
  expect(actor.STATS[stat]).toBe(hero.STATS[stat]);
  expect(getSequence(view, actor, "consume")).toBeUndefined();
});

it("animates confirmed hit markers locally without transmitting their particles or modifying health", () => {
  const host = createHost(),
    id = host.join("hit");
  const hero = host.world.assertByIdAndComponents(id, ["STATS"]);
  const replica = createReplica();
  replica.world.metadata.localPlayerId = id;
  replica.receive(host.frame("hit"));
  // The client has drawn ahead during a quiet interval. A new hit is still fresh.
  replica.render(400);
  createSequence(host.world, hero, "marker", "amountMarker", {
    amount: -2,
    type: "melee",
    orientation: "right",
  });
  host.step();
  replica.receive(host.frame("hit"));
  const actor = replica.world.assertByIdAndComponents(id, ["STATS"]);
  const hp = actor.STATS.hp;
  replica.render(30);
  expect(getParticles(replica.world, actor).length).toBeGreaterThan(0);
  expect(
    getParticles(replica.world, actor).every(
      (p) => replica.world.getEntityId(p) < 0
    )
  ).toBe(true);
  replica.render(1000);
  expect(actor.STATS.hp).toBe(hp);
  expect(getParticles(replica.world, actor)).toEqual([]);
});

it("types and expires player chat locally without changing confirmed tooltip data", () => {
  const host = createHost();
  const id = host.join("chat");
  host.identify("chat", "Alice", false);
  host.join("observer");
  host.identify("observer", "Bob", false);
  for (let i = 0; i < 60; i++) host.step();
  const hero = host.world.assertByIdAndComponents(id, ["PLAYER", "TOOLTIP"]);
  expect(hero.TOOLTIP.lastTooltip).toBeDefined();
  submitChat(host.world, hero, "A long chat message");
  host.step();
  expect(getSequence(host.world, hero, "dialog")?.args.overridden).toBe(true);
  const replica = createReplica();
  replica.world.metadata.localPlayerId = id;
  replica.receive(host.frame("chat"));
  const local = replica.world.assertByIdAndComponents(id, [
    "TOOLTIP",
    "SEQUENCABLE",
  ]);
  const confirmed = JSON.stringify(local.TOOLTIP);
  const visible = () =>
    Object.entries(
      getSequence(replica.world, local, "dialog")?.particles || {}
    ).filter(
      ([name, id]) =>
        name.startsWith("char-") &&
        replica.world.getEntityById(id)?.SPRITE?.id !== none.id
    ).length;
  replica.render(100);
  const first = visible();
  replica.render(150);
  expect(visible()).toBeGreaterThan(first);
  expect(local.SEQUENCABLE.states.dialog?.particles).toEqual({});
  expect(JSON.stringify(local.TOOLTIP)).toBe(confirmed);
  for (let i = 0; i < 75; i++) host.step();
  replica.receive(host.frame("chat"));
  replica.render(450);
  const typed = visible();
  replica.render(150);
  replica.render(100);
  expect(visible()).toBeLessThan(typed);
  expect(local.TOOLTIP.override).toBe("visible");
  for (let i = 0; i < 60; i++) host.step();
  expect(hero.TOOLTIP.dialogs).toEqual([]);
  expect(hero.TOOLTIP.override).toBeUndefined();
});

it("keeps the built-in release history compact through a server restart", () => {
  const host = createHost();
  host.join("reader");
  const sign = host.world.getEntities(["IDENTIFIABLE", "POPUP"])
    .find(entity => entity.IDENTIFIABLE.name === "updates_sign")!;
  const id = host.world.getEntityId(sign);
  const saved = host.save();
  const [, components] = saved.realms[0].snapshot.entities.find(([key]) => key === id)!;
  expect(components.POPUP).toMatchObject({ dialogs: "updates_sign" });
  const resumed = createHost(saved);
  const actor = resumed.join("reader");
  const source = resumed.world.assertByIdAndComponents(id, ["POPUP"]);
  expect(source.POPUP.dialogs).toBe(sign.POPUP.dialogs);
  openPopup(resumed.world, resumed.world.assertById(actor), source, true);
  const frame = resumed.frame("reader");
  const reader = resumed.world.assertById(actor).PLAYER!.popup!;
  const popup = frame.snapshot.entities.find(([key]) => key === reader)![1].POPUP as { dialogs: object };
  expect(signKeys.get(popup.dialogs)).toBe("updates_sign");
});

it("remembers a read sign for its reader alone after a server restart", () => {
  const host = createHost();
  const id = host.join("reader");
  host.join("other");
  const sign = host.world.getEntities(["IDENTIFIABLE", "POPUP"])
    .find(entity => entity.IDENTIFIABLE.name === "menu_sign")!;
  const signId = host.world.getEntityId(sign);
  const player = host.world.assertByIdAndComponents(id, ["PLAYER"]);
  openPopup(host.world, player, sign);
  const view = host.world.assertById(player.PLAYER.popup!);
  expect(getSequence(host.world, view, "discovery")).toBeUndefined();
  closePopup(host.world, player, view);
  const resumed = createHost(host.save());
  resumed.join("reader");
  resumed.join("other");
  resumed.step();
  const visible = (name: string) => {
    const replica = createReplica();
    replica.world.metadata.localPlayerId = resumed.actorId(name);
    replica.receive(resumed.frame(name));
    replica.render(100);
    const source = replica.world.assertById(signId);
    return getSequence(replica.world, source, "discovery")?.particles.discovery;
  };
  expect(visible("reader")).toBeUndefined();
  expect(visible("other")).toBeLessThan(0);
});

it("hides discovery only for the player seeing that entity's interaction prompt", () => {
  const host = createHost();
  const first = host.join("first"),
    second = host.join("second");
  const source = host.world
    .getEntities(["IDENTIFIABLE", "POPUP"])
    .find((e) => e.IDENTIFIABLE.name === "server_portal")!;
  const { x, y } = source.POSITION!;
  moveEntity(host.world, host.world.getEntityById(first)!, { x: x - 1, y });
  moveEntity(host.world, host.world.getEntityById(second)!, { x, y: y + 2 });
  for (let i = 0; i < 60; i++) host.step();
  const make = (account: string, id: number) => {
    const replica = createReplica();
    replica.world.metadata.localPlayerId = id;
    replica.receive(host.frame(account));
    for (let i = 0; i < 8; i++) replica.render(100);
    const entity = replica.world.getEntityById(host.world.getEntityId(source))!;
    const discovery = getSequence(replica.world, entity, "discovery")!;
    return { replica, entity, discovery };
  };
  const a = make("first", first),
    b = make("second", second);
  const sprite = (view: typeof a) =>
    view.replica.world.getEntityById(view.discovery.particles.discovery)!
      .SPRITE?.id;
  expect(sprite(a)).toBe(none.id);
  expect(sprite(b)).not.toBe(none.id);
  openPopup(host.world, host.world.getEntityById(first)!, source);
  host.step();
  b.replica.receive(host.frame("second"));
  b.replica.render(100);
  expect(sprite(b)).not.toBe(none.id);
});

it("leaves fire damage on the host and runs smoke and flame particles in the viewer", () => {
  const host = createHost();
  const id = host.join("fire");
  const hero = host.world.assertByIdAndComponents(id, ["AFFECTABLE", "SEQUENCABLE", "STATS"]);
  hero.AFFECTABLE.burn = 10;
  createSequence(host.world, hero, "burn", "fireBurn", { generation: 0 });
  createSequence(host.world, hero, "smoke", "smokeWind", { generation: 0, extinguish: 2, simmer: false });
  host.step();
  expect(hero.SEQUENCABLE.states.burn?.particles).toEqual({});
  expect(hero.SEQUENCABLE.states.smoke?.particles).toEqual({});
  const replica = createReplica();
  replica.world.metadata.localPlayerId = id;
  replica.receive(host.frame("fire"));
  const actor = replica.world.assertByIdAndComponents(id, ["STATS", "AFFECTABLE"]);
  const hp = actor.STATS.hp;
  replica.render(34);
  expect(getParticles(replica.world, actor).length).toBeGreaterThanOrEqual(2);
  for (let i = 0; i < 10; i++) replica.render(75);
  expect(actor.STATS.hp).toBe(hp);
  expect(hero.SEQUENCABLE.states.smoke?.particles).toEqual({});
});

it("keeps all sign entries available to independent readers", () => {
  const host = createHost();
  const first = host.join("a");
  const second = host.join("b");
  const { world } = host;
  const sign = world.getEntities(["POPUP"]).find(entity => entity.POPUP.tabs.includes("info"))!;
  const dialogs = ["First", "Second"].map(title => ({ title, content: [createText(title)] }));
  createPopup(world, sign, { tabs: ["dialog"], dialogs });
  const readers = [first, second].map(id => {
    const actor = world.assertByIdAndComponents(id, ["PLAYER"]);
    openPopup(world, actor, sign);
    return world.assertByIdAndComponents(actor.PLAYER.popup, ["POPUP"]);
  });
  readers[0].POPUP.selections[0].push(1);
  expect(readers[1].POPUP.selections[0]).toEqual([]);
  for (const reader of readers) expect(reader.POPUP.dialogs).toBe(dialogs);
});

it("follows a moving storm when the island script turns rain on after creation", () => {
  const host = createHost();
  const id = host.join("rain");
  const { world } = host;
  const storm = world.getEntities(["SEQUENCABLE", "POSITION"]).find(
    entity => entity.SEQUENCABLE.states.weather
  )!;
  for (let frame = 0; frame < 20; frame++) host.step();
  const weather = storm.SEQUENCABLE.states.weather!;
  Object.assign(weather.initialArgs!, { end: 0, type: "rain", intensity: 20, start: -100 });
  Object.assign(weather.args, weather.initialArgs);
  const replica = createReplica();
  replica.world.metadata.localPlayerId = id;
  const render = () => {
    host.step();
    replica.receive(host.frame("rain"));
    replica.render(34);
  };
  render();
  const local = replica.world.assertById(world.getEntityId(storm));
  expect(getParticles(replica.world, local)).toHaveLength(0);
  weather.args.end = Infinity;
  weather.args.position = { x: 1, y: 1 };
  // A stalled paint must not put subsequent launches on the splash frame.
  replica.render(8000);
  for (let frame = 0; frame < 12; frame++) render();
  expect(getSequence(replica.world, local, "weather")?.args.position).toEqual(weather.args.position);
  const falling = getSequence(replica.world, local, "weather")!;
  expect(falling.args.drops.map(d => d.position)).toEqual(weather.args.drops.map(d => d.position));
  const drop = getParticles(replica.world, local)[0];
  const y = drop.PARTICLE.offsetY;
  replica.render(16);
  expect(drop.PARTICLE.offsetY).toBeGreaterThan(y);
  expect(weather.particles).toEqual({});

  // No arrival packet is needed to turn a drop into a splash.
  const first = falling.args.drops[0];
  const duration = first.fast ? 600 : 1200;
  const remaining = duration - (falling.elapsed - first.timestamp);
  replica.render(remaining - 1);
  expect(drop.SPRITE.id).not.toBe(bubble.id);
  replica.render(1);
  expect(drop.SPRITE.id).toBe(bubble.id);
  const size = world.metadata.gameEntity.LEVEL.size;
  expect(drop.PARTICLE.offsetX).toBe(signedDistance(local.POSITION!.x, first.position.x, size));
  expect(drop.PARTICLE.offsetY).toBe(signedDistance(local.POSITION!.y, first.position.y, size));
  expect(drop.PARTICLE.amount).toBe(0);
  replica.render(250);
  expect(drop.PARTICLE.amount).toBe(1);
  weather.args.end = 0;
  for (let frame = 0; frame < 75; frame++) render();
  expect(weather.args.drops).toHaveLength(0);
  expect(getParticles(replica.world, local)).toHaveLength(0);
});

it("types an NPC line locally between snapshots without progressing its script", () => {
  const host = createHost();
  const id = host.join("listener");
  const { world } = host;
  const sign = entities.createAnchor(world, {
    POSITION: { x: 1, y: 1 }, RENDERABLE: { generation: 0 },
    SEQUENCABLE: { states: {} }, SPRITE: spriteRef(none),
  });
  world.addComponentToEntity(sign, "TOOLTIP", {
    dialogs: [], override: "visible", nextDialog: 0, persistent: false,
  });
  registerEntity(world, sign);
  createSequence(world, sign, "dialog", "dialogText", {
    text: createText("Hello Adventurer!"), timestamp: 0, active: true, isDialog: true,
    isIdle: false, isEnemy: false, lengthOffset: 0, overridden: true,
  });
  const replica = createReplica();
  replica.world.metadata.localPlayerId = id;
  replica.receive(host.frame("listener"));
  const local = replica.world.assertByIdAndComponents(world.getEntityId(sign), ["TOOLTIP"]);
  const initial = { ...local.TOOLTIP };
  const counts = Array.from({ length: 10 }, () => {
    replica.render(34);
    const chars = Object.entries(getSequence(replica.world, local, "dialog")!.particles);
    return chars.filter(([name, id]) => name.startsWith("char-") &&
      replica.world.assertById(id).SPRITE?.id !== none.id).length;
  });
  expect(new Set(counts).size).toBeGreaterThanOrEqual(9);
  expect(local.TOOLTIP).toEqual(initial);
});

it("can reveal the same tooltip to a second player who walks up later", () => {
  const host = createHost();
  const first = host.join("first");
  const second = host.join("second");
  const { world } = host;
  const hero = world.assertByIdAndComponents(second, ["POSITION"]);
  moveEntity(world, hero, { x: 6, y: 0 });
  const neighbor = world.assertByIdAndComponents(first, ["POSITION", "TOOLTIP"]);
  createSequence(world, neighbor, "dialog", "dialogText", {
    text: createText("First"), timestamp: 0, active: true, isDialog: false,
    isIdle: false, isEnemy: false, lengthOffset: 0, overridden: false,
  });
  const own = createReplica();
  own.world.metadata.localPlayerId = first;
  own.receive(host.frame("first"));
  own.render(240);
  expect(getSequence(own.world, own.world.assertById(first), "dialog")).toBeUndefined();

  const replica = createReplica();
  replica.world.metadata.localPlayerId = second;
  replica.receive(host.frame("second"));
  const local = replica.world.assertById(first);
  expect(local.SEQUENCABLE?.states.dialog).toBeUndefined();
  const visible = () => Object.entries(getSequence(replica.world, local, "dialog")?.particles ?? {})
    .filter(([name, id]) => name.startsWith("char-") && replica.world.assertById(id).SPRITE?.id !== none.id);
  for (let frame = 0; frame < 60; frame++) replica.render(34);
  expect(visible()).toHaveLength(0);
  moveEntity(world, hero, { x: neighbor.POSITION.x + 1, y: neighbor.POSITION.y });
  host.step();
  expect(replica.receive(host.frame("second"))).toBe(true);
  for (let frame = 0; frame < 8; frame++) replica.render(34);
  expect(visible()).toHaveLength(5);
  replica.world.metadata.network = { action: jest.fn(), move: jest.fn(), render: jest.fn(), pause: jest.fn() };
  const interaction = replica.world.assertByIdAndComponents(second, ["PLAYER"]).PLAYER.interact!;
  interaction.active = first;
  const label = getSequence(replica.world, local, "dialog")!;
  const chars = () => getParticles(replica.world, local).filter(particle =>
    Object.values(label.particles).includes(replica.world.getEntityId(particle)));
  expect(chars()).toHaveLength(0);
  interaction.active = undefined;
  expect(chars().length).toBeGreaterThan(0);
  for (let frame = 0; frame < 50; frame++) replica.render(34);
  expect(visible()).toHaveLength(0);
  expect(getSequence(replica.world, local, "dialog")!.particles).toEqual({});

  // The hero and a pushed neighbor stay adjacent while awaiting a snapshot.
  const viewer = replica.world.assertById(second);
  const target = replica.world.assertById(first);
  setPredictedPosition(viewer, { ...hero.POSITION, x: hero.POSITION.x - 1 });
  setPredictedPosition(target, { ...neighbor.POSITION, x: neighbor.POSITION.x - 1 });
  for (let frame = 0; frame < 8; frame++) replica.render(34);
  expect(visible()).toHaveLength(0);
  setPredictedPosition(viewer);
  setPredictedPosition(target);
  for (let frame = 0; frame < 8; frame++) replica.render(34);
  expect(visible()).toHaveLength(0);

  moveEntity(world, hero, { x: 6, y: 0 });
  host.step();
  replica.receive(host.frame("second"));
  replica.render(34);
  moveEntity(world, hero, { x: neighbor.POSITION.x + 1, y: neighbor.POSITION.y });
  host.step();
  replica.receive(host.frame("second"));
  for (let frame = 0; frame < 8; frame++) replica.render(34);
  expect(visible()).toHaveLength(0);
  // Re-entering the same friendly label observes the usual unit cooldown.
  replica.world.metadata.gameEntity.RENDERABLE.generation += 15;
  for (let frame = 0; frame < 8; frame++) replica.render(34);
  expect(visible()).toHaveLength(5);
});

it("renders distant idle warnings over the unit without a nearby dialog, respecting fog", () => {
  const host = createHost();
  const replica = createReplica();
  const world = replica.world;
  world.metadata.localPlayerId = host.join("observer");
  world.metadata.network = { action: jest.fn(), move: jest.fn(), render: jest.fn(), pause: jest.fn() };
  host.step();
  replica.receive(host.frame("observer"));
  const actor = world.assertComponents(createCell(world, { x: 12, y: 11 }, "orb", "visible", false).cell,
    ["TOOLTIP", "FOG", "POSITION"]);
  for (const sprite of [sleep1, rage]) {
    actor.TOOLTIP.idle = sprite;
    const marker = getParticles(world, actor).filter(p => p.SPRITE.id === sprite.id);
    expect(marker).toHaveLength(1);
    expect(marker[0].PARTICLE).toMatchObject({ offsetX: 0, offsetY: -1 });
  }
  actor.FOG.visibility = "hidden";
  expect(getParticles(world, actor)).toHaveLength(0);
  expect(getParticles(world, actor, true)).toHaveLength(1);
});

it("sounds the key once when it reaches the lock across repeated updates", () => {
  const host = createHost();
  const id = host.join("key");
  const { world } = host;
  const hero = world.assertByIdAndComponents(id, ["POSITION", "INVENTORY"]);
  const { x, y } = hero.POSITION;
  const gate = createCell(world, { x: x + 1, y }, "iron_door", "visible", false).cell;
  registerEntity(world, gate);
  const [key] = giveItems(world, hero, [{ consume: "key", material: "iron", amount: 1 }]);
  const replica = createReplica();
  replica.world.metadata.localPlayerId = id;
  for (let i = 0; i < 15; i++) host.step();
  replica.receive(host.frame("key"));
  createSequence(world, gate, "unlock", "doorUnlock", { origin: hero.POSITION, item: key.ITEM });
  playedSounds.length = 0;
  const step = () => {
    host.step();
    const frame = host.frame("key");
    expect(frame.sounds.some(sound => sound.preset === "unlock")).toBe(false);
    replica.receive(frame);
    replica.render(1000 / 30);
  };
  for (let i = 0; i < 5; i++) step();
  expect(playedSounds).not.toContain("unlock");
  for (let i = 0; i < 7; i++) step();
  expect(playedSounds.filter(sound => sound === "unlock")).toHaveLength(1);
});
