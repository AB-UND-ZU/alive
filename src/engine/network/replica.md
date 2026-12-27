# Authoritative client replica

`createReplica` restores confirmed frames into a world without gameplay systems. It preserves entity identity in the current view, applies explicit removals, and rebuilds grids from full state or updates them for changed cells. A realm or actor change resets render subscriptions; ordinary frames use the same generation checks as solo play.

The owner and camera follow [visual prediction](prediction.md). Other players use a short queue of confirmed positions. Playback starts about 100 ms behind the server samples so consecutive turns can keep their spacing after a burst. A teleport clears the queue.

For visible monsters the host sends the tick and destination of each recent step. The replica installs the confirmed cell immediately and uses a separate display position to play the steps on their original clock. This preserves a turn through an intermediate cell even when two steps arrive together. Playback starts 100 ms behind the first update and adjusts if a step arrives late or the delay exceeds 150 ms. An incomplete path gives way to the latest confirmed position.

The [presentation callbacks](presentation.md) use the host's sequence start times. Installing a delta preserves the local spring clock. If a render gap exceeds two simulation updates, the player and camera animate a new target only for the time since it arrived. Sounds play once when fresh and audible. The client skips another player's private sounds and history from before reconnect.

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
  waypoints?: Waypoint[];
  snapshot: WorldSnapshot;
  realm?: LevelName;
  sounds?: (SoundEvent & { id: number; time: number })[];
};
```
