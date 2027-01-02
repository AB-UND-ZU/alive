# World snapshots

`snapshot.ts` copies every entity of a world into plain data and restores a world from it. The [save graph](saveGraph.md) reconstructs the same snapshot shape for [saved games](../game/saves/index.md).

## What a snapshot holds

A standalone snapshot preserves the simulation epoch, completed update count and elapsed milliseconds. This clock includes time spent in the menu. A restored world starts rendering at the saved simulation time. Hosted saves store one point across all realms. Network views carry their own timing.

A snapshot lists each entity ID with its components, the next free ID, the playtime and the IDs of the game, sequence and render entities in world metadata. Systems, listeners and React callbacks are not part of it.

The snapshot keeps every visited game level, including its cell matrices, position map and entities. Only the current level runs systems. Returning through a portal restores its own quest, defeat counts and reference clocks.

## References

Components keep shared objects and references to other entities. The copy keeps both:

- The sprite component stores its asset ID. Generated artwork also carries its definition and a custom flag. Other components can contain ordinary sprite data with IDs.
- Objects that are entities, such as NPC memories or the level's position map, are stored as `{ $entity: id }` and point to the restored entity.
- Other objects shared within the world stay shared within the snapshot.

The result must be stored with structured cloning, as IndexedDB does, to keep shared objects and values like `Infinity`. JSON would lose both.

## Restoring

`restoreSnapshot` creates a world and recreates the entities in their original order with `restoreEntity`, so IDs and query order stay the same. Afterwards, install systems with `createSystems` and call `preloadLevel`, as for a generated level. Systems start with fresh internal state and lazily initialize cells around the hero again.

Saved games pass through [save upgrades](../game/saves/index.md) before restoration. Generated worlds already use the current snapshot format.

Passing an existing world as the third argument applies a snapshot in place. Existing entity objects retain their identity, missing components and entities are removed immediately, and shared component references are reconstructed. This is used by read-only network replicas, which have no gameplay systems installed. View-local metadata and listeners remain attached to that world.

Network snapshots omit derived spatial grids and cosmetic particles. The replica rebuilds grids from confirmed entities and keeps its particles in a negative ID range. Component patches apply explicit entity and component removals. Save snapshots contain the complete world.

In a scoped host capture, viewers share detached component copies. A bounded cache keeps previous copies, including those from an entity that briefly left the view. Each capture checks that enumerable keys are still in the same order and the recursively copied values still match. Entity references and cycles are resolved within each capture; the host never uses a render generation as a universal change flag. Presentation sequences reuse their generated args and empty particle containers per entity and slot, while nested data is still copied from current values.

The host can skip copying the frozen, world-independent artwork of the help and update signs, the Menu sign and the Menu portal maps. The Menu popup and its rows, selections and server settings remain mutable. Replacement artwork and other live data still use the normal copy. This shortcut applies only to network capture, not saves.
<!-- source-types -->

## WorldSnapshot

```ts src/engine/snapshot.ts
export type WorldSnapshot = {
  progress?: SimulationPoint;
  nextId: number;
  playtime: number;
  game: number;
  sequence: number;
  render: number;
  entities: [number, Record<string, unknown>][];
};
```

## EntityToken

```ts src/engine/snapshot.ts
type EntityToken = { $entity: number };
```

## CopyRecord

```ts src/engine/snapshot.ts
type CopyRecord = {
  epoch: number;
  value: Record<string, unknown> | undefined;
  keys?: string[];
};
```

## CopyCache

```ts src/engine/snapshot.ts
type CopyCache = {
  epoch: number;
  records: WeakMap<object, CopyRecord>;
  previousRecords?: WeakMap<object, CopyRecord>;
  ownObjectKeys: boolean;
  ownArrayKeys: boolean;
};
```

## SnapshotRow

```ts src/engine/snapshot.ts
type SnapshotRow = WorldSnapshot["entities"][number];
```

## SnapshotRecords

```ts src/engine/snapshot.ts
type SnapshotRecords = {
  copies: CopyCache;
  common: Map<number, SnapshotRow>;
};
```
