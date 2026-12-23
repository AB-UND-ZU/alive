import { createAxesLease } from "./axes";
import type { AxesVerb } from "./protocol";

const frame = (mode: AxesVerb["mode"], axesEpoch = 0): AxesVerb => ({
  kind: "axes", axesEpoch, mode, dirs: mode === "neutral" ? [] : ["right"],
});

it("keeps the original edge through refreshes and revokes an expired grant", () => {
  const lease = createAxesLease();
  expect(lease.apply(frame("edge"), 7, 0, 0)).toBe("ok");
  for (let at = 150; at <= 900; at += 150) {
    expect(lease.apply(frame("refresh"), 10 + at, at, at)).toBe("ok");
    expect(lease.control(at, false)?.rank?.ordinal).toBe(7);
  }
  expect(lease.expire(1249)).toBe(false);
  expect(lease.expire(1250)).toBe(true);
  expect(lease.control(1250, false)).toBeUndefined();
  expect(lease.apply(frame("refresh"), 999, 1251, 1251)).toBe("lease");
  expect(lease.apply(frame("edge"), 1000, 1252, 1252)).toBe("lease");
  expect(lease.apply(frame("edge", lease.epoch), 1001, 1253, 1253)).toBe("ok");
  expect(lease.control(1253, false)?.rank?.ordinal).toBe(1001);
});

it("does not revive control with refreshes drained after a long host stall", () => {
  const lease = createAxesLease();
  lease.apply(frame("edge"), 1, 10, 30);
  lease.control(30, false)?.take();
  for (const at of [43, 76, 110, 142, 175, 400]) {
    expect(lease.apply(frame("refresh"), at, at, 410)).toBe("lease");
  }
  expect(lease.epoch).toBe(1);
  expect(lease.control(410, false)).toBeUndefined();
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
  expect(lease.expire(350)).toBe(true);
  expect(lease.apply(frame("edge", lease.epoch), 4, 360, 750)).toBe("lease");
  expect(lease.control(751, false)).toBeUndefined();
});
