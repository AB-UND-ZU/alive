import type { Orientation } from "../components/orientable";
import type { NativeRank } from "./nativeOrder";
import type { AxesVerb } from "./protocol";

export const worldTickMs = 350;
// Cover one spike plus sampling, small jitter and one native dispatch frame.
// A queued edge, refresh or tap still cannot gain more than one world tick.
export const axesLeaseMs = worldTickMs + 100;
const same = (left: Orientation[], right: Orientation[]) =>
  left.length === right.length && left.every((dir, index) => dir === right[index]);

type Press = {
  dirs: Orientation[];
  ordinal: number;
  seq: number;
  tapDeadline: number;
  deadline: number;
  attempted: boolean;
  deferred?: NativeRank;
};

/** A grant covers intent, not steps. Only a native reference can consume it. */
export const createAxesLease = () => {
  let epoch = 0;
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
    apply(verb: AxesVerb, ordinal: number, arrival: number, now: number, seq = ordinal) {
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
      if (verb.mode === "refresh") {
        if (!hold || arrival >= hold.deadline || !same(verb.dirs, hold.dirs)) return "invalid-target";
        hold.deadline = arrival + axesLeaseMs;
        return "ok";
      }
      if (hold && same(verb.dirs, hold.dirs)) return "invalid-target";
      tap = undefined;
      hold = {
        dirs: [...verb.dirs], ordinal, seq, deadline: arrival + axesLeaseMs,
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
