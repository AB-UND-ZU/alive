# World snapshots

`snapshot.ts` copies every entity of a world into plain data and restores a world from it. Saved games use it, see [saving](../game/saves/index.md).

## What a snapshot holds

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

Passing an existing world as the second argument applies a snapshot in place. Existing entity objects retain their identity, missing components and entities are removed immediately, and shared component references are reconstructed. This is used by read-only network replicas, which have no gameplay systems installed. View-local metadata and listeners remain attached to that world.

Network snapshots omit derived spatial grids and cosmetic particles. The replica rebuilds grids from confirmed entities and keeps its particles in a negative ID range. Component patches apply explicit entity and component removals. Save snapshots contain the complete world.
<!-- source-types -->

## WorldSnapshot

```ts src/engine/snapshot.ts
export type WorldSnapshot = {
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

Nearby network views can pass an entity selection to `createSnapshot`. Generation matrices are omitted from scoped views; full snapshots for saves and the native map keep them. Selection includes relevant parent and particle references. Compact initialized-cell coverage travels with network frames so an empty discovered floor remains known without sending its generation data.
