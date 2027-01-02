import { createTimeline } from "./timeline";

it("replays receipt order, cooldowns and expiry at logical time across a stall", () => {
  const run = (late: boolean) => {
    const trace: string[] = [];
    let deadline = 250, held = false;
    const timeline = createTimeline(0, () => deadline, at => {
      if (at === deadline) {
        if (held) trace.push("turn " + at);
        deadline += 250;
      }
    });
    const pressAt = (at: number, press: boolean) => () => { trace.push(String(at)); held = press; };
    for (const [at, press] of [[100, true], [300, false], [499.999, true], [500, false], [500, true],
      [500.001, false], [749, true]] as const) {
      timeline.enqueue(at, pressAt(at, press));
      if (!late && at !== 500) timeline.drain(at);
    }
    while (!timeline.drain(1100, () => late)) { /* yield between overdue instants */ }
    return trace;
  };
  expect(run(true)).toEqual(run(false));
  expect(run(true).filter(s => s.startsWith("turn"))).toEqual(["turn 250", "turn 500", "turn 750", "turn 1000"]);
});

it("does no work across an idle gap, handles fractional cadence and never drops debt", () => {
  let turns = 0;
  let due = Infinity;
  const timeline = createTimeline(0, () => due, () => {
    turns++;
    due = 3600000 + turns * 1000 / 3;
  });
  timeline.drain(3600000);
  expect(turns).toBe(0);
  timeline.enqueue(3600000, () => {});
  timeline.drain(7200000);
  expect(turns).toBe(10801);
  expect(timeline.next).toBeCloseTo(7200333.333, 3);
});

it("detects a causal loop", () => {
  expect(() => createTimeline(0, () => 1, () => {}).drain(2)).toThrow("did not advance");
});
