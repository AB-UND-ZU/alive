const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createStepClock } = require("./step-clock.cjs");

test("host retains five steps after a stall, yields between them and records discarded time", () => {
  const turns = [];
  const received = [];
  const clock = createStepClock({ now: 0, interval: 1000 / 30,
    schedule: (callback) => turns.push(callback), step: () => received.push(turns.length) });
  clock.observe(1000);
  assert.equal(turns.length, 1);
  assert.equal(received.length, 0);
  for (let index = 0; index < 5; index++) {
    assert.equal(turns.length, 1);
    turns.shift()();
    assert.equal(received.length, index + 1);
  }
  assert.equal(turns.length, 0);
  assert.deepEqual(received, [0, 0, 0, 0, 0]);
  assert.equal(clock.stats.steps, 5);
  assert.equal(clock.stats.droppedTicks, 25);
  clock.observe(1034);
  assert.equal(turns.length, 1);
  clock.stop();
  turns.shift()();
  assert.equal(received.length, 5);
});
