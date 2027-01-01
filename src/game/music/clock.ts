import type { World } from "../../engine";
import { createFrameClock } from "../../renderers/interface/clock";
import { updateSoundPositions } from "../sound/spatial";
import { applyMusicMix, musicTime } from "./player";
import { sceneMusic } from "./mix";
import { beatMs } from "./synthesis";

// The transport belongs to the audio context. Only the new world's next tick
// aligns on a warp; the playing sources keep their original loop phase.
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
    const time = world.metadata.controller?.advance(delta, paused) ?? clock.advance(delta, paused);
    if (world.metadata.elapsed !== elapsed) updateSoundPositions(world);
    const audio = paused ? undefined : musicTime();
    if (audio === undefined) {
      align = true;
      return time;
    }
    const game = world.metadata.gameEntity;
    const ref = game.REFERENCE;
    if (!world.metadata.multiplayer && (align || delta > 500)) {
      const phase = audio * 1000 - (time - world.metadata.elapsed);
      ref.delta = ((phase % ref.tick) + ref.tick) % ref.tick;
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
  return { advance, reset };
}
