# Authoritative client replica

`createReplica` restores confirmed frames into a world without gameplay systems. It preserves entity identity in the current view, applies explicit removals, and rebuilds grids from full state or updates them for changed cells. A realm or actor change resets render subscriptions; ordinary frames use the same generation checks as solo play.

A position change updates just the affected entries in each cell. The [map](../systems/map.md) invalidates its cached entity list so existing readers can finish iterating and the next query sees all arrivals and departures. The replica recalculates collisions after installing the full set of changes.

When the hero becomes a ghost or revives in the same realm, the client keeps its render clock and applies the actor change against the last confirmed view. If the client lacks that view it requests a full snapshot. A repair in the same realm keeps the camera on the nearest copy of the wrapped map.

The owner and camera follow [visual prediction](prediction.md). In the Dungeon the owner's camera and visible room change together on the predicted doorway step. Other players use a short queue of confirmed positions. Playback buffers one simulation step on a stable low-latency connection. The buffer grows to 100 ms on a slower or more variable link so consecutive turns keep their spacing after a burst. A teleport clears the queue.

Between snapshots the replica uses the server clock for world turns, including monster attacks, pet movement, crop growth, XP, projectiles and weather. It keeps the exact scheduled update even if a missed paint crosses the turn. Popup timers, brewing progress and earthquake expiry read the projected turn without changing the saved world or granting rewards.

For visible monsters the host sends the tick and destination of each recent step. The replica installs the confirmed cell immediately. A predicted step settles on the confirmed cell without playing twice. Other steps use a separate display position to play on their original clock. This preserves a turn through an intermediate cell even when two steps arrive together. The same adaptive delay applies to these steps. The playback clock adjusts if a step arrives late or the delay exceeds one and a half times the target. An incomplete path gives way to the latest confirmed position.

The [presentation callbacks](presentation.md) use the host's sequence start times. Installing a delta preserves the local spring clock. The host reserves the dash landing cell and sends the distance after checking obstacles. At the landing tick the local player and camera start the solo dash motion. A matching update keeps that motion. Each fresh frame renews the time available for movement, even when the host discarded elapsed time during a stall. Between clock samples the client advances from the last displayed turn. A partial confirmation cannot rewind the turn clock. After the prediction budget runs out, a fresh update resets that estimate to the confirmed time. If a render gap exceeds two simulation updates, the player and camera animate a new target only for the time since it arrived. Sounds play once when fresh and audible. The client skips another player's private sounds and history from before reconnect.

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
