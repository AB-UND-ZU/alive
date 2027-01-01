import { createFrameClock, systemsFrame } from "./clock";

const createWorld = () => {
  const metadata = { elapsed: 0, renderTime: 0 };
  return {
    metadata,
    nextDelay: () => 250,
    update: jest.fn((delta: number) => {
      metadata.elapsed += delta;
      metadata.renderTime = metadata.elapsed;
    }),
  };
};

describe("simulation clock", () => {
  it("keeps paint time independent and pays the full debt after a stall", () => {
    const world = createWorld();
    const clock = createFrameClock(world);
    expect(clock.advance(249.999)).toBeCloseTo(249.999);
    expect(world.update).not.toHaveBeenCalled();
    clock.advance(0.001);
    expect(world.update).toHaveBeenLastCalledWith(250);
    clock.advance(1000);
    expect(world.update).toHaveBeenCalledTimes(5);
    expect(world.metadata.elapsed).toBe(1250);
  });

  it("freezes the remaining cooldown during pause", () => {
    const world = createWorld();
    const clock = createFrameClock(world);
    clock.advance(150);
    expect(clock.advance(60000, true)).toBe(150);
    clock.advance(100);
    expect(world.update).toHaveBeenCalledTimes(1);
  });

  it("wakes between paints, ignores reentrant frames and cancels on unmount", () => {
    jest.useFakeTimers("modern");
    try {
      const world = createWorld();
      const clock = createFrameClock(world);
      world.update.mockImplementationOnce(delta => {
        clock.advance(systemsFrame);
        world.metadata.elapsed += delta;
      });
      const stop = clock.start();
      jest.advanceTimersByTime(750);
      expect(world.update).toHaveBeenCalledTimes(3);
      stop?.();
      jest.advanceTimersByTime(750);
      expect(world.update).toHaveBeenCalledTimes(3);
    } finally { jest.useRealTimers(); }
  });
});

it("advances only presentation for a network replica and preserves authoritative time", () => {
  const local = createWorld();
  const render = jest.fn();
  const world = {
    ...local,
    metadata: { ...local.metadata, network: { render } },
  };
  render.mockImplementation((delta) => {
    world.metadata.renderTime += delta;
  });
  const clock = createFrameClock(world);
  clock.advance(80);
  expect(render).toHaveBeenCalledWith(80);
  expect(world.update).not.toHaveBeenCalled();
  expect(world.metadata.elapsed).toBe(0);
  expect(world.metadata.renderTime).toBe(80);
  clock.advance(1000, true);
  expect(render).toHaveBeenCalledTimes(1);
});
