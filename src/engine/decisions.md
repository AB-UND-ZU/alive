# Actor decisions

The AI iterates actors in creation order. NPC sequences use the same decision logic with their sequence name as the phase. This keeps boss attacks and room hazards consistent even when clients draw different animation frames. A simulated summon has a decreasing temporary ID, so it follows confirmed actors and precedes later summons.

A [decision](simulation.md) combines the level seed with the actor's identity, turn, phase and choice. A summoned actor inherits an identity derived from the parent and its order among siblings. Replaying an unrelated actor leaves these choices unchanged.

For a fixed probability per eligible turn, `waitTurns` draws the number of attempts until success. Count the first eligible turn as one.
<!-- source-types -->

## Decision

```ts src/engine/decisions.ts
type Decision = {
  world: World;
  seed: number;
  actor: Lifetime | Spawn;
  turn: number;
  phase: string;
  draws?: Map<string, number>;
  children: number;
};
```
