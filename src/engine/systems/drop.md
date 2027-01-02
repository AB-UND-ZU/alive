# Drop

Releases inventory, creates decay or vanish effects, and removes spent loot entities.

| Source                        | Output                              |
| ----------------------------- | ----------------------------------- |
| Unbound inventory             | Nearby item drops                   |
| Shootable arrow hits          | Recoverable arrows                  |
| Eligible recorded charge hit  | A charge drop                       |
| Remainable or Vanishable data | Replacement cells after destruction |

[Fate](fate.md) handles death before this cleanup. Empty disposable [Lootable](../components/lootable.md) entities are removed here. Use the [Map disposal helpers](map.md) so removed entities do not remain registered in cells.

Drops prefer separate cells. When a unit dies, the host and client seed the shuffle with the first dropped item’s ID and the death cell. Both can predict the same spread when they see the same obstacles. Each planned landing reserves its cell for the rest of the group.

The center and eight neighboring cells have short reachability checks. A longer search uses a single bounded flood fill per group of drops. Collectible loot and obstacles that can be cleared by melee let the search continue. Walls, deep water and permanent obstacles stop it. If no reachable slot is free, the item lands at the original position.

Harvesting the last unit of a resource or finishing decay sets `DROPPABLE_PENDING`. The harvest and corpse cleanup passes visit those marked entities in their original query order. A decayed fragment still checks its root before removal and kill accounting.
<!-- source-types -->

## InventoryItemData

```ts src/engine/systems/drop.ts
type InventoryItemData<T> = Omit<T, "ITEM" | "RENDERABLE"> &
  Pick<TypedEntity<"ITEM" | "RENDERABLE">, "ITEM" | "RENDERABLE">;
```
