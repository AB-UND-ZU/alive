import type { ServerTiming } from "./serverClock";
import { createTurnPreview, previewPosition, refresh } from "./turnPreview";
import type { Waypoint } from "./networkState";
import { systemsFrame } from "../../renderers/interface/clock";
import { worldTickMs } from "./axes";
import type { World } from "../ecs";
import type { TypedEntity } from "../entities";
import type { Position } from "../components/position";
import { signedDistance } from "../../game/math/std";
import type { Signal } from "./signals";
import { aim, getRenderedPosition, previewBump, getMotion, moveMotion, retargetMotion } from "../motion";

type Sample = { time: number; at: number; position: Position };
type Actor = TypedEntity<"POSITION">;

// Render confirmed remote turns a little behind real time. The existing
// movement spring interpolates each segment, including across world seams.
export const createRemoteMotion = (world: World) => {
  const tracks = new Map<Actor, Sample[]>();
  const launches = new Map<number, { tick: number; finish: (discard?: boolean) => void }>();
  const early = new Map<Actor, number>();
  let lastHint = -1;
  let delay = 100;
  let offset = Infinity;
  let playback: number | undefined;
  const trackFor = (actor: Actor, size: number) => {
    let track = tracks.get(actor);
    if (!track) {
      track = [];
      tracks.set(actor, track);
      previewPosition(world, actor, { ...actor.POSITION });
      if (!getMotion(actor)) moveMotion(world, actor, actor.POSITION.x, actor.POSITION.y, size, true);
    }
    if (track.length >= 4) track.shift();
    return track;
  };
  const forget = (actor: Actor) => {
    tracks.delete(actor);
    previewPosition(world, actor);
  };
  return {
    hint(tick: number, rows: Signal[], predicted: (actor: Actor) => boolean) {
      if (tick <= lastHint) return;
      lastHint = tick;
      const size = world.metadata.gameEntity.LEVEL.size;
      for (const { kind, actor: id, cell, bump, cast } of rows) {
        const actor = world.getEntityByIdAndComponents(id, ["POSITION", "MOVABLE"]);
        if (!actor || cell >= size * size || !world.metadata.visibleCells.has(cell) ||
            id === world.metadata.localPlayerId || predicted(actor) || actor.TAMEABLE?.owner) continue;
        if (cast && kind === "launch" && actor.SEQUENCABLE && actor.ORIENTABLE && actor.RENDERABLE &&
            !launches.has(cast.id) && !world.getEntityById(cast.id) &&
            actor.POSITION.x * size + actor.POSITION.y === cell) {
          const preview = createTurnPreview(world);
          if (!preview.local.get(id)?.previewBolt) {
            const key = "launch" + cast.id;
            const { name, range, duration, orientation, material, element } = cast;
            const type = name === "castBolt1" ? "aura" : "spell";
            const state = preview.start(actor, key, name, {
              material, element, range, duration, progress: 0, areas: [], memory: { orientation },
            });
            refresh(actor);
            launches.set(cast.id, { tick, finish(discard) {
              const effect = !discard && world.getEntityById(cast.id);
              const live = effect && effect.CASTABLE?.caster === id && effect.SEQUENCABLE?.states[type];
              if (!live || live.name !== name || preview.local.get(cast.id)?.[type])
                return preview.settle(false)(actor, key, state);
              const states = preview.local.get(id);
              if (states) delete states[key];
              state.reference = live.reference;
              state.started = live.started;
              preview.local.set(cast.id, { ...preview.local.get(cast.id), [type]: state });
              refresh(actor);
            } });
          }
        }
        if (kind === "impact" && bump && actor.BUMPABLE) previewBump(world, actor, bump)();
        if (kind !== "move" || !actor.MOVABLE.spring || tracks.has(actor)) continue;
        const to = { x: Math.floor(cell / size), y: cell % size };
        const from = getRenderedPosition(actor);
        if (Math.abs(signedDistance(from.x, to.x, size)) + Math.abs(signedDistance(from.y, to.y, size)) !== 1) continue;
        early.set(actor, tick);
        previewPosition(world, actor, to);
        aim(world, actor, to);
      }
    },
    installed(tick: number) {
      for (const [id, launch] of launches) if (tick >= launch.tick) {
        launches.delete(id);
        launch.finish();
      }
      for (const [actor, at] of early) {
        if (at > tick && actor.POSITION && world.getEntityById(world.getEntityId(actor)) === actor &&
            world.metadata.visibleCells.has(actor.POSITION.x * world.metadata.gameEntity.LEVEL.size + actor.POSITION.y)) continue;
        early.delete(actor);
        previewPosition(world, actor);
        if (actor.POSITION) aim(world, actor, actor.POSITION);
      }
    },
    clear() {
      for (const launch of launches.values()) launch.finish(true);
      launches.clear();
      for (const actor of early.keys()) previewPosition(world, actor);
      early.clear();
      lastHint = -1;
      for (const actor of tracks.keys()) forget(actor);
      delay = 100;
      offset = Infinity;
      playback = undefined;
    },
    queue(points: Waypoint[], previous: number, time: number, size: number, predicted: (actor: Actor) => boolean) {
      // Keep one playback clock across packets. Shift it only when jitter
      // exhausts our lead or a long pause leaves us too far behind.
      const skew = world.metadata.renderTime - time;
      playback = Math.max(skew, Math.min(playback ?? skew + delay, skew + 1.5 * delay));
      for (const [tick, id, cell] of points) {
        if (tick <= previous) continue;
        const actor = world.getEntityByIdAndComponents(id, ["POSITION", "NPC", "MOVABLE"]);
        if (!actor?.MOVABLE.spring || actor.TAMEABLE?.owner || early.has(actor) || predicted(actor)) continue;
        const position = { x: Math.floor(cell / size), y: cell % size };
        const from = tracks.get(actor)?.at(-1)?.position ?? actor.POSITION;
        if (Math.abs(signedDistance(from.x, position.x, size)) +
            Math.abs(signedDistance(from.y, position.y, size)) !== 1) continue;
        const time = tick * systemsFrame;
        const track = trackFor(actor, size);
        const timely = points.length === 1 && !track.length && delay <= systemsFrame && Math.abs(time - world.metadata.renderTime) <= systemsFrame;
        track.push({ time, at: timely ? world.metadata.renderTime : time + playback, position });
      }
    },
    hinted: (actor: Actor) => early.has(actor),
    pending: (actor: Actor) => tracks.has(actor),
    sample(actor: Actor, position: Position, time: number, size: number) {
      const arrival = world.metadata.renderTime;
      const skew = arrival - time;
      // A burst may contain several successive turns. Preserve their spacing
      // while allowing the playback clock to catch up after a long pause.
      offset = Math.abs(skew - offset) > 100 ? skew : offset + (skew - offset) * 0.1;
      const track = trackFor(actor, size);
      const last = track.at(-1);
      const at = last
        ? Math.min(arrival + worldTickMs, last.at + time - last.time)
        : time + offset + delay;
      track.push({ time, at, position: { ...position } });
    },
    forget,
    render(timing?: ServerTiming) {
      // Keep at least one simulation step for publication jitter. Latency
      // and the measured spread determine how much extra to buffer.
      const nextDelay = timing
        ? Math.min(100, Math.max(systemsFrame, timing.arrival - timing.time + 2 * timing.margin))
        : 100;
      if (playback !== undefined) playback += nextDelay - delay;
      delay = nextDelay;
      const time = world.metadata.renderTime;
      const size = world.metadata.gameEntity.LEVEL.size;
      for (const [actor, track] of tracks) {
        const motion = getMotion(actor);
        if (!actor.POSITION || !motion || actor.PLAYER?.connected === false ||
            world.getEntityById(world.getEntityId(actor)) !== actor ||
            (actor.STATS && actor.STATS.hp <= 0)) {
          forget(actor);
          continue;
        }
        // A teleport or incomplete path must never override the installed cell.
        const end = track.at(-1)!.position;
        if (end.x !== actor.POSITION.x || end.y !== actor.POSITION.y) {
          forget(actor);
          moveMotion(world, actor, end.x, end.y, size, false);
          continue;
        }
        while (track.length && track[0].at <= time + 0.001) {
          const { position, at } = track.shift()!;
          retargetMotion(motion, motion.x + signedDistance(motion.x, position.x, size),
            motion.y + signedDistance(motion.y, position.y, size), Math.max(motion.startedAt, at));
          previewPosition(world, actor, position);
        }
        if (!track.length) forget(actor);
      }
    },
  };
};
