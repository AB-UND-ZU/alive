# Sampling movement

The player clock selects one step per eligible turn. A new press can account for the cooldown time since the last confirmed state. A suspended clock keeps its wake-up mode as the client projects this time. Held input keeps its own cadence across replies.

To predict contact, the client replays pending steps in order from the last confirmed player clock. It counts world turns before contact and through movement separately. It stops after two world turns because the next monster decision may depend on a random choice or another player.
<!-- source-types -->

## Arrival

```ts src/engine/network/axes.ts
export type Arrival = { early: number; late: number };
```
