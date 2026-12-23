// Keep simulation deltas fixed. Give ingress a turn between catch-up steps.
exports.createStepClock = ({ now, interval, step, schedule = setImmediate }) => {
  let previous = now;
  let pending = 0;
  let dropped = 0;
  let steps = 0;
  let scheduled = false;
  let active = true;
  const epsilon = 1e-7;
  const pump = () => {
    if (!active || scheduled || pending + epsilon < interval) return;
    scheduled = true;
    schedule(() => {
      scheduled = false;
      if (!active) return;
      pending = Math.max(0, pending - interval);
      step();
      steps++;
      pump();
    });
  };
  return {
    observe(at) {
      const total = pending + Math.max(0, at - previous);
      previous = at;
      pending = Math.min(total, 5 * interval);
      dropped += total - pending;
      pump();
    },
    stop() { active = false; },
    get stats() { return { steps, backlogMs: pending, droppedMs: dropped, droppedTicks: Math.floor(dropped / interval + epsilon) }; },
  };
};
