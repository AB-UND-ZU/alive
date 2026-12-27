import { resolveSprite } from "../../../game/assets/spriteIds";
import Entity from ".";
import Bar from "./Bar";
import {
  advance,
  assertHero,
  createAreaWorld,
  FRAME,
  step,
} from "../../../testing/harness";
import { createWorldContext, renderScene } from "../testing";
import { WorldProvider } from "../../interface/hooks";
import { POSITION } from "../../../engine/components/position";
import { SPRITE } from "../../../engine/components/sprite";
import { RENDERABLE } from "../../../engine/components/renderable";
import { ORIENTABLE } from "../../../engine/components/orientable";
import { getFacingLayers, slotShadow } from "../../../game/assets/ui";
import {
  getEntityGeneration,
  rerenderEntity,
} from "../../../engine/systems/renderer";
import { entities, World } from "../../../engine";
import { TypedEntity } from "../../../engine/entities";
import ReactThreeTestRenderer, {
  type ReactThreeTest,
} from "@react-three/test-renderer";
import { Globals } from "@react-spring/three";
import { raf } from "@react-spring/rafz";
import * as THREE from "three";
import { PARTICLE } from "../../../engine/components/particle";
import { REFERENCE } from "../../../engine/components/reference";
import { SEQUENCABLE, WeatherSequence } from "../../../engine/components/sequencable";
import { none, smokeLight } from "../../../game/assets/sprites";
import { particleHeight } from "../../interface/segments";
import { LightingContext } from "./CoveredLight";
import { createCell } from "../../../bindings/creation";
import { LIGHT } from "../../../engine/components/light";
import { createSequence } from "../../../engine/systems/sequence";
import { thawTerrain, freezeTerrain } from "../../../engine/systems/freeze";
import { getImmersible } from "../../../engine/systems/immersion";
import { moveEntity, registerEntity } from "../../../engine/systems/map";
import { saveAndLoad } from "../../../testing/saves";
import { createHero } from "../../../engine/systems/fate";
import { createHost } from "../../../engine/network/host";
import { createReplica } from "../../../engine/network/replica";
import { collectScene } from "../../interface/scene";

// the font is loaded over the network, provide it from disk instead.
// glyphs are tagged with their char to be found in the scene
jest.mock("@react-three/drei/core/useFont", () => {
  const { Font } = require("three-stdlib");
  const font = new Font(
    require("../../../../public/fonts/MostPerfectDOSVGA.json")
  );
  return {
    useFont: () => font,
  };
});

const getGlyphs = (scene: ReactThreeTest.Renderer["scene"]) =>
  scene
    .findAll((node) => typeof node.instance.userData?.char === "string")
    .map((node) => node.instance.userData.char as string);

const renderEntity = (
  world: World,
  entity: TypedEntity<"POSITION" | "SPRITE" | "RENDERABLE">
) =>
  renderScene(
    world,
    <Entity
      entity={entity}
      x={entity[POSITION].x}
      y={entity[POSITION].y}
      generation={getEntityGeneration(world, entity)}
      inRadius
      inside={false}
      outside={false}
    />
  );

// ♀ hero
const area = `
|   |
| ♀ |
|   |
`;

it("left-aligns a twelve-cell bar when its fill is only one percent", async () => {
  const world = createAreaWorld(area);
  const hero = assertHero(world);
  Object.assign(hero.STATS, { hp: 20, maxHp: 2000, scale: 12, offsetX: 0.5 });
  const { renderer } = await renderScene(world, <Bar world={world} entity={hero} counter="hp" isVisible />);
  const meshes = renderer.scene.findAll(node => node.instance instanceof THREE.Mesh);
  expect(meshes).toHaveLength(2);
  const [fill, background] = meshes.map(node => node.instance as THREE.Mesh<THREE.BoxGeometry>);
  const left = (mesh: THREE.Mesh<THREE.BoxGeometry>) =>
    mesh.position.x - mesh.geometry.parameters.width * mesh.scale.x / 2;
  expect(fill.scale.x).toBeCloseTo(0.01);
  expect(left(fill)).toBeCloseTo(left(background), 6);
  await renderer.unmount();
});

describe("Entity", () => {
  it("renders the hero sprite as stacked glyphs", async () => {
    const world = createAreaWorld(area);
    const hero = world.assertComponents(assertHero(world), [
      POSITION,
      SPRITE,
      RENDERABLE,
    ]);
    step(world, 5);

    const { renderer } = await renderEntity(world, hero);
    const glyphs = getGlyphs(renderer.scene);
    const expected = getFacingLayers(
      resolveSprite(hero[SPRITE]),
      hero[ORIENTABLE]?.facing
    )
      .map((layer) => layer.char)
      .filter((char) => char !== "█" && char.trim());

    expect(expected.length).toBeGreaterThan(0);
    expect(glyphs).toEqual(expect.arrayContaining(expected));
  });

  it("updates a stationary object's shadow when the water below freezes and thaws", async () => {
    const world = createAreaWorld("|♀~ |");
    const position = { x: 1, y: 0 };
    const water = getImmersible(world, position)!;
    const crate = world.assertComponents(
      createCell(world, position, "box", "visible", false).cell,
      [POSITION, SPRITE, RENDERABLE]
    );
    registerEntity(world, crate);
    const context = createWorldContext(world);
    const draw = (inWater: boolean) => (
      <Entity entity={crate} x={1} y={0} generation={0} inRadius
        inside={false} outside={false} inWater={inWater} />
    );
    const { renderer } = await renderScene(world, draw(true));
    const footprint = slotShadow.layers[0].char;
    expect(getGlyphs(renderer.scene)).not.toContain(footprint);
    freezeTerrain(world, water);
    await renderer.update(<WorldProvider value={context}>{draw(false)}</WorldProvider>);
    expect(getGlyphs(renderer.scene)).toContain(footprint);
    thawTerrain(world, water);
    await renderer.update(<WorldProvider value={context}>{draw(true)}</WorldProvider>);
    expect(getGlyphs(renderer.scene)).not.toContain(footprint);
    await renderer.unmount();
  });

  it("places the entity at its grid position", async () => {
    const world = createAreaWorld(area);
    const hero = world.assertComponents(assertHero(world), [
      POSITION,
      SPRITE,
      RENDERABLE,
    ]);
    hero[POSITION] = { x: 3, y: 2 };

    const { renderer } = await renderEntity(world, hero);
    const container = renderer.scene.children[0].instance;
    const { aspectRatio } = world.metadata.dimensions;

    expect(container.position.x).toBeCloseTo(3 * aspectRatio);
    expect(container.position.y).toBeCloseTo(-2);
  });

  it("keeps falling rain over its landing cell when the camera changes wrapped copies", async () => {
    const original = createAreaWorld(area, { size: 240 });
    const position = { x: 239, y: 0 };
    moveEntity(original, assertHero(original), position);
    const anchor = entities.createAnchor(original, {
      POSITION: { ...position },
      RENDERABLE: { generation: 0 },
      SEQUENCABLE: { states: {} },
      SPRITE: none,
    });
    registerEntity(original, anchor);
    createSequence<"weather", WeatherSequence>(
      original,
      anchor,
      "weather",
      "weatherStorm",
      {
        position,
        start: -200,
        end: Infinity,
        intensity: 100,
        generation: -1,
        drops: [],
        type: "rain",
      }
    );
    advance(original, 500);
    const world = saveAndLoad(original);
    const storm = world.assertByIdAndComponents(original.getEntityId(anchor), [
      POSITION, SPRITE, RENDERABLE,
    ]);
    const context = createWorldContext(world);
    const draw = (x: number, y: number) => (
      <WorldProvider value={context}>
        <Entity
          entity={storm}
          x={x}
          y={y}
          generation={getEntityGeneration(world, storm)}
          inRadius
          inside={false}
          outside={false}
        />
      </WorldProvider>
    );
    const renderer = await ReactThreeTestRenderer.create(draw(239, 0));
    try {
      const glyph = renderer.scene.findAll(
        (node) => ["│", "|"].includes(node.instance.userData?.char)
      )[0];
      const before = glyph.instance.getWorldPosition(new THREE.Vector3());
      await renderer.update(draw(-1, 240));
      const after = glyph.instance.getWorldPosition(new THREE.Vector3());
      expect(after.x - before.x).toBeCloseTo(
        -240 * world.metadata.dimensions.aspectRatio
      );
      expect(after.y - before.y).toBe(-240);
    } finally {
      await renderer.unmount();
    }
  });

  it("renders the replica's confirmed rain glyph with an off-screen anchor", async () => {
    const host = createHost(), id = host.join("rain");
    host.identify("rain", "Rain", false);
    const world = host.world;
    const view = { x: 8, y: 8 };
    moveEntity(world, world.assertById(id), view);
    const position = { x: 20, y: 4 };
    const storm = entities.createAnchor(world, {
      POSITION: position, SPRITE: none, RENDERABLE: { generation: 0 }, SEQUENCABLE: { states: {} },
    });
    registerEntity(world, storm);
    createSequence<"weather", WeatherSequence>(world, storm, "weather", "weatherStorm", {
      position, local: { targets: [{ x: 10, y: 14 }], perTick: 1 },
      generation: -1, intensity: 1, drops: [], type: "rain", start: 0, end: Infinity,
    });
    for (let i = 0; i < 12; i++) host.step();
    const replica = createReplica();
    replica.world.metadata.localPlayerId = id;
    replica.receive(host.frame("rain"));
    replica.render(100);
    const anchorId = world.getEntityId(storm);
    const copy = collectScene(replica.world, {
      position: view, columns: 15, rows: 13, fraction: { x: 0, y: 0 }, overscan: { x: 0, y: 0 },
    }, {}).find(([, , , , entity]) => replica.world.getEntityId(entity) === anchorId);
    expect(copy).toBeDefined();
    const [x, y] = copy!;
    const anchor = replica.world.assertByIdAndComponents(anchorId, [POSITION, SPRITE, RENDERABLE]);
    const { renderer } = await renderScene(replica.world, <Entity
      entity={anchor} x={x} y={y} generation={getEntityGeneration(replica.world, anchor)}
      inRadius inside={false} outside
    />);
    try {
      const rainGlyphs = getGlyphs(renderer.scene).filter((glyph) => glyph === "│" || glyph === "|");
      expect(rainGlyphs).toHaveLength(1);
    } finally {
      await renderer.unmount();
    }
  });

  describe("particles", () => {
    // animate springs on a clock advanced by rendered frames
    let clock = 0;
    beforeAll(() => Globals.assign({ now: () => clock }));
    afterAll(() => Globals.assign({ now: () => performance.now() }));

    const getParticleGlyphs = (scene: ReactThreeTest.Renderer["scene"]) => {
      scene.instance.updateMatrixWorld(true);
      return scene
        .findAll((node) => ["~", "≈"].includes(node.instance.userData?.char))
        .map((node) => {
          const position = node.instance.getWorldPosition(new THREE.Vector3());
          return {
            char: node.instance.userData.char as string,
            x: +position.x.toFixed(3),
            y: +position.y.toFixed(3),
          };
        })
        .sort((first, second) => first.x - second.x);
    };

    it("moves a changed particle while its siblings stay in place", async () => {
      const world = createAreaWorld(area);
      const hero = world.assertComponents(assertHero(world), [
        POSITION,
        SPRITE,
        RENDERABLE,
        SEQUENCABLE,
      ]);
      const frame = entities.createFrame(world, {
        [REFERENCE]: {
          tick: -1,
          delta: 0,
          suspended: false,
          suspensionCounter: -1,
        },
        [RENDERABLE]: { generation: 1 },
      });
      const createSmoke = (offsetX: number) =>
        entities.createParticle(world, {
          [PARTICLE]: {
            offsetX,
            offsetY: -1,
            offsetZ: particleHeight,
            animatedOrigin: { x: offsetX, y: 0 },
            amount: 1,
            duration: 350,
          },
          [RENDERABLE]: { generation: 1 },
          [SPRITE]: smokeLight,
        });
      const still = createSmoke(-1);
      const rising = createSmoke(1);
      hero[SEQUENCABLE].states.smoke = {
        name: "smokeWind",
        reference: world.getEntityId(frame),
        elapsed: 0,
        args: { generation: 0, extinguish: 0, simmer: false },
        particles: {
          still: world.getEntityId(still),
          rising: world.getEntityId(rising),
        },
      };
      const render = () => (
        <Entity
          entity={hero}
          x={hero[POSITION].x}
          y={hero[POSITION].y}
          generation={getEntityGeneration(world, hero)}
          inRadius
          inside={false}
          outside={false}
        />
      );
      const { renderer, advanceFrames } = await renderScene(world, render());
      // the test renderer skips global effects that advance springs
      const settle = async () => {
        for (let frame = 0; frame < 15; frame += 1) {
          clock += FRAME;
          await advanceFrames(1);
          raf.advance();
        }
      };
      await settle();
      const [stillBefore, risingBefore] = getParticleGlyphs(renderer.scene);

      const update = async () => {
        rerenderEntity(world, frame);
        await ReactThreeTestRenderer.act(async () =>
          renderer.update(
            <WorldProvider value={createWorldContext(world)}>
              {render()}
            </WorldProvider>
          )
        );
        await settle();
        return getParticleGlyphs(renderer.scene);
      };

      // rise one more cell
      rising[PARTICLE].offsetY = -2;
      const [stillRisen, risen] = await update();

      expect(stillRisen).toEqual(stillBefore);
      expect(risen).toEqual({ ...risingBefore, y: risingBefore.y + 1 });

      // thicken in place
      rising[PARTICLE].amount = 2;
      const [stillThick, thick] = await update();

      expect(stillThick).toEqual(stillBefore);
      expect(thick).toEqual({ ...risen, char: "≈" });
    });
  });
});

it("only mounts a personal shadow light for the local player", async () => {
  const world = createAreaWorld(area);
  registerEntity(world, createHero(world, assertHero(world)));
  const players = world.getEntities(["PLAYER", LIGHT, POSITION, SPRITE, RENDERABLE]);
  expect(players).toHaveLength(2);
  world.metadata.localPlayerId = world.getEntityId(players[1]);
  for (const player of players) {
    player[LIGHT].brightness = 5;
    const { renderer } = await renderEntity(world, player);
    const lights = renderer.scene.findAll(node => node.instance instanceof THREE.PointLight);
    expect(lights).toHaveLength(player === players[1] ? 1 : 0);
    await renderer.unmount();
  }
});

it("can hide circular lighting without changing unit glyphs or fog visibility", async () => {
  const { LightingContext } = await import("./CoveredLight");
  const world = createAreaWorld(area);
  const hero = world.assertComponents(assertHero(world), [
    POSITION,
    SPRITE,
    RENDERABLE,
    "LIGHT",
  ]);
  hero.LIGHT.brightness = 5;
  const visibility = world
    .getEntities(["FOG"])
    .map((entity) => entity.FOG.visibility);
  const scene = (enabled: boolean, inside = false) => (
    <LightingContext.Provider value={enabled}>
      <Entity
        entity={hero}
        x={hero.POSITION.x}
        y={hero.POSITION.y}
        generation={getEntityGeneration(world, hero)}
        inRadius
        inside={inside}
        outside={false}
      />
    </LightingContext.Provider>
  );
  const { renderer } = await renderScene(world, scene(true));
  const update = (enabled: boolean, inside = false) => renderer.update(
    <WorldProvider value={createWorldContext(world)}>
      {scene(enabled, inside)}
    </WorldProvider>
  );
  const light = () => renderer.scene.find(
    node => node.instance instanceof THREE.PointLight
  ).instance as THREE.PointLight;
  const before = getGlyphs(renderer.scene);
  const original = light();
  const intensity = original.intensity;
  await update(true, true);
  expect(light()).toBe(original);
  expect(light().intensity).toBe(0);
  expect(light().shadow.autoUpdate).toBe(false);
  await update(true);
  expect(light()).toBe(original);
  expect(light().intensity).toBe(intensity);
  expect(light().shadow.autoUpdate).toBe(true);
  await update(false);
  expect(
    renderer.scene.findAll((node) => node.instance instanceof THREE.PointLight)
  ).toHaveLength(0);
  expect(getGlyphs(renderer.scene)).toEqual(before);
  expect(
    world.getEntities(["FOG"]).map((entity) => entity.FOG.visibility)
  ).toEqual(visibility);
  await renderer.unmount();
});

it.each([
  ["hidden", false, 0, true],
  ["hidden", true, 1, true],
  ["fog", false, 0, true],
  ["fog", true, 1, true],
  ["visible", false, 0, true],
  ["visible", true, 1, true],
  ["hidden", true, 0, false],
  ["fog", true, 0, false],
  ["visible", true, 0, false],
] as const)(
  "renders %s walls with caster selection %s (%s casters, lighting %s)",
  async (visibility, castShadow, count, shadows) => {
    const world = createAreaWorld(area);
    const wall = world.assertComponents(
      createCell(world, { x: 3, y: 2 }, "mountain", visibility).cell,
      [POSITION, SPRITE, RENDERABLE, LIGHT]
    );
    wall[LIGHT].orientation = "left";
    const { renderer } = await renderScene(
      world,
      <LightingContext.Provider value={shadows}>
        <Entity
          entity={wall}
          x={3}
          y={2}
          generation={0}
          inRadius
          inside={false}
          outside={false}
          castShadow={castShadow}
        />
      </LightingContext.Provider>
    );
    const casters = renderer.scene.findAll((node) => node.instance.castShadow);
    expect(casters).toHaveLength(count);
    const widths = casters.map((node) => {
      const mesh = node.instance as THREE.Mesh;
      mesh.geometry.computeBoundingBox();
      return (
        mesh.geometry.boundingBox!.max.x - mesh.geometry.boundingBox!.min.x
      );
    });
    expect(widths).toEqual(Array(count).fill(0.25));
    const bodies = renderer.scene.findAll(
      (node) => node.instance instanceof THREE.Mesh
    );
    // The black wall body is also part of its visible appearance.
    expect(bodies).toHaveLength(visibility === "visible" || count > 0 ? 1 : 0);
    expect(
      renderer.scene.findAll((node) => node.instance.type === "Object3D")
    ).toHaveLength(visibility === "hidden" ? 0 : 1);
    await renderer.unmount();
  }
);

it("updates a retained wall when its caster flag changes and removes nonopaque blockers", async () => {
  const world = createAreaWorld(area);
  const wall = world.assertComponents(
    createCell(world, { x: 3, y: 2 }, "mountain", "fog").cell,
    [POSITION, SPRITE, RENDERABLE, LIGHT]
  );
  const content = (castShadow: boolean) => (
    <Entity
      entity={wall}
      x={3}
      y={2}
      generation={0}
      inRadius
      inside={false}
      outside={false}
      castShadow={castShadow}
    />
  );
  const { renderer } = await renderScene(world, content(true));
  const casters = () =>
    renderer.scene.findAll((node) => node.instance.castShadow);
  expect(casters()).toHaveLength(1);
  await renderer.update(
    <WorldProvider value={createWorldContext(world)}>
      {content(false)}
    </WorldProvider>
  );
  expect(casters()).toHaveLength(0);
  wall[LIGHT].darkness = 0;
  await renderer.update(
    <WorldProvider value={createWorldContext(world)}>
      {content(true)}
    </WorldProvider>
  );
  expect(casters()).toHaveLength(0);
  await renderer.unmount();
});
