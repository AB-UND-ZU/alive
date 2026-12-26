# Visual prediction

The local player uses the same [steering rules](../systems/movement.md) and [reference clock](../systems/tick.md) as the host. A direction change updates held input. The next eligible turn chooses a walkable cell. A spring animates the result without deciding when to move.

The host sends the elapsed time and duration of the current player and world ticks. Command outcomes identify the host tick that incorporated each direction change or release. A movement result separately identifies the native attempt. These differ when a hold lasts several turns or the player changes direction during cooldown.

On a confirmed frame the client retires incorporated changes and replays newer changes against private copies of the actor's movement and both clocks. On each world tick it checks the speed at the predicted cell, including terrain and auras. The player and camera receive only the final target. A matching update leaves their springs running. Corrections start from the displayed pose. Teleports, actor changes and repairs discard the old prediction. Gameplay components and the server stay authoritative throughout.

The client estimates the host turn from the time of each press and the tick reported in its outcome. It keeps one phase across rapid changes, with at most 64 pending changes. If two presses fall too close together to predict which one the host sampled, the client waits for the confirmed step. A stalled stream limits how far the presentation clock can advance. Unknown terrain, forced motion, mounts and ghosts rely on confirmed movement. After a door or an ice slide, prediction resumes if the player still holds the direction.

Cached dialogs, food counts and the first motion of a spell or skill can appear before confirmation. The matching result adopts or removes the preview. Only the host spends resources and applies hits. See [player input](input.md) and [client replica](replica.md).

The approach follows [Gambetta’s reconciliation example](https://www.gabrielgambetta.com/client-side-prediction-server-reconciliation.html) with the game's discrete player turns.
<!-- source-types -->

## Input

```ts src/engine/network/prediction.ts
type Input = { dirs: Orientation[]; seq: number; time: number; tick?: number };
```
