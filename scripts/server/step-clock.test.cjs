const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createStepClock } = require("./step-clock.cjs");

test("host retains ten steps after a stall, yields between them and discards excess time", () => {
  const turns = [];
  const received = [];
  const clock = createStepClock({ now: 0, interval: 1000 / 30,
    schedule: (callback) => turns.push(callback), step: (behind) => received.push(behind) });
  clock.observe(1000);
  assert.equal(turns.length, 1);
  assert.equal(received.length, 0);
  for (let index = 0; index < 10; index++) {
    assert.equal(turns.length, 1);
    turns.shift()();
    assert.equal(received.length, index + 1);
  }
  assert.equal(turns.length, 0);
  assert.deepEqual(received, [...Array(9).fill(true), false]);
  clock.observe(1034);
  assert.equal(turns.length, 1);
  clock.stop();
  turns.shift()();
  assert.equal(received.length, 10);
});
