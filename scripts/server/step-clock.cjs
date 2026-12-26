// A chain of immediate catch-up steps can starve the socket's asynchronous
// compression and input callbacks. Leave time to drain them between steps.
const scheduleStep = (next) => setTimeout(next, 2);

exports.createStepClock = ({ now, interval, step, schedule = scheduleStep }) => {
  let previous = now;
  let pending = 0;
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
      pump();
    });
  };
  return {
    observe(at) {
      const total = pending + Math.max(0, at - previous);
      previous = at;
      pending = Math.min(total, 5 * interval);
      pump();
    },
    stop() { active = false; },
  };
};
