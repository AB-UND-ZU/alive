import { createHero } from "../../engine/systems/fate";
import { PLAYER } from "../../engine/components/player";
import { entities, World } from "../../engine";
import { BURNABLE } from "../../engine/components/burnable";
import { COVERABLE } from "../../engine/components/coverable";
import { FARMABLE } from "../../engine/components/farmable";
import { FREEZABLE } from "../../engine/components/freezable";
import { IMMERSIBLE } from "../../engine/components/immersible";
import { LIQUID } from "../../engine/components/liquid";
import { Position, POSITION } from "../../engine/components/position";
import { RENDERABLE } from "../../engine/components/renderable";
import {
  SEQUENCABLE,
  WeatherSequence,
} from "../../engine/components/sequencable";
import { SPRITE } from "../../engine/components/sprite";
import { createFrameClock } from "../../renderers/interface/clock";
import { getSceneFrame } from "../../renderers/interface/frame";
import { getActiveViewable } from "../../renderers/interface/hooks";
import { VIEWABLE } from "../../engine/components/viewable";
import { PARTICLE } from "../../engine/components/particle";
import { moveEntity, registerEntity } from "../../engine/systems/map";
import { signedDistance } from "../../game/math/std";
import { saveAndLoad } from "../../testing/saves";
import { coverSnow, isSnowy } from "../../engine/systems/freeze";
import { createSequence } from "../../engine/systems/sequence";
import { disposeSequence } from "../../engine/systems/map";
import {
  calculateWeatherIntensity,
  createBubble,
  Weather,
  weatherIntensity,
} from "../../engine/systems/water";
import { jetty, none, snowCover, soilWet } from "../../game/assets/sprites";
import { getSegments } from "../../renderers/interface/segments";
import { playedSounds } from "../../testing/env";
import {
  advance,
  assertHero,
  createAreaWorld,
  findEntityAt,
  findInArea,
  getEntitiesAt,
  parseArea,
} from "../../testing/harness";
import { getGeneration } from "../creatures/helpers";

/** Let it rain or snow over the whole small map. */
const addStorm = (world: World, type: Weather, end = Infinity) => {
  const storm = entities.createAnchor(world, {
    [POSITION]: { x: 0, y: 0 },
    [RENDERABLE]: { generation: 0 },
    [SEQUENCABLE]: { states: {} },
    [SPRITE]: none,
  });
  registerEntity(world, storm);
  createSequence<"weather", WeatherSequence>(
    world,
    storm,
    "weather",
    "weatherStorm",
    {
      position: { x: 0, y: 0 },
      generation: 0,
      intensity: 100,
      drops: [],
      start: 0,
      end,
      type,
    }
  );
  return storm;
};

// Surface rules depend on what the drops hit, not the storm's random spread.
const landWeather = (world: World, type: Weather, targets: Position[]) => {
  let nextTarget = 0;
  while (nextTarget < targets.length) {
    const storm = addStorm(world, type);
    const weather = storm[SEQUENCABLE].states.weather!;
    const generation = getGeneration(world);
    weather.args.start = generation - 200;
    weather.args.generation = generation - 1;
    world.update(0);
    expect(weather.args.drops.length).toBeGreaterThan(0);
    for (const drop of weather.args.drops) {
      drop.position = targets[Math.min(nextTarget++, targets.length - 1)];
    }
    weather.args.end = 0;
    world.update(7200);
    expect(weather.args.drops).toHaveLength(0);
  }
};

/** Positions of every occurrence of `char` within an area. */
const findAllInArea = (area: string, char: string) =>
  parseArea(area).flatMap((row, y) =>
    row.split("").flatMap((cell, x) => (cell === char ? [{ x, y }] : []))
  );

// ♀ hero, * campfire, S dry soil, ≈ deep water
const meadow = `
|                |
|  ♀  *  S  ≈≈   |
|                |
`;

// ▒ path, ░ sand, ~ shallow water, █ mountain, D door
const valley = `
|                |
|  ♀             |
|   ▒▒▒▒  ░░░░   |
|   ~~~~  ████   |
|  D             |
|                |
`;

describe("weather", () => {
  it.each([
    ["snow", 3600],
    ["rain", 600],
  ] as const)("moves %s between solo simulation events", (type, duration) => {
    const world = createAreaWorld(meadow, { size: 96 });
    const storm = addStorm(world, type, 0);
    const weather = storm[SEQUENCABLE].states.weather!;
    // Loading can switch from fractional frame steps to scheduled deadlines.
    weather.elapsed = 1000 / 30;
    weather.args.drops.push({
      particle: "fall",
      timestamp: weather.elapsed,
      position: { x: 3, y: 7 },
      fast: true,
    });
    world.update(0);
    const clock = createFrameClock(world);
    const height = () => getSceneFrame(world, 33, 17)
      .find(entry => entry.entity === storm && entry.particle)!.y;
    const start = height();
    for (let i = 1; i <= 12; i++) {
      clock.advance(1000 / 60);
      expect(height()).toBeCloseTo(start + 12 * (i * 1000 / 60) / duration, 4);
    }
    clock.advance(500, true);
    expect(height()).toBeCloseTo(start + 12 * 200 / duration, 4);
    clock.advance(duration - 201);
    expect(height()).toBeCloseTo(start + 12 * (duration - 1) / duration, 4);
    clock.advance(1);
    expect(weather.args.drops).toHaveLength(0);
  });

  it.each(["rain", "snow"] as const)(
    "keeps %s near the viewpoint across map edges and loading",
    (type) => {
      let world = createAreaWorld(meadow, { size: 240 });
      const storm = addStorm(world, type);
      storm[SEQUENCABLE].states.weather!.args.start = -200;
      for (const position of [
        { x: 190, y: 190 },
        { x: 239, y: 0 },
        { x: 0, y: 239 },
        { x: 120, y: 120 },
      ]) {
        moveEntity(world, assertHero(world), position);
        advance(world, 800);
        const active = getActiveViewable(
          world.getEntities([VIEWABLE, POSITION])
        );
        const anchor = world.getEntities([SEQUENCABLE, POSITION])
          .find((entity) => entity[SEQUENCABLE].states.weather)!;
        expect(anchor[POSITION]).toEqual(active[POSITION]);
        const weather = anchor[SEQUENCABLE].states.weather!;
        expect(weather.args.drops.length).toBeGreaterThan(0);
        for (const drop of weather.args.drops) {
          expect(drop.position.x).toBeGreaterThanOrEqual(0);
          expect(drop.position.x).toBeLessThan(240);
          expect(drop.position.y).toBeGreaterThanOrEqual(0);
          expect(drop.position.y).toBeLessThan(240);
          const particle = world.assertByIdAndComponents(
            weather.particles[drop.particle],
            [PARTICLE]
          );
          expect(particle[PARTICLE].offsetX).toBe(
            signedDistance(active[POSITION].x, drop.position.x, 240)
          );
          expect(particle[PARTICLE].offsetY).toBeLessThanOrEqual(
            signedDistance(active[POSITION].y, drop.position.y, 240)
          );
        }
        world = saveAndLoad(world);
      }
    }
  );

  it("keeps falling snow over its landing cell between a viewpoint change and the next storm update", () => {
    const world = createAreaWorld(meadow, { size: 96 });
    const hero = assertHero(world);
    const storm = addStorm(world, "snow");
    storm[SEQUENCABLE].states.weather!.args.start = -200;
    advance(world, 800);
    const snowfall = () => getSceneFrame(world, 33, 17)
      .filter((entry) => entry.entity === storm && entry.particle);
    const before = snowfall();
    expect(before.length).toBeGreaterThan(0);
    moveEntity(world, hero, { x: hero[POSITION].x + 2, y: hero[POSITION].y });
    expect(snowfall().map(({ x }) => x)).toEqual(before.map(({ x }) => x - 2));
  });

  it("lands rain at the end of its fall and keeps the splash lifetime when loaded", () => {
    let world = createAreaWorld(meadow, { size: 48 });
    const storm = addStorm(world, "rain");
    const weather = storm[SEQUENCABLE].states.weather!;
    weather.args.start = -200;
    world.update(0);
    weather.args.end = 0;
    const duration = (drop: WeatherSequence["drops"][number]) =>
      drop.fast ? 600 : 1200;
    const first = Math.min(...weather.args.drops.map(duration));
    world.update(first - 1);
    expect(world.getEntities([LIQUID])).toHaveLength(0);
    world.update(1);
    expect(world.getEntities([LIQUID]).length).toBeGreaterThan(0);
    advance(world, 600);
    expect(world.getEntities([LIQUID]).length).toBeGreaterThan(0);
    world = saveAndLoad(world);
    world.update(1000);
    expect(world.getEntities([LIQUID])).toHaveLength(0);
  });

  it("keeps a bubble's exact remaining lifetime through loading", () => {
    let world = createAreaWorld(meadow, { size: 48 });
    createBubble(world, findInArea(meadow, "≈"), "water");
    world.update(499);
    expect(world.getEntities([LIQUID])[0][LIQUID].amount).toBe(1);
    world = saveAndLoad(world);
    world.update(1);
    expect(world.getEntities([LIQUID])[0][LIQUID].amount).toBe(2);
    world.update(500);
    expect(world.getEntities([LIQUID])).toHaveLength(0);
  });

  it("finishes liquid effects saved before sequence-owned lifetimes", () => {
    const saved = createAreaWorld(meadow, { size: 48 });
    createBubble(saved, findInArea(meadow, "≈"), "water");
    const effect = saved.getEntities([LIQUID, SEQUENCABLE])[0];
    disposeSequence(saved, effect, "splash");
    effect[LIQUID].amount = 2;
    Object.assign(effect[LIQUID], { timestamp: 12345 });
    const loaded = saveAndLoad(saved, "0.8.0");
    loaded.update(499);
    expect(loaded.getEntities([LIQUID])).toHaveLength(1);
    loaded.update(1);
    expect(loaded.getEntities([LIQUID])).toHaveLength(0);
  });

  it("rain waters dry soil", () => {
    const world = createAreaWorld(meadow, { size: 16, legend: { S: "soil" } });
    const position = findInArea(meadow, "S");
    const soil = findEntityAt(world, position, [FARMABLE, SPRITE])!;
    expect(soil[FARMABLE].watered).toBe(false);
    landWeather(world, "rain", [position]);

    expect(soil[FARMABLE].watered).toBe(true);
    expect(soil[SPRITE].id).toBe(soilWet.id);
  });

  it("rain puts out a campfire", () => {
    const world = createAreaWorld(meadow, { size: 16 });
    const position = findInArea(meadow, "*");
    const fire = findEntityAt(world, position, [BURNABLE])!;
    expect(fire[BURNABLE].burning).toBe(true);
    landWeather(world, "rain", [position]);

    expect(fire[BURNABLE].burning).toBe(false);
  });

  it("rain drops on land and splashes into water with sounds", () => {
    const world = createAreaWorld(meadow, { size: 16 });
    const storm = addStorm(world, "rain", 0);
    const weather = storm[SEQUENCABLE].states.weather!;
    // Aim a shower at both surfaces and check at impact, before either
    // splash finishes. Ambient rain can miss the two water tiles entirely.
    for (let x = 0; x < 16; x++) {
      weather.args.drops.push({
        particle: "drop-" + x, timestamp: 0, fast: true, position: { x, y: 1 },
      });
    }
    world.update(600);
    const types = world.getEntities([LIQUID]).map(entity => entity[LIQUID].type);
    expect([...new Set(types)].sort()).toEqual(["drop", "splash"]);
    expect(playedSounds).toContain("rain");
  });

  it("rain stops after a passing storm ended", () => {
    const world = createAreaWorld(meadow, { size: 16 });
    addStorm(world, "rain", getGeneration(world) + 10);

    advance(world, 3000);
    expect(world.getEntities([LIQUID]).length).toBeGreaterThan(0);

    advance(world, 20000);
    expect(world.getEntities([LIQUID])).toHaveLength(0);
  });

  it("keeps falling and newly landing snow out of a lit campfire's warmth", () => {
    // This small wrapped map fits entirely within the fire's radius.
    const layout = `|♀ *≈ |`;
    const world = createAreaWorld(layout);
    const fire = findEntityAt(world, findInArea(layout, "*"), [BURNABLE])!;
    const lake = findInArea(layout, "≈");
    const weather = addStorm(world, "snow")[SEQUENCABLE].states.weather!;
    weather.args.start = -200;
    advance(world, 800);
    expect(weather.args.drops).toHaveLength(0);
    fire[BURNABLE].burning = false;
    advance(world, 800);
    expect(weather.args.drops.length).toBeGreaterThan(0);
    weather.args.drops.forEach((drop) => {
      drop.position = lake;
    });
    weather.args.end = 0;
    fire[BURNABLE].burning = true;
    advance(world, 7200);
    expect(findEntityAt(world, lake, [FREEZABLE])![FREEZABLE].frozen).toBe(
      false
    );
    expect(world.getEntities([COVERABLE])).toHaveLength(0);
  });

  it("snow covers open ground in a loose layer", () => {
    const world = createAreaWorld(meadow.replace("*", " "), { size: 16 });
    addStorm(world, "snow");

    advance(world, 60000);

    const ground = findAllInArea(meadow, " ");
    const snowy = ground.filter((position) => isSnowy(world, position));
    expect(snowy.length).toBeGreaterThan(ground.length / 4);
    expect(snowy.length).toBeLessThan(ground.length);
  });

  it("snow freezes water into ice covered by snow", () => {
    const world = createAreaWorld(meadow.replace("*", " "), { size: 16 });
    const lake = findAllInArea(meadow, "≈");
    // Land two successive flurries on the lake: first ice, then snow cover.
    for (let pass = 0; pass < 2; pass++) {
      const storm = addStorm(world, "snow");
      const sequence = storm[SEQUENCABLE].states.weather!;
      sequence.args.start = -200;
      world.update(0);
      expect(sequence.args.drops.length).toBeGreaterThanOrEqual(lake.length);
      sequence.args.drops.forEach((drop, index) => {
        drop.position = lake[index % lake.length];
      });
      sequence.args.end = 0;
      advance(world, 7200);
    }

    lake.forEach((position) => {
      const water = findEntityAt(world, position, [FREEZABLE])!;
      expect(water[FREEZABLE].frozen).toBe(true);
      expect(IMMERSIBLE in water).toBe(false);
    });
    const covers = lake.flatMap((position) =>
      getEntitiesAt(world, position).filter(
        (entity) => entity[COVERABLE]?.type === "snow"
      )
    );
    expect(covers.length).toBeGreaterThan(0);
    covers.forEach((cover) => expect(cover[SPRITE]?.id).toBe(snowCover.id));
  });

  it("settles snow above rubble and both jetty orientations", () => {
    const layout = "|♀ H V R|";
    const world = createAreaWorld(layout, {
      size: 16,
      legend: { H: "jetty_horizontal", V: "jetty_vertical", R: "rubble" },
    });
    for (const symbol of ["H", "V", "R"]) {
      const position = findInArea(layout, symbol);
      coverSnow(world, position);
      world.update(0);
      const surface = getEntitiesAt(world, position).find(
        (e) =>
          e[SPRITE]?.id === jetty.id || e.HARVESTABLE?.resource === "rubble"
      )!;
      const cover = findEntityAt(world, position, [COVERABLE])!;
      expect(cover[SPRITE]?.id).toBe(snowCover.id);
      const props = { isTransparent: false, receiveShadow: false };
      expect(getSegments(world, cover, props)[0].offsetZ).toBeGreaterThan(
        getSegments(world, surface, props)[0].offsetZ
      );
    }
  });

  it("snow stays off paths, sand, mountains and doors", () => {
    const world = createAreaWorld(valley, {
      size: 16,
      legend: { D: "iron_door" },
    });
    const clear: Position[] = ["▒", "░", "█", "D"].flatMap((char) =>
      findAllInArea(valley, char)
    );
    const ground = findInArea(valley, " ");
    landWeather(world, "snow", [...clear, ground]);
    clear.forEach((position) => expect(isSnowy(world, position)).toBe(false));
    expect(isSnowy(world, ground)).toBe(true);
  });

  it("builds up, holds and fades out the intensity of a passing storm", () => {
    const scale = weatherIntensity.rain;

    expect(calculateWeatherIntensity(100, -1, scale)).toBe(0);
    expect(calculateWeatherIntensity(100, 5, scale)).toBe(scale / 2);
    expect(calculateWeatherIntensity(100, 50, scale)).toBe(scale);
    expect(calculateWeatherIntensity(100, 95, scale)).toBe(scale / 2);
    expect(calculateWeatherIntensity(100, 101, scale)).toBe(0);
    expect(calculateWeatherIntensity(Infinity, 5, scale)).toBe(0.5);
    expect(calculateWeatherIntensity(Infinity, 500, scale)).toBe(scale);
  });
});

it("keeps precipitation landings for connected teammates without animating drops on the host", () => {
  const world = createAreaWorld(meadow, { size: 240 });
  advance(world, 2500);
  const first = assertHero(world);
  const second = createHero(world, first);
  registerEntity(world, second);
  moveEntity(world, second, { x: 120, y: 120 });
  world.metadata.headless = true;
  world.metadata.warpPlayer = () => {};
  const storm = addStorm(world, "rain");
  const weather = storm[SEQUENCABLE].states.weather!;
  weather.args.start = -200;
  weather.args.intensity = 1000;
  advance(world, 800);
  for (const player of [first, second]) {
    const owner = world.getEntityId(player);
    expect(weather.particles).toEqual({});
    expect(
      weather.args.drops.some(
        (drop) => drop.owner === owner &&
          Math.abs(signedDistance(player[POSITION].x, drop.position.x, 240)) <=
            18 &&
          Math.abs(signedDistance(player[POSITION].y, drop.position.y, 240)) <=
            8
      )
    ).toBe(true);
  }
  first[PLAYER].connected = false;
  advance(world, 1600);
  // Old splashes still belong to the first player until their batches expire.
  expect(weather.args.drops.filter(drop => !drop.landed).every(drop =>
    drop.owner === world.getEntityId(second))).toBe(true);
  advance(world, 800);
  expect(
    weather.args.drops.every(drop => drop.owner === world.getEntityId(second))
  ).toBe(true);
});
