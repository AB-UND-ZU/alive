# Soul

Links death, ghost travel, and the tombstone.

[Fate](../systems/fate.md) preserves revival stats, the equipped slots and the tombstone ID while the player travels as a ghost. The item entities stay in the halo’s inventory until revival.
<!-- source-types -->

## Soul

```ts src/engine/components/soul.ts
export type Soul = {
  stats: Pick<UnitStats, "level" | "maxHp" | "maxMp" | "maxXp">;
  equipment?: Equippable;
  ready: boolean;
  tombstoneId?: number;
};
```
