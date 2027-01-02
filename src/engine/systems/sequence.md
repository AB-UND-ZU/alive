# Sequence

When a scheduled update begins, existing sequences advance through the elapsed interval. New sequences start at their creation time. The sequence system then runs callbacks in phase order. [Simulation deadlines](../deadlines.md) wake the world for milestones even without input.

| Result from a sequence          | Runner action                                                          |
| ------------------------------- | ---------------------------------------------------------------------- |
| updated                         | Increment its reference frame generation                               |
| finished                        | Remove its particles and state, carrying the generation into the owner |
| All states using a frame finish | Dispose the shared frame                                               |

`createSequence` initializes elapsed time, arguments, particles and a reference frame. Starting an occupied state with `createSequence` warns before disposing its previous instance. `replaceSequence` explicitly replaces a running state and cleans its particles and reference frame first. Quest transitions, condition refreshes and portal vision transitions use that replacement path. [Sequencable](../components/sequencable.md) defines the state slots; [Map](map.md) owns disposal helpers. Pausing the world stops this elapsed-time update too. Weather falls and splash stages use this simulation time, so their landing and cleanup stay synchronized even when rendering stalls or a save is loaded.

The first running state adds `SEQUENCABLE_ACTIVE` to its owner. Finishing or cancelling the last state removes the marker. The runner visits active owners in the original query order, including later owners activated during the update. Loading a save rebuilds the marker from the stored states.

Only frames used by a state in this update are checked for disposal, in ascending ID order. Frames created during the update are kept until the next one, and entities without states are skipped.

Owners passed to a sequence handler have `SEQUENCABLE` and `RENDERABLE`. A handler can declare additional owner components with the second type parameter of `Sequence`. The dispatcher resolves handlers by their stored names. Particle IDs retain their component types, and removed particles are skipped when collecting sprites for a frame.
`getSequence` returns a local presentation state when one is active, otherwise the authoritative state. Client controls use the same window height, scroll range and back-button state as the displayed popup. Authoritative systems keep using their own sequence state.
<!-- source-types -->

## Scratches

```ts src/engine/systems/sequence.ts
export type Scratches = Record<string, { offset: Position; side: Orientation; color: string; end: number }>;
```
