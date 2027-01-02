# Popup input

The client moves the cursor, scrolls and edits text locally. A submission carries the current opening, revision and selection. The host validates it against the player's own popup and inventory. Reconciliation preserves the cursor for the same opening. A new opening starts its own selection.
<!-- source-types -->

## View

```ts src/engine/systems/popupInput.ts
type View = TypedEntity<"POPUP">;
```
