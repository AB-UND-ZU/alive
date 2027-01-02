# Local simulation host

Each renderer uses the same [clock](../renderers/interface/clock.md). It reads the host's view and submits input once. The clock can wake on input, a [deadline](deadlines.md) or a paint. Solo runs the complete game in place. It can pause and save without a second copy of the level.

## Remote play

A network renderer advances the [client simulation](network/replica.md) instead. Its region uses the same game systems as the server. The [connection](network/client.md) carries commands to the server and returns the resulting changes. Solo play skips that exchange and the checkpoints used to reconcile it.

Both modes use actor turns and [decision keys](decisions.md). A local pause stops the clock. A multiplayer overlay releases input while rendering continues.
<!-- source-types -->

## SimulationRole

```ts src/engine/localHost.ts
export type SimulationRole = "solo" | "authority" | "speculative";
```

## FrameWorld

```ts src/engine/localHost.ts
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
```
