# Authoritative client replica

`createReplica` restores confirmed frames into a world without gameplay systems. It preserves entity identity in the current view, applies explicit removals, and rebuilds grids from full state or updates them for changed cells. A realm or actor change resets render subscriptions; ordinary frames use the same generation checks as solo play.

The replica retargets native movement springs toward confirmed positions. A [bounded movement preview](prediction.md) and [audited presentation callbacks](presentation.md) animate locally without executing gameplay. Installing a delta does not jump or speed up the local spring clock. If a render gap exceeds one world tick and a confirmed step retargeted the local camera during the gap, the first new frame does not charge the spring for time before that retarget. Release deadlines still use the full elapsed frame time. Sequences, including dialog reveal and chat expiry, read the server-aligned clock because their start times come from the host. Sound events play once when fresh and audible; the client skips another player's private sounds and history from before reconnect.

<!-- source-types -->

## StateFrame

```ts src/engine/network/replica.ts
export type StateFrame = {
  sequence: number;
  removed?: number[];
  removedComponents?: [number, string[]][];
  serverTime: number;
  motion?: Motion | null;
  cells?: number[];
  visibleCells?: number[];
  clocks?: SequenceClock[];
  snapshot: WorldSnapshot;
  realm?: LevelName;
  sounds?: (SoundEvent & { id: number; time: number })[];
};
```
