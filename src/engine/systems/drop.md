# Drop

Releases inventory, creates decay or vanish effects, and removes spent loot entities.

| Source                        | Output                              |
| ----------------------------- | ----------------------------------- |
| Unbound inventory             | Nearby item drops                   |
| Shootable arrow hits          | Recoverable arrows                  |
| Eligible recorded charge hit  | A charge drop                       |
| Remainable or Vanishable data | Replacement cells after destruction |

[Fate](fate.md) handles death before this cleanup. Empty disposable [Lootable](../components/lootable.md) entities are removed here. Use the [Map disposal helpers](map.md) so removed entities do not remain registered in cells.

Drops keep their randomized spread and prefer separate cells. The center and eight neighboring cells have short reachability checks. A longer search uses a single bounded flood fill per group of drops. Collectible loot and obstacles that can be cleared by melee let the search continue. Walls, deep water and permanent obstacles stop it. If no reachable slot is free, the item lands at the original position.

Final corpse removal only considers decayed entities before resolving structure roots and death state. Healthy resources remain in the same ECS query but avoid those repeated lookups. A decayed fragment still checks its root, so boss limbs, replacement effects and kill accounting retain the same behavior.
<!-- source-types -->

## InventoryItemData

```ts src/engine/systems/drop.ts
type InventoryItemData<T> = Omit<T, "ITEM" | "RENDERABLE"> &
  Pick<TypedEntity<"ITEM" | "RENDERABLE">, "ITEM" | "RENDERABLE">;
```
