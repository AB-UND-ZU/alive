const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createStepClock } = require("./step-clock.cjs");
const { buildSync } = require("esbuild");
const source = buildSync({ entryPoints: [require.resolve("../../src/engine/timeline.ts")],
  platform: "node", bundle: true, write: false }).outputFiles[0].text;
const { createTimeline } = new Function("module", source + ";return module.exports")({});

function fixture(due) {
  const log = [], timers = new Map();
  let at = 0, requests = 0;
  const scheduler = createStepClock({
    createTimeline, clock: () => at, next: () => due, seal: () => requests++,
    step(time) { log.push(time); if (time === due) due += 250; },
    schedule(fn, delay) { timers.set(fn, at + delay); return fn; },
    cancel: fn => timers.delete(fn),
  });
  return { scheduler, timers, log,
    get requests() { return requests; },
    advance(time) {
      at = time;
      for (const [fn, when] of timers) if (when <= time) { timers.delete(fn); fn(); }
    },
  };
}

test("no periodic wake or empty pass during idle, ready input requests an immediate cutoff", () => {
  const f = fixture(Infinity);
  f.advance(3600000);
  assert.equal(f.requests, 0);
  f.scheduler.enqueue(3600000, () => f.log.push("ready"));
  assert.equal(f.requests, 1);
  assert.deepEqual(f.log, []);
  f.scheduler.cutoff(3600000);
  assert.deepEqual(f.log, ["ready", 3600000]);
  assert.equal(f.timers.size, 0);
});

test("a delayed cutoff accounts for earlier input, ties and all four owed turns", () => {
  const f = fixture(250);
  f.advance(1100);
  assert.equal(f.requests, 1);
  for (const [time, key] of [[100, "press"], [250, "first"], [250, "second"], [300, "release"]])
    f.scheduler.enqueue(time, () => f.log.push(key));
  assert.deepEqual(f.log, []);
  f.scheduler.cutoff(1100);
  assert.deepEqual(f.log, ["press", 100, "first", "second", 250, "release", 300, 500, 750, 1000]);
  assert.deepEqual([...f.timers.values()], [1250]);
  f.scheduler.stop();
  assert.equal(f.timers.size, 0);
});
