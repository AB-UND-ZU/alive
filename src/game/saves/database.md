# Save transactions

The [save worker](storage.md) reads the current slot inside the same IndexedDB transaction that writes its replacement. The previous part key must match the one seen by this session. A save opened in another tab cannot overwrite a later save or recreate an erased slot. Each new part has its own random key. A reload continues the commit count. Duplicate requests with no changed records, clock or summary reuse the committed part.

Reading a slot resolves the listed parts in order and checks the [graph](../../engine/saveGraph.md), final commit number and playtime. A missing part aborts the transaction. Menu upgrades use this same reader before updating the summary and replacing the slot. A normal menu visit needs only the summaries.
<!-- source-types -->

## Slot

```ts src/game/saves/database.ts
export type Slot = SaveGame | { id: string; summary: SaveSummary; commit: number; header: SaveSegment["headers"][number]; keys: string[] };
```

## Part

```ts src/game/saves/database.ts
type Part = { id: string; segment: SaveSegment };
```
