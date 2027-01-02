import { FrameWorld, systemsFrame } from "../interface/clock";

// The historical cadence is a reference fixture for frame-indexed tests.
export const createTestingRenderer = (world: FrameWorld) => {
  let remainder = 0;
  const advance = (delta: number, paused = false) => {
    if (!paused) {
      remainder += delta;
      while (remainder >= systemsFrame) {
        remainder -= systemsFrame;
        world.update(systemsFrame);
      }
    }
    return world.metadata.renderTime;
  };
  const step = (frames = 1) => {
    for (let frame = 0; frame < frames; frame++) advance(systemsFrame);
    return world.metadata.renderTime;
  };
  return { advance, step };
};
