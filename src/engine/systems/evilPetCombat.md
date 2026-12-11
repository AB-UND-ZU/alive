# Evil Pet Combat

The Evil Pet returns to the center before each attack and never repeats the previous phase. Four fish land on marked cells. The hero can kill them with one hit. The pet can eat living fish to restore HP. The boss tracks the fish by their item IDs. It starts from an adjacent cell if the hero occupies the center.

The disc phase tracks living projectiles and ends after the last one disappears. The pet shows rage for three ticks and casts a knocking iron wave before the fish land. The fish warning lasts six world ticks. The Worm’s artillery trail descends during the last two. Hunting and sleep each last twelve ticks, with two ticks of rage before waking.
<!-- source-types -->

## EvilPetCombat

```ts src/engine/systems/evilPetCombat.ts
export type EvilPetCombat = {
  phase?: typeof phases[number];
  previous?: typeof phases[number];
  ticks?: number;
  targets?: Position[];
  fish?: number[];
  meal?: number;
  discs?: number[];
};
```

## CombatPet

```ts src/engine/systems/evilPetCombat.ts
type CombatPet = TypedEntity<"POSITION" | "MOVABLE" | "STATS" | "TOOLTIP" | "INVENTORY">;
```
