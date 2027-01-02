# Region changes

A world records changes to entity membership and map positions. For records already sent, it also observes [component writes](../changes.md). This catches edits inside nested values, including new objects attached since the last update.

One publication shares the changes across all viewers. Active sequences, reference frames and players are revisited even when stationary. The [save journal](../journal.md) keeps its own cursor.
<!-- source-types -->

## Changes

```ts src/engine/network/changes.ts
export type Changes = ReturnType<ReturnType<typeof trackChanges>>;
```
