import {
  createAreaWorld,
  assertHero,
  advance,
  giveItems,
} from "../../testing/harness";
import { createSnapshot, createSnapshotCapture } from "../snapshot";
import { NetworkRegion, selectNetworkView } from "./interest";
import { encodeWireState } from "./codec";
import setupInitialize, { initializeArea } from "../systems/initialize";
import { createReplica } from "./replica";
import { createShop } from "../../features/workstations/helpers";
import { setIdentifier } from "../utils";
import { createHero } from "../systems/fate";
import { moveEntity, registerEntity } from "../systems/map";
import { castSpell } from "../systems/trigger";
import { openPopup } from "../systems/popup";
import { ensurePlayerInterface } from "../../bindings/interface";
import { entities } from "..";
import { fire } from "../../game/assets/sprites";
import { createSequence, getSequence } from "../systems/sequence";
import type { DiscoverySequence, DisposeSequence, Sequencable, WeatherSequence } from "../components/sequencable";

it("reuses static rows and detects in-place edits without a render revision", () => {
  const world = createAreaWorld("|♀|"), viewer = world.getEntityId(assertHero(world));
  const entity = world.createEntity();
  const position = { x: 1, y: 1 };
  world.addComponentToEntity(entity, "SEQUENCABLE", { states: {} });
  world.addComponentToEntity(entity, "POSITION", position);
  world.addComponentToEntity(entity, "RENDERABLE", { generation: 1 });
  const view = { viewer, entities: new Set([world.getEntityId(entity)]) };
  const read = (capture: ReturnType<typeof createSnapshotCapture>) =>
    createSnapshot(world, view, capture).entities[0];
  const first = createSnapshotCapture(world), before = read(first);
  const second = createSnapshotCapture(world, first);
  expect(read(second)).toBe(before);
  position.x++;
  const third = createSnapshotCapture(world, second);
  const changed = read(third);
  expect(changed[1].POSITION).toEqual({ x: 2, y: 1 });
  expect(before[1].POSITION).toEqual({ x: 1, y: 1 });
  createSequence<"discovery", DiscoverySequence>(
    world, world.assertComponents(entity, ["SEQUENCABLE", "RENDERABLE"]),
    "discovery", "discoveryIdle", { idle: fire, timestamp: 0, hidden: false, force: false }
  );
  expect(read(createSnapshotCapture(world, third))[1].SEQUENCABLE).toMatchObject({
    states: { discovery: { name: "discoveryIdle" } },
  });
  expect(before[1].SEQUENCABLE).toEqual({ states: {} });
});

it("copies changes to inherited position fields when a row leaves the scalar fast path", () => {
  const world = createAreaWorld("|♀|"), viewer = world.getEntityId(assertHero(world));
  const entity = world.createEntity();
  world.addComponentToEntity(entity, "POSITION", { x: 1, y: 1 });
  const view = { viewer, entities: new Set([world.getEntityId(entity)]) };
  const read = (capture: ReturnType<typeof createSnapshotCapture>) =>
    createSnapshot(world, view, capture).entities[0][1].POSITION;
  const first = createSnapshotCapture(world), before = read(first);
  const prototype = Object.assign(Object.create(null), { y: 1 });
  const position = world.assertComponents(entity, ["POSITION"]);
  position.POSITION = Object.assign(Object.create(prototype), { x: 1 });
  const second = createSnapshotCapture(world, first), same = read(second);
  prototype.y = 2;
  const changed = read(createSnapshotCapture(world, second));
  expect(before).toEqual({ x: 1, y: 1 });
  expect(same).toEqual(before);
  expect(changed).toEqual({ x: 1, y: 2 });
  expect(changed).not.toBe(position.POSITION);
});

it("keeps unchanged nested records across scoped captures without sharing live mutations", () => {
  const world = createAreaWorld("|      |\n| ♀    |\n|      |");
  const hero = assertHero(world), id = world.getEntityId(hero);
  const selected = new Set([id]);
  const first = createSnapshotCapture(world);
  const project = (capture: typeof first) => createSnapshot(world, { viewer: id, entities: selected }, capture).entities[0][1];
  const before = project(first);
  const unchanged = createSnapshotCapture(world, first);
  expect(project(unchanged).INVENTORY).toBe(before.INVENTORY);

  const inventory = world.assertComponents(hero, ["INVENTORY", "POSITION"]);
  giveItems(world, inventory, [{ weapon: "sword", material: "iron", amount: 1 }]);
  const after = project(createSnapshotCapture(world, unchanged));
  expect(after.INVENTORY).not.toBe(before.INVENTORY);
  expect(after.INVENTORY).toEqual(inventory.INVENTORY);
  expect((before.INVENTORY as typeof inventory.INVENTORY).items.length).toBeLessThan(inventory.INVENTORY.items.length);
});

it("keeps a detached inventory when its actor leaves and re-enters the capture", () => {
  const world = createAreaWorld("|♀|"), hero = assertHero(world), id = world.getEntityId(hero);
  const inventory = world.assertComponents(hero, ["INVENTORY", "POSITION"]);
  const selected = new Set([id]);
  const capture = createSnapshotCapture(world);
  const before = createSnapshot(world, { viewer: id, entities: selected }, capture).entities[0][1].INVENTORY;
  const absent = createSnapshotCapture(world, capture);
  expect(createSnapshot(world, { viewer: id, entities: new Set() }, absent).entities).toEqual([]);
  const returned = createSnapshotCapture(world, absent);
  expect(createSnapshot(world, { viewer: id, entities: selected }, returned).entities[0][1].INVENTORY).toBe(before);

  const absentAgain = createSnapshotCapture(world, returned);
  createSnapshot(world, { viewer: id, entities: new Set() }, absentAgain);
  giveItems(world, inventory, [{ weapon: "sword", material: "iron", amount: 1 }]);
  const changed = createSnapshot(world, { viewer: id, entities: selected }, createSnapshotCapture(world, absentAgain)).entities[0][1].INVENTORY;
  expect(changed).not.toBe(before);
  expect(changed).toEqual(inventory.INVENTORY);
});

it("retains normalized presentation args and particles without missing an exact change", () => {
  const world = createAreaWorld("|♀|"), viewer = world.getEntityId(assertHero(world));
  const entity = entities.createAnchor(world, {
    POSITION: { x: 1, y: 1 }, RENDERABLE: { generation: 1 },
    SEQUENCABLE: { states: {} }, SPRITE: fire,
  });
  const id = world.getEntityId(entity), selected = new Set([id]);
  createSequence<"discovery", DiscoverySequence>(world, entity, "discovery", "discoveryIdle", {
    idle: fire, timestamp: 0, hidden: false, force: false,
  });
  const live = getSequence(world, entity, "discovery")!;
  const first = createSnapshotCapture(world);
  const read = (capture: typeof first) =>
    (createSnapshot(world, { viewer, entities: selected }, capture).entities[0][1].SEQUENCABLE as Sequencable).states.discovery!;
  const before = read(first), second = createSnapshotCapture(world, first);
  live.elapsed = 100;
  const same = read(second);
  expect(same.elapsed).toBe(0);
  expect(same.args).toBe(before.args);
  expect(same.particles).toBe(before.particles);

  live.args.force = true;
  const after = read(createSnapshotCapture(world, second));
  expect(after.args.force).toBe(true);
  expect(before.args.force).toBe(false);
  expect(after.args.idle).toBe(after.initialArgs?.idle);
  expect(after.particles).toBe(before.particles);
  expect(after.particles).not.toBe(live.particles);
});

it("keeps live cycles and detached prior records across repeated captures", () => {
  const world = createAreaWorld("|♀|"), viewer = world.getEntityId(assertHero(world));
  const entity = entities.createAnchor(world, {
    POSITION: { x: 1, y: 1 }, RENDERABLE: { generation: 1 },
    SEQUENCABLE: { states: {} }, SPRITE: fire,
  });
  const id = world.getEntityId(entity);
  const shared: Record<string, unknown> = { value: 1, old: true };
  shared.self = shared;
  const args = { first: shared, second: shared, entity };
  createSequence(world, entity, "dispose", "entityDispose", args as unknown as DisposeSequence);
  const selected = new Set([id]);
  let capture = createSnapshotCapture(world);
  const read = () => {
    const components = createSnapshot(world, { viewer, entities: selected }, capture).entities[0][1];
    return (components.SEQUENCABLE as { states: { dispose: { args: typeof args } } }).states.dispose.args;
  };
  const initial = read();
  for (let index = 0; index < 70; index++) {
    capture = createSnapshotCapture(world, capture);
    shared.value = 2 + index;
    delete shared.old;
    const snapshot = read();
    expect(snapshot.first).toBe(snapshot.second);
    expect(snapshot.first.self).toBe(snapshot.first);
    expect(snapshot.first).toMatchObject({ value: shared.value });
    expect(snapshot.first).not.toHaveProperty("old");
    expect(snapshot.entity).toEqual({ $entity: id });
  }
  expect(initial.first).toMatchObject({ value: 1, old: true });
  expect(initial.first.self).toBe(initial.first);
});

it("keeps enumerable field order when a retained sequence member is reinserted", () => {
  const world = createAreaWorld("|♀|"), viewer = world.getEntityId(assertHero(world));
  const entity = entities.createAnchor(world, {
    POSITION: { x: 1, y: 1 }, RENDERABLE: { generation: 1 },
    SEQUENCABLE: { states: {} }, SPRITE: fire,
  });
  const source: { first?: number; second: number } = Object.assign(
    Object.create(Object.assign(Object.create(null), { inherited: true })),
    { first: 1, second: 2 },
  );
  createSequence(world, entity, "dispose", "entityDispose", source as unknown as DisposeSequence);
  const selected = new Set([world.getEntityId(entity)]), first = createSnapshotCapture(world);
  const read = (capture: typeof first) =>
    (createSnapshot(world, { viewer, entities: selected }, capture).entities[0][1].SEQUENCABLE as Sequencable).states.dispose!.args;
  const before = read(first);
  delete source.first;
  source.first = 1;
  const next = read(createSnapshotCapture(world, first));
  expect(Object.keys(next)).toEqual(["second", "first", "inherited"]);
  expect(Object.keys(before)).toEqual(["first", "second", "inherited"]);
});

it("streams nearby terrain and inventory while keeping distant initialized cells on the server", () => {
  const world = createAreaWorld("|      |\n| ♀    |\n|      |", { size: 128 });
  advance(world, 2500);
  initializeArea(world, { x: 55, y: 55 }, { x: 80, y: 80 });
  const hero = assertHero(world),
    id = world.getEntityId(hero);
  giveItems(world, world.assertComponents(hero, ["INVENTORY", "POSITION"]), [
    { weapon: "sword", material: "iron", amount: 1 },
  ]);
  const view = selectNetworkView(world, id);
  const full = createSnapshot(world, {
    viewer: id,
    entities: new Set(world.getEntities([]).map(entity => world.getEntityId(entity))),
  });
  const scoped = createSnapshot(world, view);
  expect(JSON.stringify(encodeWireState(scoped)).length).toBeLessThan(
    JSON.stringify(encodeWireState(full)).length * 0.6
  );
  const replica = createReplica();
  replica.world.metadata.localPlayerId = id;
  replica.receive({
    sequence: 1,
    serverTime: world.metadata.elapsed,
    snapshot: scoped,
    cells: [...view.cells],
  });
  const actor = replica.world.assertByIdAndComponents(id, [
    "INVENTORY",
    "EQUIPPABLE",
  ]);
  expect(actor.INVENTORY.items.length).toBeGreaterThan(0);
  expect(replica.world.getEntityById(actor.EQUIPPABLE.weapon)).toBeDefined();
  expect(replica.world.metadata.gameEntity.LEVEL.initialized[60][60]).toBe(
    false
  );
  expect(world.metadata.gameEntity.LEVEL.initialized[60][60]).toBe(true);
});

it("keeps local landmarks and loads nearby dialogs and inventories on approach", () => {
  const world = createAreaWorld("| ♀    |", { size: 128 });
  const hero = assertHero(world), viewer = world.getEntityId(hero);
  const shop = createShop(world, { x: 64, y: 64 }, { tabs: ["buy"] });
  const other = world.createEntity();
  world.addComponentToEntity(other, "POSITION", { x: 64, y: 65 });
  world.addComponentToEntity(other, "LEVEL_TUTORIAL", {});
  world.addComponentToEntity(other, "INVENTORY", { items: [] });
  const owner = world.assertComponents(other, ["INVENTORY", "POSITION"]);
  giveItems(world, owner, [{ stackable: "coin", amount: 3 }]);
  const itemId = owner.INVENTORY.items.at(-1)!;
  const shopId = world.getEntityId(shop);
  world.cleanup();
  const read = (local = true) => new Map(createSnapshot(
    world, selectNetworkView(world, viewer, local)
  ).entities);
  const far = read();
  expect(far.get(shopId)?.IDENTIFIABLE).toEqual({ name: "guide" });
  expect(far.get(shopId)?.POPUP).toBeUndefined();
  expect(far.has(itemId)).toBe(false);
  expect(read(false).has(itemId)).toBe(false);
  expect(read(false).get(shopId)?.POPUP).toBeDefined();
  moveEntity(world, hero, { x: 63, y: 64 });
  const near = read();
  expect(near.get(shopId)?.POPUP).toMatchObject({ tabs: ["buy"] });
  expect(read(false).get(itemId)?.ITEM).toMatchObject({ amount: 3 });
  expect(near.get(itemId)?.ITEM).toMatchObject({ amount: 3 });
});

it.each([true, false])("keeps dungeon covers in view and one distant tile per room (local %s)", local => {
  const world = createAreaWorld("| ♀    |", { size: 128 });
  const hero = assertHero(world), viewer = world.getEntityId(hero);
  const ids = [127, 62, 63, 64].map(x => {
    const tile = world.createEntity();
    world.addComponentToEntity(tile, "POSITION", { x, y: 0 });
    world.addComponentToEntity(tile, "LEVEL_TUTORIAL", {});
    setIdentifier(world, tile, "north1:float");
    return world.getEntityId(tile);
  });
  world.cleanup();
  const visible = () => {
    const view = selectNetworkView(world, viewer, local);
    return ids.filter(id => view.entities.has(id));
  };
  expect(visible()).toEqual(ids.slice(0, 2));
  moveEntity(world, hero, { x: 64, y: 1 });
  expect(visible()).toEqual(ids);
});

it("keeps the edges of a local island view covered as the player and camera move apart", () => {
  const world = createAreaWorld("|♀|", { size: 128, level: "LEVEL_ISLAND" });
  const hero = assertHero(world), viewer = world.getEntityId(hero);
  const camera = entities.createViewpoint(world, {
    POSITION: { x: 0, y: 0 },
    RENDERABLE: { generation: 1 },
    VIEWABLE: { active: true, priority: 90 },
  });
  registerEntity(world, camera);
  const width = Math.ceil(world.metadata.dimensions.renderedColumns / 2);
  const left = 128 - width - 5, right = width + 6;
  const level = world.metadata.gameEntity.LEVEL;
  level.initialized[left][0] = level.initialized[right][0] = true;
  const view = () => selectNetworkView(world, viewer, true);
  const start = view();
  expect(start.cells.has(right * 128)).toBe(false);
  moveEntity(world, hero, { x: 126, y: 0 });
  moveEntity(world, camera, { x: 3, y: 0 });
  const moved = view();
  expect(moved.center).toBe(start.center);
  expect(moved.cells.has(left * 128)).toBe(true);
  expect(moved.cells.has(right * 128)).toBe(true);
});

it("loads the whole predicted viewport for a second player before the first publication after a warp", () => {
  const world = createAreaWorld("|♀|", { size: 128, level: "LEVEL_ISLAND" });
  world.metadata.warpPlayer = jest.fn();
  const first = assertHero(world), second = createHero(world, first);
  registerEntity(world, second);
  world.cleanup();
  const system = setupInitialize(world);
  system.onUpdate(33);
  const { renderedColumns, renderedRows } = world.metadata.dimensions;
  const x = Math.ceil(renderedColumns / 2) + 3;
  const y = Math.ceil(renderedRows / 2) + 3;
  const level = world.metadata.gameEntity.LEVEL;
  expect(level.initialized[64 + x][64 + y]).toBe(false);
  level.cells[64 + x][64 + y] = "bush";
  moveEntity(world, second, { x: 64, y: 64 });
  system.onUpdate(33);
  world.cleanup();
  const view = selectNetworkView(world, world.getEntityId(second), false, []);
  for (const dx of [-x, x]) for (const dy of [-y, y])
    expect(view.cells.has((64 + dx) * 128 + 64 + dy)).toBe(true);
  const bush = world.getEntities(["POSITION", "HARVESTABLE"]).find(
    entity => entity.POSITION.x === 64 + x && entity.POSITION.y === 64 + y
  );
  expect(bush && view.entities.has(world.getEntityId(bush))).toBe(true);
});

it("streams a margin ahead of a predicted stride across island window boundaries", () => {
  const world = createAreaWorld("|♀|", { size: 128, level: "LEVEL_ISLAND" });
  const hero = assertHero(world);
  const edge = Math.ceil(world.metadata.dimensions.renderedColumns / 2) + 4;
  initializeArea(world, { x: 118, y: 0 }, { x: 60, y: 0 });
  for (let x = 118; x <= 158; x++) {
    moveEntity(world, hero, { x: x % 128, y: 0 });
    const view = selectNetworkView(world, world.getEntityId(hero), false, []);
    expect(view.cells.has(((x + edge) % 128) * 128)).toBe(true);
  }
});

it("shares an island window across a wrapped edge for just one publication", () => {
  const world = createAreaWorld("|♀|", { size: 128, level: "LEVEL_ISLAND" });
  const first = assertHero(world), second = createHero(world, first);
  registerEntity(world, second);
  moveEntity(world, second, { x: 127, y: 1 });
  const regions: NetworkRegion[] = [];
  const view = (player: typeof first) =>
    selectNetworkView(world, world.getEntityId(player), false, regions);
  const a = view(first), b = view(second);
  expect(a.viewer).not.toBe(b.viewer);
  expect(a.entities).toBe(b.entities);
  expect(a.sorted).toBe(b.sorted);
  moveEntity(world, second, { x: 5, y: 1 });
  expect(view(second).center).toEqual(a.center);
  moveEntity(world, second, { x: 7, y: 1 });
  expect(view(second).center).toEqual({ x: 8, y: 0 });
  moveEntity(world, second, { x: 3, y: 1 });
  expect(view(second).center).toEqual({ x: 8, y: 0 });
  moveEntity(world, second, { x: 64, y: 64 });
  expect(view(second).entities).not.toBe(a.entities);
  expect(selectNetworkView(world, a.viewer, false, []).entities).not.toBe(a.entities);
});

it("selects independent views for distant players and includes their camera and wrapped edges", () => {
  const world = createAreaWorld("|      |\n| ♀    |\n|      |", { size: 128 });
  const first = assertHero(world),
    second = createHero(world, first);
  registerEntity(world, second);
  moveEntity(world, second, { x: 64, y: 64 });
  initializeArea(world, { x: 60, y: 60 }, { x: 68, y: 68 });
  const edge = world.createEntity();
  world.addComponentToEntity(edge, "POSITION", { x: 127, y: 1 });
  world.addComponentToEntity(edge, "LEVEL_TUTORIAL", {});
  world.cleanup();
  const a = selectNetworkView(world, world.getEntityId(first)).entities;
  const b = selectNetworkView(world, world.getEntityId(second)).entities;
  const distant = world
    .getEntities(["POSITION"])
    .find((e) => e.POSITION.x === 64 && e.POSITION.y === 63)!;
  expect(a.has(world.getEntityId(distant))).toBe(false);
  expect(b.has(world.getEntityId(distant))).toBe(true);
  expect(a.has(world.getEntityId(edge))).toBe(true);
});

it("keeps attached particles with their native sequence owner in a scoped view", () => {
  const world = createAreaWorld("|♀     |", { size: 128 });
  const viewer = world.getEntityId(assertHero(world));
  const attach = (x: number) => {
    const owner = entities.createAnchor(world, {
      POSITION: { x, y: x },
      RENDERABLE: { generation: 1 },
      SEQUENCABLE: { states: {} },
      SPRITE: fire,
    });
    createSequence(world, owner, "dispose", "entityDispose", { delay: 500 });
    const particle = entities.createParticle(world, {
      PARTICLE: { offsetX: 0, offsetY: 0, offsetZ: 0 },
      RENDERABLE: { generation: 1 },
      SPRITE: fire,
    });
    const id = world.getEntityId(particle);
    getSequence(world, owner, "dispose")!.particles.flame = id;
    return { owner: world.getEntityId(owner), id };
  };
  const near = attach(2);
  const far = attach(64);
  world.cleanup();
  const view = selectNetworkView(world, viewer).entities;
  expect([...view]).toEqual(expect.arrayContaining([near.owner, near.id]));
  expect(view.has(far.owner)).toBe(false);
  expect(view.has(far.id)).toBe(false);
});

it("keeps a targeted storm only for views near its anchor or an active landing cell", () => {
  // Use the island's retained terrain window. Dungeon views follow each step.
  const world = createAreaWorld("|♀|", { size: 128, level: "LEVEL_ISLAND" });
  const observer = assertHero(world), distant = createHero(world, observer);
  registerEntity(world, distant);
  moveEntity(world, distant, { x: 64, y: 64 });
  const observerId = world.getEntityId(observer), distantId = world.getEntityId(distant);
  const view = (id: number) => selectNetworkView(world, id).entities;
  const origin = { ...observer.POSITION };
  view(observerId);
  const landing = { x: origin.x, y: origin.y + 5 };
  moveEntity(world, observer, landing);
  const position = {
    x: origin.x,
    y: origin.y + Math.ceil(world.metadata.dimensions.renderedRows / 2) + 9,
  };
  const anchor = entities.createAnchor(world, {
    POSITION: position, SPRITE: fire, RENDERABLE: { generation: 1 }, SEQUENCABLE: { states: {} },
  });
  registerEntity(world, anchor);
  createSequence<"weather", WeatherSequence>(world, anchor, "weather", "weatherStorm", {
    position, local: { targets: [landing], perTick: 1 },
    generation: -1, intensity: 1, drops: [], type: "rain", start: 0, end: Infinity,
  });
  const anchorId = world.getEntityId(anchor);
  world.cleanup();
  expect(view(observerId).has(anchorId)).toBe(false);

  const drop = entities.createParticle(world, {
    PARTICLE: { offsetX: 0, offsetY: landing.y - position.y, offsetZ: 1 },
    SPRITE: fire, RENDERABLE: { generation: 1 },
  });
  const dropId = world.getEntityId(drop);
  const weather = getSequence(world, anchor, "weather")!;
  weather.particles.drop = dropId;
  weather.args.drops.push({ position: landing, fast: false, timestamp: 0, particle: "drop" });
  world.cleanup();
  expect(view(observerId).has(anchorId)).toBe(true);
  expect(view(observerId).has(dropId)).toBe(true);
  expect(view(distantId).has(anchorId)).toBe(false);
  expect(view(distantId).has(dropId)).toBe(false);

  weather.args.drops = [];
  delete weather.particles.drop;
  expect(view(observerId).has(anchorId)).toBe(false);
  expect(view(observerId).has(dropId)).toBe(false);
});

it("keeps explored terrain out of the player view when the map opens", () => {
  const world = createAreaWorld("|      |\n| ♀    |\n|      |", { size: 128 });
  const hero = assertHero(world);
  const ui = ensurePlayerInterface(world, hero);
  const popup = world.assertByIdAndComponents(ui.use, ["POPUP"]);
  popup.POPUP.horizontalIndex = popup.POPUP.tabs.indexOf("map");
  openPopup(world, hero, popup, true);
  initializeArea(world, { x: 60, y: 60 }, { x: 68, y: 68 });
  const view = selectNetworkView(world, world.getEntityId(hero));
  expect(view.cells).not.toContain(64 * 128 + 64);
  expect(view.entities.has(world.getEntityId(popup))).toBe(true);
});

it("keeps the existing terrain window when a nearby dialog takes the camera", () => {
  const world = createAreaWorld("| ♀    |", { size: 128 });
  const hero = assertHero(world);
  const player = world.getEntityId(hero);
  const camera = entities.createViewpoint(world, {
    POSITION: { x: 2, y: 123 },
    RENDERABLE: { generation: 1 },
    VIEWABLE: { active: false, owner: player, priority: 90 },
  });
  registerEntity(world, camera);
  const edge = { x: 2, y: 128 - Math.ceil(world.metadata.dimensions.renderedRows / 2) - 10 };
  world.metadata.gameEntity.LEVEL.initialized[edge.x][edge.y] = true;
  const cells = () => selectNetworkView(world, player).cells;
  const before = cells();
  camera.VIEWABLE.active = true;
  expect(cells()).toEqual(before);
  camera.POSITION.y = 110;
  expect(cells()).toContain(edge.x * 128 + edge.y);
});

it("streams the next dungeon row on each step even without a multiplayer camera", () => {
  const world = createAreaWorld("| ♀    |", { size: 128 });
  const hero = assertHero(world);
  const player = world.getEntityId(hero);
  const edge = 128 - Math.ceil(world.metadata.dimensions.renderedRows / 2) - 6;
  world.metadata.gameEntity.LEVEL.initialized[1][edge] = true;
  const cells = () => selectNetworkView(world, player).cells;
  expect(cells()).not.toContain(128 + edge);
  moveEntity(world, hero, { x: 1, y: 127 });
  expect(cells()).toContain(128 + edge);
});

it("shares identical player and camera windows only while both match", () => {
  const world = createAreaWorld("| ♀    |", { size: 128 });
  const player = world.getEntityId(assertHero(world));
  const camera = entities.createViewpoint(world, {
    POSITION: { x: 60, y: 60 },
    RENDERABLE: { generation: 1 },
    VIEWABLE: { active: true, owner: player, priority: 90 },
  });
  registerEntity(world, camera);
  const regions: NetworkRegion[] = [];
  const view = () => selectNetworkView(world, player, false, regions);
  const start = view();
  expect(view().entities).toBe(start.entities);
  moveEntity(world, camera, { x: 60, y: 70 });
  expect(view().entities).not.toBe(start.entities);
  camera.VIEWABLE.active = false;
  expect(view().entities).not.toBe(start.entities);
});

it("shares whole rows across different horizontal centers", () => {
  const world = createAreaWorld("| ♀    |", { size: 32 });
  const hero = assertHero(world);
  const regions: NetworkRegion[] = [];
  const view = () => selectNetworkView(world, world.getEntityId(hero), false, regions);
  const start = view();
  moveEntity(world, hero, { x: 2, y: 0 });
  expect(view().entities).toBe(start.entities);
  expect(view().center).toEqual(hero.POSITION);
  moveEntity(world, hero, { x: 2, y: 1 });
  expect(view().entities).not.toBe(start.entities);
});

it("includes a beam reaching the viewport from beyond the terrain window", () => {
  const world = createAreaWorld("|♀|", { size: 128, level: "LEVEL_ISLAND" });
  const viewer = assertHero(world), caster = createHero(world, viewer);
  registerEntity(world, caster);
  const position = { x: 0, y: Math.ceil(world.metadata.dimensions.renderedRows / 2) + 10 };
  moveEntity(world, caster, position);
  const beam = castSpell(world, caster, {
    ITEM: { carrier: world.getEntityId(caster), bound: true, amount: 1, spell: "beam", material: "wood" },
  }, "up");
  world.cleanup();
  const view = selectNetworkView(world, world.getEntityId(viewer));
  expect(view.cells.has(position.y)).toBe(false);
  expect(view.entities.has(world.getEntityId(beam))).toBe(true);
});

it("shares only the active rain in each view of a common storm", () => {
  const world = createAreaWorld("|♀|", { size: 128, level: "LEVEL_ISLAND" });
  const first = assertHero(world), second = createHero(world, first);
  registerEntity(world, second);
  moveEntity(world, second, { x: 64, y: 64 });
  initializeArea(world, { x: 60, y: 60 }, { x: 68, y: 68 });
  const anchor = entities.createAnchor(world, {
    POSITION: { ...first.POSITION }, SPRITE: fire, RENDERABLE: { generation: 1 }, SEQUENCABLE: { states: {} },
  });
  registerEntity(world, anchor);
  const drops = [first, second].map((player, index) => ({
    position: { ...player.POSITION }, fast: false, timestamp: 0, particle: String(index),
  }));
  createSequence<"weather", WeatherSequence>(world, anchor, "weather", "weatherStorm", {
    position: first.POSITION, generation: 0, intensity: 30, drops, type: "rain", start: 0, end: Infinity,
    batches: drops.map(({ position }) => [0, position.x * 128 + position.y, 1, 42]),
  });
  world.cleanup();
  const capture = createSnapshotCapture(world);
  for (const [index, player] of [first, second].entries()) {
    const view = selectNetworkView(world, world.getEntityId(player));
    const snapshot = createSnapshot(world, view, capture);
    const row = snapshot.entities.find(([id]) => id === world.getEntityId(anchor))!;
    const states = (row[1].SEQUENCABLE as Sequencable).states;
    expect(states.weather?.args.drops).toEqual([]);
    const { x, y } = drops[index].position;
    expect(states.weather?.args.batches).toEqual([[0, x * 128 + y, 1, 42]]);
  }
  expect(getSequence(world, anchor, "weather")?.args.drops).toHaveLength(2);
});

it("keeps the far edge of a centered Dungeon camera while either player walks to the wall", () => {
  const world = createAreaWorld("|♀|", { size: 128, level: "LEVEL_TUTORIAL" });
  world.metadata.warpPlayer = jest.fn();
  const hero = assertHero(world);
  const camera = world.assertByIdAndComponents(ensurePlayerInterface(world, hero).camera, ["VIEWABLE", "POSITION"]);
  camera.VIEWABLE.active = true;
  moveEntity(world, camera, { x: 0, y: 0 });
  world.metadata.dimensions = { ...world.metadata.dimensions, renderedColumns: 33 };
  for (const x of [16, 112]) world.metadata.gameEntity.LEVEL.initialized[x][0] = true;
  world.cleanup();
  for (const x of [9, 119]) {
    moveEntity(world, hero, { x, y: 0 });
    const view = selectNetworkView(world, world.getEntityId(hero), false, []);
    for (const edge of [16, 112]) expect(view.cells.has(edge * 128)).toBe(true);
  }
});

it("follows inventories across a shared Island window boundary", () => {
  const world = createAreaWorld("| ♀    |", { size: 128, level: "LEVEL_ISLAND" });
  const hero = assertHero(world);
  const chest = world.createEntity();
  world.addComponentToEntity(chest, "POSITION", { x: 64, y: 64 });
  world.addComponentToEntity(chest, "LEVEL_ISLAND", {});
  world.addComponentToEntity(chest, "INVENTORY", { items: [] });
  const carrier = world.assertComponents(chest, ["INVENTORY", "POSITION"]);
  registerEntity(world, carrier);
  giveItems(world, carrier, [{ stackable: "coin", amount: 3 }]);
  const coin = carrier.INVENTORY.items.at(-1)!;
  world.cleanup();
  const inside = () => selectNetworkView(world, world.getEntityId(hero), false, []).entities.has(coin);
  moveEntity(world, carrier, { x: 64, y: 64 });
  expect(inside()).toBe(false);
  moveEntity(world, carrier, { ...hero.POSITION });
  expect(inside()).toBe(true);
  moveEntity(world, carrier, { x: 64, y: 64 });
  expect(inside()).toBe(false);
});
