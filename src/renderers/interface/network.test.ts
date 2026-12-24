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
import { createSequence } from "../../engine/systems/sequence";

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
  replica.receive(host.frame("second"));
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
  replica.receive(host.frame("second"));
  replica.render(300);
  expect(frameToText(getTerminalFrame(replica.world, 80, 30))).toContain(
    "Private second"
  );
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
  const [drop] = Object.values(storm.SEQUENCABLE.states.weather!.particles);
  expect(drop).toBeGreaterThan(0);
  const soilId = world.getEntityId(soil);
  const views = ([["first", first], ["second", second]] as const).map(([account, id]) => {
    const replica = createReplica();
    replica.world.metadata.localPlayerId = id;
    const receive = () => expect(replica.receive(host.frame(account, true, true))).toBe(true);
    receive();
    expect(replica.world.getEntityById(drop)).toBeDefined();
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
    // A renderer clock alone cannot advance the drop or wet the soil.
    const before = glyphs(false)[0].y;
    replica.render(5000);
    expect(glyphs(false)[0].y).toBe(before);
    expect(replica.world.assertById(soilId).FARMABLE?.watered).toBe(false);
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
