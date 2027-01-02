# Chicken yard

The room stores the family’s entity IDs and feeding and hatching timers in its NPC sequence. Reloading a saved game resumes the egg at its current crack. Wild chickens use their normal growth and mating timers.
<!-- source-types -->

## ChickenRoomState

```ts src/game/levels/glacier/chickens.ts
export type ChickenRoomState = {
  family?: number[];
  spawners?: number[];
  peaceful?: { hp: number; hit?: number }[];
  target?: number;
  done?: boolean;
  tick?: number;
  egg?: number;
  at?: number;
  fed?: number[];
};
```
