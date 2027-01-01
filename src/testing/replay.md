# Command replay

`replaySeat` opens a normal command session on a [host](../engine/network/host.md). Supply a unique connection number per seat. Send native commands with their server arrival times, step the host and sample each seat at the end of the update. Taking samples less frequently retains receipts and outcomes, but can miss a short effect.

A sample records the [simulation point](../engine/simulation.md), actor lifetime, ordered inputs, replies, resolved action, movement result, visible effects, sound events, position and inventory IDs. Sound events describe delivery. Measuring audible onset requires observing playback separately.

`firstDivergence` returns the first differing sample and its index, including a missing tail. Replay tests use a fixed fixture, compare delayed processing, exercise competing pickups and verify a later unlock. The [checkpoint comparison](checkpoints.md) also runs the next hundred inputs after restoring both captures.
<!-- source-types -->

## Host

```ts src/testing/replay.ts
type Host = ReturnType<typeof createHost>;
```

## Sample

```ts src/testing/replay.ts
type Sample = ReturnType<ReturnType<typeof replaySeat>["sample"]>;
```
