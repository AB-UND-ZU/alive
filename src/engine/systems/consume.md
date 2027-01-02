# Consume

Applies usable inventory items, automatic potion doses and equipment stat changes.

| Change                      | Work                                              |
| --------------------------- | ------------------------------------------------- |
| Consumable becomes eligible | Start consumption and reduce its remaining amount |
| Equipment changes           | Apply the difference in equipment bonuses         |
| Haste or vision changes     | Update the action clock or light radius           |

A drink in progress blocks further doses. Each carrier's inventory records the turn when each eligible potion can be used. Drinking resets the deadlines. Removing a potion clears its own deadline.

The player records the equipment bonuses already included in health and mana, movement speed and the last applied vision target. Restoring a view between equipping an item and the next turn preserves the pending change. Replaying a turn applies the same difference once. Vision changes made indoors or during an animation wait until the hero is outside and the animation has finished. See [saved games](../../game/saves/index.md) and the received-state effects in [Magic](magic.md).
<!-- source-types -->

## StackableConsumption

```ts src/engine/systems/consume.ts
export type StackableConsumption = {
  amount: number;
  percentage?: boolean;
  countable: "hp" | "mp" | "xp";
};
```

## ItemConsumption

```ts src/engine/systems/consume.ts
export type ItemConsumption = StackableConsumption & {
  item: TypedEntity<"ITEM">;
};
```

## EquipmentLimits

```ts src/engine/systems/consume.ts
type EquipmentLimits = Pick<UnitStats, "maxHp" | "maxMp">;
```
