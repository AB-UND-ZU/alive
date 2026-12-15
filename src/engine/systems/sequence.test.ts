import { assertHero, createAreaWorld } from "../../testing/harness";
import { createSequence, getParticles, getSequence, replaceSequence } from "./sequence";
import { registerEntity } from "./map";
import { entities } from "..";
import { fire } from "../../game/assets/sprites";
import { VisionSequence } from "../components/sequencable";

test("replacing a vision transition removes its old particles and frame and starts the new target", () => {
  const world = createAreaWorld("|♀ |");
  const hero = assertHero(world);
  replaceSequence<"vision", VisionSequence>(
    world,
    hero,
    "vision",
    "changeRadius",
    { fast: false }
  );
  const previous = getSequence(world, hero, "vision")!;
  const particle = entities.createParticle(world, {
    PARTICLE: { offsetX: 0, offsetY: 0, offsetZ: 0 },
    SPRITE: fire,
    RENDERABLE: { generation: 0 },
  });
  previous.particles.fire = world.getEntityId(particle);
  previous.elapsed = 100;
  const light = { ...hero.LIGHT!, visibility: 5 };
  replaceSequence<"vision", VisionSequence>(
    world,
    hero,
    "vision",
    "changeRadius",
    { fast: true, light }
  );
  world.cleanup();
  expect(world.getEntityById(previous.reference)).toBeUndefined();
  expect(world.getEntityId(particle)).toBeUndefined();
  expect(getSequence(world, hero, "vision")).toMatchObject({
    elapsed: 0,
    particles: {},
    args: { fast: true, light },
  });
  expect(
    world.getEntityById(getSequence(world, hero, "vision")!.reference)
  ).toBeDefined();
});

test("starting an occupied sequence without declaring replacement still warns", () => {
  const world = createAreaWorld("|♀ |");
  const hero = assertHero(world);
  replaceSequence<"vision", VisionSequence>(
    world,
    hero,
    "vision",
    "changeRadius",
    { fast: false }
  );
  const warning = jest.spyOn(console, "warn").mockImplementation(() => {});
  try {
    createSequence<"vision", VisionSequence>(
      world,
      hero,
      "vision",
      "changeRadius",
      { fast: true }
    );
    expect(warning).toHaveBeenCalledTimes(1);
    expect(warning).toHaveBeenCalledWith(
      expect.stringContaining('Aborting previous sequence "vision"'),
      hero
    );
  } finally {
    warning.mockRestore();
  }
});

test("a removed particle leaves the remaining sequence sprites in order", () => {
  const world = createAreaWorld("|♀ |");
  const hero = assertHero(world);
  replaceSequence<"vision", VisionSequence>(world, hero, "vision", "changeRadius", { fast: true });
  const state = getSequence(world, hero, "vision")!;
  const createParticle = () => entities.createParticle(world, {
    PARTICLE: { offsetX: 0, offsetY: 0, offsetZ: 0 },
    SPRITE: fire,
    RENDERABLE: { generation: 0 },
  });
  const first = createParticle();
  const expired = createParticle();
  const last = createParticle();
  state.particles = {
    first: world.getEntityId(first),
    expired: world.getEntityId(expired),
    last: world.getEntityId(last),
  };
  world.removeEntity(expired);
  world.cleanup();

  expect(getParticles(world, hero)).toEqual([first, last]);
});

test("immediate disposal keeps the live owner order when sequences started in reverse", () => {
  const world = createAreaWorld("|♀   |");
  const owners = [1, 2, 3].map(x => entities.createAnchor(world, {
    POSITION: { x, y: 0 },
    RENDERABLE: { generation: 0 },
    SEQUENCABLE: { states: {} },
    SPRITE: fire,
  }));
  owners.forEach(owner => registerEntity(world, owner));
  const [first, second, third] = owners;
  for (const owner of [third, second, first]) {
    createSequence(world, owner, "dispose", "entityDispose", { delay: owner === first ? 0 : 500 });
  }

  world.update(10);

  expect(world.getEntityId(first)).toBeUndefined();
  // Removing the current owner shifts its neighbor behind the live cursor.
  expect(getSequence(world, second, "dispose")?.elapsed).toBe(0);
  expect(getSequence(world, third, "dispose")?.elapsed).toBe(10);
  world.update(10);
  expect(getSequence(world, second, "dispose")?.elapsed).toBe(10);
});
