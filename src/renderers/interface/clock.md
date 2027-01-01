# Simulation clock

`createFrameClock(world)` merges inputs with [game deadlines](../../engine/deadlines.md). In a solo browser session, `start()` arms a timeout for the next deadline and installs the input handler. Paint callbacks can drain the same queue. Both use the same monotonic clock so elapsed time counts once. Without a running timer, `advance(deltaMs, paused)` supplies elapsed time directly.

For a network world, `advance` calls the replica presentation renderer once and never runs gameplay systems or advances authoritative time. All three renderers stop the clock for a solo pause. A multiplayer pause keeps the presentation clock running while the client blocks input and silences audio.

`reset()` removes the timer and input handler. Restarting the clock keeps game time frozen through the pause. Foreground drains yield between commits after about four milliseconds. They retain any outstanding work.
<!-- source-types -->

## FrameWorld

```ts src/renderers/interface/clock.ts
export type FrameWorld = {
  metadata: {
    elapsed: number;
    renderTime: number;
    network?: { render: (delta: number) => void };
  };
  update: (delta: number) => void;
};
```
