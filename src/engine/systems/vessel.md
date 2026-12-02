# Vessel

Coordinates a mounted player with the vessel that carries it.

Mounted movement runs once per player reference generation. It stows held tools when boarding, updates passenger and vessel positions, and handles leaving the vessel. [Mountable](../components/mountable.md) links the passenger; [Player](../components/player.md) stores the current mount.

Runs before normal [Movement](movement.md), which skips movement already consumed by the vessel action.

Water vessels play a soft wash while moving. Starting, turning and stopping can play a bubble sound; the visual bubble trail stays silent during steady sailing.

An owned pet steps onto the occupied boat cell before it leaves the map. If the boat sails five cells away first, the pet returns through the shallows and sleeps on shore. Its inventory and skills stay on its entity. Disembarking puts it back at the boat so it can walk ashore.

An unoccupied boat beyond boarding reach follows a route through water toward shore. The route is checked as the boat moves and is discarded when it is boarded.
