import type { World } from "../ecs";
import { systemsFrame } from "../../renderers/interface/clock";
import type { Orientation } from "../components/orientable";
import type { NativeRank } from "../nativeOrder";
import type { AxesVerb } from "../protocol";

export const worldTickMs = 350;
export const actorTick = (world: World, id = world.metadata.localPlayerId) => {
  const actor = id !== undefined && world.getEntityById(id);
  if (!actor || !actor.MOVABLE || actor.PLAYER?.popup) return worldTickMs;
  const tick = world.getEntityById(actor.MOVABLE.reference)?.REFERENCE?.tick;
  return tick && tick > 10 ? tick : worldTickMs;
};
export const renewalMs = (tick: number) => Math.min(100, Math.floor(tick / 2));
export const axesLeaseMs = (tick = worldTickMs) =>
  Math.ceil(2 * tick + renewalMs(tick) + systemsFrame);
export const sameDirections = (left: Orientation[], right: Orientation[]) =>
  left.length === right.length && left.every((dir, index) => dir === right[index]);

type Press = {
  dirs: Orientation[];
  ordinal: number;
  seq: number;
  renewed: number;
  tapDeadline: number;
  deadline: number;
  attempted: boolean;
  deferred?: NativeRank;
};

/** A grant covers intent, not steps. Only a native reference can consume it. */
export const createAxesLease = () => {
  let epoch = 0;
  let duration = axesLeaseMs();
  let hold: Press | undefined;
  let tap: Press | undefined;
  const revoke = () => {
    epoch++;
    hold = undefined;
    tap = undefined;
  };
  const expire = (now: number) => {
    if (!hold || now < hold.deadline) return false;
    revoke();
    return true;
  };
  return {
    get epoch() { return epoch; },
    revoke,
    expire,
    interval(tick: number) {
      const next = axesLeaseMs(tick);
      if (hold) hold.deadline = Math.max(hold.deadline, hold.renewed + next);
      duration = next;
    },
    renew(seq: number, arrival: number) {
      if (!hold || hold.seq !== seq || arrival >= hold.deadline) return false;
      hold.renewed = Math.max(hold.renewed, arrival);
      hold.deadline = Math.max(hold.deadline, hold.renewed + duration);
      return true;
    },
    apply(verb: AxesVerb, ordinal: number, arrival: number, now: number, seq = ordinal, changed = false) {
      expire(now);
      if (verb.axesEpoch !== epoch) return "lease";
      // A late release still stops the current grant. Unlike an edge or
      // refresh it cannot extend the lease or revive an expired tap.
      if (verb.mode === "neutral") {
        if (hold) tap = !hold.attempted && now < hold.tapDeadline ? hold : undefined;
        hold = undefined;
        return "ok";
      }
      if (now >= arrival + worldTickMs) return "lease";
      if (hold && !changed && sameDirections(verb.dirs, hold.dirs)) return "invalid-target";
      tap = undefined;
      hold = {
        dirs: [...verb.dirs], ordinal, seq, renewed: arrival, deadline: arrival + duration,
        tapDeadline: arrival + worldTickMs, attempted: false,
      };
      return "ok";
    },
    control(now: number, inPopup: boolean) {
      expire(now);
      if (tap && (inPopup || now >= tap.tapDeadline)) tap = undefined;
      const press = hold ?? tap;
      if (!press) return;
      const rank: { ordinal: number; eligible?: number } | undefined =
        press.deferred ?? (press.attempted ? undefined : { ordinal: press.ordinal });
      return {
        dirs: press.dirs,
        seq: press.seq,
        held: press === hold,
        rank,
        defer(rank: NativeRank) { press.deferred = rank; },
        take() {
          press.attempted = true;
          press.deferred = undefined;
          if (press === tap) tap = undefined;
        },
      };
    },
  };
};
