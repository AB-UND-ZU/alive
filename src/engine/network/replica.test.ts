import { forecastTurn } from "../forecast";
import { getPresentations } from "../presentation";
import { systemsFrame } from "../../renderers/interface/clock";
import { getSequence } from "../systems/sequence";
import { reviveEntity } from "../systems/fate";
import { createHost } from "./host";
import { castAs } from "../../features/spells/helpers";
import { createCell } from "../../bindings/creation";
import { getCellEntities, moveEntity, registerEntity } from "../systems/map";
import { initializeArea } from "../systems/initialize";
import { getMotion, sampleMotion, getCameraMotion, getRenderedPosition } from "../motion";
import { sleep1 } from "../../game/assets/ui";
import { nextMobCell } from "./contact";
import { createReplica } from "./replica";
import { createSnapshot } from "../snapshot";
import { selectNetworkView } from "./interest";
import { ACTIONABLE } from "../components/actionable";
import { POSITION } from "../components/position";
import { PLAYER } from "../components/player";
import { SPRITE } from "../components/sprite";
import {
  advance,
  assertHero,
  createAreaWorld,
  holdMove,
  walk,
} from "../../testing/harness";

const setup = (now?: () => number, size?: number) => {
  const server = createAreaWorld("|          |\n| ♀        |\n|          |", { size });
  advance(server, 2500);
  const replica = createReplica(now, () => 10);
  const send = (sequence: number) =>
    replica.receive({
      sequence,
      serverTime: server.metadata.elapsed,
      snapshot: createSnapshot(server),
      cells: server.metadata.gameEntity.LEVEL.initialized.flatMap((column, x) =>
        column.flatMap((known, y) => known ? [x * column.length + y] : [])
      ),
    });
  send(0);
  return { server, replica, send };
};

it("advances the respawn camera between frames without moving the confirmed ghost", () => {
  const server = createAreaWorld("| ♀    |", { size: 64 });
  const hero = assertHero(server);
  moveEntity(server, hero, { x: 22, y: 0 });
  hero.STATS.hp = 0;
  advance(server, 5500);
  const ghost = server.getEntities([PLAYER, POSITION])[0];
  reviveEntity(server, server.getEntity(["REVIVABLE"])!, ghost);
  advance(server, 1300);
  const replica = createReplica();
  const id = server.getEntityId(ghost);
  replica.world.metadata.localPlayerId = id;
  replica.receive({
    sequence: 1, serverTime: server.metadata.elapsed,
    snapshot: createSnapshot(server, selectNetworkView(server, id)),
  });
  const confirmed = { ...ghost.POSITION };
  replica.render(systemsFrame);
  const camera = getCameraMotion(replica.world)!;
  const before = camera.x;
  replica.render(systemsFrame);
  expect(camera.x).toBeLessThan(before);
  expect(replica.world.assertById(id).POSITION).toEqual(confirmed);
});

it.each([5, 3])("plays coalesced prism steps through the middle cell before ending at %i", end => {
  const server = createAreaWorld("| ♀       |", { size: 32 });
  const mob = createCell(server, { x: 3, y: 0 }, "prism", "visible", false).cell!;
  registerEntity(server, mob);
  const id = server.getEntityId(mob);
  const replica = createReplica();
  const snapshot = createSnapshot(server);
  replica.receive({ sequence: 0, serverTime: 0, snapshot });
  const copy = replica.world.assertByIdAndComponents(id, ["POSITION"]);
  replica.render(12 * systemsFrame);
  replica.receive({
    sequence: 12, serverTime: 12 * systemsFrame, removed: [],
    waypoints: [[2, id, 4 * 32, 2 * systemsFrame], [12, id, end * 32, 12 * systemsFrame]],
    snapshot: { ...snapshot, entities: end === 3 ? [] : [[id, { POSITION: { x: end, y: 0 } }]] },
  });
  expect(copy.POSITION.x).toBe(end);
  replica.render(1);
  expect(getRenderedPosition(copy).x).toBe(4);
  replica.render(101);
  expect(getRenderedPosition(copy).x).toBe(end);
  expect(getMotion(copy)?.x).toBe(end);
});

it.each([true, false])("buffers confirmed steps according to measured jitter (stable: %s)", (stable) => {
  const server = createAreaWorld("| ♀       |", { size: 32 });
  const mob = createCell(server, { x: 3, y: 0 }, "prism", "visible", false).cell!;
  registerEntity(server, mob);
  const id = server.getEntityId(mob);
  const snapshot = createSnapshot(server);
  const replica = createReplica();
  replica.receive({ sequence: 0, serverTime: 0, snapshot });
  const copy = replica.world.assertByIdAndComponents(id, [POSITION]);
  replica.render(systemsFrame, 0, {
    time: systemsFrame, arrival: systemsFrame + 2, margin: stable ? 9 : 70,
  });
  replica.receive({
    sequence: 1, serverTime: systemsFrame, removed: [], waypoints: [[1, id, 4 * 32, systemsFrame]],
    snapshot: { ...snapshot, entities: [[id, { POSITION: { x: 4, y: 0 } }]] },
  });
  replica.render(40);
  expect(copy.POSITION.x).toBe(4);
  expect(getRenderedPosition(copy).x).toBe(stable ? 4 : 3);
  replica.render(80);
  expect(getRenderedPosition(copy).x).toBe(4);
});

it("keeps a prism on its turn clock across jitter and discards a pending step on teleport", () => {
  const server = createAreaWorld("| ♀       |", { size: 32 });
  const mob = createCell(server, { x: 0, y: 0 }, "prism", "visible", false).cell!;
  registerEntity(server, mob);
  const id = server.getEntityId(mob);
  const replica = createReplica();
  const snapshot = createSnapshot(server);
  replica.receive({ sequence: 0, serverTime: 0, snapshot });
  const copy = replica.world.assertByIdAndComponents(id, ["POSITION"]);
  const move = (tick: number, x: number, teleport = false) => replica.receive({
    sequence: tick, serverTime: tick * systemsFrame, removed: [],
    waypoints: teleport ? undefined : [[tick, id, x * 32, tick * systemsFrame]],
    snapshot: { ...snapshot, entities: [[id, { POSITION: { x, y: 0 } }]] },
  });
  replica.render(10 * systemsFrame);
  move(10, 31);
  replica.render(101);
  expect(getMotion(copy)?.x).toBe(-1);
  replica.render(10 * systemsFrame - 51);
  move(20, 30);
  replica.render(49);
  expect(getRenderedPosition(copy).x).toBe(31);
  replica.render(2);
  expect(getMotion(copy)?.x).toBe(-2);
  replica.render(10 * systemsFrame - 100);
  move(30, 29);
  move(31, 14, true);
  replica.render(200);
  expect(getRenderedPosition(copy).x).toBe(14);
  expect(getMotion(copy)).toBeUndefined();
});

it("applies state in place without replacing actor references or local ownership", () => {
  const { server, replica, send } = setup();
  const actor = assertHero(replica.world);
  replica.world.metadata.localPlayerId = replica.world.getEntityId(actor);
  const listener = jest.fn();
  replica.world.metadata.listeners[1] = listener;
  walk(server, "right", 1);
  send(1);
  expect(assertHero(replica.world)).toBe(actor);
  expect(actor[POSITION]).toEqual(assertHero(server)[POSITION]);
  expect(replica.world.metadata.localPlayerId).toBe(
    server.getEntityId(assertHero(server))
  );
  expect(listener).toHaveBeenCalledWith(true);
});

it("rejects old snapshots and server clock rollback", () => {
  const { server, replica, send } = setup();
  const old = createSnapshot(server);
  walk(server, "right", 1);
  send(2);
  const confirmed = { ...assertHero(replica.world)[POSITION] };
  expect(
    replica.receive({
      sequence: 1,
      serverTime: server.metadata.elapsed,
      snapshot: old,
    })
  ).toBe(false);
  expect(replica.receive({ sequence: 3, serverTime: 0, snapshot: old })).toBe(
    false
  );
  expect(assertHero(replica.world)[POSITION]).toEqual(confirmed);
});

it("cannot simulate movement or abilities while disconnected", () => {
  const { server, replica } = setup();
  const actor = replica.world.assertComponents(assertHero(replica.world), [
    POSITION,
    ACTIONABLE,
  ]);
  const confirmed = { ...actor[POSITION] };
  actor[ACTIONABLE].spellTriggered = true;
  holdMove(replica.world, ["right"]);
  advance(replica.world, 1000);
  expect(actor[POSITION]).toEqual(confirmed);
  expect(assertHero(server)[POSITION]).toEqual(confirmed);
  expect(actor[ACTIONABLE].spellTriggered).toBe(true);
});

it("removes stale components and entities while resolving shared entity references", () => {
  const { server, replica, send } = setup();
  const actor = assertHero(server);
  const id = server.getEntityId(actor);
  server.removeComponentFromEntity(
    server.assertComponents(actor, [SPRITE]),
    SPRITE,
    false
  );
  send(1);
  expect(
    replica.world.getEntityByIdAndComponents(id, [SPRITE])
  ).toBeUndefined();
  server.removeEntity(actor, false);
  send(2);
  expect(replica.world.getEntities([PLAYER])).toHaveLength(0);
});

it("advances only presentation time and finishes confirmed movement during a stall", () => {
  const { server, replica, send } = setup();
  walk(server, "right", 1);
  send(1);
  const actor = assertHero(replica.world),
    confirmed = { ...actor[POSITION] };
  const elapsed = replica.world.metadata.elapsed;
  const { renderTime } = replica.world.metadata;
  replica.render(60);
  expect(replica.world.metadata.renderTime - renderTime).toBeGreaterThanOrEqual(60);
  expect(replica.world.metadata.renderTime - renderTime).toBeLessThanOrEqual(75);
  replica.render(10000);
  expect(replica.world.metadata.renderTime).toBe(elapsed + 1000);
  expect(replica.world.metadata.elapsed).toBe(elapsed);
  expect(actor[POSITION]).toEqual(confirmed);
  expect(assertHero(server)[POSITION]).toEqual(confirmed);
});

it("gives fresh frames a full motion budget after the server drops elapsed time", () => {
  const { server, replica, send } = setup();
  const actor = assertHero(replica.world);
  replica.world.metadata.localPlayerId = replica.world.getEntityId(actor);
  send(1);
  replica.render(1200);
  advance(server, systemsFrame);
  send(2);
  expect(replica.render(0)).toBeCloseTo(server.metadata.elapsed);
  const { renderTime: start } = replica.world.metadata;
  replica.prediction.move(["right"]);
  for (let frame = 0; frame < 24; frame++) replica.render(systemsFrame / 2);
  expect(replica.world.metadata.renderTime - start).toBeCloseTo(400);
  expect(getRenderedPosition(actor).x).toBeGreaterThan(actor.POSITION.x);
  expect(sampleMotion(getCameraMotion(replica.world)!, start + 400).x).toBeGreaterThan(actor.POSITION.x);
  replica.render(1400);
  expect(replica.world.metadata.renderTime - start).toBeCloseTo(1000);
});

it("keeps walking springs at local speed when a delayed authoritative frame starts a move", () => {
  const { server, replica, send } = setup();
  const actor = assertHero(replica.world);
  replica.world.metadata.localPlayerId = replica.world.getEntityId(actor);
  send(1);
  const { renderTime: start } = replica.world.metadata;
  advance(server, 900);
  walk(server, "right", 1);
  send(2);
  expect(replica.world.metadata.elapsed).toBeGreaterThan(start + 500);
  expect(replica.world.metadata.renderTime).toBe(start);
  const hero = getMotion(actor)!;
  const camera = getCameraMotion(replica.world)!;
  const expectedHero = sampleMotion(hero, start + 40).x;
  const expectedCamera = sampleMotion(camera, start + 40).x;
  replica.render(40);
  const { renderTime } = replica.world.metadata;
  expect(sampleMotion(hero, renderTime).x).toBeCloseTo(expectedHero, 6);
  expect(sampleMotion(camera, renderTime).x).toBeCloseTo(expectedCamera, 6);
});

it.each(["local", "confirmed"])("does not spend a missed paint on a late %s step", source => {
  let now = 0;
  const { server, replica, send } = setup(() => now);
  const actor = assertHero(replica.world);
  replica.world.metadata.localPlayerId = replica.world.getEntityId(actor);
  send(1);
  const { renderTime: start } = replica.world.metadata;
  const x = actor.POSITION.x;
  now = 288;
  if (source === "local") {
    replica.prediction.move(["right"]);
  } else {
    walk(server, "right");
    send(2);
  }
  now = 304;
  replica.render(304);
  expect(getRenderedPosition(actor).x).toBe(x + 1);
  for (const motion of [getMotion(actor)!, getCameraMotion(replica.world)!])
    expect(sampleMotion(motion, replica.world.metadata.renderTime).x)
      .toBeCloseTo(sampleMotion(motion, start + 16).x, 6);
});

it("does not bank a second stride before a late keydown", () => {
  let now = 0;
  const { replica, send } = setup(() => now);
  const actor = assertHero(replica.world);
  replica.world.metadata.localPlayerId = replica.world.getEntityId(actor);
  send(1);
  now = 288;
  replica.prediction.move(["right"]);
  now += 16;
  replica.render(now);
  const first = getRenderedPosition(actor).x;
  now += 100;
  replica.render(100);
  expect(getRenderedPosition(actor).x).toBe(first);
  expect(sampleMotion(getMotion(actor)!, replica.world.metadata.renderTime).x).toBeGreaterThan(actor.POSITION.x);
});

it("does not fast-forward a new camera target by the preceding missed frames", () => {
  let now = 0;
  const { server, replica, send } = setup(() => now);
  const actor = assertHero(replica.world);
  replica.world.metadata.localPlayerId = replica.world.getEntityId(actor);
  send(1);
  const initial = actor.POSITION.x;
  const { renderTime: frameTime } = replica.world.metadata;
  now = 169;
  walk(server, "right", 1);
  send(2);
  now = 443;
  walk(server, "right", 1);
  send(3);
  const camera = getCameraMotion(replica.world)!;
  expect(actor.POSITION.x).toBe(initial + 2);
  expect(sampleMotion(camera, frameTime).x).toBeCloseTo(initial, 6);
  now = 533;
  replica.render(533);
  expect(sampleMotion(camera, replica.world.metadata.renderTime).x)
    .toBeCloseTo(sampleMotion(camera, frameTime + 90).x, 6);
  for (let i = 0; i < 30; i++) {
    now += 33;
    replica.render(33);
  }
  expect(sampleMotion(camera, replica.world.metadata.renderTime).x).toBeCloseTo(initial + 2, 1);
  expect(actor.POSITION).toEqual(assertHero(server).POSITION);
});

it("keeps a confirmed retarget through a local turn during cooldown", () => {
  let now = 0;
  const { server, replica, send } = setup(() => now);
  const actor = assertHero(replica.world);
  replica.world.metadata.localPlayerId = replica.world.getEntityId(actor);
  send(1);
  const { renderTime: before } = replica.world.metadata;
  now = 100;
  walk(server, "right", 1);
  send(2);
  now = 390;
  walk(server, "right", 1);
  send(3);
  const camera = getCameraMotion(replica.world)!;
  const confirmedTarget = camera.x;
  now = 395;
  replica.prediction.move(["left"]);
  expect(camera.x).toBe(confirmedTarget);
  expect(actor.POSITION).toEqual(assertHero(server).POSITION);
  now = 400;
  replica.render(400);
  expect(sampleMotion(camera, replica.world.metadata.renderTime).x)
    .toBeCloseTo(sampleMotion(camera, before + 10).x, 6);
});

it("interpolates a remote actor to the last confirmed position during a stall", () => {
  const { server, replica, send } = setup();
  const remote = assertHero(replica.world);
  expect(replica.world.metadata.localPlayerId).toBeUndefined();
  const before = { ...remote[POSITION] };
  walk(server, "right", 1);
  send(1);
  const confirmed = { ...assertHero(server)[POSITION] };
  const sample = () => sampleMotion(getMotion(remote)!, replica.world.metadata.renderTime);
  expect(remote[POSITION]).toEqual(confirmed);
  const start = sample();
  expect(start.x).toBeCloseTo(before.x);
  expect(start.y).toBeCloseTo(before.y);

  replica.render(60);
  const middle = sample();
  expect(middle.x).toBeGreaterThan(before.x);
  expect(middle.x).toBeLessThan(confirmed.x);
  expect(remote[POSITION]).toEqual(confirmed);

  replica.render(1000);
  expect(sample()).toMatchObject(confirmed);
  replica.render(1000);
  expect(sample()).toMatchObject(confirmed);
  expect(getRenderedPosition(remote)).toEqual(confirmed);
  expect(remote[POSITION]).toEqual(confirmed);
});

it("snaps a remote actor after a large confirmed displacement", () => {
  const { server, replica, send } = setup();
  const remote = assertHero(replica.world);
  walk(server, "right", 1);
  send(1);
  expect(getMotion(remote)).toBeDefined();

  // Several native steps arrive as one pose after a gap. Do not animate a
  // long path through cells the remote actor may not have crossed.
  walk(server, "right", 4);
  send(2);
  expect(remote[POSITION]).toEqual(assertHero(server)[POSITION]);
  expect(getMotion(remote)).toBeUndefined();
});

it("keeps the camera on the same wrapped map copy across a repair", () => {
  const { server, replica, send } = setup(undefined, 64);
  const hero = assertHero(server);
  moveEntity(server, hero, { x: 63, y: 63 });
  send(1);
  expect(getCameraMotion(replica.world)).toMatchObject({ x: -1, y: -1 });
  replica.detach();
  replica.detach();
  moveEntity(server, hero, { x: 62, y: 63 });
  send(2);
  expect(getCameraMotion(replica.world)).toMatchObject({ x: -2, y: -1, fromX: -2, fromY: -1 });
});

it("keeps the spring clock advancing when the local hero becomes a halo", () => {
  const { server, replica, send } = setup();
  const hero = assertHero(server);
  replica.world.metadata.localPlayerId = server.getEntityId(hero);
  send(1);
  moveEntity(server, hero, { x: 2, y: 1 });
  advance(server, systemsFrame);
  replica.world.metadata.renderTime += 33000;
  send(2);
  replica.render(850);
  const { renderTime } = replica.world.metadata;
  const camera = getCameraMotion(replica.world)!;
  expect(sampleMotion(camera, renderTime).x).toBeCloseTo(2, 1);
  hero.STATS.hp = 0;
  advance(server, 4500);
  const halo = server.getEntities([PLAYER]).find(actor => actor.PLAYER.ghost)!;
  replica.world.metadata.localPlayerId = server.getEntityId(halo);
  send(3);
  expect(replica.world.metadata.renderTime).toBe(renderTime);
  expect(sampleMotion(getCameraMotion(replica.world)!, renderTime).x).toBeCloseTo(2, 1);
});

it("drops old presentation clocks when an authenticated connection starts a new snapshot epoch", () => {
  const { server, replica, send } = setup();
  walk(server, "right", 1);
  send(1);
  replica.render(1000);
  const actor = assertHero(replica.world);
  expect(getMotion(actor)).toBeDefined();
  walk(server, "right", 1);
  replica.detach();
  expect(getMotion(actor)).toBeUndefined();
  expect(
    replica.receive({
      sequence: 0,
      serverTime: 10,
      snapshot: createSnapshot(server),
    })
  ).toBe(true);
  expect(actor[POSITION]).toEqual(assertHero(server)[POSITION]);
  expect(getMotion(actor)).toBeUndefined();
  expect(getCameraMotion(replica.world)).toMatchObject({
    x: actor[POSITION].x,
    y: actor[POSITION].y,
  });
});

it("patches changed components without replacing or deleting untouched world state", () => {
  const { server, replica } = setup();
  const hero = assertHero(server),
    id = server.getEntityId(hero);
  const actor = replica.world.assertById(id),
    sprite = actor.SPRITE,
    level = replica.world.metadata.gameEntity.LEVEL;
  const snapshot = createSnapshot(server);
  expect(
    replica.receive({
      sequence: 1,
      serverTime: server.metadata.elapsed,
      removed: [],
      removedComponents: [[id, ["TOOLTIP"]]],
      snapshot: { ...snapshot, entities: [[id, { POSITION: { x: 5, y: 1 } }]] },
    })
  ).toBe(true);
  expect(actor.POSITION).toEqual({ x: 5, y: 1 });
  expect(actor.SPRITE).toBe(sprite);
  expect(actor.TOOLTIP).toBeUndefined();
  expect(replica.world.metadata.gameEntity.LEVEL).toBe(level);
  expect(replica.world.getEntityById(id)).toBe(actor);
  expect(replica.world.metadata.gameEntity.LEVEL.map[5][1][id]).toBe(actor);
  replica.receive({
    sequence: 2,
    serverTime: server.metadata.elapsed,
    removed: [id],
    snapshot: { ...snapshot, entities: [] },
  });
  expect(replica.world.getEntityById(id)).toBeUndefined();
});

it("patches changed collision cells without replacing spatial grids or forgetting known empty floor", () => {
  const server = createAreaWorld("|         |\n| ♀    █  |\n|         |", {
    size: 32,
  });
  advance(server, 2500);
  const replica = createReplica(),
    snapshot = createSnapshot(server);
  const cells = server.metadata.gameEntity.LEVEL.initialized.flatMap(
    (column, x) => column.flatMap((known, y) => (known ? [x * 32 + y] : []))
  );
  replica.receive({
    sequence: 1,
    serverTime: server.metadata.elapsed,
    snapshot,
    cells,
  });
  const level = replica.world.metadata.gameEntity.LEVEL;
  const initialized = level.initialized,
    walkable = level.walkable,
    map = level.map;
  const wall = server
    .getEntities(["POSITION", "COLLIDABLE"])
    .find((e) => e.POSITION.x === 6 && e.POSITION.y === 1)!;
  const id = server.getEntityId(wall);
  const oldCell = map[6][1];
  const before = getCellEntities(replica.world, wall.POSITION);
  const replicaWall = replica.world.assertById(id);
  expect(before).toContain(replicaWall);
  replica.receive({
    sequence: 2,
    serverTime: server.metadata.elapsed,
    removed: [],
    snapshot: { ...snapshot, entities: [[id, { POSITION: { x: 3, y: 1 } }]] },
  });
  expect(level.map).toBe(map);
  expect(level.initialized).toBe(initialized);
  expect(level.walkable).toBe(walkable);
  expect(level.initialized[2][1]).toBe(true);
  expect(level.walkable[3][1]).toBe(0);
  expect(level.walkable[6][1]).toBe(1);
  expect(map[6][1]).toBe(oldCell);
  expect(before).toContain(replicaWall);
  expect(getCellEntities(replica.world, wall.POSITION)).not.toContain(replicaWall);
  expect(getCellEntities(replica.world, { x: 3, y: 1 })).toContain(replicaWall);
  replica.receive({
    sequence: 3,
    serverTime: server.metadata.elapsed,
    removed: [],
    removedComponents: [[id, ["COLLIDABLE"]]],
    snapshot: { ...snapshot, entities: [] },
  });
  expect(level.walkable[3][1]).toBe(1);
});

it.each([true, false])("waits for a contested tile and follows the confirmed step (blocked: %s)", blocked => {
  const { server, replica, send } = setup();
  const foe = server.assertComponents(
    createCell(server, { x: 3, y: 1 }, "eye", "visible", false).cell,
    [POSITION, "MOVABLE"]
  );
  registerEntity(server, foe);
  send(1);
  const hero = assertHero(replica.world);
  replica.prediction.move(["right"]);
  replica.render(34);
  replica.prediction.move([]);
  replica.render(180);
  expect(getRenderedPosition(hero)).toEqual({ x: 1, y: 1 });
  const tile = { x: 2, y: 1 };
  if (blocked) {
    moveEntity(server, foe, tile);
    replica.prediction.rejected(10);
  } else {
    moveEntity(server, assertHero(server), tile);
    replica.prediction.applied(10, 2);
  }
  send(2);
  expect(getRenderedPosition(hero)).toEqual(blocked ? { x: 1, y: 1 } : tile);
});

it("keeps known empty floor predictable when a roster update replaces level data", () => {
  const { server, replica } = setup();
  const level = replica.world.metadata.gameEntity.LEVEL;
  const { map, initialized, walkable } = level;
  const hero = assertHero(replica.world);
  const snapshot = createSnapshot(server, selectNetworkView(server, server.getEntityId(assertHero(server))));
  const game = snapshot.entities.find(([id]) => id === snapshot.game)!;
  // A party change sends the level metadata without a new list of cells.
  replica.receive({
    sequence: 1,
    serverTime: server.metadata.elapsed,
    removed: [],
    snapshot: { ...snapshot, entities: [game] },
  });
  expect(level.initialized[2][1]).toBe(true);
  expect(level.walkable[2][1]).toBe(1);
  expect(level.map).toBe(map);
  expect(level.initialized).toBe(initialized);
  expect(level.walkable).toBe(walkable);
  replica.prediction.move(["right"]);
  replica.render(34);
  expect(getRenderedPosition(hero)).toEqual({ x: 2, y: 1 });
});

it("updates newly known and forgotten empty floor without rebuilding retained cells", () => {
  const { server, replica } = setup();
  const level = replica.world.metadata.gameEntity.LEVEL;
  const snapshot = { ...createSnapshot(server), entities: [] };
  const cell = 2 * level.size + 1;
  const apply = (sequence: number, cells: number[]) =>
    replica.receive({ sequence, serverTime: server.metadata.elapsed, removed: [], snapshot, cells });
  apply(1, [cell]);
  expect(level.walkable[2][1]).toBe(1);
  apply(2, []);
  expect(level.initialized[2][1]).toBe(false);
  expect(level.walkable[2][1]).toBe(0);
  apply(3, [cell]);
  expect(level.walkable[2][1]).toBe(1);
});

it("keeps collision cells unchanged when only a render revision advances", () => {
  const { server, replica } = setup();
  const actor = assertHero(replica.world);
  const { x, y } = actor.POSITION;
  const id = replica.world.getEntityId(actor);
  const level = replica.world.metadata.gameEntity.LEVEL;
  const bucket = level.map[x][y];
  const generation = actor.RENDERABLE!.generation + 1;
  replica.receive({
    sequence: 1,
    serverTime: server.metadata.elapsed,
    removed: [],
    snapshot: { ...createSnapshot(server), entities: [[id, { RENDERABLE: { generation } }]] },
  });
  expect(actor.RENDERABLE?.generation).toBe(generation);
  expect(level.map[x][y]).toBe(bucket);
});

it("refreshes neighboring water collision cells when a submerged patch opens", () => {
  const area = Array.from(
    { length: 12 },
    (_, y) =>
      "|" +
      Array.from({ length: 12 }, (_, x) =>
        x === 1 && y === 1
          ? "♀"
          : x >= 7 && x <= 9 && y >= 7 && y <= 9
          ? "W"
          : " "
      ).join("") +
      "|"
  ).join("\n");
  const server = createAreaWorld(area, {
    size: 32,
    legend: { W: "water_deep" },
  });
  initializeArea(server, { x: 7, y: 7 }, { x: 9, y: 9 });
  const replica = createReplica(),
    snapshot = createSnapshot(server);
  replica.receive({ sequence: 1, serverTime: 0, snapshot });
  const level = replica.world.metadata.gameEntity.LEVEL;
  expect(level.walkable[8][8]).toBe(0);
  const water = server
    .getEntities(["POSITION", "IMMERSIBLE"])
    .find((e) => e.POSITION.x === 8 && e.POSITION.y === 7)!;
  replica.receive({
    sequence: 2,
    serverTime: 0,
    removed: [],
    removedComponents: [[server.getEntityId(water), ["IMMERSIBLE"]]],
    snapshot: { ...snapshot, entities: [] },
  });
  expect(level.walkable[8][8]).toBe(1);
});

it("keeps confirmed sight between delta frames and clears it on an empty update", () => {
  const { server, replica } = setup();
  const snapshot = createSnapshot(server);
  replica.receive({
    sequence: 1,
    serverTime: server.metadata.elapsed,
    snapshot,
    visibleCells: [1, 2],
  });
  expect([...replica.world.metadata.visibleCells]).toEqual([1, 2]);
  replica.receive({
    sequence: 2,
    serverTime: server.metadata.elapsed,
    snapshot: { ...snapshot, entities: [] },
    removed: [],
  });
  expect([...replica.world.metadata.visibleCells]).toEqual([1, 2]);
  replica.receive({
    sequence: 3,
    serverTime: server.metadata.elapsed,
    snapshot: { ...snapshot, entities: [] },
    removed: [],
    visibleCells: [],
  });
  expect(replica.world.metadata.visibleCells.size).toBe(0);
});

it("keeps cached shadows for render-only deltas and invalidates real occluder changes", () => {
  const { server, replica } = setup();
  const hero = assertHero(replica.world);
  const id = replica.world.getEntityId(hero);
  const snapshot = createSnapshot(server);
  const patch = (sequence: number, components: Record<string, unknown>, remove: string[] = []) =>
    replica.receive({
      sequence,
      serverTime: server.metadata.elapsed,
      snapshot: { ...snapshot, entities: [[id, components]] },
      removed: [],
      removedComponents: remove.length ? [[id, remove]] : [],
    });
  const revision = () => replica.world.metadata.occlusionGeneration;
  const start = revision();
  const generation = hero.RENDERABLE?.generation ?? 0;
  expect(patch(1, { RENDERABLE: { generation: generation + 1 } })).toBe(true);
  expect(hero.RENDERABLE?.generation).toBe(generation + 1);
  expect(revision()).toBe(start);

  patch(2, { LIGHT: { ...hero.LIGHT, darkness: 1 } });
  expect(revision()).toBe(start + 1);
  patch(3, { RENDERABLE: { generation: generation + 2 } });
  expect(revision()).toBe(start + 1);
  patch(4, { POSITION: { x: hero.POSITION.x + 1, y: hero.POSITION.y } });
  expect(revision()).toBe(start + 2);
  patch(5, {}, ["LIGHT"]);
  expect(revision()).toBe(start + 3);
});

it.each(["wave", "beam", "blast", "bolt", "dash", "trap"] as const)(
  "draws the same %s after skipped paints", spell => {
    const { server } = setup(undefined, 32);
    const entity = castAs(server, assertHero(server), { spell, material: "wood" }, "right");
    const id = server.getEntityId(assertHero(server));
    advance(server, systemsFrame);
    const draw = (frames: number[]) => {
      const replica = createReplica();
      replica.world.metadata.localPlayerId = id;
      replica.receive({
        sequence: 1, serverTime: server.metadata.elapsed,
        snapshot: createSnapshot(server, selectNetworkView(server, id)),
      });
      for (const delta of frames) replica.render(delta);
      const { world } = replica;
      const copy = world.assertById(server.getEntityId(entity));
      const state = getSequence(world, copy, "spell") || getSequence(world, copy, "aura")!;
      return Object.entries(state.particles).map(([name, id]) => {
        const particle = world.assertByIdAndComponents(id, [SPRITE]);
        const motion = getMotion(particle);
        const point = motion && sampleMotion(motion, world.metadata.renderTime);
        return [name, particle.SPRITE.id, point?.x.toFixed(5), point?.y.toFixed(5)];
      });
    };
    const elapsed = spell === "trap" ? 200 : spell === "dash" ? 440 : 580;
    const late = draw([elapsed]);
    expect(late.length).toBeGreaterThan(0);
    expect(late).toEqual(draw(Array(elapsed / 20).fill(20)));
  }
);

it("removes the worm mouth while its head is underground", () => {
  const { server, replica, send } = setup(undefined, 32);
  const head = server.assertComponents(createCell(server, { x: 4, y: 1 }, "worm_boss", "visible").cell!,
    ["ORIENTABLE", "BEHAVIOUR"]);
  head.BEHAVIOUR.patterns = [];
  head.ORIENTABLE.facing = "up";
  const draw = (tick: number) => {
    advance(server, systemsFrame);
    send(tick);
    replica.render(systemsFrame);
    const copy = replica.world.assertById(server.getEntityId(head));
    return Object.keys(getSequence(replica.world, copy, "limb")!.particles).length;
  };
  expect(draw(1)).toBeGreaterThan(0);
  head.ORIENTABLE.facing = undefined;
  expect(draw(2)).toBe(0);
  head.ORIENTABLE.facing = "up";
  expect(draw(3)).toBeGreaterThan(0);
});

it.each([2, 6])("starts a reserved %i-cell dash on its landing tick before the next snapshot", distance => {
  const { server, replica } = setup(undefined, 32);
  const hero = assertHero(server);
  const id = server.getEntityId(hero);
  const actor = replica.world.assertByIdAndComponents(id, [POSITION]);
  replica.world.metadata.localPlayerId = id;
  // A network view sends the reserved distance in place of the spell's maximum.
  const send = (sequence: number) => replica.receive({
    sequence, serverTime: server.metadata.elapsed,
    snapshot: createSnapshot(server, selectNetworkView(server, id)),
  });
  const start = actor.POSITION.x;
  if (distance === 2)
    registerEntity(server, createCell(server, { x: start + 3, y: actor.POSITION.y }, "mountain", "visible", false).cell);
  castAs(server, hero, { spell: "dash", material: "wood" }, "right");
  advance(server, systemsFrame);
  send(1);
  replica.render(0);
  for (let i = 0; i < 20 && hero.POSITION.x === start; i++) {
    expect(getRenderedPosition(actor).x).toBe(start);
    advance(server, systemsFrame);
    replica.render(systemsFrame);
  }
  expect(hero.POSITION.x).toBe(start + distance);
  expect(actor.POSITION.x).toBe(start);
  expect(getRenderedPosition(actor)).toEqual(hero.POSITION);
  const motion = getMotion(actor)!;
  const began = motion.startedAt;
  replica.render(systemsFrame);
  expect(sampleMotion(motion, replica.world.metadata.renderTime).x).toBeGreaterThan(start);
  send(2);
  expect(getRenderedPosition(actor)).toBe(actor.POSITION);
  expect(getMotion(actor)?.startedAt).toBe(began);
});

it("animates the confirmed dash across its full range", () => {
  const { server, replica, send } = setup(undefined, 32);
  const hero = assertHero(server);
  const actor = replica.world.assertByIdAndComponents(server.getEntityId(hero), [POSITION]);
  const start = actor.POSITION.x;
  castAs(server, hero, { spell: "dash", material: "wood" }, "right");
  for (let i = 1; i <= 30 && actor.POSITION.x === start; i++) {
    advance(server, systemsFrame);
    send(i);
    replica.render(systemsFrame);
  }
  expect(actor.POSITION.x).toBeGreaterThan(start + 2);
  const motion = getMotion(actor)!;
  expect(motion).toBeDefined();
  const during = sampleMotion(motion, replica.world.metadata.renderTime + 50);
  expect(during.x).toBeGreaterThan(start);
  expect(during.x).toBeLessThan(actor.POSITION.x);
  expect(motion.x).toBe(actor.POSITION.x);
});

it("buffers only remote positions and discards queued samples on teleport", () => {
  const host = createHost();
  const owner = host.join("owner"), guest = host.join("guest");
  const replica = createReplica();
  replica.world.metadata.localPlayerId = owner;
  const actor = host.world.assertByIdAndComponents(guest, [POSITION]);
  const send = () => { host.step(); replica.receive(host.frame("owner")); };
  moveEntity(host.world, actor, { x: 1, y: 1 });
  send();
  const remote = replica.world.assertByIdAndComponents(guest, [POSITION]);
  moveEntity(host.world, actor, { x: 2, y: 1 });
  send();
  // Two turns delivered in one burst must still have distinct animation starts.
  for (let i = 0; i < 7; i++) host.step();
  moveEntity(host.world, actor, { x: 2, y: 2 });
  send();
  expect(remote.POSITION).toEqual({ x: 2, y: 2 });
  expect(getRenderedPosition(remote)).toEqual({ x: 1, y: 1 });
  replica.render(101);
  expect(getRenderedPosition(remote)).toEqual({ x: 2, y: 1 });
  replica.render(180);
  expect(getRenderedPosition(remote)).toEqual({ x: 2, y: 1 });
  replica.render(80);
  expect(getRenderedPosition(remote)).toEqual({ x: 2, y: 2 });
  moveEntity(host.world, actor, { x: 3, y: 2 });
  send();
  moveEntity(host.world, actor, { x: 10, y: 5 });
  send();
  replica.render(200);
  expect(getRenderedPosition(remote)).toEqual({ x: 10, y: 5 });
  expect(getMotion(remote)).toBeUndefined();
});

it("holds a sleeping eye until the player reaches its native aggro range", () => {
  const { server, replica, send } = setup(undefined, 32);
  const eye = createCell(server, { x: 7, y: 1 }, "eye", "visible", false).cell;
  registerEntity(server, eye);
  server.assertComponents(eye, ["TOOLTIP"]).TOOLTIP.idle = sleep1;
  const behaviour = server.assertComponents(eye, ["BEHAVIOUR"]).BEHAVIOUR;
  behaviour.patterns = behaviour.patterns.filter(p => p.name !== "wait");
  server.cleanup();
  send(1);
  const actor = replica.world.assertById(server.getEntityId(eye));
  expect(actor.TOOLTIP?.idle).toBeDefined();
  expect(nextMobCell(replica.world, actor)).toBeUndefined();
  moveEntity(server, assertHero(server), { x: 5, y: 1 });
  send(2);
  expect(nextMobCell(replica.world, actor)).toEqual({ x: 6, y: 1 });
});

it("presents a timely step once without advancing the installed baseline", () => {
  const server = createAreaWorld("| ♀       |", { size: 32 });
  const mob = createCell(server, { x: 3, y: 0 }, "prism", "visible", false).cell!;
  registerEntity(server, mob);
  const id = server.getEntityId(mob);
  const replica = createReplica();
  const snapshot = createSnapshot(server);
  replica.receive({ sequence: 0, serverTime: 0, snapshot, visibleCells: [96, 128] });
  const actor = replica.world.assertByIdAndComponents(id, ["POSITION"]);
  const row = { kind: "move" as const, actor: id, cell: 128, origin: 128, next: 350, turn: 1 };
  replica.hint(1, [row]);
  expect(actor.POSITION.x).toBe(3);
  expect(getRenderedPosition(actor).x).toBe(4);
  const start = getMotion(actor)?.startedAt;
  replica.render(20);
  replica.hint(1, [{ ...row, cell: 96 }]);
  expect(getRenderedPosition(actor).x).toBe(4);
  replica.receive({ sequence: 1, serverTime: systemsFrame, removed: [], waypoints: [[1, id, 128, systemsFrame]],
    snapshot: { ...snapshot, entities: [[id, { POSITION: { x: 4, y: 0 } }]] } });
  expect(actor.POSITION.x).toBe(4);
  expect(getMotion(actor)?.startedAt).toBe(start);
  replica.hint(1, [{ ...row, cell: 96 }]);
  replica.hint(2, [{ ...row, cell: 160 }]);
  expect(getRenderedPosition(actor).x).toBe(4);
  replica.hint(3, [{ ...row, cell: 96 }]);
  expect(getRenderedPosition(actor).x).toBe(3);
  replica.receive({ sequence: 3, serverTime: 3 * systemsFrame, removed: [], visibleCells: [],
    snapshot: { ...snapshot, entities: [] } });
  expect(getRenderedPosition(actor).x).toBe(4);
});

it.each(["beam", "bolt"] as const)("adopts a confirmed remote %s without spawning a second presentation", spell => {
  const { server } = setup(undefined, 32);
  const hero = assertHero(server);
  const actor = server.getEntityId(hero);
  const replica = createReplica();
  const cell = hero.POSITION.x * 32 + hero.POSITION.y;
  replica.receive({ sequence: 10, serverTime: server.metadata.elapsed, visibleCells: [cell],
    snapshot: createSnapshot(server, selectNetworkView(server, actor)) });
  const effect = castAs(server, hero, { spell, material: "wood" }, "right");
  const id = server.getEntityId(effect);
  const type = spell === "beam" ? "spell" : "aura";
  const { range, duration } = effect.SEQUENCABLE!.states[type]!.args;
  const cast = { id, name: spell === "beam" ? "castBeam1" as const : "castBolt1" as const,
    orientation: "right" as const, range, duration, material: "wood" as const };
  const hint = { kind: "launch" as const, cell, origin: cell, actor, turn: 1, next: 350, cast };
  replica.hint(11, [hint]);
  const local = getPresentations(replica.world);
  const early = local.get(actor)?.["launch" + id];
  expect(early?.name).toBe(cast.name);
  replica.render(systemsFrame);
  replica.hint(11, [hint]);
  expect(local.get(actor)?.["launch" + id]).toBe(early);
  advance(server, systemsFrame);
  replica.receive({ sequence: 11, serverTime: server.metadata.elapsed, removed: [],
    snapshot: createSnapshot(server, selectNetworkView(server, actor)) });
  expect(local.get(actor)?.["launch" + id]).toBeUndefined();
  expect(local.get(id)?.[type]).toBe(early);
});

it.each([0, 1, 123456])("resolves simultaneous chase choices against native occupancy for seed %d", seed => {
  const { server, replica, send } = setup(undefined, 32);
  const hero = assertHero(server);
  moveEntity(server, hero, { x: 4, y: 2 });
  server.metadata.gameEntity.LEVEL.movementSeed = seed;
  const mobs = [2, 3, 5, 6].map(x => {
    const mob = createCell(server, { x, y: 0 }, "eye", "visible", false).cell!;
    registerEntity(server, mob);
    mob.BEHAVIOUR!.patterns = [{ name: "chase", memory: { range: 8 } }];
    return mob;
  });
  server.cleanup();
  const game = server.metadata.gameEntity;
  game.REFERENCE.delta = game.REFERENCE.tick - 1;
  send(1);
  const view = replica.world;
  const turn = forecastTurn(view);
  if (turn.unresolved) throw turn.unresolved;
  expect(forecastTurn(view)).toBe(turn);
  const origins = mobs.map(mob => ({ ...mob.POSITION }));
  server.update(1);
  expect(mobs.map(mob => mob.POSITION)).not.toEqual(origins);
  for (const [i, mob] of mobs.entries()) {
    const projected = view.assertById(server.getEntityId(mob));
    expect(projected.POSITION).toEqual(origins[i]);
    expect(turn.positions.get(projected)).toEqual(mob.POSITION);
  }
  send(2);
  expect(forecastTurn(view)).not.toBe(turn);
});

it("isolates a missing pursuit target from an independent chase on the same tick", () => {
  const { server, replica, send } = setup(undefined, 32);
  const hero = assertHero(server);
  moveEntity(server, hero, { x: 4, y: 2 });
  const [near, remote, adjacent] = [2, 12, 13].map(x => {
    const mob = createCell(server, { x, y: 2 }, "eye", "visible", false).cell!;
    registerEntity(server, mob);
    mob.BEHAVIOUR!.patterns = [{ name: "chase", memory: { range: 8 } }];
    return server.getEntityId(mob);
  });
  server.cleanup();
  const game = server.metadata.gameEntity;
  game.REFERENCE.delta = game.REFERENCE.tick - 1;
  send(1);
  const view = replica.world;
  view.assertByIdAndComponents(remote, ["BEHAVIOUR"]).BEHAVIOUR.targeting = { active: 9999999 };
  const turn = forecastTurn(view);
  expect(turn.unresolved?.reason).toBe("entity");
  expect(turn.positions.has(view.assertById(remote))).toBe(false);
  expect(turn.positions.has(view.assertById(adjacent))).toBe(false);
  server.update(1);
  expect(turn.positions.get(view.assertById(near))).toEqual(server.assertById(near).POSITION);
  expect(server.assertById(near).POSITION).not.toEqual(view.assertById(near).POSITION);
});

it.each(["prism", "tumbleweed"] as const)("replays %s near the desert edge without a biome map", type => {
  const { server } = setup(undefined, 32);
  server.metadata.role = "authority";
  const game = server.metadata.gameEntity;
  game.LEVEL.biomes = Array.from({ length: 32 }, (_, x) => Array(32).fill(x < 5 ? "desert" : "jungle"));
  const entity = createCell(server, { x: 3, y: 1 }, type, "visible", false).cell!;
  const unit = server.assertComponents(entity, ["BEHAVIOUR", "POSITION", "ORIENTABLE"]);
  unit.ORIENTABLE.facing = "right";
  unit.BEHAVIOUR.patterns = [{ name: type, memory: {} }];
  registerEntity(server, unit);
  server.cleanup();
  const viewer = server.getEntityId(assertHero(server));
  for (const x of [3, 4]) {
    game.REFERENCE.delta = game.REFERENCE.tick - 1;
    const replica = createReplica();
    const area = selectNetworkView(server, viewer);
    const snapshot = createSnapshot(server, area);
    replica.receive({ sequence: x, serverTime: server.metadata.elapsed, snapshot, cells: area.sorted });
    const view = replica.world;
    const actor = view.assertById(server.getEntityId(unit));
    expect(view.metadata.gameEntity.LEVEL.biomes).toEqual([]);
    expect(actor.BEHAVIOUR?.biomeDirections?.includes("right")).toBe(x === 3);
    const turn = forecastTurn(view);
    if (turn.unresolved) throw turn.unresolved;
    const next = nextMobCell(view, actor);
    server.update(1);
    expect(actor.POSITION?.x).toBe(x);
    expect(next ?? actor.POSITION).toEqual(unit.POSITION);
    expect(turn.positions.get(actor)).toEqual(unit.POSITION);
    expect(unit.POSITION.x).toBe(type === "prism" ? 4 : x + 1);
  }
});
