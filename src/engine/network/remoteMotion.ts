import { worldTickMs } from "./axes";
import type { World } from "../ecs";
import type { TypedEntity } from "../entities";
import type { Position } from "../components/position";
import { signedDistance } from "../../game/math/std";
import { getMotion, moveMotion, retargetMotion, setPredictedPosition } from "../motion";

type Sample = { time: number; at: number; position: Position };
type Actor = TypedEntity<"POSITION">;

// Render confirmed remote turns a little behind real time. The existing
// movement spring interpolates each segment, including across world seams.
export const createRemoteMotion = (world: World) => {
  const tracks = new Map<Actor, Sample[]>();
  let offset = Infinity;
  const forget = (actor: Actor) => {
    tracks.delete(actor);
    setPredictedPosition(actor);
  };
  return {
    clear() {
      for (const actor of tracks.keys()) forget(actor);
      offset = Infinity;
    },
    sample(actor: Actor, position: Position, time: number, size: number) {
      const arrival = world.metadata.renderTime;
      const skew = arrival - time;
      // A burst may contain several successive turns. Preserve their spacing
      // while allowing the playback clock to catch up after a long pause.
      offset = Math.abs(skew - offset) > 100 ? skew : offset + (skew - offset) * 0.1;
      let track = tracks.get(actor);
      if (!track) {
        track = [];
        tracks.set(actor, track);
        setPredictedPosition(actor, { ...actor.POSITION });
        if (!getMotion(actor)) moveMotion(world, actor, actor.POSITION.x, actor.POSITION.y, size, true);
      }
      if (track.length >= 4) track.shift();
      const last = track.at(-1);
      const at = last
        ? Math.min(arrival + worldTickMs, last.at + time - last.time)
        : time + offset + 100;
      track.push({ time, at, position: { ...position } });
    },
    forget,
    render() {
      const time = world.metadata.renderTime;
      const size = world.metadata.gameEntity.LEVEL.size;
      for (const [actor, track] of tracks) {
        const motion = getMotion(actor);
        if (!actor.POSITION || !motion || !actor.PLAYER || actor.PLAYER.connected === false) {
          forget(actor);
          continue;
        }
        while (track.length && track[0].at <= time) {
          const { position, at } = track.shift()!;
          retargetMotion(motion, motion.x + signedDistance(motion.x, position.x, size),
            motion.y + signedDistance(motion.y, position.y, size), Math.max(motion.startedAt, at));
          setPredictedPosition(actor, position);
        }
        if (!track.length) forget(actor);
      }
    },
  };
};
