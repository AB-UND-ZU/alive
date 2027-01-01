import type { World } from "../../engine";
import { createFrameClock } from "../../renderers/interface/clock";
import { updateSoundPositions } from "../sound/spatial";
import { applyMusicMix, musicTime } from "./player";
import { sceneMusic } from "./mix";
import { beatMs } from "./synthesis";

// Audio follows its own transport and cannot retime an actor or a world turn.
export function createGameClock(world: World) {
  const clock = createFrameClock(world);
  let align = true;
  let lastEighth: number | undefined;
  let firstMix = true;
  function reset() {
    clock.reset();
    align = true;
  }
  function advance(delta: number, paused = false) {
    const elapsed = world.metadata.elapsed;
    const time = clock.advance(delta, paused);
    if (world.metadata.elapsed !== elapsed) updateSoundPositions(world);
    const audio = paused ? undefined : musicTime();
    if (audio === undefined) {
      align = true;
      return time;
    }
    if (align || delta > 500) {
      lastEighth = undefined;
      align = false;
    }
    // A loose item can appear and be picked up between two world ticks.
    const eighth = Math.floor((audio * 2000) / beatMs);
    if (lastEighth !== eighth) {
      lastEighth = eighth;
      applyMusicMix(sceneMusic(world), firstMix);
      firstMix = false;
    }
    return time;
  }
  return { advance, reset, start: clock.start };
}
