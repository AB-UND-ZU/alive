# Tracking component writes

Call `writing(record)` before changing a saved object or array in place. Mark the object whose own property changes. For example, `writing(inventory.items).push(id)` marks the item list. Replacing the list requires marking the inventory instead. A redraw alone does not identify saved changes.

The [journal](journal.md) observes records by identity. Shared assets can have several owners. Weak references allow a discarded world to be collected. While a cut is open, the first write preserves the previous shallow value even when the worker has yet to reach it.
<!-- source-types -->

## Observer

```ts src/engine/changes.ts
type Observer = (value: object) => void;
```

## Owner

```ts src/engine/changes.ts
type Owner = WeakRef<Observer>;
```
