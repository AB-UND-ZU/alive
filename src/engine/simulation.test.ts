import { actionKey, advanceSimulation, decisionDraw, effectKey, lifetime, Spawn } from "./simulation";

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
  const command = { conn: 2, seq: 3, scope: 4, openedAt: 0 };
  const action = { actor, command, turn: 5 };
  const first = effectKey(action, "impact");
  expect(effectKey({ ...action, turn: 6 }, "impact")).toBe(first);
  for (const field of ["conn", "scope", "seq", "openedAt"]) {
    const other = { ...command, [field]: 99 };
    expect(effectKey({ ...action, command: other }, "impact")).not.toBe(first);
  }
  expect(effectKey(action, "launch")).not.toBe(first);
  expect(effectKey(action, "impact", 1)).not.toBe(first);
  expect(actionKey({ actor, turn: 5 })).not.toBe(actionKey({ actor, turn: 6 }));
});

it("replays a draw directly across omitted actors, unrelated choices and corrections", () => {
  const draw = (index: number) => decisionDraw(31337, actor, 5, "turn", index);
  const vector = [1157202596, 1800226557, 3636635574];
  for (const index of [2, 0, 1, 0]) {
    decisionDraw(31337, actor, 5, "cosmetic");
    decisionDraw(31337, lifetime(start, "LEVEL_ISLAND", 9), 5, "turn");
    expect(draw(index) * 2 ** 32).toBe(vector[index]);
  }
  expect(decisionDraw(31338, actor, 5, "turn")).not.toBe(draw(0));
  expect(decisionDraw(31337, actor, 6, "turn")).not.toBe(draw(0));
  expect(decisionDraw(31337, actor, 5, "loot")).not.toBe(draw(0));
  const cause = effectKey({ actor, turn: 5 }, "spawn");
  const child: Spawn = [cause, 0];
  const value = decisionDraw(31337, child, 0, "turn");
  expect(decisionDraw(31337, [cause, 1], 0, "turn")).not.toBe(value);
  expect(decisionDraw(31337, JSON.parse(JSON.stringify(child)), 0, "turn")).toBe(value);
});
