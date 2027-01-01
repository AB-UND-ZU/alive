# Save journal

The [ECS](ecs.md) reports entity creation, component changes and removal. The journal keeps roots in creation order and observes [writes](changes.md) to individual records. Removing and recreating the same ID appends the replacement at its new position. The map reports cell departures and arrivals independently of persistence.

Sealing exchanges the pending changes for an empty set and captures the clock and world IDs. The current root index stays stable until the worker finishes reading. The first later edit preserves the old value for the reader. Realms sealed together share one copy per edited object. Saving and multiplayer publication have separate journals and can read different boundaries concurrently. New records get consecutive IDs as links are exposed.

The worker requests bounded pages of roots and follows [record links](saveGraph.md). The game provides shallow values for each request and can advance between requests. A clean save starts at the complete live root index with fresh record IDs. It can therefore recover a field omitted from the incremental stream. The [server](network/host.md) and [solo storage](../game/saves/storage.md) use the same capture code.
<!-- source-types -->

## SaveCut

```ts src/engine/journal.ts
export type SaveCut = ReturnType<ReturnType<typeof createJournal>["seal"]>;
```
