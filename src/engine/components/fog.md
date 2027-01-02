# Fog

Separates unexplored, remembered, and currently visible cells.

[Visibility](../systems/visibility.md) changes visibility as sight moves. Terrain can remain remembered. Moving units need current sight.

In shared worlds use `fogVisibility(world, entity, player)` for the player's view. The host keeps the original fog on the entity. A replica receives the result for its own player.

| Field        | Meaning                                                                          |
| ------------ | -------------------------------------------------------------------------------- |
| `visibility` | hidden: unexplored; fog: remembered; visible: currently in sight.                |
| `type`       | Controls how terrain, objects, units and other layers participate in visibility. |
<!-- source-types -->

## Fog

```ts src/engine/components/fog.ts
export type Fog = {
  visibility: "hidden" | "fog" | "visible";
  type: "air" | "terrain" | "object" | "unit" | "float";
  fixed?: boolean;
};
```
