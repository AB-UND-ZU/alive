import { createServerClock } from "./serverClock";

it("keeps the uplink in the arrival estimate even with asymmetric delay and a queued reply", () => {
  const clock = createServerClock();
  clock.sample(3000, 3180, 30, 18);
  expect(clock.read(3200, 1000)).toEqual({ time: 1121, arrival: 1211, margin: 9 });
  clock.sample(3200, 3830, 39, 18);
  expect(clock.read(3830, 1300)).toEqual({ time: 1751, arrival: 1891, margin: 59 });
  expect(clock.read(3900, 2100)).toBeUndefined();
  expect(clock.read(6900, 4700)).toBeUndefined();
});

it("drops the old phase when a stalled host discarded part of the elapsed time", () => {
  const clock = createServerClock();
  clock.sample(0, 2, 30, 7);
  clock.sample(1000, 1008, 41, 7);
  const sample = clock.read(1010, 41 * 1000 / 30)!;
  expect(sample.time).toBeCloseTo(41 * 1000 / 30 + 6);
  expect(sample.arrival).toBeCloseTo(41 * 1000 / 30 + 10);
  expect(sample.margin).toBe(9);
});

it("discards catch-up, malformed, stalled and old connection samples", () => {
  const clock = createServerClock();
  for (const phase of [undefined, -1, 34, NaN, "1"]) clock.sample(0, 100, 30, phase);
  clock.sample(0, 1500, 30, 12);
  expect(clock.read(100, 1000)).toBeUndefined();
  clock.sample(0, 100, 30, 12);
  expect(clock.read(100, 1000)).toBeDefined();
  clock.clear();
  expect(clock.read(100, 1000)).toBeUndefined();
});
