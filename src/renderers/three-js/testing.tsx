/**
 * Helpers to render the three.js scene graph headlessly (no WebGL) with
 * @react-three/test-renderer and drive its frame loop deterministically.
 */
import ReactThreeTestRenderer from "@react-three/test-renderer";
import { WorldContext, WorldProvider } from "../interface/hooks";
import { World } from "../../engine";
import { FRAME } from "../../testing/harness";

import { createWorldContext } from "../../testing/context";
export { createWorldContext } from "../../testing/context";

export const renderScene = async (
  ecs: World,
  element: React.ReactElement,
  overrides: Partial<WorldContext> = {}
) => {
  // The live host reads the monotonic clock on input, timer and paint.
  // Test-renderer only advances its subscribers and otherwise leaves it still.
  let time = 0;
  const clock = jest.spyOn(performance, "now").mockImplementation(() => time);
  const renderer = await ReactThreeTestRenderer.create(
    <WorldProvider value={createWorldContext(ecs, overrides)}>
      {element}
    </WorldProvider>
  );

  const advance = renderer.advanceFrames.bind(renderer);
  renderer.advanceFrames = async (frames, delta = 1) => {
    for (let i = 0; i < frames; i++) {
      const seconds = Array.isArray(delta) ? delta[i] : delta;
      time += seconds * 1000;
      await advance(1, seconds);
    }
  };
  const unmount = renderer.unmount.bind(renderer);
  renderer.unmount = async () => {
    clock.mockRestore();
    return unmount();
  };

  const advanceFrames = (frames: number) =>
    ReactThreeTestRenderer.act(async () => {
      await renderer.advanceFrames(frames, FRAME / 1000);
    });

  return { renderer, advanceFrames };
};
