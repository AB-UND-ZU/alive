import {
  advance,
  assertHero,
  createAreaWorld,
  FRAME,
  giveItems,
  holdMove,
  step,
  walk,
} from "../../testing/harness";
import { castAs } from "../../features/spells/helpers";
import setupVisibility from "../systems/visibility";
import { createHero } from "../systems/fate";
import { getSequence } from "../systems/sequence";
import { displayTurn, getPresentations, predictedHealth } from "../presentation";
import { openDoor } from "../systems/trigger";
import { createCell } from "../../bindings/creation";
import { createSnapshot } from "../snapshot";
import { selectNetworkView } from "./interest";
import { mountVessel } from "../systems/vessel";
import { moveEntity, registerEntity } from "../systems/map";
import { systemsFrame } from "../../renderers/interface/clock";
import { createSteering, stepWindow } from "./axes";
import { playedSounds } from "../../testing/env";
import { createSoundPlayer } from "./sound";
import { createReplica } from "./replica";
import {
  getRenderedPosition,
  getMotion,
  getCameraMotion,
  sampleMotion,
  getBumpMotion,
} from "../motion";

const setup = (now?: () => number) => {
  const server = createAreaWorld("|         |\n| ♀    █  |\n|         |", {
    size: 32,
  });
  advance(server, 2500);
  const id = server.getEntityId(assertHero(server));
  let next = 10;
  const replica = createReplica(now, () => next++);
  replica.world.metadata.localPlayerId = id;
  const send = (sequence: number, axisSeq?: number, result: "moved" | "blocked" = "moved", tick = sequence) =>
    replica.receive({
      sequence,
      motion: axisSeq === undefined ? null : { axisSeq, nativeRef: tick, tick, result },
      serverTime: server.metadata.elapsed,
      snapshot: createSnapshot(server, selectNetworkView(server, id)),
      cells: server.metadata.gameEntity.LEVEL.initialized.flatMap((column, x) =>
        column.flatMap((known, y) => (known ? [x * 32 + y] : []))
      ),
    });
  send(1);
  return {
    server,
    replica,
    send,
    actor: replica.world.assertByIdAndComponents(id, [
      "POSITION",
      "STATS",
      "ACTIONABLE",
    ]),
  };
};

it("keeps the wrapped camera when a moving dash takes the movement clock", () => {
  const { server, replica, send } = setup();
  const hero = assertHero(server);
  replica.prediction.move(["left"]);
  moveEntity(server, hero, { x: 31, y: 1 });
  step(server);
  send(2, 10);
  replica.render(FRAME);
  const camera = getCameraMotion(replica.world)!;
  expect(camera.x).toBeLessThan(0);
  castAs(server, hero, { spell: "dash", material: "wood" }, "right");
  step(server);
  send(3, 10);
  expect(getCameraMotion(replica.world)).toBe(camera);
  expect(camera.x).toBe(-1);
});

it("does not count the time before pressing a direction toward a second step", () => {
  let now = 0;
  const { replica, actor } = setup(() => now);
  now = 293;
  replica.prediction.move(["right"]);
  now = 300;
  replica.render(300);
  expect(getRenderedPosition(actor).x).toBe(2);
  now = 400;
  replica.render(100);
  expect(getRenderedPosition(actor).x).toBe(2);
  now = 440;
  replica.prediction.move([]);
  now = 600;
  replica.render(200);
  expect(getRenderedPosition(actor).x).toBe(2);
});

it("finishes an idle cooldown during a missed paint without banking more steps", () => {
  const { replica } = setup();
  const steering = createSteering(replica.world);
  steering.move(["down"]);
  expect(steering.sample(systemsFrame)).toEqual(["down"]);
  steering.move([]);
  expect(steering.sample(1150)).toBeUndefined();
  steering.move(["right"]);
  steering.move([]);
  expect(steering.sample(650)).toEqual(["right"]);
  expect(steering.sample(systemsFrame)).toBeUndefined();
});

it.each([true, false])("only accepts a tap across a long paint if the host progressed: %s", (fresh) => {
  let now = 0;
  const { replica, actor, server, send } = setup(() => now);
  now = 1000;
  replica.render(1000);
  now = 2100;
  if (fresh) {
    advance(server, 350);
    send(2);
  }
  replica.prediction.move(["right"]);
  now = 2250;
  replica.prediction.move([]);
  replica.render(1250);
  expect(getRenderedPosition(actor).x).toBe(fresh ? 2 : 1);
});

it("starts the first stride on the next fixed update after an idle half frame", () => {
  const { replica, actor } = setup();
  replica.render(systemsFrame / 2);
  replica.prediction.move(["right"]);
  replica.render(systemsFrame / 2);
  expect(getRenderedPosition(actor).x).toBe(2);
  expect(actor.POSITION.x).toBe(1);
});

it("keeps the next turn on time when a paint spans the previous turn", () => {
  const { replica } = setup();
  const turns = (stall: boolean) => {
    const steering = createSteering(replica.world);
    steering.move(["right"]);
    const frames: number[] = [];
    let elapsed = 0;
    for (let frame = 1; frame <= 65; frame++) {
      elapsed += systemsFrame / 2;
      if (stall && frame >= 15 && frame < 21) continue;
      if (steering.sample(elapsed)) frames.push(frame);
      elapsed = 0;
    }
    return frames;
  };
  const regular = turns(false);
  expect(regular[1]).toBeLessThan(21);
  expect(turns(true)).toEqual([regular[0], 21, ...regular.slice(2)]);
});

it("does not revive a canceled tap when a later menu action is confirmed between paints", () => {
  const { replica } = setup();
  const steering = createSteering(replica.world);
  steering.move(["up"]);
  expect(steering.sample(systemsFrame)).toEqual(["up"]);
  steering.move([]);
  steering.move(["left"]);
  steering.move([]);
  expect(steering.sample(450)).toBeUndefined();
  steering.reserve(11);
  steering.retire(11);
  expect(steering.sample(systemsFrame)).toBeUndefined();
});

it.each([[0, 15], [0, 52], [24, 66]])("keeps a partial stride after %i ms idle and a paint %i ms past the turn", (idle, delay) => {
  const sample = (frames: number[]) => {
    const { replica, actor } = setup();
    if (idle) replica.render(idle);
    replica.prediction.move(["right"]);
    for (const ms of frames) replica.render(ms);
    return [getMotion(actor)!, getCameraMotion(replica.world)!].map(motion =>
      sampleMotion(motion, replica.world.metadata.renderTime).x
    );
  };
  const expected = sample([systemsFrame - idle, delay]);
  expect(expected[0]).toBeGreaterThan(1);
  const delayed = sample([systemsFrame - idle + delay]);
  expect(delayed[0]).toBeCloseTo(expected[0]);
  expect(delayed[1]).toBeCloseTo(expected[1]);
});

it("starts a contested step without committing the tile and reverses on rejection", () => {
  const { server, replica, send, actor } = setup();
  const mob = createCell(server, { x: 3, y: 1 }, "prism", "visible", false).cell!;
  registerEntity(server, mob);
  send(2);
  replica.prediction.move(["right"]);
  replica.render(FRAME);
  replica.render(FRAME);
  expect(getRenderedPosition(actor)).toEqual({ x: 1, y: 1 });
  const point = sampleMotion(getMotion(actor)!, replica.world.metadata.renderTime);
  expect(point.x).toBeGreaterThan(1);
  expect(point.x).toBeLessThan(1.3);
  replica.prediction.rejected(10);
  replica.render(FRAME);
  expect(getMotion(actor)?.x ?? actor.POSITION.x).toBeCloseTo(1);
});

it.each([true, false])("waits for the host to award a hit when a prism moves away (%s)", moves => {
  const { server, replica, send, actor } = setup();
  const hero = assertHero(server);
  giveItems(server, hero, [{ weapon: "sword", material: "wood", amount: 1 }]);
  const mob = createCell(server, { x: 2, y: 1 }, "prism", "visible", false).cell!;
  registerEntity(server, mob);
  send(2);
  const target = replica.world.assertByIdAndComponents(server.getEntityId(mob), ["STATS"]);
  const hp = target.STATS.hp;
  replica.prediction.move(["right"]);
  replica.render(FRAME);
  expect(getSequence(replica.world, actor, "melee")).toBeDefined();
  expect(predictedHealth.has(target)).toBe(false);
  expect(getSequence(replica.world, target, "marker")).toBeUndefined();
  if (moves) moveEntity(server, server.assertComponents(mob, ["POSITION"]), { x: 3, y: 1 });
  holdMove(server, ["right"]);
  step(server);
  send(3, 10, moves ? "moved" : "blocked");
  expect(getRenderedPosition(actor).x).toBe(moves ? 2 : 1);
  expect(hero.MELEE?.hits).toBe(moves ? 0 : 1);
  expect(target.STATS.hp).toBe(mob.STATS!.hp);
  expect(target.STATS.hp < hp).toBe(!moves);
  expect(!!getSequence(replica.world, target, "marker")).toBe(!moves);
});

it.each([
  ["sword", 0], ["spear", 0], ["wand", 0], ["spear", 4], ["wand", 4],
] as const)(
  "keeps the second %s attack when the first is confirmed %i updates after impact starts", (weapon, delay) => {
    const { server, replica, send, actor } = setup();
    const hero = assertHero(server);
    giveItems(server, hero, [{ weapon, ...(weapon !== "sword" && { skill: weapon }), material: "wood", amount: 1 }]);
    const mob = createCell(server, { x: 2, y: 1 }, "prism", "visible", false).cell!;
    registerEntity(server, mob);
    const id = replica.world.getEntityId(actor);
    const key = weapon === "sword" ? "melee" : "previewWeapon";
    const preview = () => getPresentations(replica.world).get(id)?.[key];
    send(2);
    replica.prediction.move(["right"]);
    replica.render(FRAME);
    const first = preview();
    expect(first).toBeDefined();
    holdMove(server, ["right"]);
    const hp = mob.STATS!.hp;
    step(server);
    holdMove(server, []);
    const tick = Math.round(server.metadata.elapsed / systemsFrame);
    if (delay) step(server, delay);
    expect(mob.STATS!.hp < hp).toBe(!!delay || weapon === "sword");
    for (let i = 0; i < 12 && preview() === first; i++) replica.render(FRAME);
    const second = preview();
    expect(second).toBeDefined();
    expect(second).not.toBe(first);
    replica.prediction.applied(10, tick);
    send(tick + delay, 10, "blocked", tick);
    replica.render(FRAME);
    expect(preview()).toBe(second);
    const slot = weapon === "spear" ? "slash" : "aura";
    const effects = replica.world.getEntities(["CASTABLE", "SEQUENCABLE"]).filter(entity =>
      entity.CASTABLE.caster === id && entity.SEQUENCABLE.states[slot]);
    expect(effects.length).toBeGreaterThanOrEqual(!delay && weapon !== "sword" ? 1 : 0);
    for (const effect of effects)
      expect(getSequence(replica.world, effect, slot)?.particles).toEqual({});
  }
);

const multiplayer = () => {
  const state = setup();
  state.server.metadata.warpPlayer = () => {};
  // The fixture starts in solo mode. Establish personal sight before the first hosted snapshot.
  setupVisibility(state.server).onUpdate(0);
  state.replica.world.metadata.network = {
    action: jest.fn(), move: jest.fn(), render: jest.fn(), pause: jest.fn(),
  };
  const hero = assertHero(state.server);
  const addPlayer = (hostile = true) => {
    const player = createHero(state.server, hero);
    if (hostile) player.BELONGABLE.faction = "hostile";
    registerEntity(state.server, player);
    moveEntity(state.server, player, { x: 2, y: 1 });
    return player;
  };
  return { ...state, hero, addPlayer };
};

it.each([
  { weapon: undefined, hostile: false, spike: 1 },
  { weapon: "sword", hostile: false, spike: 0 },
  { weapon: undefined, hostile: true, spike: 0 },
  { weapon: undefined, hostile: true, spike: 1 },
  { weapon: "spear", hostile: false, spike: 0 },
  { weapon: "wand", hostile: false, spike: 0 },
  { weapon: "sword", hostile: true, spike: 0 },
] as const)("reconciles a step through a player with %j", ({ weapon, hostile, spike }) => {
  const { server, replica, send, actor, hero, addPlayer } = multiplayer();
  const view = replica.world;
  if (weapon) giveItems(server, hero, [{ weapon, material: "iron", amount: 1 }]);
  const other = addPlayer(hostile);
  other.STATS.spike = spike;
  const hp = other.STATS.hp;
  const health = hero.STATS.hp;
  send(2);

  const attack = hostile && weapon === "sword";
  const target = view.assertById(server.getEntityId(other));
  replica.prediction.move(["right"]);
  replica.render(FRAME);
  expect(getRenderedPosition(actor).x).toBe(attack ? 1 : 2);
  expect(predictedHealth.has(target)).toBe(attack);
  holdMove(server, ["right"]);
  step(server);
  expect(hero.POSITION.x).toBe(attack ? 1 : 2);
  expect(hero.STATS.hp).toBe(health);
  expect(other.STATS.hp < hp).toBe(attack);
  expect(hero.MELEE?.hits).toBe(attack ? 1 : 0);
  send(3, 10);
  expect(getRenderedPosition(actor)).toEqual(hero.POSITION);
  expect(predictedHealth.has(target)).toBe(false);
});

it.each([
  { weapon: "spear", skill: "spear", type: "slash", name: "chargeSpear", particle: "spear-0" },
  { weapon: "wand", skill: "wand", type: "aura", name: "castBolt1", particle: "bolt" },
  { weapon: "wand", skill: undefined, type: "aura", name: "castBolt1", particle: "bolt" },
] as const)("confirms one $weapon cast against a hostile player with skill $skill", ({ weapon, skill, type, name, particle }) => {
  const { server, replica, send, actor, hero, addPlayer } = multiplayer();
  const view = replica.world;
  const id = server.getEntityId(hero);
  giveItems(server, hero, [{ weapon, skill, material: "iron", amount: 1 }]);
  const friend = addPlayer(false);
  const enemy = addPlayer();
  enemy.STATS.hp = enemy.STATS.maxHp = 20;
  const hp = enemy.STATS.hp;
  const friendlyHp = friend.STATS.hp;
  const mana = hero.STATS.mp;
  send(2);
  const target = view.assertById(server.getEntityId(enemy));
  replica.prediction.move(["right"]);
  replica.render(FRAME);
  expect(getRenderedPosition(actor).x).toBe(1);
  const predicted = predictedHealth.get(target);
  expect(predicted).toBe(hp - 2);
  expect(target.STATS?.hp).toBe(hp);
  const preview = getPresentations(view).get(id)?.previewWeapon;
  expect(preview?.name).toBe(name);
  expect(preview?.particles[particle]).toBeLessThan(0);
  expect(view.assertById(preview!.particles[particle]).PARTICLE?.offsetX).toBeGreaterThan(0);
  expect(view.getEntities(["CASTABLE"]).some(effect => effect.CASTABLE.caster === id)).toBe(false);

  holdMove(server, ["right"]);
  step(server);
  holdMove(server, []);
  expect(hero.POSITION.x).toBe(1);
  expect(hero.MELEE?.hits).toBe(1);
  expect(enemy.STATS.hp).toBe(hp);
  const effect = server.getEntities(["CASTABLE", "SEQUENCABLE"]).find(entity =>
    entity.CASTABLE.caster === id && entity.SEQUENCABLE.states[type]?.name === name);
  expect(effect).toBeDefined();
  send(3, 10, "blocked");
  expect(getPresentations(view).get(id)?.previewWeapon).toBeUndefined();
  replica.render(FRAME);
  expect(getPresentations(view).get(server.getEntityId(effect!))?.[type]).toBe(preview);
  step(server, 6);
  send(4);
  expect(enemy.STATS.hp).toBe(predicted);
  expect(target.STATS?.hp).toBe(predicted);
  expect(predictedHealth.has(target)).toBe(false);
  expect(friend.STATS.hp).toBe(friendlyHp);
  expect(hero.STATS.mp).toBe(mana);
});

it.each(["sword", "spear", "wand"] as const)(
  "keeps a pending %s attack when another hit changes the enemy player's health", weapon => {
    const { server, replica, send, hero, addPlayer } = multiplayer();
    giveItems(server, hero, [{ weapon, ...(weapon !== "sword" && { skill: weapon }), material: "iron", amount: 1 }]);
    const enemy = addPlayer();
    enemy.STATS.hp = enemy.STATS.maxHp = 20;
    send(2);
    const target = replica.world.assertById(server.getEntityId(enemy));
    const key = weapon === "sword" ? "melee" : "previewWeapon";
    const preview = () => getPresentations(replica.world).get(server.getEntityId(hero))?.[key];
    replica.prediction.move(["right"]);
    replica.render(FRAME);
    const swing = preview();
    const predicted = predictedHealth.get(target)!;
    expect(swing).toBeDefined();
    expect(predicted).toBeLessThan(20);
    enemy.STATS.hp--;
    send(3);
    replica.render(FRAME);
    expect(preview()).toBe(swing);
    expect(target.STATS?.hp).toBe(19);
    expect(predictedHealth.get(target)).toBe(predicted - 1);
    moveEntity(server, enemy, { x: 4, y: 1 });
    send(4);
    expect(preview()).toBeUndefined();
    expect(predictedHealth.has(target)).toBe(false);
  }
);

it.each(["spear", "wand"] as const)(
  "keeps the next %s cast when the previous PvP hit arrives after its cast", weapon => {
    const { server, replica, send, hero, addPlayer } = multiplayer();
    giveItems(server, hero, [{ weapon, skill: weapon, material: "iron", amount: 1 }]);
    const enemy = addPlayer();
    enemy.STATS.hp = enemy.STATS.maxHp = 20;
    send(2);
    const target = replica.world.assertById(server.getEntityId(enemy));
    const preview = () => getPresentations(replica.world).get(server.getEntityId(hero))?.previewWeapon;
    replica.prediction.move(["right"]);
    replica.render(FRAME);
    const first = preview();
    holdMove(server, ["right"]);
    step(server);
    holdMove(server, []);
    const tick = Math.round(server.metadata.elapsed / systemsFrame);
    for (let i = 0; i < 12 && preview() === first; i++) replica.render(FRAME);
    const next = preview();
    expect(next).toBeDefined();
    expect(next).not.toBe(first);
    replica.prediction.applied(10, tick);
    send(tick, 10, "blocked", tick);
    replica.render(FRAME);
    expect(target.STATS?.hp).toBe(20);
    expect(preview()).toBe(next);
    step(server, 4);
    send(tick + 4);
    expect(target.STATS?.hp).toBe(18);
    expect(preview()).toBe(next);
    expect(predictedHealth.get(target)).toBe(16);
  }
);

it("ends a contact bolt at the adjacent target even while confirmation is late", () => {
  const { server, replica, send, hero, addPlayer } = multiplayer();
  const view = replica.world;
  giveItems(server, hero, [{ weapon: "wand", skill: "wand", material: "iron", amount: 1 }]);
  const enemy = addPlayer();
  send(2);
  const target = view.assertById(server.getEntityId(enemy));
  const hp = target.STATS?.hp;
  replica.prediction.move(["right"]);
  replica.render(FRAME);
  replica.prediction.move([]);
  const preview = getPresentations(view).get(server.getEntityId(hero))!.previewWeapon;
  const bolt = preview.particles.bolt;
  expect(view.assertById(bolt).PARTICLE?.offsetX).toBe(1);
  for (let i = 0; i < 7; i++) replica.render(FRAME);
  expect(preview.particles.bolt).toBeUndefined();
  expect(view.getEntityById(bolt)).toBeUndefined();
  expect(target.STATS?.hp).toBe(hp);
});

it.each(["spear", "wand"] as const)("clears the predicted %s when a step is rejected", weapon => {
  const { server, replica, send, hero, addPlayer } = multiplayer();
  const view = replica.world;
  const id = server.getEntityId(hero);
  giveItems(server, hero, [{ weapon, skill: weapon, material: "iron", amount: 1 }]);
  const enemy = addPlayer();
  send(2);
  const target = view.assertById(server.getEntityId(enemy));
  replica.prediction.move(["right"]);
  replica.render(FRAME);
  const particles = Object.values(getPresentations(view).get(id)!.previewWeapon.particles);
  expect(particles.length).toBeGreaterThan(0);
  expect(predictedHealth.has(target)).toBe(true);
  replica.prediction.rejected(10);
  replica.render(FRAME);
  expect(predictedHealth.has(target)).toBe(false);
  expect(getPresentations(view).get(id)?.previewWeapon).toBeUndefined();
  for (const particle of particles) expect(view.getEntityById(particle)).toBeUndefined();
});

it("reconciles a spear hit on a non-affectable player even if the cast frame was missed", () => {
  const { server, replica, send, hero, addPlayer } = multiplayer();
  giveItems(server, hero, [{ weapon: "spear", skill: "spear", material: "iron", amount: 1 }]);
  const enemy = addPlayer();
  server.removeComponentFromEntity(enemy, "AFFECTABLE", false);
  enemy.STATS.hp = enemy.STATS.maxHp = 20;
  send(2);
  const target = replica.world.assertById(server.getEntityId(enemy));
  replica.prediction.move(["right"]);
  replica.render(FRAME);
  expect(predictedHealth.get(target)).toBe(18);
  holdMove(server, ["right"]);
  step(server);
  holdMove(server, []);
  advance(server, 500);
  send(4, 10, "blocked");
  replica.render(FRAME);
  expect(hero.POSITION.x).toBe(1);
  expect(target.STATS?.hp).toBe(18);
  expect(predictedHealth.has(target)).toBe(false);
  expect(getPresentations(replica.world).get(server.getEntityId(hero))?.previewWeapon).toBeUndefined();
});

it("uses one true damage when a hostile player cannot be affected by a wand bolt", () => {
  const { server, replica, send, actor, hero, addPlayer } = multiplayer();
  giveItems(server, hero, [{ weapon: "wand", skill: "wand", material: "iron", amount: 1 }]);
  const enemy = addPlayer();
  server.removeComponentFromEntity(enemy, "AFFECTABLE", false);
  enemy.STATS.hp = enemy.STATS.maxHp = 20;
  enemy.STATS.armor = enemy.STATS.resist = 20;
  send(2);
  const target = replica.world.assertById(server.getEntityId(enemy));
  replica.prediction.move(["right"]);
  replica.render(FRAME);
  expect(getRenderedPosition(actor).x).toBe(1);
  expect(predictedHealth.get(target)).toBe(19);
  expect(getSequence(replica.world, target, "marker")?.args.type).toBe("true");
  holdMove(server, ["right"]);
  step(server);
  expect(hero.POSITION.x).toBe(1);
  expect(enemy.STATS.hp).toBe(19);
  expect(getSequence(server, enemy, "marker")?.args.type).toBe("true");
  expect(server.getEntities(["CASTABLE"]).some(effect => effect.CASTABLE.caster === server.getEntityId(hero))).toBe(false);
  send(3, 10, "blocked");
  expect(predictedHealth.has(target)).toBe(false);
});

it("stays in place when a hostile player blocks the sword hit", () => {
  const { server, replica, send, actor, hero, addPlayer } = multiplayer();
  giveItems(server, hero, [{ weapon: "sword", material: "iron", amount: 1 }]);
  const enemy = addPlayer();
  enemy.CONDITIONABLE.block = { amount: 2, generation: 0, item: 0, modifier: 0 };
  const hp = enemy.STATS.hp;
  send(2);
  const shielded = replica.world.assertById(server.getEntityId(enemy));
  const sound = createSoundPlayer();
  sound.receive(replica.world, { sequence: 2, serverTime: 0, snapshot: createSnapshot(server) });
  playedSounds.length = 0;
  replica.prediction.move(["right"]);
  replica.render(FRAME);
  expect(getRenderedPosition(actor).x).toBe(1);
  holdMove(server, ["right"]);
  step(server);
  expect(getSequence(replica.world, actor, "melee")).toBeDefined();
  expect(getSequence(replica.world, shielded, "message")?.args.messages).toHaveLength(1);
  expect(shielded.CONDITIONABLE?.block?.amount).toBe(2);
  expect(playedSounds.filter(name => name === "block")).toHaveLength(2);
  expect(predictedHealth.get(shielded)).toBe(hp);
  expect(hero.POSITION.x).toBe(1);
  expect(enemy.CONDITIONABLE.block.amount).toBe(1);
  expect(enemy.STATS.hp).toBe(hp);
});

it("targets the hostile player behind a teammate on the same cell", () => {
  const { server, replica, send, actor, hero, addPlayer } = multiplayer();
  const view = replica.world;
  giveItems(server, hero, [{ weapon: "sword", material: "iron", amount: 1 }]);
  const friend = addPlayer(false);
  const enemy = addPlayer();
  const hp = enemy.STATS.hp;
  send(2);
  replica.prediction.move(["right"]);
  replica.render(FRAME);
  expect(getSequence(view, actor, "melee")?.args.pose).toBe("right");
  expect(predictedHealth.has(view.assertById(server.getEntityId(enemy)))).toBe(true);
  expect(getSequence(view, view.assertById(server.getEntityId(friend)), "marker")).toBeUndefined();
  holdMove(server, ["right"]);
  step(server);
  expect(hero.POSITION.x).toBe(1);
  expect(friend.STATS.hp).toBe(hp);
  expect(enemy.STATS.hp).toBeLessThan(hp);
  expect(getSequence(server, enemy, "marker")).toBeDefined();
});

it("keeps predicting a stride past a hostile player before confirmation", () => {
  const { replica, send, actor, addPlayer } = multiplayer();
  addPlayer();
  send(2);
  replica.prediction.move(["right"]);
  replica.render(FRAME);
  expect(getRenderedPosition(actor).x).toBe(2);
  replica.render(300);
  expect(getRenderedPosition(actor).x).toBe(3);
});

it("samples the last turn locally and keeps it through a partial confirmation", () => {
  const { server, replica, send, actor } = setup();
  replica.prediction.move(["right"]);
  replica.render(systemsFrame);
  const camera = getCameraMotion(replica.world)!;
  const target = camera.x;
  for (let i = 0; i < 5; i++) {
    replica.render(50);
    replica.prediction.move([i % 2 ? "right" : "left"]);
    expect(getRenderedPosition(actor).x).toBe(2);
    expect(camera.x).toBe(target);
  }
  replica.render(100);
  expect(getRenderedPosition(actor).x).toBe(1);
  const before = getMotion(actor)!.startedAt;
  const back = camera.x;
  walk(server, "right");
  send(2, 10);
  expect(actor.POSITION.x).toBe(2);
  expect(getRenderedPosition(actor).x).toBe(1);
  expect(getMotion(actor)!.startedAt).toBe(before);
  expect(camera.x).toBe(back);
  walk(server, "left");
  send(10, 11);
  expect(getRenderedPosition(actor).x).toBe(1);
});

it("replays later steps from a blocked turn without spending another turn on receipt", () => {
  const { server, replica, send, actor } = setup();
  replica.prediction.move(["right"]);
  replica.render(systemsFrame);
  replica.prediction.move(["down"]);
  replica.render(300);
  expect(getRenderedPosition(actor)).toEqual({ x: 2, y: 2 });
  send(2, 10, "blocked");
  expect(getRenderedPosition(actor)).toEqual({ x: 1, y: 2 });
  replica.prediction.applied(11, 11);
  send(10, 10, "blocked", 2);
  expect(getRenderedPosition(actor)).toEqual({ x: 1, y: 2 });
  walk(server, "down");
  send(11, 11);
  expect(getRenderedPosition(actor)).toEqual(actor.POSITION);
});

it("keeps a held stride ahead of a frame confirming two turns", () => {
  const { server, replica, send, actor } = setup();
  replica.prediction.move(["right"]);
  replica.render(systemsFrame);
  walk(server, "right");
  send(2, 10);
  replica.render(300);
  replica.render(300);
  replica.render(300);
  expect(getRenderedPosition(actor).x).toBe(5);
  walk(server, "right", 2);
  send(18, 12);
  expect(actor.POSITION.x).toBe(4);
  expect(getRenderedPosition(actor).x).toBe(5);
});

it.each(["spell", "skill", "use", "interact"] as const)(
  "reserves one walking turn for %s even across an older confirmation",
  kind => {
    const { server, replica, send, actor } = setup();
    replica.prediction.move(["right"]);
    replica.render(systemsFrame);
    replica.render(100);
    replica.prediction.action(kind, 11);
    replica.render(210);
    expect(getRenderedPosition(actor).x).toBe(2);
    walk(server, "right", 1);
    send(2, 10);
    expect(getRenderedPosition(actor).x).toBe(2);
    replica.render(150);
    expect(getRenderedPosition(actor).x).toBe(2);
    replica.render(150);
    expect(getRenderedPosition(actor).x).toBe(3);
  }
);

it("accounts for casting just before moving, even over an unrelated state frame", () => {
  const { replica, send, actor } = setup();
  replica.prediction.action("spell", 10);
  replica.render(25);
  send(2);
  replica.prediction.move(["right"]);
  replica.render(systemsFrame);
  expect(getRenderedPosition(actor).x).toBe(1);
  replica.render(300);
  expect(getRenderedPosition(actor).x).toBe(2);
});

it("retires the cast on its confirmed tick before a new hold", () => {
  const { replica, send, actor } = setup();
  replica.prediction.action("spell", 10);
  replica.prediction.applied(10, 2);
  send(2);
  replica.prediction.move(["right"]);
  replica.render(systemsFrame);
  expect(getRenderedPosition(actor).x).toBe(2);
});

it("returns a refused action turn to the held direction", () => {
  const { server, replica, send, actor } = setup();
  replica.prediction.move(["right"]);
  replica.render(systemsFrame);
  walk(server, "right");
  send(2, 10);
  replica.prediction.action("spell", 11);
  replica.prediction.rejected(11);
  replica.render(310);
  expect(getRenderedPosition(actor).x).toBe(3);
});

it("reserves consecutive action turns without moving the player", () => {
  const { server, replica, send, actor } = setup();
  replica.prediction.move(["right"]);
  replica.render(systemsFrame);
  walk(server, "right");
  send(2, 10);
  replica.prediction.action("spell", 11);
  replica.prediction.action("skill", 12);
  replica.render(300);
  replica.render(310);
  expect(getRenderedPosition(actor).x).toBe(2);
  replica.render(300);
  expect(getRenderedPosition(actor).x).toBe(3);
});

it("matches native stride timing when entering and leaving a fast path between frames", () => {
  const { server, replica, send, actor } = setup();
  for (const x of [2, 3]) {
    const path = createCell(server, { x, y: 1 }, "path", "visible", false).cell;
    registerEntity(server, server.assertComponents(path, ["POSITION"]));
  }
  server.cleanup();
  send(2);
  const hero = assertHero(server);
  holdMove(server, ["right"]);
  replica.prediction.move(["right"]);
  replica.render(systemsFrame);
  step(server);
  send(3, 10);
  const clock = replica.world.assertByIdAndComponents(hero.MOVABLE.reference, ["REFERENCE"]);
  const before = { ...clock.REFERENCE };
  const worldClock = { ...server.metadata.gameEntity.REFERENCE };
  for (let frame = 0; frame < 20; frame++) {
    step(server);
    replica.render(FRAME);
    expect(getRenderedPosition(actor)).toEqual(hero.POSITION);
  }
  expect(hero.POSITION.x).toBeGreaterThan(3);
  expect(clock.REFERENCE).toEqual(before);
  expect(replica.world.metadata.gameEntity.REFERENCE).toEqual(worldClock);
});

it("continues an established hold for two strides without incoming frames", () => {
  const { server, replica, send, actor } = setup();
  replica.prediction.move(["right"]);
  replica.render(systemsFrame);
  walk(server, "right");
  send(2, 10);
  replica.render(300);
  expect(getRenderedPosition(actor).x).toBe(3);
  replica.render(300);
  expect(getRenderedPosition(actor).x).toBe(4);
  expect(actor.POSITION.x).toBe(2);
});

it("keeps an early confirmation from starting a second stride immediately", () => {
  const { server, replica, send, actor } = setup();
  const before = { ...actor.POSITION };
  replica.prediction.move(["right"]);
  replica.render(systemsFrame);
  expect(getRenderedPosition(actor)).toEqual({ x: 2, y: 1 });
  expect(actor.POSITION).toEqual(before);
  replica.render(60);
  expect(
    sampleMotion(getMotion(actor)!, replica.world.metadata.renderTime).x
  ).toBeGreaterThan(1);
  expect(actor.POSITION).toEqual({ x: 1, y: 1 });
  walk(server, "right", 1);
  send(2, 10);
  expect(actor.POSITION).toEqual({ x: 2, y: 1 });
  expect(getRenderedPosition(actor)).toEqual({ x: 2, y: 1 });
  expect(getMotion(actor)!.x).toBe(2);
  const hero = assertHero(replica.world);
  const reference = replica.world.assertByIdAndComponents(hero.MOVABLE.reference, ["REFERENCE"]).REFERENCE;
  // For a held direction, once the native interval elapses, the next
  // known cell can still be presented without waiting for another packet.
  replica.render(reference.tick);
  expect(actor.POSITION).toEqual({ x: 2, y: 1 });
  expect(getRenderedPosition(actor)).toEqual({ x: 3, y: 1 });
});

it.each(["wood_door", "ice"])("predicts a released step across %s before the first reply", cell => {
  const { server, replica, send, actor } = setup();
  const tile = createCell(server, { x: 2, y: 1 }, cell, "visible", false);
  for (const entity of tile.all) {
    if (entity.POSITION) registerEntity(server, server.assertComponents(entity, ["POSITION"]));
    if (entity.LOCKABLE) openDoor(server, entity);
  }
  server.cleanup();
  send(2);
  replica.prediction.move(["right"]);
  replica.render(systemsFrame);
  expect(getRenderedPosition(actor).x).toBe(2);
  replica.prediction.move([]);
  replica.render(300);
  expect(getRenderedPosition(actor).x).toBe(3);
  expect(actor.POSITION.x).toBe(1);
  const hero = assertHero(server);
  moveEntity(server, hero, { x: 2, y: 1 });
  hero.MOVABLE.momentum = "right";
  send(3, 10);
  expect(getRenderedPosition(actor).x).toBe(3);
  moveEntity(server, hero, { x: 3, y: 1 });
  hero.MOVABLE.momentum = undefined;
  send(12, 10, "moved", 3);
  replica.render(350);
  expect(getRenderedPosition(actor).x).toBe(3);
});

it("continues through consecutive ice cells and turns back while the last freeze clears", () => {
  const { server, replica, send, actor } = setup();
  const hero = assertHero(server);
  for (const x of [2, 3]) {
    const ice = createCell(server, { x, y: 1 }, "ice", "visible", false);
    registerEntity(server, server.assertComponents(ice.cell, ["POSITION"]));
  }
  server.cleanup();
  send(2);
  replica.prediction.move(["right"]);
  replica.render(systemsFrame);
  replica.render(300);
  expect(getRenderedPosition(actor).x).toBe(3);
  moveEntity(server, hero, { x: 2, y: 1 });
  hero.MOVABLE.momentum = "right";
  send(3, 10);
  replica.render(300);
  expect(getRenderedPosition(actor).x).toBe(4);
  replica.prediction.move(["left"]);
  server.metadata.elapsed += 9 * systemsFrame;
  moveEntity(server, hero, { x: 3, y: 1 });
  send(12, 10, "moved", 3);
  expect(getRenderedPosition(actor).x).toBe(4);
  replica.render(300);
  expect(getRenderedPosition(actor).x).toBe(3);
  moveEntity(server, hero, { x: 4, y: 1 });
  hero.MOVABLE.momentum = undefined;
  hero.AFFECTABLE!.freeze = 1;
  server.metadata.elapsed += 9 * systemsFrame;
  send(21, 10, "moved", 3);
  expect(getRenderedPosition(actor).x).toBe(3);
  replica.render(300);
  expect(getRenderedPosition(actor).x).toBe(2);
});

it("keeps a predicted landing when a late doorway frame confirms its direction", () => {
  const { server, replica, send, actor } = setup();
  replica.prediction.move(["right"]);
  replica.render(systemsFrame);
  replica.render(350);
  expect(getRenderedPosition(actor).x).toBe(3);
  walk(server, "right");
  assertHero(server).MOVABLE.momentum = "right";
  send(2, 10);
  expect(getRenderedPosition(actor).x).toBe(3);
});

it.each([false, true])("resumes a hold after walking through a door unless released (%s)", released => {
  const { server, replica, send, actor } = setup();
  const hero = assertHero(server);
  replica.prediction.move(["right"]);
  replica.render(systemsFrame);
  walk(server, "right");
  hero.MOVABLE.momentum = "right";
  send(2, 10);
  replica.render(300);
  // Momentum owns this turn, even when its confirmation and the next
  // held input will arrive in the same paint.
  expect(getRenderedPosition(actor).x).toBe(3);
  expect(actor.POSITION.x).toBe(2);
  if (released) replica.prediction.move([]);
  // Momentum moves the actor without generating a new input result.
  hero.MOVABLE.momentum = undefined;
  walk(server, "right");
  send(10, 10, "moved", 2);
  expect(getRenderedPosition(actor).x).toBe(3);
  replica.render(300);
  expect(getRenderedPosition(actor).x).toBe(released ? 3 : 4);
});

it("counts a doorway landing received just before the local turn as that turn", () => {
  const { server, replica, send, actor } = setup();
  const hero = assertHero(server);
  replica.prediction.move(["right"]);
  replica.render(systemsFrame);
  walk(server, "right");
  hero.MOVABLE.momentum = "right";
  send(2, 10);
  replica.render(200);
  hero.MOVABLE.momentum = undefined;
  walk(server, "right");
  send(10, 10, "moved", 2);
  replica.render(100);
  expect(getRenderedPosition(actor).x).toBe(3);
  replica.render(300);
  expect(getRenderedPosition(actor).x).toBe(4);
});

it("does not reuse a stride confirmation after unrelated authoritative motion", () => {
  const { server, replica, send, actor } = setup();
  replica.prediction.move(["right"]);
  replica.render(systemsFrame);
  replica.render(60);
  walk(server, "right", 1);
  send(2, 10);
  expect(getRenderedPosition(actor)).toEqual({ x: 2, y: 1 });

  // The host can move the hero in another system without advancing the
  // walking anchor. The confirmation still belongs to the stride into x=2.
  moveEntity(server, assertHero(server), { x: 3, y: 1 });
  send(3, 10, "moved", 2);
  expect(actor.POSITION).toEqual({ x: 3, y: 1 });
  expect(getRenderedPosition(actor)).toEqual(actor.POSITION);
});

it("keeps a coalesced walk and displacement authoritative", () => {
  const { server, replica, send, actor } = setup();
  replica.prediction.move(["right"]);
  replica.render(systemsFrame);
  replica.render(60);
  walk(server, "right", 1);
  moveEntity(server, assertHero(server), { x: 3, y: 1 });
  send(2, 10);
  expect(actor.POSITION).toEqual({ x: 3, y: 1 });
  expect(getRenderedPosition(actor)).toEqual(actor.POSITION);
});

it("does not mistake a shove during a hold for two walking turns", () => {
  const { server, replica, send, actor } = setup();
  replica.prediction.move(["right"]);
  replica.render(systemsFrame);
  walk(server, "right");
  send(2, 10);
  replica.render(300);
  walk(server, "right");
  moveEntity(server, assertHero(server), { x: 4, y: 1 });
  send(3, 11);
  expect(getRenderedPosition(actor)).toEqual(actor.POSITION);
});

it("keeps a held direction when three predicted strides arrive together", () => {
  const { server, replica, send, actor } = setup();
  replica.prediction.move(["right"]);
  for (let frame = 0; frame < 21; frame++) replica.render(systemsFrame);
  expect(getRenderedPosition(actor).x).toBe(4);
  const motion = getMotion(actor);
  walk(server, "right", 3);
  send(22, 12);
  expect(getMotion(actor)).toBe(motion);
  expect(replica.prediction.direction).toBe("right");
  for (let frame = 0; frame < 9; frame++) replica.render(systemsFrame);
  expect(getRenderedPosition(actor).x).toBe(5);
});

it("waits at the last predicted tile during a network stall and resumes a hold", () => {
  const { server, replica, send, actor } = setup();
  replica.prediction.move(["right"]);
  for (let frame = 0; frame < 70; frame++) replica.render(systemsFrame);
  expect(getRenderedPosition(actor).x).toBe(4);
  expect(actor.POSITION.x).toBe(1);
  // A queued snapshot can arrive one paint ahead of the committed frame.
  advance(server, 100);
  send(4);
  replica.prediction.applied(10, 5);
  replica.prediction.applied(11, 14);
  replica.prediction.applied(12, 23);
  replica.render(systemsFrame);
  expect(getRenderedPosition(actor).x).toBe(4);
  walk(server, "right", 3);
  advance(server, 1400);
  send(72, 12);
  for (let frame = 0; frame < 9; frame++) replica.render(systemsFrame);
  expect(getRenderedPosition(actor).x).toBe(5);
});

it("uses confirmed motion after a snap until the next input edge", () => {
  const { server, replica, send, actor } = setup();
  replica.prediction.move(["right"]);
  replica.render(systemsFrame);
  replica.render(60);
  walk(server, "right", 1);
  send(2, 10);
  walk(server, "right", 3);
  send(3, 10);
  expect(getMotion(actor)).toBeUndefined();
  replica.render(400);
  expect(actor.POSITION).toEqual({ x: 5, y: 1 });
  expect(getRenderedPosition(actor)).toEqual(actor.POSITION);
  replica.prediction.move(["left"]);
  replica.render(320);
  expect(getRenderedPosition(actor)).toEqual({ x: 4, y: 1 });
});

it("does not catch up omitted inputs on a stalled render and corrects a rejection", () => {
  const { server, replica, send, actor } = setup();
  replica.prediction.move(["right"]);
  replica.render(systemsFrame);
  replica.render(5000);
  expect(actor.POSITION).toEqual({ x: 1, y: 1 });
  expect(getRenderedPosition(actor)).toEqual(actor.POSITION);
  advance(server, 1500);
  send(2, 10, "blocked");
  expect(getRenderedPosition(actor)).toEqual(actor.POSITION);
  expect(getMotion(actor)).toBeUndefined();
});

it("keeps the hero and camera continuous when a late step arrives after reversing direction", () => {
  const { server, replica, send, actor } = setup();
  walk(server, "right", 2);
  advance(server, 350);
  send(2);
  replica.render(500);
  replica.prediction.move(["left"]);
  replica.render(60);
  const sample = () => sampleMotion(getMotion(actor)!, replica.world.metadata.renderTime).x;
  expect(sample()).toBeLessThan(3);
  walk(server, "right", 1);
  replica.render(server.metadata.elapsed - replica.world.metadata.renderTime);
  const before = sample();
  const camera = getCameraMotion(replica.world)!;
  const beforeCamera = sampleMotion(camera, replica.world.metadata.renderTime);
  send(3, 9);
  expect(actor.POSITION.x).toBe(4);
  expect(getMotion(actor)).toBeDefined();
  expect(sample()).toBeCloseTo(before);
  expect(getCameraMotion(replica.world)).toBe(camera);
  expect(sampleMotion(camera, replica.world.metadata.renderTime).x).toBeCloseTo(beforeCamera.x);
});

it("limits two confirmations between paints to the normal initial walking speed", () => {
  const { server, replica, send, actor } = setup();
  const x = actor.POSITION.x;
  replica.prediction.move(["right"]);
  // A ready press starts at admission. Compare both springs at age 16 ms.
  replica.render(0);
  const { renderTime: start } = replica.world.metadata;
  const position = () => sampleMotion(getMotion(actor)!, start + 16).x;
  const stride = position() - x;
  walk(server, "right");
  send(2, 10);
  walk(server, "right");
  send(10, 10);
  expect(getRenderedPosition(actor).x).toBe(x + 2);
  expect(position() - x).toBeLessThanOrEqual(stride * 1.1);
  replica.prediction.move([]);
  replica.render(600);
  expect(sampleMotion(getMotion(actor)!, start + 600).x).toBeCloseTo(x + 2);
});

it("eases a two-cell conflict at walking speed and restores the normal spring", () => {
  const { server, replica, send, actor } = setup();
  replica.prediction.move(["right"]);
  replica.render(systemsFrame);
  const position = () => sampleMotion(getMotion(actor)!, replica.world.metadata.renderTime).x;
  replica.render(16);
  const stride = position() - 1;
  replica.render(230);
  const before = position();
  moveEntity(server, assertHero(server), { x: 0, y: 1 });
  replica.prediction.move([]);
  send(2, 10);
  expect(position()).toBeCloseTo(before);
  replica.render(16);
  expect(before - position()).toBeLessThanOrEqual(stride * 1.1);
  replica.render(600);
  expect(position()).toBeCloseTo(0);
  replica.prediction.move(["right"]);
  replica.render(systemsFrame);
  replica.render(16);
  expect(position()).toBeCloseTo(stride);
});

it.each([1, 2])("keeps a released stride when the host confirms the first %i steps", count => {
  const { replica, server, send, actor } = setup();
  const camera = getCameraMotion(replica.world)!;
  replica.prediction.move(["right"]);
  replica.render(systemsFrame);
  for (let i = 0; i < count; i++) replica.render(300);
  replica.prediction.move([]);
  const target = camera.x;
  const started = getMotion(actor)!.startedAt;
  expect(getRenderedPosition(actor).x).toBe(2 + count);
  walk(server, "right", count);
  send(count * 9, 9 + count);
  expect(actor.POSITION.x).toBe(1 + count);
  expect(getRenderedPosition(actor).x).toBe(2 + count);
  expect(camera.x).toBe(target);
  replica.render(90);
  walk(server, "right");
  const released = count * 9 + 10;
  replica.prediction.applied(10 + count, released);
  send(released, 10 + count, "moved", released - 1);
  expect(actor.POSITION.x).toBe(2 + count);
  expect(getMotion(actor)!.startedAt).toBe(started);
  expect(camera.x).toBe(target);
});

it("does not step from a cancelled swipe when a second swipe is in flight", () => {
  const { replica, server, send, actor } = setup();
  replica.prediction.move(["right"]);
  replica.render(systemsFrame);
  replica.render(50);
  replica.prediction.move([]);
  walk(server, "right");
  replica.prediction.applied(11, 3);
  send(3, 10, "moved", 2);
  const camera = getCameraMotion(replica.world)!;
  const target = camera.x;
  const vertical = camera.y;
  replica.prediction.move(["down"]);
  replica.render(50);
  replica.prediction.move([]);
  replica.render(200);
  replica.prediction.move(["right"]);
  replica.render(systemsFrame);
  replica.render(50);
  replica.prediction.move([]);
  send(4, 10, "moved", 2);
  expect(getRenderedPosition(actor)).toEqual({ x: 3, y: 1 });
  expect(camera.x).toBeGreaterThan(target);
  for (let frame = 0; frame < 6; frame++) {
    replica.render(FRAME / 2);
    const { renderTime: time } = replica.world.metadata;
    expect(sampleMotion(getMotion(actor)!, time).y).toBeCloseTo(1);
    expect(sampleMotion(camera, time).y).toBeCloseTo(vertical);
  }
  walk(server, "right");
  send(12, 11);
  expect(getRenderedPosition(actor)).toEqual(actor.POSITION);
});

it("keeps a released step continuous when its matching position arrives within one world tick", () => {
  const { replica, server, send, actor } = setup();
  replica.prediction.move(["right"]);
  replica.render(systemsFrame);
  replica.render(30);
  replica.prediction.move([]);
  replica.render(290);
  expect(getRenderedPosition(actor)).toEqual({ x: 2, y: 1 });
  const { renderTime } = replica.world.metadata;
  const camera = getCameraMotion(replica.world)!;
  const before = sampleMotion(camera, renderTime).x;
  walk(server, "right", 1);
  send(2, 10);
  expect(actor.POSITION).toEqual({ x: 2, y: 1 });
  expect(sampleMotion(getCameraMotion(replica.world)!, renderTime).x).toBeCloseTo(before);
  replica.render(350);
  expect(getRenderedPosition(actor)).toEqual(actor.POSITION);
});

it("keeps a released preview when most of the missed draw was before keyup", () => {
  let now = 0;
  const { replica, actor } = setup(() => now);
  replica.prediction.move(["right"]);
  replica.render(systemsFrame);
  now = 30;
  replica.render(30);

  now = 425;
  replica.prediction.move([]);
  now = 430;
  replica.render(400);
  expect(actor.POSITION).toEqual({ x: 1, y: 1 });
  expect(getRenderedPosition(actor)).toEqual({ x: 2, y: 1 });
});

it("keeps the last received stride while the host catches up after a stall", () => {
  let now = 0;
  const { server, replica, send, actor } = setup(() => now);
  replica.prediction.move(["right"]);
  replica.render(systemsFrame);
  for (let i = 0; i < 2; i++) {
    now += 300;
    replica.render(300);
  }
  replica.prediction.move([]);
  expect(getRenderedPosition(actor).x).toBe(4);

  now += 745;
  for (const seq of [10, 11, 12]) replica.prediction.assigned(seq, 2);
  replica.prediction.applied(10, 2);
  replica.prediction.applied(11, 3);
  walk(server, "right", 2);
  send(3, 11);
  now += 282;
  replica.render(16);
  expect(actor.POSITION.x).toBe(3);
  expect(getRenderedPosition(actor).x).toBe(4);
  expect(getCameraMotion(replica.world)?.x).toBe(4);

  now += 53;
  replica.prediction.applied(12, 4);
  replica.render(16);
  walk(server, "right");
  send(4, 12);
  expect(actor.POSITION.x).toBe(4);
  expect(getRenderedPosition(actor).x).toBe(4);
});

it.each([0, 745])("expires a step one second after its last progress at %i ms", receipt => {
  let now = 0;
  const { replica, actor } = setup(() => now);
  replica.prediction.move(["right"]);
  replica.render(systemsFrame);
  now = 30;
  replica.render(30);
  replica.prediction.move([]);

  if (receipt) {
    now = receipt;
    replica.prediction.assigned(10, 2);
  }
  const deadline = receipt + 1000;
  now = deadline - 1;
  replica.render(16);
  expect(getRenderedPosition(actor)).toEqual({ x: 2, y: 1 });
  now = deadline;
  replica.render(1);
  expect(getRenderedPosition(actor)).toEqual(actor.POSITION);
});

it("settles both hero and camera if an unconfirmed release starts correcting just before the render cap", () => {
  let now = 0;
  const { replica, actor } = setup(() => now);
  const { world } = replica;
  const camera = () => sampleMotion(getCameraMotion(world)!, world.metadata.renderTime).x;
  const hero = () => {
    const motion = getMotion(actor);
    return motion ? sampleMotion(motion, world.metadata.renderTime).x : actor.POSITION.x;
  };
  const confirmedCamera = camera();
  replica.prediction.move(["right"]);
  replica.render(systemsFrame);
  replica.prediction.move([]);
  now += 616;
  replica.render(616);
  now += 1000;
  replica.render(350);
  expect(hero()).toBeGreaterThan(actor.POSITION.x);
  expect(camera()).toBeGreaterThan(confirmedCamera);
  replica.render(1);
  expect(hero()).toBeCloseTo(actor.POSITION.x);
  expect(camera()).toBeCloseTo(confirmedCamera);
});

it.each(["release then block", "block then release", "release, block, then clear"])(
  "settles a blocked step just before the render cap: %s", (order) => {
    const { replica, send, actor } = setup();
    const { world } = replica;
    const camera = () => sampleMotion(getCameraMotion(world)!, world.metadata.renderTime).x;
    const confirmedCamera = camera();
    replica.prediction.move(["right"]);
    replica.render(systemsFrame);
    replica.render(949 - systemsFrame);
    if (order !== "block then release") replica.prediction.move([]);
    send(2, 10, "blocked");
    if (order === "block then release") replica.prediction.move([]);
    if (order === "release, block, then clear") replica.prediction.clear();
    expect(getRenderedPosition(actor)).toEqual(actor.POSITION);
    replica.render(51);
    const motion = getMotion(actor);
    expect(motion ? sampleMotion(motion, world.metadata.renderTime).x : actor.POSITION.x)
      .toBeCloseTo(actor.POSITION.x);
    expect(camera()).toBeCloseTo(confirmedCamera);
  }
);

it.each([false, true])("keeps a later authoritative step smooth after release (old correction settled: %s)", (settled) => {
  let now = 0;
  const { replica, server, send, actor } = setup(() => now);
  const { world } = replica;
  const camera = () => sampleMotion(getCameraMotion(world)!, world.metadata.renderTime).x;
  replica.prediction.move(["right"]);
  replica.render(systemsFrame);
  replica.render(30);
  replica.prediction.move([]);
  now += 1000;
  replica.render(350);
  if (settled) {
    advance(server, 3000);
    send(2);
    replica.render(2680);
  } else {
    replica.render(519);
  }
  expect(Math.abs(camera() - 1) < 0.005).toBe(settled);
  // Time the new position so its animation is still in flight at the cap.
  const untilCap = server.metadata.elapsed + 1000 - world.metadata.renderTime;
  replica.render(untilCap - 60);
  moveEntity(server, assertHero(server), { x: 2, y: 1 });
  send(3, 10);
  const spring = getCameraMotion(world)!;
  replica.render(59);
  const before = camera();
  replica.render(1);
  expect(actor.POSITION.x).toBe(2);
  expect(getCameraMotion(world)).toBe(spring);
  expect(camera()).toBeCloseTo(before, 2);
});

it("does not predict into unknown cells or through known walls", () => {
  const { replica, actor } = setup();
  replica.world.metadata.gameEntity.LEVEL.initialized[2][1] = false;
  replica.prediction.move(["right"]);
  replica.render(systemsFrame);
  expect(getRenderedPosition(actor)).toEqual(actor.POSITION);
  replica.world.metadata.gameEntity.LEVEL.initialized[2][1] = true;
  actor.POSITION.x = 5;
  replica.prediction.move(["right"]);
  replica.render(systemsFrame);
  expect(getRenderedPosition(actor)).toEqual(actor.POSITION);
});

it("previews boarding and restores the rider when another passenger wins", () => {
  const { server, replica, send, actor } = setup();
  const boat = createCell(server, { x: 2, y: 1 }, "boat", "visible").cell!;
  registerEntity(server, boat);
  const id = server.getEntityId(boat);
  assertHero(server).ACTIONABLE!.mount = id;
  send(2);
  const reject = replica.prediction.action("interact", 8);
  expect(getRenderedPosition(actor)).toEqual(boat.POSITION);
  expect(actor.POSITION).toEqual({ x: 1, y: 1 });
  expect(actor.PLAYER?.mount).toBeUndefined();
  reject?.(true);
  expect(getRenderedPosition(actor)).toEqual(actor.POSITION);
});

it("retires an outstanding footstep when the server confirms boarding in place", () => {
  const { server, replica, send, actor } = setup();
  const hero = assertHero(server);
  replica.prediction.move(["right"]);
  replica.render(systemsFrame);
  expect(getRenderedPosition(actor)).toEqual({ x: 2, y: 1 });

  const boat = createCell(server, hero.POSITION, "boat", "visible").cell!;
  mountVessel(server, hero, boat);
  expect(hero.POSITION).toEqual({ x: 1, y: 1 });
  // Boarding arrives without a new movement attempt for the pending edge.
  send(2);

  expect(actor.PLAYER?.mount).toBe(server.getEntityId(boat));
  expect(actor.POSITION).toEqual(hero.POSITION);
  expect(getRenderedPosition(actor)).toEqual(hero.POSITION);
});

it("clears movement on pause and keeps the caster still without spending stats", () => {
  const { replica, actor } = setup();
  replica.prediction.move(["right"]);
  replica.render(systemsFrame);
  replica.prediction.clear();
  expect(getRenderedPosition(actor)).toEqual(actor.POSITION);
  actor.PLAYER!.mount = 123;
  replica.prediction.move(["right"]);
  replica.render(systemsFrame);
  expect(getRenderedPosition(actor)).toEqual(actor.POSITION);
  actor.PLAYER!.mount = undefined;
  actor.ACTIONABLE.spell = 123;
  const before = createSnapshot(replica.world);
  replica.prediction.action("spell", 3);
  expect(getBumpMotion(actor)).toBeUndefined();
  expect(createSnapshot(replica.world)).toEqual(before);
});

it("retires a refused step without dropping the newer held direction", () => {
  const { server, replica, send, actor } = setup();
  replica.prediction.move(["down"]);
  replica.render(systemsFrame);
  replica.prediction.move(["right"]);
  replica.render(300);
  replica.prediction.rejected(10);
  expect(getRenderedPosition(actor)).toEqual({ x: 2, y: 1 });
  walk(server, "right", 1);
  send(2, 11);
  replica.render(310);
  expect(getRenderedPosition(actor)).toEqual({ x: 3, y: 1 });
});

it.each([
  // Initial cell, direction, input update, expected player cell and hits.
  [2, "right", 2, 1, 1],
  [2, "right", 3, 1, 1],
  [2, "right", 4, 2, 0],
  [3, "left", 2, 2, 0],
  [3, "left", 3, 1, 0],
  [3, "left", 4, 1, 1],
] as const)("matches a prism at x=%i moving %s on update 3 when input reaches update %i",
  (x, facing, update, end, hits) => {
    const { server, replica, send, actor } = setup();
    const hero = assertHero(server);
    giveItems(server, hero, [{ weapon: "sword", material: "wood", amount: 1 }]);
    const mob = createCell(server, { x, y: 1 }, "prism", "visible", false).cell!;
    registerEntity(server, mob);
    mob.BEHAVIOUR!.patterns = mob.BEHAVIOUR!.patterns.filter(p => p.name !== "wait");
    mob.ORIENTABLE!.facing = facing;
    const clock = server.metadata.gameEntity.REFERENCE;
    clock.delta = clock.tick - 2.5 * FRAME;
    send(2);
    const target = replica.world.assertByIdAndComponents(server.getEntityId(mob), ["POSITION", "STATS"]);
    const time = server.metadata.elapsed;
    replica.prediction.move(["right"]);
    replica.render(FRAME, 0, { time, arrival: time + (update - 0.5) * FRAME, margin: 0 });
    expect(getRenderedPosition(actor).x).toBe(end);
    expect(!!getSequence(replica.world, actor, "melee")).toBe(!!hits);
    expect(predictedHealth.has(target)).toBe(x === 2 && update <= 3);
    expect(target.POSITION.x).toBe(x);
    expect(actor.POSITION.x).toBe(1);
    step(server, update - 1);
    holdMove(server, ["right"]);
    step(server);
    expect(hero.POSITION.x).toBe(end);
    expect(hero.MELEE?.hits).toBe(hits);
    replica.prediction.applied(10, update + 2);
    send(update + 2, 10, hits ? "blocked" : "moved");
    expect(getRenderedPosition(actor)).toEqual(hero.POSITION);
    expect(predictedHealth.has(target)).toBe(false);
  });

it("corrects a swing to a walk when the receipt places it after the visible turn", () => {
  const { server, replica, send, actor } = setup();
  giveItems(server, assertHero(server), [{ weapon: "sword", material: "wood", amount: 1 }]);
  const mob = createCell(server, { x: 2, y: 1 }, "prism", "visible", false).cell!;
  registerEntity(server, mob);
  mob.BEHAVIOUR!.patterns = mob.BEHAVIOUR!.patterns.filter(p => p.name !== "wait");
  mob.ORIENTABLE!.facing = "right";
  const clock = server.metadata.gameEntity.REFERENCE;
  clock.delta = clock.tick - 2.5 * FRAME;
  send(2);
  const time = server.metadata.elapsed;
  replica.prediction.move(["right"]);
  replica.render(FRAME, 0, { time, arrival: time + 3 * FRAME, margin: 24 });
  expect(getSequence(replica.world, actor, "melee")).toBeDefined();
  expect(predictedHealth.has(replica.world.assertById(server.getEntityId(mob)))).toBe(false);
  replica.prediction.assigned(10, time + 3 * FRAME);
  expect(getSequence(replica.world, actor, "melee")).toBeUndefined();
  expect(getRenderedPosition(actor).x).toBe(2);
  replica.prediction.rejected(10);
  expect(getRenderedPosition(actor).x).toBe(1);
});

it("accounts for player cooldown and earlier queued steps before predicting a contact turn", () => {
  const { server, replica, send } = setup();
  const hero = assertHero(server);
  const ref = server.assertByIdAndComponents(hero.MOVABLE.reference, ["REFERENCE"]).REFERENCE;
  const game = server.metadata.gameEntity.REFERENCE;
  game.delta = game.tick - 2.5 * FRAME;
  ref.delta = ref.tick - 3.5 * FRAME;
  send(2);
  const time = server.metadata.elapsed;
  const entry = { arrival: { early: time, late: time } };
  expect(stepWindow(replica.world, time, [entry])?.moved).toBe(true);
  const steering = createSteering(replica.world);
  steering.move(["right"], 3 * FRAME);
  expect(steering.sample(FRAME)).toEqual(["right"]);
  expect(ref.delta).toBeCloseTo(ref.tick - 3.5 * FRAME);
  ref.delta = ref.tick;
  send(3);
  expect(stepWindow(replica.world, time, [entry])?.turns).toBe(0);
  expect(stepWindow(replica.world, time, [entry, entry])?.moved).toBe(true);
});

it.each([0, 1])("uses synchronized world time across a late paint and respects a prism wait of %i", wait => {
  const { server, replica, send } = setup();
  const mob = createCell(server, { x: 2, y: 1 }, "prism", "visible", false).cell!;
  registerEntity(server, mob);
  mob.ORIENTABLE!.facing = "right";
  mob.BEHAVIOUR!.patterns = [{ name: "wait", memory: { ticks: wait } }, { name: "prism", memory: {} }];
  const clock = server.metadata.gameEntity.REFERENCE;
  clock.delta = clock.tick - 2.5 * FRAME;
  send(2);
  const target = replica.world.assertByIdAndComponents(server.getEntityId(mob), ["POSITION"]);
  const time = server.metadata.elapsed;
  const render = (frames: number) => replica.render(1, 0, {
    time: time + frames * FRAME, arrival: time + (frames + 1) * FRAME, margin: 12,
  });
  const generation = replica.world.metadata.gameEntity.RENDERABLE.generation;
  render(2.5 - 0.001 / FRAME);
  expect(displayTurn(replica.world)).toBe(generation);
  expect(getRenderedPosition(target).x).toBe(2);
  render(2.5);
  expect(displayTurn(replica.world)).toBe(generation + 1);
  expect(replica.world.metadata.gameEntity.RENDERABLE.generation).toBe(generation);
  expect(getRenderedPosition(target).x).toBe(wait ? 2 : 3);
  expect(target.POSITION.x).toBe(2);
  step(server, 3);
  expect(mob.POSITION!.x).toBe(wait ? 2 : 3);
  send(5);
  expect(getRenderedPosition(target)).toBe(target.POSITION);
  expect(target.POSITION).toEqual(mob.POSITION);
});

it.each([false, true])("matches an adjacent orb before impact when stationary is %s", stationary => {
  const { server, replica, send, actor } = setup();
  const hero = assertHero(server);
  giveItems(server, hero, [{ weapon: "sword", material: "wood", amount: 1 }]);
  const unit = createCell(server, { x: 2, y: 1 }, "orb", "visible", false).cell!;
  registerEntity(server, unit);
  unit.BEHAVIOUR!.patterns = [{ name: "orb", memory: { stationary } }];
  unit.ORIENTABLE!.facing = undefined;
  const clock = server.metadata.gameEntity.REFERENCE;
  clock.delta = clock.tick - FRAME / 2;
  send(2);
  const time = server.metadata.elapsed;
  replica.prediction.move(["right"]);
  replica.render(FRAME, 0, { time, arrival: time + 1.5 * FRAME, margin: 12 });
  step(server);
  holdMove(server, ["right"]);
  step(server);
  expect(hero.POSITION.x).toBe(stationary ? 1 : 2);
  expect(getRenderedPosition(actor)).toEqual(hero.POSITION);
  expect(!!getSequence(replica.world, actor, "melee")).toBe(stationary);
});

it.each(["dummy", "orb", "banditKnight", "fairy", "tumbleweed"] as const)("checks the next %s turn before entering its neighboring cell", type => {
  const { server, replica, send, actor } = setup();
  const unit = createCell(server, { x: 3, y: 1 }, type, "visible", false).cell!;
  registerEntity(server, unit);
  unit.BEHAVIOUR!.patterns = unit.BEHAVIOUR!.patterns.filter(p => p.name !== "wait");
  unit.ORIENTABLE!.facing = "right";
  const pattern = unit.BEHAVIOUR!.patterns[0];
  if (pattern.name === "tumbleweed") {
    pattern.memory.hidden = true;
    unit.FOG!.visibility = "hidden";
  }
  const clock = server.metadata.gameEntity.REFERENCE;
  clock.delta = clock.tick - FRAME / 2;
  send(2);
  const time = server.metadata.elapsed;
  replica.prediction.move(["right"]);
  replica.render(FRAME, 0, { time, arrival: time + FRAME, margin: 12 });
  const expected = type === "tumbleweed" ? 1 : 2;
  expect(getRenderedPosition(actor).x).toBe(expected);
  step(server);
  holdMove(server, ["right"]);
  step(server);
  expect(assertHero(server).POSITION.x).toBe(expected);
  expect(type === "fairy" ? [3, 4] : [expected + 1]).toContain(unit.POSITION!.x);
});

it("keeps the approach tentative when a fairy is following an escape path", () => {
  const { server, replica, send, actor } = setup();
  const fairy = createCell(server, { x: 3, y: 1 }, "fairy", "visible", false).cell!;
  registerEntity(server, fairy);
  fairy.BEHAVIOUR!.patterns = [{ name: "fairy", memory: { escape: [{ x: 2, y: 1 }] } }];
  const clock = server.metadata.gameEntity.REFERENCE;
  clock.delta = clock.tick - FRAME / 2;
  send(2);
  const time = server.metadata.elapsed;
  replica.prediction.move(["right"]);
  replica.render(FRAME, 0, { time, arrival: time + FRAME, margin: 12 });
  expect(getRenderedPosition(actor).x).toBe(1);
  step(server);
  expect(fairy.POSITION!.x).toBe(2);
});

it("anticipates a waiting neighbor staying out of the landing cell", () => {
  const { server, replica, send, actor } = setup();
  const mob = createCell(server, { x: 3, y: 1 }, "prism", "visible", false).cell!;
  registerEntity(server, mob);
  mob.ORIENTABLE!.facing = "left";
  const clock = server.metadata.gameEntity.REFERENCE;
  clock.delta = clock.tick - 1.5 * FRAME;
  send(2);
  const time = server.metadata.elapsed;
  replica.prediction.move(["right"]);
  replica.render(FRAME, 0, { time, arrival: time + 2.5 * FRAME, margin: 12 });
  expect(getRenderedPosition(actor).x).toBe(2);
  step(server, 2);
  holdMove(server, ["right"]);
  step(server);
  expect(assertHero(server).POSITION.x).toBe(2);
  expect(mob.POSITION!.x).toBe(3);
});

it("starts a facing prism's sword on its scheduled turn, even if the paint clock lags", () => {
  const { server, replica, send, actor } = setup();
  const mob = createCell(server, { x: 2, y: 1 }, "prism", "visible", false).cell!;
  registerEntity(server, mob);
  mob.BEHAVIOUR!.patterns = [{ name: "prism", memory: {} }];
  mob.ORIENTABLE!.facing = "left";
  assertHero(server).STATS.hp = 30;
  const clock = server.metadata.gameEntity.REFERENCE;
  clock.delta = clock.tick - 2.5 * FRAME;
  send(2);
  const time = server.metadata.elapsed;
  replica.render(1, 0, { time: time + 2 * FRAME, arrival: time + 3 * FRAME, margin: 12 });
  expect(predictedHealth.has(actor)).toBe(false);
  replica.render(1, 0, { time: time + 3 * FRAME, arrival: time + 4 * FRAME, margin: 12 });
  const expected = predictedHealth.get(actor);
  expect(expected).toBeLessThan(30);
  step(server, 3);
  expect(assertHero(server).STATS.hp).toBe(expected);
  send(5);
  expect(predictedHealth.has(actor)).toBe(false);
});

it("uses the occupied boat's confirmed phase to cross a turn between paints", () => {
  const server = createAreaWorld("|  ≈≈≈≈≈≈ |\n| ♀≈≈≈≈≈≈ |\n|  ≈≈≈≈≈≈ |", { size: 32 });
  step(server, 15);
  const hero = assertHero(server);
  const id = server.getEntityId(hero);
  const boat = server.assertComponents(
    createCell(server, { x: 2, y: 1 }, "boat", "visible", false).cell,
    ["MOUNTABLE", "MOVABLE", "POSITION"]
  );
  registerEntity(server, boat);
  mountVessel(server, hero, boat);
  const clock = server.assertByIdAndComponents(boat.MOVABLE.reference, ["REFERENCE"]).REFERENCE;
  Object.assign(clock, { suspended: false, suspensionCounter: -1, delta: clock.tick - 1.5 * FRAME });
  boat.MOVABLE.orientations = ["right"];
  const replica = createReplica(undefined, () => 10);
  replica.world.metadata.localPlayerId = id;
  const send = (sequence: number) => replica.receive({
    sequence, serverTime: server.metadata.elapsed,
    motion: { axisSeq: 10, tick: sequence, nativeRef: 1, result: "idle" },
    snapshot: createSnapshot(server, selectNetworkView(server, id)),
  });
  send(1);
  const rider = replica.world.assertByIdAndComponents(id, ["POSITION"]);
  const vessel = replica.world.assertByIdAndComponents(server.getEntityId(boat), ["POSITION"]);
  expect(replica.world.assertById(boat.MOVABLE.reference).REFERENCE).toEqual(clock);
  replica.prediction.move(["right"]);
  replica.render(FRAME);
  step(server);
  send(2);
  const time = server.metadata.elapsed + FRAME;
  replica.render(1, 0, { time, arrival: time + FRAME, margin: 9 });
  step(server);
  expect(boat.POSITION.x).toBe(3);
  expect(getRenderedPosition(vessel)).toEqual(boat.POSITION);
  expect(getRenderedPosition(rider)).toEqual(hero.POSITION);
  expect(rider.POSITION.x).toBe(2);
  send(3);
  expect(getRenderedPosition(rider)).toEqual(hero.POSITION);
});

it("waits for evidence of contact when a stall spans two independent mob turns", () => {
  const { server, replica, send, actor } = setup();
  giveItems(server, assertHero(server), [{ weapon: "sword", material: "wood", amount: 1 }]);
  const mob = createCell(server, { x: 2, y: 1 }, "prism", "visible", false).cell!;
  registerEntity(server, mob);
  const clock = server.metadata.gameEntity.REFERENCE;
  clock.delta = clock.tick - FRAME;
  send(2);
  const time = server.metadata.elapsed;
  replica.prediction.move(["right"]);
  replica.render(FRAME, 0, { time, arrival: time + clock.tick + 2 * FRAME, margin: 0 });
  expect(getSequence(replica.world, actor, "melee")).toBeUndefined();
  replica.prediction.assigned(10, time);
  expect(getSequence(replica.world, actor, "melee")).toBeDefined();
});
