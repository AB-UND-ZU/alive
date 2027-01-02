# Glacier encounters

Entering reveals the room for each player. The party shares the fight and the red perimeter barrier. When the last player leaves, the barrier comes down. A fight already in progress resumes when a player returns.

Diamond and wave tower rooms track the container holding their iron key. The barrier closes and the spawners start when the key leaves the container. Picking up a different key has no effect. Each wave tower fires three iron discs towards another spawner, then pauses. The tower selected for the next iron wave picks a different target.

Flowers and golems start in place without spawners. Touching a flower wakes all six. Damaging a golem wakes all four. Each group seals its room when it wakes. The optional golden golem guards its own key separately.

The bandit camp seals when the bandits engage a player. The Evil Pet seals its room only when it turns hostile. Playing with the pet leaves the room open, but attacking it afterward can still start a fight.

The chicken yard tracks the family by entity ID. The original birds carry one key each and drop them when the egg hatches or when they die. Only the revenge flock seals the yard. Defeating the flock opens it again.
<!-- source-types -->

## Combat

```ts src/game/levels/glacier/combat.ts
type Combat = {
  foes: number[];
  chickens?: ChickenRoomState;
  blockers: number[];
  started?: boolean;
  cleared?: boolean;
  tick?: number;
  tower?: number;
  previous?: number;
  castAt?: number;
  spell?: number;
  restUntil?: number;
  discPaths?: Record<number, Position[]>;
};
```
