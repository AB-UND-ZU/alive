# Visual prediction

The local player uses the same [steering rules](../systems/movement.md) and [reference clock](../systems/tick.md) as the host. A direction change updates held input. The next eligible turn chooses a walkable cell. A spring animates the result without deciding when to move.

The host sends the elapsed time and duration of the current player and world ticks. Command outcomes identify the host tick that incorporated each direction change or release. A movement result separately identifies the native attempt. These differ when a hold lasts several turns or the player changes direction during cooldown.

A player ready to move sees the first step immediately. Holding the same direction repeats it on a private copy of the player and world clocks. Until the first confirmation, the client allows two extra simulation updates for the first repeat to account for the idle clock and input sampling. A confirmed stride sets the clock for the next step. Terrain, auras and queued actions affect the timing.

The client sends each turn and release immediately. A short swipe during cooldown can expire before the next turn. The client finishes the current stride and waits for the host to report which direction it used. It remembers the latest input and up to three unconfirmed steps. An older confirmation retires the matching part of the path without moving the player or camera back.

A blocked step corrects from the displayed pose. Teleports, actor changes and repairs discard the old prediction. Unknown terrain, forced motion, mounts and ghosts rely on confirmed movement. After a door or an ice slide, prediction resumes if the player still holds the direction.

Cached dialogs, food counts and the first motion of a spell or skill can appear before confirmation. The matching result adopts or removes the preview. Only the host spends resources and applies hits. See [player input](input.md) and [client replica](replica.md).

The approach follows [Gambetta’s reconciliation example](https://www.gabrielgambetta.com/client-side-prediction-server-reconciliation.html) with the game's discrete player turns.
<!-- source-types -->

## Input

```ts src/engine/network/prediction.ts
type Input = { seq: number; tick?: number };
```
