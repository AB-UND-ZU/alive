# Authoritative client replica

`createReplica` restores confirmed frames into a world without gameplay systems. It preserves entity identity in the current view, applies explicit removals, and rebuilds grids from full state or updates them for changed cells. A realm or actor change resets render subscriptions; ordinary frames use the same generation checks as solo play.

The replica retargets native movement springs toward confirmed positions. A [bounded movement preview](prediction.md) and [audited presentation callbacks](presentation.md) animate locally without executing gameplay. Installing a delta does not jump the visual clock. Render ticks catch up gradually when the clock is behind the server. Dialog reveal and chat expiry still honor the server's timeline. Sound events play once when fresh and audible; the client skips another player's private sounds and history from before reconnect.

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
