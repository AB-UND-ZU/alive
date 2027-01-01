// A timeout only asks ingress for a watermark. The reply is ordered after
// every message already observed there, even when either loop was blocked.
exports.createStepClock = ({ createTimeline, clock, next, step, seal, publish,
  schedule = setTimeout, cancel = clearTimeout, resume = setImmediate }) => {
  let dirty = false;
  const timeline = createTimeline(clock(), next, at => {
    step(at);
    dirty = true;
  });
  let timer, armed = Infinity, waiting = false, draining = false, stopped = false;
  let through = -Infinity;
  function request() {
    if (stopped || waiting) return;
    waiting = true;
    armed = Infinity;
    timer = undefined;
    seal();
  }
  function arm() {
    if (stopped || waiting || draining || armed === timeline.next) return;
    if (timer !== undefined) cancel(timer);
    armed = timeline.next;
    if (!Number.isFinite(armed)) return;
    const delay = Math.ceil(armed - clock());
    if (delay <= 0) request();
    else timer = schedule(request, delay);
  }
  function pump() {
    if (stopped) return;
    const start = performance.now();
    draining = true;
    if (!timeline.drain(through, () => performance.now() - start >= 4)) return resume(pump);
    draining = false;
    // A cut can cover all commits through this watermark. Hints and command
    // outcomes are still emitted at each individual event.
    if (dirty) {
      dirty = false;
      publish?.();
    }
    arm();
  }
  arm();
  return {
    enqueue(at, dispatch, changes) {
      if (stopped) return;
      timeline.enqueue(at, dispatch, changes);
      arm();
    },
    cutoff(at) {
      if (stopped) return;
      waiting = false;
      through = at;
      pump();
    },
    stop() {
      stopped = true;
      if (timer !== undefined) cancel(timer);
    },
  };
};
