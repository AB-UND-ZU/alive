import { actionKey, advanceSimulation, effectKey, lifetime } from "./simulation";

const start = { epoch: 42, elapsed: 10, commit: 7 };
const actor = lifetime(start, "LEVEL_ISLAND", 1);

it("orders completed work independently of clock progress", () => {
  const next = advanceSimulation(start, 10);
  expect(next).toEqual({ ...start, commit: 8 });
  expect(advanceSimulation(next, 10.25)).toEqual({ ...next, elapsed: 10.25, commit: 9 });
  for (const bad of [9, NaN, Infinity])
    expect(() => advanceSimulation(next, bad)).toThrow(RangeError);
});

it("separates replacements, parallel realms, restarts and local presentation", () => {
  expect(lifetime(advanceSimulation(start, 15), "LEVEL_ISLAND", 1)).toEqual(actor);
  expect(lifetime(start, "LEVEL_ISLAND", 2)).not.toEqual(actor);
  expect(lifetime(start, "LEVEL_GLACIER", 1)).not.toEqual(actor);
  expect(lifetime({ ...start, epoch: 43 }, "LEVEL_ISLAND", 1)).not.toEqual(actor);
  expect(() => lifetime(start, "LEVEL_ISLAND", -1)).toThrow(RangeError);
});

it("matches a shifted input without merging different turns, sessions or impacts", () => {
  const command = { conn: 2, seq: 3, scope: 4 };
  const action = { actor, command, turn: 5 };
  const first = effectKey(action, "impact");
  expect(effectKey({ ...action, turn: 6 }, "impact")).toBe(first);
  for (const field of ["conn", "scope", "seq"]) {
    const other = { ...command, [field]: 99 };
    expect(effectKey({ ...action, command: other }, "impact")).not.toBe(first);
  }
  expect(effectKey(action, "launch")).not.toBe(first);
  expect(effectKey(action, "impact", 1)).not.toBe(first);
  expect(actionKey({ actor, turn: 5 })).not.toBe(actionKey({ actor, turn: 6 }));
});
