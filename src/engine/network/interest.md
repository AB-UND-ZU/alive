# Nearby entities

The server follows the player and active camera. It keeps an off-screen margin so movement can continue while the next strip arrives. Each view includes relevant attacks, references, associated items and linked entities. A distant player's identifier alone cannot pull their character into the region.

Nearby viewers can share a region. Changes to membership and dependencies update its entity list. The [viewer projection](views.md) applies private state and sight separately.
<!-- source-types -->

## NetworkRegion

```ts src/engine/network/interest.ts
export type NetworkRegion = {
  center: Position;
  centers: Position[];
  entities: Set<number>;
  key: string;
  roots: Set<number>;
  linked: Set<number>;
  indirect: Set<number>;
  update: Set<number>;
  cells: Set<number>;
  privateIds: Map<number, number[]>;
  sorted: number[];
  distantPopups?: Set<number>;
};
```
