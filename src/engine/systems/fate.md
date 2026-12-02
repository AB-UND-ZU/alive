# Fate

Handles player death, ghost travel, tombstones and revival after effects and sequences have updated.

| State       | Work                                                         |
| ----------- | ------------------------------------------------------------ |
| Dead player | Preserve revival data and create the death/tombstone effects |
| Ghost       | Carry equipped items with hidden slots and a reduced view                 |
| Revival     | Restore the saved class, stats, spawn view and exact equipment     |

[Soul](../components/soul.md) holds revival data; [Spawnable](../components/spawnable.md) holds the return point and appearance. Death puts unequipped belongings in a lime wood chest on a reachable drop cell by the grave. A hero carrying only equipped items leaves no chest. The halo keeps the original item IDs and restores their slots on revival. The compass travels with the other gear.
