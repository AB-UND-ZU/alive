# Visual prediction

The local player uses the same [steering rules](../systems/movement.md) and [reference clock](../systems/tick.md) as the host. A direction change updates held input. The next eligible turn chooses a walkable cell. A spring animates the result without deciding when to move.

The host projects the owner's exact reference phase. Command outcomes identify the host tick that incorporated each direction change or release. A movement result separately identifies the native attempt. These differ when a hold lasts several turns or the player changes direction during cooldown.

On a confirmed frame the client retires incorporated changes and replays newer changes against a private copy of the actor's movement and clock. The player and camera receive only the final target. A matching update leaves their springs running. Corrections start from the displayed pose. Teleports, actor changes and repairs discard the old prediction. Gameplay components and the server stay authoritative throughout.

Unknown terrain, forced motion, mounts and ghosts rely on confirmed movement. Action previews can show an available spell or skill without spending resources or applying hits. See [player input](input.md) and [client replica](replica.md).

The approach follows [Gambetta’s reconciliation example](https://www.gabrielgambetta.com/client-side-prediction-server-reconciliation.html) with the game's discrete player turns.
