# Local simulation host

Each renderer uses the same [clock](../renderers/interface/clock.md). It reads the host's view and submits input once. The clock can wake on input, a [deadline](deadlines.md) or a paint. Solo runs the complete game in place. It can pause and save without a second copy of the level.

## Remote play

The [client](network/client.md) installs complete revisions in order. Each command has a sequence number within a connection. The current realm, actor and view scope fence old work after a transfer or a repair. The replay log retains up to three movement inputs and sixteen other commands. A receipt supplies ordering. A successful outcome can arrive before the state that adopts its preview. Rejection cancels the affected preview.

The host can run a turn against a temporary ECS. The first read of a row detaches its components, including references shared by nested sequence arguments. A cell read loads occupants from the installed view. An unknown cell, a missing required reference or a full draft stops the calculation. The renderer continues showing the last known state. Each draft charges estimated costs for copied values and new entities against a two MiB limit. This is an accounting limit per draft. It does not measure the browser heap.

Temporary actors have a separate range of negative IDs. A draft captures sound locally and has no storage or transport. The authority decides who receives an item. A pickup can start moving before its receipt text becomes visible.

## Turn order

Movement uses the game clock and the actor's clock. The shared AI chooses intent before damage and movement reserve cells. A pet can also act on its own clock. The movement seed and [decision keys](simulation.md) let a visible actor repeat a choice without consuming random draws for the rest of the world.

A local action uses the player's native command and trigger checks. For a cast the view can show launch, travel and damage before the server publishes the hit. The launch and impact can be separate commits. A rejected preview releases its marker and provisional health. A confirmed sequence continues from its displayed phase.

The [protocol catalog](protocol/index.md) lists the systems, sequence callbacks and interface handlers. Catalog tests check the action, equipment and AI lists and locate direct movement writers. Behaviour tests compare their results against the game rules.
<!-- source-types -->

## SimulationRole

```ts src/engine/localHost.ts
export type SimulationRole = "solo" | "authority" | "speculative" | "view";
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
