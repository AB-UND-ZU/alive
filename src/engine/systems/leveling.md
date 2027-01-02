# Leveling

Consumes experience thresholds and applies the class's next level stats. It also moves nearby experience drops toward eligible units.

| Helper        | Contract                                              |
| ------------- | ----------------------------------------------------- |
| getInitialXp  | Starting experience for the class                     |
| getLevelStats | Cumulative class stats at a requested level           |
| getChangedClassStats | Apply the new class at the current level and keep earned bonuses |
| hasLevelUp    | Whether current experience reaches the next threshold |

[Class data](../../game/balancing/classes.md) defines growth. [Stats](../components/stats.md) contains current resources and maximum caps. Experience drops must be visible and within attraction range before moving toward a unit. In shared worlds the closest eligible player receives all four dots of a burst.

Each XP unit splits into four dots. The client previews a nearby drop on the next world turn. It uses the burst time and step number to choose the same directions as the host. A snapshot supplies the confirmed dot positions. The client replays later steps from those positions and shows a quarter point per arrival until the host credits it. The host alone awards experience and levels.

<!-- source-types -->

## Level

```ts src/engine/systems/leveling.ts
export type Level = {
  level: number;
  xp: number;
  maxHp: number;
  maxMp: number;
};
```
