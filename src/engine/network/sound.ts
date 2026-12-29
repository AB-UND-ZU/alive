import { play } from "../../game/sound";
import type { World } from "../ecs";
import type { StateFrame } from "./replica";
import { POSITION } from "../components/position";

/** Sound history is bounded and never replays across an authenticated reconnect. */
export const createSoundPlayer = () => {
  let lastId: number | undefined;
  return {
    reset() {
      lastId = undefined;
    },
    receive(world: World, frame: StateFrame, paused = false, time = frame.serverTime) {
      const events = frame.sounds || [];
      const previous = lastId;
      for (const event of events) lastId = Math.max(lastId || 0, event.id);
      lastId = lastId || 0;
      if (previous === undefined || paused) return;
      const actorId = world.metadata.localPlayerId;
      const player = world.getEntityByIdAndComponents(actorId, [POSITION]);
      if (!player) return;
      for (const event of events) {
        const age = time - event.time;
        if (
          event.id <= previous ||
          age > 500 ||
          event.time > frame.serverTime ||
          (event.source?.owner !== undefined && event.source.owner !== actorId)
        )
          continue;
        const origin =
          world.getEntityByIdAndComponents(event.source?.entity, [POSITION]) ??
          (event.source?.position && { POSITION: event.source.position });
        play(world, origin, event.preset, {
          ...event.options,
          delay: Math.max(0, (event.options.delay || 0) - age),
        });
      }
    },
  };
};
