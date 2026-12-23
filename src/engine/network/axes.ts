import type { Orientation } from "../components/orientable";
import type { NativeRank } from "./nativeOrder";
import type { AxesVerb } from "./protocol";

const leaseMs = 350;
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
      if (verb.axesEpoch !== epoch || now >= arrival + leaseMs) return "lease";
      if (verb.mode === "neutral") {
        if (hold) tap = !hold.attempted && now < hold.tapDeadline ? hold : undefined;
        hold = undefined;
        return "ok";
      }
      if (verb.mode === "refresh") {
        if (!hold || arrival >= hold.deadline || !same(verb.dirs, hold.dirs)) return "invalid-target";
        hold.deadline = arrival + leaseMs;
        return "ok";
      }
      if (hold && same(verb.dirs, hold.dirs)) return "invalid-target";
      tap = undefined;
      hold = {
        dirs: [...verb.dirs], ordinal, seq, deadline: arrival + leaseMs,
        tapDeadline: arrival + leaseMs, attempted: false,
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
