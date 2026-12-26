import {
  advance,
  assertHero,
  createAreaWorld,
  FRAME,
  holdMove,
  step,
  walk,
} from "../../testing/harness";
import { createCell } from "../../bindings/creation";
import { createSnapshot } from "../snapshot";
import { selectNetworkView } from "./interest";
import { mountVessel } from "../systems/vessel";
import { moveEntity, registerEntity } from "../systems/map";
import { actorTick, axesLeaseMs, worldTickMs } from "./axes";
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
  const replica = createReplica(now);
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

it("keeps the first stride through rapid direction changes until the host samples the turn", () => {
  const { server, replica, send, actor } = setup();
  const camera = getCameraMotion(replica.world)!;
  replica.prediction.move(["right"], 10);
  const target = camera.x;
  for (let i = 0; i < 5; i++) {
    replica.render(50);
    replica.prediction.move([i % 2 ? "right" : "left"], 11 + i);
    expect(getRenderedPosition(actor).x).toBe(2);
    expect(camera.x).toBe(target);
  }
  replica.render(100);
  expect(getRenderedPosition(actor).x).toBe(2);
  const before = getMotion(actor)!.startedAt;
  // The host has only consumed the first rightward stride.
  walk(server, "right", 1);
  send(2, 10);
  expect(actor.POSITION.x).toBe(2);
  expect(getRenderedPosition(actor).x).toBe(2);
  expect(getMotion(actor)!.startedAt).toBe(before);
  expect(camera.x).toBe(target);
  walk(server, "left");
  send(10, 15);
  expect(getRenderedPosition(actor).x).toBe(1);
  replica.prediction.move(["right"], 16);
  walk(server, "right");
  send(19, 16);
  expect(getRenderedPosition(actor).x).toBe(2);
});

it("waits for the sampled direction when keys alternate across a stride boundary", () => {
  const { server, replica, send, actor } = setup();
  replica.prediction.move(["right"], 10);
  for (let i = 0; i < 9; i++) {
    replica.render(27);
    replica.prediction.move([i % 2 ? "right" : "left"], 11 + i);
  }
  replica.render(30);
  expect(getRenderedPosition(actor).x).toBe(2);
  walk(server, "right");
  send(2, 10);
  expect(getRenderedPosition(actor).x).toBe(2);
  // A second stride cannot start from a guess about the first one.
  replica.render(300);
  expect(getRenderedPosition(actor).x).toBe(2);
  // The host sampled right just before the last left edge.
  walk(server, "right");
  for (let i = 11; i <= 18; i++) replica.prediction.applied(i, 10);
  send(10, 18);
  expect(actor.POSITION.x).toBe(3);
  expect(getRenderedPosition(actor).x).toBe(3);
  walk(server, "left");
  send(19, 19);
  expect(getRenderedPosition(actor).x).toBe(2);
  replica.render(300);
  expect(getRenderedPosition(actor).x).toBe(1);
});

it("does not turn a delayed input acknowledgment into extra elapsed movement", () => {
  const { server, replica, send, actor } = setup();
  replica.prediction.move(["right"], 10);
  walk(server, "right");
  send(2, 10);
  replica.render(50);
  replica.prediction.move(["left"], 11);
  // One more right stride completed before the delayed left press arrived.
  walk(server, "right");
  replica.render(360);
  send(10, 10);
  expect(getRenderedPosition(actor).x).toBe(3);
  replica.prediction.applied(11, 11);
  send(11, 10, "moved", 10);
  expect(getRenderedPosition(actor).x).toBe(3);
  replica.render(190);
  expect(getRenderedPosition(actor).x).toBe(3);
  walk(server, "left");
  send(19, 11);
  expect(getRenderedPosition(actor).x).toBe(2);
});

it("keeps a held stride ahead of two coalesced confirmations of the same input", () => {
  const { server, replica, send, actor } = setup();
  replica.prediction.move(["right"], 10);
  walk(server, "right");
  send(2, 10);
  replica.render(300);
  replica.render(300);
  replica.render(300);
  expect(getRenderedPosition(actor).x).toBe(5);
  walk(server, "right", 2);
  send(18, 10);
  expect(actor.POSITION.x).toBe(4);
  expect(getRenderedPosition(actor).x).toBe(5);
});

it.each(["spell", "skill", "use", "interact"] as const)(
  "reserves one walking turn for %s even across an older confirmation",
  kind => {
    const { server, replica, send, actor } = setup();
    replica.prediction.move(["right"], 10);
    replica.render(100);
    replica.prediction.action(kind, 11);
    replica.render(210);
    expect(getRenderedPosition(actor).x).toBe(2);
    walk(server, "right", 1);
    send(2, 10);
    expect(getRenderedPosition(actor).x).toBe(2);
    replica.render(300);
    expect(getRenderedPosition(actor).x).toBe(2);
    replica.render(300);
    expect(getRenderedPosition(actor).x).toBe(3);
  }
);

it("accounts for casting just before moving, even over an unrelated state frame", () => {
  const { replica, send, actor } = setup();
  replica.prediction.action("spell", 10);
  replica.render(25);
  send(2);
  replica.prediction.move(["right"], 11);
  expect(getRenderedPosition(actor).x).toBe(1);
  replica.render(300);
  expect(getRenderedPosition(actor).x).toBe(2);
});

it("retires the cast on its confirmed tick before a new hold", () => {
  const { replica, send, actor } = setup();
  replica.prediction.action("spell", 10);
  replica.prediction.applied(10, 2);
  send(2);
  replica.prediction.move(["right"], 11);
  expect(getRenderedPosition(actor).x).toBe(2);
});

it("returns a refused action turn to the held direction", () => {
  const { server, replica, send, actor } = setup();
  replica.prediction.move(["right"], 10);
  walk(server, "right");
  send(2, 10);
  replica.prediction.action("spell", 11);
  replica.prediction.rejected(11);
  replica.render(310);
  expect(getRenderedPosition(actor).x).toBe(3);
});

it("reserves consecutive action turns independently of the bump animation", () => {
  const { server, replica, send, actor } = setup();
  replica.prediction.move(["right"], 10);
  walk(server, "right");
  send(2, 10);
  replica.prediction.action("spell", 11);
  replica.prediction.action("skill", 12);
  replica.render(610);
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
  replica.prediction.move(["right"], 10);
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
  replica.prediction.move(["right"], 10);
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
  const before = createSnapshot(replica.world);
  replica.prediction.move(["right"], 10);
  expect(getRenderedPosition(actor)).toEqual({ x: 2, y: 1 });
  expect(createSnapshot(replica.world)).toEqual(before);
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

it("keeps a predicted landing when a late doorway frame confirms its direction", () => {
  const { server, replica, send, actor } = setup();
  replica.prediction.move(["right"], 10);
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
  replica.prediction.move(["right"], 10);
  walk(server, "right");
  hero.MOVABLE.momentum = "right";
  send(2, 10);
  replica.render(300);
  expect(getRenderedPosition(actor).x).toBe(2);
  if (released) replica.prediction.move([], 11);
  // Momentum moves the actor without generating a new input result.
  hero.MOVABLE.momentum = undefined;
  walk(server, "right");
  send(10, 10, "moved", 2);
  expect(getRenderedPosition(actor).x).toBe(3);
  replica.render(300);
  expect(getRenderedPosition(actor).x).toBe(released ? 3 : 4);
});

it("does not reuse a stride confirmation after unrelated authoritative motion", () => {
  const { server, replica, send, actor } = setup();
  replica.prediction.move(["right"], 10);
  replica.render(60);
  walk(server, "right", 1);
  send(2, 10);
  expect(getRenderedPosition(actor)).toEqual({ x: 2, y: 1 });

  // The host can move the hero in another system without advancing the
  // walking anchor. The confirmation still belongs to the stride into x=2.
  moveEntity(server, assertHero(server), { x: 3, y: 1 });
  send(3, 10, "moved", 2);
  replica.render(400);
  expect(actor.POSITION).toEqual({ x: 3, y: 1 });
  expect(getRenderedPosition(actor)).toEqual(actor.POSITION);
});

it("keeps a coalesced walk and displacement authoritative", () => {
  const { server, replica, send, actor } = setup();
  replica.prediction.move(["right"], 10);
  replica.render(60);
  walk(server, "right", 1);
  moveEntity(server, assertHero(server), { x: 3, y: 1 });
  send(2, 10);
  replica.render(400);
  expect(actor.POSITION).toEqual({ x: 3, y: 1 });
  expect(getRenderedPosition(actor)).toEqual(actor.POSITION);
});

it("does not mistake a shove during a hold for two walking turns", () => {
  const { server, replica, send, actor } = setup();
  replica.prediction.move(["right"], 10);
  walk(server, "right");
  send(2, 10);
  replica.render(300);
  walk(server, "right");
  moveEntity(server, assertHero(server), { x: 4, y: 1 });
  send(3, 10);
  replica.render(300);
  expect(getRenderedPosition(actor)).toEqual(actor.POSITION);
});

it("uses confirmed motion after a snap until the next input edge", () => {
  const { server, replica, send, actor } = setup();
  replica.prediction.move(["right"], 10);
  replica.render(60);
  walk(server, "right", 1);
  send(2, 10);
  walk(server, "right", 3);
  send(3, 10);
  expect(getMotion(actor)).toBeUndefined();
  replica.render(400);
  expect(actor.POSITION).toEqual({ x: 5, y: 1 });
  expect(getRenderedPosition(actor)).toEqual(actor.POSITION);
  replica.prediction.move(["left"], 11);
  expect(getRenderedPosition(actor)).toEqual({ x: 4, y: 1 });
});

it("does not catch up omitted inputs on a stalled render and corrects a rejection", () => {
  const { server, replica, send, actor } = setup();
  replica.prediction.move(["right"], 10);
  replica.render(5000);
  expect(actor.POSITION).toEqual({ x: 1, y: 1 });
  expect(getRenderedPosition(actor)).toEqual({ x: 2, y: 1 });
  advance(server, 1500);
  send(2, 10, "blocked");
  expect(getRenderedPosition(actor)).toEqual(actor.POSITION);
  expect(getMotion(actor)!.x).toBe(1);
});

it("keeps the hero and camera continuous when a late step arrives after reversing direction", () => {
  const { server, replica, send, actor } = setup();
  walk(server, "right", 2);
  advance(server, 350);
  send(2);
  replica.render(500);
  replica.prediction.move(["left"], 10);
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
  const { renderTime: start } = replica.world.metadata;
  const x = actor.POSITION.x;
  replica.prediction.move(["right"], 10);
  const position = () => sampleMotion(getMotion(actor)!, start + 16).x;
  const stride = position() - x;
  walk(server, "right");
  send(2, 10);
  walk(server, "right");
  send(10, 10);
  expect(getRenderedPosition(actor).x).toBe(x + 2);
  expect(position() - x).toBeLessThanOrEqual(stride * 1.1);
  replica.prediction.move([], 11);
  replica.render(600);
  expect(sampleMotion(getMotion(actor)!, start + 600).x).toBeCloseTo(x + 2);
});

it("eases a two-cell conflict at walking speed and restores the normal spring", () => {
  const { server, replica, send, actor } = setup();
  replica.prediction.move(["right"], 1);
  const position = () => sampleMotion(getMotion(actor)!, replica.world.metadata.renderTime).x;
  replica.render(16);
  const stride = position() - 1;
  replica.render(230);
  const before = position();
  moveEntity(server, assertHero(server), { x: 0, y: 1 });
  send(2, 0);
  expect(position()).toBeCloseTo(before);
  replica.render(16);
  expect(before - position()).toBeLessThanOrEqual(stride * 1.1);
  replica.render(600);
  expect(position()).toBeCloseTo(0);
  replica.prediction.move(["right"], 2);
  replica.render(16);
  expect(position()).toBeCloseTo(stride);
});

it.each([1, 2])("keeps a released stride when the host confirms the first %i steps", count => {
  const { replica, server, send, actor } = setup();
  const camera = getCameraMotion(replica.world)!;
  replica.prediction.move(["right"], 10);
  replica.render(count * 300 + 50);
  replica.prediction.move([], 11);
  const target = camera.x;
  const started = getMotion(actor)!.startedAt;
  expect(getRenderedPosition(actor).x).toBe(2 + count);
  walk(server, "right", count);
  send(count * 9, 10);
  expect(actor.POSITION.x).toBe(1 + count);
  expect(getRenderedPosition(actor).x).toBe(2 + count);
  expect(camera.x).toBe(target);
  replica.render(90);
  walk(server, "right");
  const released = count * 9 + 10;
  replica.prediction.applied(11, released);
  send(released, 10, "moved", released - 1);
  expect(actor.POSITION.x).toBe(2 + count);
  expect(getMotion(actor)!.startedAt).toBe(started);
  expect(camera.x).toBe(target);
});

it("does not step from a cancelled swipe when a second swipe is in flight", () => {
  const { replica, server, send, actor } = setup();
  replica.prediction.move(["right"], 10);
  replica.render(50);
  replica.prediction.move([], 11);
  walk(server, "right");
  replica.prediction.applied(11, 3);
  send(3, 10, "moved", 2);
  const camera = getCameraMotion(replica.world)!;
  const target = camera.x;
  const vertical = camera.y;
  replica.prediction.move(["down"], 12);
  replica.render(50);
  replica.prediction.move([], 13);
  replica.render(200);
  replica.prediction.move(["right"], 14);
  replica.render(50);
  replica.prediction.move([], 15);
  holdMove(server, ["down"]);
  step(server);
  replica.prediction.applied(12, 4);
  send(4, 10, "moved", 2);
  expect(getRenderedPosition(actor)).toEqual({ x: 2, y: 1 });
  for (let frame = 0; frame < 6; frame++) {
    replica.render(FRAME / 2);
    const { renderTime: time } = replica.world.metadata;
    expect(sampleMotion(getMotion(actor)!, time).y).toBeCloseTo(1);
    expect(sampleMotion(camera, time).y).toBeCloseTo(vertical);
  }
  holdMove(server, []);
  step(server);
  replica.prediction.applied(13, 5);
  send(5, 10, "moved", 2);
  expect(getRenderedPosition(actor)).toEqual({ x: 2, y: 1 });
  expect(camera.x).toBe(target);
  walk(server, "right");
  replica.prediction.applied(14, 11);
  replica.prediction.applied(15, 12);
  send(12, 14, "moved", 11);
  expect(getRenderedPosition(actor)).toEqual({ x: 3, y: 1 });
});

it("keeps a released step continuous when its matching position arrives within one world tick", () => {
  const { replica, server, send, actor } = setup();
  replica.prediction.move(["right"], 10);
  replica.render(30);
  replica.prediction.move([], 11);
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
  replica.prediction.move(["right"], 10);
  now = 30;
  replica.render(30);

  now = 425;
  replica.prediction.move([], 11);
  now = 430;
  replica.render(400);
  expect(actor.POSITION).toEqual({ x: 1, y: 1 });
  expect(getRenderedPosition(actor)).toEqual({ x: 2, y: 1 });
});

it("expires a released preview after the hold allowance and one world tick", () => {
  let now = 0;
  const { replica, actor } = setup(() => now);
  replica.prediction.move(["right"], 10);
  now = 30;
  replica.render(30);
  replica.prediction.move([], 11);

  const deadline = now + axesLeaseMs(actorTick(replica.world)) + worldTickMs;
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
  replica.prediction.move(["right"], 10);
  now += 649;
  replica.render(649);
  replica.prediction.move([], 11);
  now += axesLeaseMs(actorTick(world)) + worldTickMs;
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
    replica.prediction.move(["right"], 10);
    replica.render(949);
    if (order !== "block then release") replica.prediction.move([], 11);
    send(2, 10, "blocked");
    if (order === "block then release") replica.prediction.move([], 11);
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
  replica.prediction.move(["right"], 10);
  replica.render(30);
  replica.prediction.move([], 11);
  now += axesLeaseMs(actorTick(world)) + worldTickMs;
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
  replica.prediction.move(["right"], 1);
  expect(getRenderedPosition(actor)).toEqual(actor.POSITION);
  replica.world.metadata.gameEntity.LEVEL.initialized[2][1] = true;
  actor.POSITION.x = 5;
  replica.prediction.move(["right"], 2);
  expect(getRenderedPosition(actor)).toEqual(actor.POSITION);
});

it("retires an outstanding footstep when the server confirms boarding in place", () => {
  const { server, replica, send, actor } = setup();
  const hero = assertHero(server);
  replica.prediction.move(["right"], 10);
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

it("clears speculative movement on pause and previews an available action without spending stats or changing gameplay", () => {
  const { replica, actor } = setup();
  replica.prediction.move(["right"], 1);
  replica.prediction.clear();
  expect(getRenderedPosition(actor)).toEqual(actor.POSITION);
  actor.PLAYER!.mount = 123;
  replica.prediction.move(["right"], 2);
  expect(getRenderedPosition(actor)).toEqual(actor.POSITION);
  actor.PLAYER!.mount = undefined;
  actor.ACTIONABLE.spell = 123;
  const before = createSnapshot(replica.world);
  replica.prediction.action("spell", 3);
  expect(getBumpMotion(actor)).toBeDefined();
  expect(createSnapshot(replica.world)).toEqual(before);
});

it("retires a refused edge without dropping the newer held direction", () => {
  const { server, replica, send, actor } = setup();
  replica.prediction.move(["down"], 10);
  replica.prediction.move(["right"], 11);
  replica.prediction.rejected(10);
  walk(server, "right", 1);
  send(2, 11);
  replica.render(310);
  expect(getRenderedPosition(actor)).toEqual({ x: 3, y: 1 });
});
