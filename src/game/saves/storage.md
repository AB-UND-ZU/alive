# Save Storage

`storage.ts` stores saved worlds in the browser's IndexedDB database `alive`. The `summaries` store holds menu entries. The `saves` store holds the slot record under its save ID and immutable [graph segments](../../engine/saveGraph.md) under separate keys. The [database](database.md) updates the summary and slot in the same transaction.

Active solo worlds request a save every ten seconds. A worker reads [frozen records](../../engine/journal.md) in pages. Only one write runs per session. A later request waits behind it, including when a portal replaces the world. A manual Save, arrival in a new world, retry after failure or a chain of 24 parts starts a new base. A successful replacement deletes the old parts in the same transaction. A browser may interrupt a final background write when closing a page.

| Function | Result |
| --- | --- |
| `loadSaveSummaries` | Run pending release upgrades, then cache the summaries for the menu |
| `storeGame` | Commit the changes and return the summary after the transaction finishes |
| `restoreGame` | Read a save and restore its snapshot without systems |
| `eraseGame` | Delete the summary, slot and all its parts in one transaction |

Class and Island unlocks are stored separately from saves. Deleting a slot keeps both.

The caller installs systems and preloads a restored world. Erasing from the popup removes the cached summary separately. Storage failures reject the returned promise; World displays save failures in the pause screen.

`storeGame` requests persistent browser storage. The browser may decline; clearing site data still removes saves. See [saved games](index.md) and [snapshots](../../engine/snapshot.md).

On the first writable launch of a release, the upgrade reads saved worlds one at a time. Updated snapshots and summaries commit together. A failure leaves the last completed version unchanged so the next launch retries. Ordinary menu loads and wiki previews read only summaries.

Connections are reused until IndexedDB reports an unexpected close or a version change. A failed open is not cached. If Safari has already closed a background tab's connection before its close event arrives, transaction creation reopens the database and retries once. The transaction body and committed writes are never replayed; quota errors and transaction aborts still reject normally.
<!-- source-types -->

## Request

```ts src/game/saves/storage.ts
type Request = {
  world: World;
  clean: boolean;
  promise: Promise<SaveSummary>;
  resolve: (summary: SaveSummary) => void;
  reject: (error: unknown) => void;
};
```

## Session

```ts src/game/saves/storage.ts
type Session = {
  expected?: string;
  commit: number;
  parts?: number;
  source?: World;
  journal?: ReturnType<typeof createJournal>;
  busy?: boolean;
  pending?: Request;
};
```
