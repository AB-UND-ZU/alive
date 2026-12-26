import { axesLeaseMs, createAxesLease } from "./axes";
import type { AxesVerb } from "./protocol";

const frame = (mode: AxesVerb["mode"], axesEpoch = 0): AxesVerb => ({
  kind: "axes", axesEpoch, mode, dirs: mode === "neutral" ? [] : ["right"],
});

it("keeps control through one 350 ms network stall plus sampling and host phase", () => {
  const lease = createAxesLease();
  expect(lease.apply(frame("edge"), 1, 0, 20)).toBe("ok");
  lease.control(20, false)?.take();
  // The next sample is in flight as the delay begins. It arrives at 390 ms
  // and drains one host frame later, without becoming a new ranked press.
  expect(lease.apply(frame("refresh"), 2, 390, 420)).toBe("ok");
  expect(lease.control(420, false)).toMatchObject({ seq: 1, held: true });
  expect(lease.control(420, false)?.rank).toBeUndefined();
  expect(lease.apply(frame("neutral"), 3, 422, 440)).toBe("ok");
  expect(lease.control(440, false)).toBeUndefined();
});

it("keeps the original edge through refreshes and revokes an expired grant", () => {
  const lease = createAxesLease();
  expect(lease.apply(frame("edge"), 7, 0, 0)).toBe("ok");
  for (let at = 150; at <= 900; at += 150) {
    expect(lease.apply(frame("refresh"), 10 + at, at, at)).toBe("ok");
    expect(lease.control(at, false)?.rank?.ordinal).toBe(7);
  }
  const end = 900 + axesLeaseMs;
  expect(lease.expire(end - 1)).toBe(false);
  expect(lease.expire(end)).toBe(true);
  expect(lease.control(end, false)).toBeUndefined();
  expect(lease.apply(frame("refresh"), 999, end + 1, end + 1)).toBe("lease");
  expect(lease.apply(frame("edge"), 1000, end + 2, end + 2)).toBe("lease");
  expect(lease.apply(frame("edge", lease.epoch), 1001, end + 3, end + 3)).toBe("ok");
  expect(lease.control(end + 3, false)?.rank?.ordinal).toBe(1001);
});

it("does not revive control with refreshes drained after a long host stall", () => {
  const lease = createAxesLease();
  lease.apply(frame("edge"), 1, 10, 30);
  lease.control(30, false)?.take();
  for (const at of [43, 76, 110, 142, 175, 460]) {
    expect(lease.apply(frame("refresh"), at, at, 470)).toBe("lease");
  }
  expect(lease.epoch).toBe(1);
  expect(lease.control(470, false)).toBeUndefined();
});

it("permits one short tap but no extra attempt after a sustained release", () => {
  const lease = createAxesLease();
  lease.apply(frame("edge"), 1, 90, 100);
  lease.apply(frame("neutral"), 2, 92, 100);
  const tap = lease.control(100, false);
  expect(tap).toMatchObject({ dirs: ["right"], held: false, rank: { ordinal: 1 } });
  tap?.take();
  expect(lease.control(120, false)).toBeUndefined();
  lease.apply(frame("edge"), 3, 130, 130);
  lease.control(130, false)?.take();
  expect(lease.control(160, false)?.rank).toBeUndefined();
  lease.apply(frame("neutral"), 4, 161, 162);
  expect(lease.control(162, false)).toBeUndefined();
});

it("stops a live grant on a same-epoch neutral drained after the command age limit", () => {
  const lease = createAxesLease();
  lease.apply(frame("edge"), 1, 0, 0);
  lease.control(0, false)?.take();
  expect(lease.apply(frame("neutral"), 2, 10, 380)).toBe("ok");
  expect(lease.control(380, false)).toBeUndefined();
  expect(lease.epoch).toBe(0);
});

it("does not buffer a tap into a popup or after its original deadline", () => {
  const lease = createAxesLease();
  lease.apply(frame("edge"), 1, 0, 10);
  lease.apply(frame("neutral"), 2, 2, 10);
  expect(lease.control(10, true)).toBeUndefined();
  expect(lease.control(13, false)).toBeUndefined();
  lease.apply(frame("edge"), 3, 20, 20);
  lease.apply(frame("neutral"), 4, 25, 30);
  expect(lease.control(370, false)).toBeUndefined();
});

it("rejects duplicate edges, direction-changing refreshes and stale queued edges", () => {
  const lease = createAxesLease();
  lease.apply(frame("edge"), 1, 0, 0);
  expect(lease.apply(frame("edge"), 2, 100, 100)).toBe("invalid-target");
  expect(lease.apply({ ...frame("refresh"), dirs: ["left"] }, 3, 110, 110)).toBe("invalid-target");
  expect(lease.expire(450)).toBe(true);
  expect(lease.apply(frame("edge", lease.epoch), 4, 460, 850)).toBe("lease");
  expect(lease.control(851, false)).toBeUndefined();
});
