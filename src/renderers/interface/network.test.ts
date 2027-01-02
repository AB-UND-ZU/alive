import { createHost } from "../../engine/network/host";
import { createReplica } from "../../engine/network/replica";
import { createFrameClock } from "./clock";
import { getSceneFrame } from "./frame";
import { getTerminalFrame } from "../terminal/screen";
import { frameToText } from "../terminal/frame";
import { moveEntity, registerEntity } from "../../engine/systems/map";
import { createPopup, openPopup } from "../../engine/systems/popup";
import { createText } from "../../game/assets/ui";
import { entities } from "../../engine";
import { none } from "../../game/assets/sprites";
import { createCell } from "../../bindings/creation";
import { createSequence, getSequence } from "../../engine/systems/sequence";
import { getMotion, sampleMotion } from "../../engine/motion";
import { presentations } from "../../engine/presentation";
import { renderPopup } from "../../game/assets/utils";

it("uses the selected character's camera, HUD and private dialog in shared scene frames", () => {
  const host = createHost();
  host.join("first");
  const id = host.join("second");
  host.identify("second", "Second", true);
  const world = host.world;
  const first = world.getEntityById(host.actorId("first"))!;
  const second = world.getEntityById(id)!;
  moveEntity(world, first, { x: 0, y: 0 });
  moveEntity(world, second, { x: 20, y: 20 });
  second.STATS!.hp = second.STATS!.maxHp = 17;
  const replica = createReplica();
  replica.world.metadata.localPlayerId = id;
  replica.install(host.frame("second"));
  replica.world.metadata.network = {
    move: jest.fn(),
    action: jest.fn(),
    pause: jest.fn(),
    render: replica.render,
  };
  createFrameClock(replica.world).advance(300);
  const actor = replica.world.getEntityById(id)!;
  const scene = getSceneFrame(replica.world, 33, 13, undefined, {
    instant: true,
    fogCells: true,
  });
  expect(
    scene.some(
      (entry) => entry.entity === actor && entry.x >= 0 && entry.x < 33
    )
  ).toBe(true);
  expect(frameToText(getTerminalFrame(replica.world, 80, 30))).toContain(
    "17/17"
  );
  const source = world
    .getEntities(["POPUP"])
    .find((entity) => entity.POPUP.tabs.includes("info"))!;
  createPopup(world, source, {
    tabs: ["info"],
    lines: [[createText("Private second")]],
  });
  openPopup(world, second, source);
  for (let frame = 0; frame < 60; frame++) host.step();
  replica.install(host.frame("second"));
  replica.render(300);
  expect(frameToText(getTerminalFrame(replica.world, 80, 30))).toContain(
    "Private second"
  );
});

const delayedPopup = (ticks: number, row = 0) => {
  const host = createHost();
  const id = host.join("reader");
  host.identify("reader", "Reader", false);
  const world = host.world;
  const replica = createReplica();
  replica.world.metadata.localPlayerId = id;
  replica.install(host.frame("reader"));
  const actor = world.assertByIdAndComponents(id, ["PLAYER", "POSITION", "ACTIONABLE", "RENDERABLE"]);
  const source = world.getEntities(["POPUP"]).find((entity) => entity.POPUP.tabs.includes("info"))!;
  createPopup(world, source, {
    tabs: ["info"],
    lines: [Array.from({ length: 20 }, (_, row) => createText(`Row ${row}`))],
  });
  openPopup(world, actor, source);
  for (let i = 0; i < ticks; i++) host.step();
  const popup = world.assertByIdAndComponents(actor.PLAYER.popup, ["POPUP"]);
  popup.POPUP.verticalIndezes[0] = row;
  const popupId = world.getEntityId(popup);
  const frame = host.frame("reader");
  replica.install(frame);
  const local = replica.world.assertByIdAndComponents(popupId, ["POPUP", "RENDERABLE"]);
  const received = getSequence(replica.world, local, "popup")!;
  const border = (state: Pick<typeof received, "particles">) =>
    Object.entries(state.particles).filter(([name]) => name.startsWith("popup-"))
      .map(([, id]) => replica.world.assertByIdAndComponents(id, ["PARTICLE"]));
  return { host, replica, popupId, local, received, frame, border };
};

it("draws a late popup at the current host opening phase", () => {
  const { host, replica, popupId, border } = delayedPopup(10);
  replica.render(0);
  const state = presentations.get(replica.world)!.get(popupId)!.popup!;
  const top = border(state).reduce((highest, particle) =>
    particle.PARTICLE.offsetY < highest.PARTICLE.offsetY ? particle : highest);
  const motion = getMotion(top)!;
  const currentY = () => sampleMotion(motion, replica.world.metadata.renderTime).y;
  const expectPhase = () => {
    const phase = state.elapsed / motion.config.duration!;
    expect(phase).toBeGreaterThan(0);
    expect(phase).toBeLessThan(1);
    expect(currentY()).toBeCloseTo(motion.fromY + (motion.y - motion.fromY) * phase);
  };
  const advance = (ticks: number) => {
    for (let i = 0; i < ticks; i++) host.step();
    replica.install(host.frame("reader"));
    replica.render(0);
  };
  expectPhase();
  advance(4);
  expectPhase();
  advance(10);
  expect(currentY()).toBe(top.PARTICLE.offsetY);
  expect(top.PARTICLE.animatedOrigin).toBeUndefined();
});

it("does not reopen an already-open popup with a scrolled selection", () => {
  const { replica, local, received, frame, border } = delayedPopup(60, 4);
  expect(local.POPUP.verticalIndezes[0]).toBe(4);
  expect(received.args.contentIndex).toBe(0);
  const state = { ...received, elapsed: frame.serverTime - received.started!,
    args: { ...received.args }, particles: {} };
  replica.world.metadata.presentation = true;
  renderPopup(replica.world, local, state, "selection", () => ({
    icon: none, content: local.POPUP.lines[0], selection: "selected",
  }));
  replica.world.metadata.presentation = false;
  const particles = border(state);
  expect(particles.length).toBeGreaterThan(0);
  expect(particles.every((particle) => !particle.PARTICLE.animatedOrigin)).toBe(true);
});

it("draws the same falling drop for both replicas even with its storm anchor off screen", () => {
  const host = createHost();
  const first = host.join("first"), second = host.join("second");
  host.identify("first", "First", false);
  host.identify("second", "Second", false);
  const world = host.world;
  const camera = { x: 8, y: 8 };
  for (const id of [first, second]) moveEntity(world, world.assertById(id), camera);
  const position = { x: 20, y: 4 };
  const target = { x: 10, y: 14 };
  const soil = createCell(world, target, "soil", "visible", false).cell!;
  registerEntity(world, soil);
  const storm = entities.createAnchor(world, {
    POSITION: position, SPRITE: none, RENDERABLE: { generation: 0 }, SEQUENCABLE: { states: {} },
  });
  registerEntity(world, storm);
  createSequence(world, storm, "weather", "weatherStorm", {
    position, local: { targets: [target], perTick: 1 },
    generation: -1, intensity: 1, drops: [], type: "rain", start: 0, end: Infinity,
  });
  for (let i = 0; i < 12; i++) host.step();
  const stormId = world.getEntityId(storm);
  const [falling] = storm.SEQUENCABLE.states.weather!.args.drops;
  expect(falling.position).toEqual(target);
  expect(storm.SEQUENCABLE.states.weather!.particles).toEqual({});
  const soilId = world.getEntityId(soil);
  const views = ([["first", first], ["second", second]] as const).map(([account, id]) => {
    const replica = createReplica();
    replica.world.metadata.localPlayerId = id;
    const receive = () => {
      replica.install(host.frame(account));
      replica.render(0);
    };
    receive();
    const weather = getSequence(replica.world, replica.world.assertById(stormId), "weather")!;
    const drop = weather.particles[falling.particle];
    expect(drop).toBeLessThan(0);
    const glyphs = (instant: boolean) => getSceneFrame(replica.world, 15, 13, undefined, { instant })
      .filter(({ particle }) => particle && replica.world.getEntityId(particle) === drop);
    return { replica, receive, glyphs };
  });

  for (const instant of [false, true]) {
    const positions = views.map(({ glyphs }) => glyphs(instant).map(({ x, y, layers }) => ({ x, y, layers })));
    expect(positions[0]).toHaveLength(1);
    expect(positions[0][0].layers.some(({ char }) => char === "│" || char === "|")).toBe(true);
    expect(positions[1]).toEqual(positions[0]);
  }
  for (const { replica, glyphs } of views) {
    // Predict the same landing without changing the host's soil.
    const before = glyphs(false)[0].y;
    replica.render(100);
    expect(glyphs(false)[0].y).toBeGreaterThan(before);
    replica.render(5000);
    expect(glyphs(false)).toEqual([]);
    expect(replica.world.assertById(soilId).FARMABLE?.watered).toBe(true);
    expect(soil.FARMABLE?.watered).toBe(false);
  }
  for (let i = 0; i < 250 && !soil.FARMABLE?.watered; i++) host.step();
  expect(soil.FARMABLE?.watered).toBe(true);
  for (const { replica, receive, glyphs } of views) {
    receive();
    expect(glyphs(false)).toEqual([]);
    expect(glyphs(true)).toEqual([]);
    expect(replica.world.assertById(soilId).FARMABLE?.watered).toBe(true);
  }
});
