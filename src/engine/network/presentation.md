# Replica effects

The replica runs gameplay on simulation time. Each paint samples [presentation sequences](../presentation.md) at the current render time. A late entry can start partway through a spell.

A melee hit can begin and end between two paints. The client retains the start from incoming changes so the observer can see the attack and its impact. Confirmation of a locally played hit keeps its original start. Repeated paints cannot award another item or apply damage.
<!-- source-types -->

## Contact

```ts src/engine/network/presentation.ts
export type Contact = {
  id: number;
  arrival?: number;
  slot: typeof contacts[number];
  state: NonNullable<Sequencable["states"][typeof contacts[number]]>;
};
```

## Arrivals

```ts src/engine/network/presentation.ts
export type Arrivals = Map<number, {
  step?: { from: Position; to: Position; at: number }[];
  bump?: number;
}>;
```
