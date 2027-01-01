import { createTimeline } from "./timeline";
import type { Reference } from "./components/reference";


export type SimulationRole = "solo" | "authority" | "speculative" | "view";

export type FrameWorld = {
  metadata: {
    elapsed: number;
    renderTime: number;
    scheduled?: boolean;
    dispatchInput?: (apply: () => void, ref?: Reference) => void;
    network?: { render: (delta: number) => void };
  };
  nextDelay?: () => number;
  update: (delta: number) => void;
};

// The same event can wake a ready actor only once, even after a long idle gap.
export function wakeInput(ref: Reference | undefined, delta: number, apply: () => void) {
  const idle = ref?.suspended || ref?.suspensionCounter === 0;
  apply();
  if (idle && ref && !ref.suspended && ref.delta + delta >= ref.tick)
    ref.delta = Math.max(0, ref.tick - delta);
}

export function advanceWorld(world: FrameWorld, at: number) {
  world.metadata.scheduled = true;
  world.update(Math.max(0, at - world.metadata.elapsed));
}

export const createLocalHost = <W extends FrameWorld>(world: W) => {
  const { metadata } = world;
  let time = Math.max(metadata.renderTime, metadata.elapsed);
  let running = false;
  let origin: number | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeline = createTimeline(time,
    () => metadata.elapsed + (world.nextDelay?.() ?? Infinity),
    at => advanceWorld(world, at)
  );
  const now = () => origin === undefined ? time : Math.max(time, performance.now() - origin);
  let armed = Infinity;
  function arm() {
    if (origin === undefined || armed === timeline.next) return;
    clearTimeout(timer);
    armed = timeline.next;
    if (!Number.isFinite(armed)) return;
    timer = setTimeout(() => { armed = Infinity; drain(now()); }, Math.max(0, Math.ceil(timeline.next - now())));
  }
  function input(apply: () => void, ref?: Reference) {
    const at = now();
    timeline.enqueue(at, () => wakeInput(ref, at - metadata.elapsed, apply));
    drain(at);
  }
  function drain(at: number) {
    running = true;
    time = at;
    metadata.scheduled = true;
    metadata.dispatchInput = undefined;
    try {
      const start = performance.now();
      const caughtUp = timeline.drain(time, origin === undefined ? undefined :
        () => performance.now() - start >= 4);
      metadata.renderTime = caughtUp ? Math.max(time, metadata.elapsed) : metadata.elapsed;
    } finally {
      running = false;
      metadata.dispatchInput = input;
      arm();
    }
    return metadata.renderTime;
  }
  function reset() {
    clearTimeout(timer);
    armed = Infinity;
    origin = undefined;
    if (metadata.dispatchInput === input) metadata.dispatchInput = undefined;
  }
  // The foreground timeout and input handlers use the same monotonic clock.
  // Paint callbacks can also drain due work without adding elapsed time twice.
  function start() {
    if (metadata.network) return;
    origin = performance.now() - time;
    drain(time);
    return reset;
  }
  function advance(deltaMs: number, paused = false) {
    if (running) return metadata.renderTime;
    if (paused) reset();
    else if (metadata.network) metadata.network.render(deltaMs);
    else drain(origin === undefined ? time + Math.max(0, deltaMs) : now());
    return metadata.renderTime;
  }

  return { view: world, advance, reset, start };
};
