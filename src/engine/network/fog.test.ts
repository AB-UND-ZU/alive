import { getSceneFrame } from "../../renderers/interface/frame";
import { getRenderedPosition } from "../motion";
import { resolveSprite } from "../../game/assets/spriteIds";
import { createCell } from "../../bindings/creation";
import { ensurePlayerInterface } from "../../bindings/interface";
import { placeDrop } from "../../features/items/helpers";
import { sendHostCommand } from "../../testing/hostCommands";
import { assertHero, createAreaWorld, giveItems } from "../../testing/harness";
import { exploredCell, fogVisibility } from "../components/fog";
import { mapData } from "../mapPresentation";
import { createSnapshot } from "../snapshot";
import { createHero } from "../systems/fate";
import { disposeEntity, moveEntity, registerEntity } from "../systems/map";
import { hasCompletedTargets } from "../systems/popup";
import setupVisibility, { forgetCell, revealRoom } from "../systems/visibility";
import { setIdentifier } from "../utils";
import { castSpell } from "../systems/trigger";
import { createSequence, getParticles, getSequence } from "../systems/sequence";
import { createReplica } from "./replica";
import { createHost } from "./host";

const at = (x: number, y = 1) => ({ x, y });
const index = (x: number, y = 1) => x * 32 + y;

function createObserver(host: ReturnType<typeof createHost>, account: string) {
  const replica = createReplica();
  const view = replica.world;
  view.metadata.localPlayerId = host.actorId(account);
  view.metadata.network = { move: jest.fn(), action: jest.fn(), pause: jest.fn(), render: jest.fn() };
  return replica;
}

function renderView(host: ReturnType<typeof createHost>, account: string) {
  const replica = createObserver(host, account);
  replica.receive(host.frame(account));
  replica.render(33);
  return replica.world;
}

function setup(area = "|            |\n| ♀    █     |\n|            |") {
  const initial = createAreaWorld(area, {
    level: "LEVEL_ISLAND", size: 32,
  });
  const hero = initial.assertComponents(assertHero(initial), ["PLAYER", "SPAWNABLE", "BELONGABLE", "POSITION"]);
  const second = createHero(initial, hero);
  registerEntity(initial, second);
  for (const [i, player] of [hero, second].entries()) {
    player.PLAYER.accountId = String(i);
    ensurePlayerInterface(initial, player);
  }
  const { POSITION, SPAWNABLE, BELONGABLE } = hero;
  const host = createHost({
    elapsed: 0, epoch: 1, commit: 0,
    realms: [{ snapshot: createSnapshot(initial), spawn: { POSITION, SPAWNABLE, BELONGABLE } }],
  });
  const world = host.worldFor("0")!;
  const [a, b] = ["0", "1"].map(account =>
    world.assertByIdAndComponents(host.join(account), ["PLAYER", "POSITION", "LIGHT", "SEQUENCABLE", "STATS", "INVENTORY"]));
  for (const player of [a, b]) {
    delete player.SEQUENCABLE.states.vision;
    player.LIGHT.visibility = 3.55;
  }
  moveEntity(world, a, at(4));
  moveEntity(world, b, at(9));
  const add = (x: number, cell = "bush") => {
    const entity = world.assertComponents(createCell(world, at(x), cell, "hidden", false).cell,
      ["POSITION", "FOG", "SPRITE"]);
    registerEntity(world, entity);
    return entity;
  };
  const target = add(7);
  const targetId = world.getEntityId(target);
  setIdentifier(world, target, "landmark");
  host.step();
  return { host, world, a, b, add, target, targetId };
}

it.each([false, true])("previews the moving player's terrain and units and respects walls (wall %s)", wall => {
  const { host, world, a, b, targetId } = setup(wall
    ? undefined
    : "|            |\n| ♀          |\n|            |");
  moveEntity(world, b, at(7));
  for (let i = 0; i < 20; i++) host.step();
  a.LIGHT.visibility = 1.5;
  forgetCell(world, index(7));
  host.step();
  const replica = createReplica(undefined, () => 1);
  const view = replica.world;
  const id = world.getEntityId(a);
  view.metadata.localPlayerId = id;
  replica.receive(host.frame("0"));
  const actor = view.assertByIdAndComponents(id, ["POSITION"]);
  const target = view.assertByIdAndComponents(targetId, ["FOG"]);
  const visible = (entityId: number) => getSceneFrame(view, 21, 11)
    .some(sprite => sprite.entity === view.getEntityById(entityId) && !sprite.hidden && !sprite.fog);
  expect(visible(targetId)).toBe(false);

  replica.prediction.move(["right"]);
  for (let i = 0; i < 12 && getRenderedPosition(actor).x === 4; i++) replica.render(34);
  expect(getRenderedPosition(actor)).toEqual(at(5));
  expect(visible(targetId)).toBe(!wall);
  expect(visible(world.getEntityId(b))).toBe(!wall);
  expect(target.FOG.visibility).toBe("hidden");
  expect(view.metadata.visibleCells.has(index(7))).toBe(false);
  expect(a.PLAYER.sight?.[index(7)]).toBeUndefined();

  // Missing terrain on the other side must not delay this direction.
  const grid = view.metadata.gameEntity.LEVEL.initialized;
  grid[4][1] = false;
  const neighbor = view.assertByIdAndComponents(world.getEntityId(b), ["FOG"]);
  neighbor.FOG.visibility = "fog";
  expect(visible(world.getEntityId(b))).toBe(!wall);
  neighbor.FOG.visibility = "hidden";
  expect(visible(targetId)).toBe(!wall);
  grid[4][1] = true;

  // An unloaded cell between the player and the bush might hide a wall.
  const level = view.metadata.gameEntity.LEVEL;
  level.initialized[6][1] = false;
  expect(visible(targetId)).toBe(false);
  expect(visible(world.getEntityId(b))).toBe(false);
  level.initialized[6][1] = true;
  expect(visible(targetId)).toBe(!wall);

  replica.prediction.rejected(1);
  expect(visible(world.getEntityId(b))).toBe(false);
  expect(visible(targetId)).toBe(false);
});

it("separates live sight, remembered terrain and unseen cells even inside one broadcast window", () => {
  const { host, world, a, b, target, targetId } = setup();
  const publish = () => {
    const end = host.beginPublication();
    try {
      return ["0", "1"].map(id => host.frame(id, -1, true));
    } finally { end(); }
  };
  const [left, right] = publish();
  expect(left.cells).toBe(right.cells);
  expect(left.visibleCells).not.toContain(index(7));
  expect(right.visibleCells).toContain(index(7));
  expect(new Map(left.snapshot.entities).get(targetId)?.FOG).toMatchObject({ visibility: "hidden" });
  expect(new Map(right.snapshot.entities).get(targetId)?.FOG).toMatchObject({ visibility: "visible" });
  expect(fogVisibility(world, a, b)).toBe("hidden");
  moveEntity(world, b, a.POSITION);
  host.step();
  const [unknown, remembered] = publish();
  expect(unknown.visibleCells).toEqual(remembered.visibleCells);
  expect(unknown.snapshot).not.toBe(remembered.snapshot);
  expect(new Map(remembered.snapshot.entities).get(targetId)?.FOG).toMatchObject({ visibility: "fog" });
  expect(new Map(unknown.snapshot.entities).get(targetId)?.FOG).toMatchObject({ visibility: "hidden" });
  const wall = world.getEntities(["POSITION", "LIGHT"]).find(e => e.POSITION.x === 6 && e.LIGHT.darkness)!;
  disposeEntity(world, wall);
  host.step();
  expect(fogVisibility(world, target, a)).toBe("visible");
  expect(target.FOG.visibility).toBe("hidden");
  for (const snapshot of [host.frame("0").snapshot, right.snapshot, right.parts!.personal]) {
    for (const [, components] of snapshot.entities) {
      if (!components.PLAYER) continue;
      expect(components.PLAYER).not.toHaveProperty("explored");
      expect(components.PLAYER).not.toHaveProperty("sight");
    }
  }
});

it("checks map rows, landmarks and quest completion against the visitor, including after reload", () => {
  const { host, world, a, b, target } = setup();
  world.addComponentToEntity(target, "POI", { sprite: resolveSprite(target.SPRITE) });
  const quest = { identifier: "landmark", amount: 1, unit: "eye" as const };
  expect(hasCompletedTargets(world, a, quest)).toBe(false);
  expect(hasCompletedTargets(world, b, quest)).toBe(true);
  for (const viewer of [a, b]) {
    const data = mapData(world, 1, viewer);
    expect(!!data.terrain[7][1]?.trim()).toBe(viewer === b);
    expect(!!data.points[index(7)]).toBe(viewer === b);
  }
  host.disconnect("1");
  host.step();
  expect(b.PLAYER.sight).toBeUndefined();
  expect(world.metadata.visibleCells.has(index(7))).toBe(false);
  const restored = createHost(host.save());
  for (const id of ["0", "1"]) {
    const realm = restored.worldFor(id)!;
    const player = realm.assertByIdAndComponents(restored.join(id), ["PLAYER"]);
    expect(hasCompletedTargets(realm, player, quest)).toBe(id === "1");
  }
});

it("keeps covers and room memory per visitor, including wrapped boundaries", () => {
  const { world, a, b, add } = setup();
  const cover = add(7, "float");
  setIdentifier(world, cover, "vault:float");
  revealRoom(world, at(-2, -1), at(8, 2), a, "vault");
  expect(fogVisibility(world, cover, a)).toBe("hidden");
  expect(fogVisibility(world, cover, b)).toBe("fog");
  expect(exploredCell(a.PLAYER.explored?.LEVEL_ISLAND?.cells, index(30, 31))).toBe(true);
  expect(exploredCell(b.PLAYER.explored?.LEVEL_ISLAND?.cells, index(30, 31))).toBeUndefined();
  expect(a.PLAYER.sight?.[index(7)]).toBeUndefined();
  revealRoom(world, at(-2, -1), at(8, 2), b, "vault");
  expect(fogVisibility(world, cover, b)).toBe("hidden");
  forgetCell(world, index(30, 31));
  for (const player of [a, b])
    expect(exploredCell(player.PLAYER.explored?.LEVEL_ISLAND?.cells, index(30, 31))).toBeUndefined();
});

it("remembers a whole structure from a fragment but grants interior sight only to its occupant", () => {
  const { host, world, a, b, add } = setup();
  const root = add(17);
  const part = add(12);
  const structure = world.getEntityId(root);
  world.addComponentToEntity(root, "STRUCTURABLE", {});
  world.addComponentToEntity(part, "FRAGMENT", { structure });
  host.step();
  world.addComponentToEntity(root, "LAYER", { structure });
  expect(fogVisibility(world, root, b)).toBe("fog");
  expect(fogVisibility(world, root, a)).toBe("hidden");
  const visibility = setupVisibility(world);
  world.assertComponents(b, ["LAYER"]).LAYER.structure = structure;
  visibility.onUpdate(0);
  expect(fogVisibility(world, root, b)).toBe("visible");
  expect(fogVisibility(world, root, a)).toBe("hidden");
  delete b.LAYER!.structure;
  visibility.onUpdate(0);
  expect(fogVisibility(world, root, b)).toBe("fog");
});

it("assigns remote lights to casters and arena occupants and removes sight on the last dark frame", () => {
  const { host, world, a, b, add } = setup();
  const light = add(20);
  const ids = [a, b].map(player => world.getEntityId(player));
  world.addComponentToEntity(light, "LIGHT", { brightness: 0, darkness: 0, visibility: 2 });
  world.addComponentToEntity(light, "BAITABLE", { caster: ids[0], amount: 1 });
  host.step();
  expect([a, b].map(p => fogVisibility(world, light, p))).toEqual(["visible", "hidden"]);
  const source = world.assertComponents(light, ["LIGHT"]);
  source.LIGHT.viewers = [ids[1]];
  source.LIGHT.brightness = 2;
  host.step();
  const lightId = world.getEntityId(light);
  const projected = (id: string) => new Map(host.frame(id).snapshot.entities).get(lightId)?.LIGHT;
  expect(projected("0")).toEqual({ brightness: 0, darkness: 0, visibility: 0 });
  expect(projected("1")).toEqual({ brightness: 2, darkness: 0, visibility: 2 });
  expect([a, b].map(p => fogVisibility(world, light, p))).toEqual(["fog", "visible"]);
  source.LIGHT.viewers = ids;
  host.step();
  expect([a, b].map(p => fogVisibility(world, light, p))).toEqual(["visible", "visible"]);
  source.LIGHT.visibility = a.LIGHT.visibility = b.LIGHT.visibility = 0;
  host.step();
  expect(world.metadata.visibleCells.size).toBe(0);
  expect([a, b].map(p => fogVisibility(world, light, p))).toEqual(["fog", "fog"]);
});

it("does not award XP through a wall to a closer player who cannot see the drop", () => {
  const { host, world, a, b } = setup();
  moveEntity(world, a, at(5));
  moveEntity(world, b, at(10));
  placeDrop(world, at(7), [{ stat: "xp", amount: 1 }]);
  const start = [a.STATS.xp, b.STATS.xp];
  for (let frame = 0; frame < 150; frame++) host.step();
  expect([a.STATS.xp, b.STATS.xp]).toEqual([start[0], start[1] + 1]);
});

it("draws only the visible part of an XP burst and hides the entire burst behind a wall", () => {
  const { host, world, a, b } = setup();
  moveEntity(world, a, at(5));
  moveEntity(world, b, at(10));
  placeDrop(world, at(7), [{ stat: "xp", amount: 1 }]);
  b.LIGHT.visibility = 2.3;
  const burst = () => world.getEntities(["CASTABLE", "SEQUENCABLE"]).find(e => e.SEQUENCABLE.states.xp);
  for (let i = 0; i < 30 && !burst(); i++) host.step();
  const id = world.getEntityId(burst()!);
  const visibleBurst = (account: string) => {
    const view = renderView(host, account);
    const spell = view.assertById(id);
    const particles = getParticles(view, spell);
    return { particles, cells: view.metadata.visibleCells };
  };
  expect(visibleBurst("0").particles).toHaveLength(0);
  const { particles, cells } = visibleBurst("1");
  expect(particles.length).toBeGreaterThan(0);
  expect(particles.length).toBeLessThan(4);
  for (const { PARTICLE } of particles)
    expect(cells.has(index(7 + PARTICLE.offsetX, (33 + PARTICLE.offsetY) % 32))).toBe(true);
});

it("keeps fire and fountain particles in the scene without revealing the hidden player", () => {
  const { world, host, b, add } = setup();
  const fountain = add(10, "fountain");
  const burning = world.assertComponents(b, ["AFFECTABLE", "SEQUENCABLE", "RENDERABLE"]);
  burning.AFFECTABLE.burn = 5;
  createSequence(world, burning, "burn", "fireBurn", { generation: 0 });
  host.step();
  const view = renderView(host, "0");
  const scene = getSceneFrame(view, 21, 11);
  for (const source of [b, fountain]) {
    const anchor = view.assertById(world.getEntityId(source));
    expect(anchor.FOG?.visibility).not.toBe("visible");
    expect(scene.some(sprite => sprite.entity === anchor && sprite.particle && !sprite.hidden)).toBe(true);
  }
  expect(view.metadata.visibleCells.has(index(9))).toBe(false);
});

it("shows a moving blast across the sight boundary for both viewers, including late arrivals", () => {
  const { host, world, a } = setup();
  const blast = castSpell(world, a, {
    ITEM: { carrier: world.getEntityId(a), bound: true, amount: 1, spell: "blast", material: "gold" },
  }, "right");
  const id = world.getEntityId(blast);
  const visible = (account: string) => {
    const view = renderView(host, account);
    return getParticles(view, view.assertById(id)).some(p => p.PARTICLE.amount === 3);
  };
  for (let tick = 0; tick < 16; tick++) host.step();
  expect(visible("0")).toBe(true);
  expect(visible("1")).toBe(true);
  for (let tick = 0; tick < 84; tick++) host.step();
  expect(visible("0")).toBe(true);
  expect(visible("1")).toBe(true);
});

it("chases the visible player when a nearer player is behind a wall", () => {
  const { host, world, a, b, add } = setup();
  moveEntity(world, a, at(5));
  moveEntity(world, b, at(10));
  const eye = add(7, "eye");
  host.step();
  expect(fogVisibility(world, eye, a)).toBe("hidden");
  expect(fogVisibility(world, eye, b)).toBe("visible");
  for (let frame = 0; frame < 60 && eye.POSITION.x === 7; frame++) host.step();
  expect(eye.POSITION.x).toBe(8);
});

it("shows a fishing line only up to the observer's own sight boundary", () => {
  const lake = Array.from({ length: 11 }, (_, i) =>
    i === 5 ? "|♀ ≈≈≈≈≈≈≈≈≈≈|" : "|≈≈≈≈≈≈≈≈≈≈≈≈|").join("\n");
  const { host, world, a, b } = setup(lake);
  for (const player of [a, b]) {
    moveEntity(world, player, at(0, 5));
    player.LIGHT.visibility = 1.5;
  }
  giveItems(world, a, [
    { tool: "hook", material: "wood", amount: 1 },
    { stackable: "worm", amount: 2 },
  ]);
  for (let frame = 0; frame < 60; frame++) {
    if (frame === 5) sendHostCommand(host, "0", { kind: "skill" });
    if (frame === 8) sendHostCommand(host, "0", ["right"]);
    if (frame === 14) sendHostCommand(host, "0", []);
    host.step();
  }

  const bait = world.getEntities(["BAITABLE", "POSITION"])[0];
  expect(fogVisibility(world, bait, a)).toBe("visible");
  expect(fogVisibility(world, bait, b)).toBe("hidden");
  const line = (account: string) => {
    const view = renderView(host, account);
    const caster = view.assertById(world.getEntityId(a));
    return getParticles(view, caster).map(p => p.PARTICLE.offsetX);
  };
  expect(line("0")).toContain(bait.POSITION.x);
  expect(line("1")).not.toContain(bait.POSITION.x);
  expect(line("1")).toContain(1);
});

it.each(["beam", "wave", "bolt", "dash"] as const)(
  "shows a visible %s in full without revealing terrain or a hidden caster",
  spell => {
    const { host, world, a, b } = setup();
    // A close observer can see the launch but not the far end of the spell.
    b.LIGHT.visibility = 1.6;
    moveEntity(world, b, at(3));
    const effect = castSpell(world, a, {
      ITEM: { carrier: world.getEntityId(a), bound: true, amount: 1, spell, material: "iron" },
    }, "up");
    const id = world.getEntityId(effect);
    const replica = createObserver(host, "1");
    const view = replica.world;
    for (let frame = 0; frame < (spell === "dash" ? 8 : 27); frame++) {
      host.step();
      replica.receive(host.frame("1"));
      replica.render(1000 / 30);
    }
    const anchor = view.assertById(id);
    const state = getSequence(view, anchor, spell === "bolt" ? "aura" : "spell")!;
    expect(view.metadata.visibleCells.has(index(4))).toBe(true);
    expect(view.metadata.visibleCells.has(index(4, 29))).toBe(false);
    const particles = Object.values(state.particles);
    expect(particles.length).toBeGreaterThan(0);
    expect(getParticles(view, anchor).map(p => view.getEntityId(p))).toEqual(particles);

    // A spectator joining now should see the same rings and bolts as one
    // who watched the cast from the start.
    const spectator = createObserver(host, "1");
    spectator.receive(host.frame("1"));
    spectator.render(1000 / 30);
    const joined = spectator.world.assertById(id);
    const replay = getSequence(spectator.world, joined, spell === "bolt" ? "aura" : "spell")!;
    expect(Object.keys(replay.particles)).toEqual(Object.keys(state.particles));
    expect(getParticles(spectator.world, joined).map(p => p.SPRITE.id))
      .toEqual(getParticles(view, anchor).map(p => p.SPRITE.id));

    moveEntity(world, b, at(18));
    host.step();
    replica.receive(host.frame("1"));
    replica.render(33);
    expect(view.metadata.visibleCells.has(index(4))).toBe(false);
    expect(getParticles(view, anchor).length).toBeGreaterThan(0);
  }
);

it("resumes an incoming beam in flight when the caster is outside sight", () => {
  const { host, world, a, b } = setup();
  moveEntity(world, b, at(4, 8));
  const beam = castSpell(world, b, {
    ITEM: { carrier: world.getEntityId(b), bound: true, amount: 1, spell: "beam", material: "iron" },
  }, "up");
  for (let tick = 0; tick < 32; tick++) host.step();
  const view = renderView(host, "0");
  const anchor = view.assertById(world.getEntityId(beam));
  expect(view.metadata.visibleCells.has(index(4, 8))).toBe(false);
  expect(view.metadata.visibleCells.has(index(4, 28))).toBe(false);
  const state = getSequence(view, anchor, "spell")!;
  const visible = getParticles(view, anchor);
  expect(visible.some(p => p.PARTICLE.amount === 2)).toBe(true);
  expect(visible).toHaveLength(Object.keys(state.particles).length);
  expect(a.POSITION).toEqual(at(4));
});

it("keeps an incoming bolt visible between snapshots without showing its caster", () => {
  const { host, world, b } = setup();
  moveEntity(world, b, at(4, 8));
  const bolt = castSpell(world, b, {
    ITEM: { carrier: world.getEntityId(b), bound: true, amount: 1, spell: "bolt", material: "iron" },
  }, "up");
  for (let tick = 0; tick < 19; tick++) host.step();
  const replica = createObserver(host, "0");
  replica.receive(host.frame("0"));
  replica.render(0);
  const view = replica.world;
  const anchor = view.assertById(world.getEntityId(bolt));
  expect(getParticles(view, anchor)).toHaveLength(1);
  replica.render(200);
  expect(getParticles(view, anchor)).toHaveLength(1);
  expect(view.metadata.visibleCells.has(index(4, 8))).toBe(false);
});

it("previews a shovel impact and digs through the host's retained air mask", () => {
  const { host, world, a } = setup();
  const masks = () => world.getEntities(["FOG", "POSITION"]).filter(tile =>
    tile.FOG.type === "air" && tile.POSITION.x === a.POSITION.x && tile.POSITION.y === a.POSITION.y);
  expect(masks()).toHaveLength(1);
  giveItems(world, a, [
    { weapon: "sword", material: "wood", amount: 1 },
    { tool: "shovel", material: "wood", amount: 1 },
  ]);
  for (let i = 0; i < 35; i++) host.step();
  const replica = createObserver(host, "0");
  replica.receive(host.frame("0"));
  const hero = replica.world.assertById(world.getEntityId(a));
  const finish = replica.prediction.action("skill", 1);
  for (let i = 0; i < 20; i++) replica.render(33);
  expect(getSequence(replica.world, hero, "condition")?.particles.soil).toBeLessThan(0);
  finish?.(true);
  expect(getSequence(replica.world, hero, "condition")).toBeUndefined();
  expect(sendHostCommand(host, "0", { kind: "skill" })).toBe(true);
  for (let i = 0; i < 30; i++) host.step();
  expect(world.getEntities(["FARMABLE", "POSITION"]).map(tile => tile.POSITION)).toContainEqual(a.POSITION);
  expect(masks()).toHaveLength(1);
});
