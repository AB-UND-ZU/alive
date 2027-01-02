# Visibility

Recomputes sight around entities with positive light visibility after movement and effects have settled.

Sight starts when the level has initialized cells. Solo play checks for changes when a reference advances. The host checks every simulation step because lights and players can appear or disappear between turns.

| Visibility | Meaning                                  |
| ---------- | ---------------------------------------- |
| hidden     | Not yet revealed                         |
| visible    | Currently in sight                       |
| fog        | Remembered terrain outside current sight |

[Light](../components/light.md) supplies the reveal radius; terrain opacity and [Layer](../components/layer.md) constrain sight. Changes are applied through [Fog](../components/fog.md) and rendering generations before [Renderer](renderer.md) notifies the UI.

Each revealable keeps its last traced sight. It is reused while the position, radius and map size stay the same and every cell in it reports the same [obstruction](../../game/math/tracing.md), because tracing reads nothing else. Mining a mountain, opening or locking a door and a changing torch radius therefore trace again, while standing still among animations does not. A sight holds only plain values, so it never keeps a previous level in memory.

## Shared worlds

The host keeps the original fog and air tiles. Each [player](../components/player.md) has current sight and a separate exploration record for each level. Cells use the index `x * size + y` after wrapping both coordinates. Two players standing together can reuse the same trace and still remember different places.

A player sees through their own light, fishing bait and dash destination. The oak arena supplies sight to its occupants. Seeing a structure fragment reveals the outline. Entering a room reveals its layout to that visitor. Neither grants sight of distant units.

Use `fogVisibility(world, entity, player)` for quests, map landmarks and other decisions about one player. The host's `metadata.visibleCells` is the union for shared simulation, such as a creature hitting spikes. Each client gets only its own visible cells and projected entity fog.

## Solo worlds

An update then checks each cell around a revealable, with one extra cell, and each cell in sight once. Entities in sight or within the hero's layer become visible, visible entities elsewhere in that area become fog, and hidden ones stay hidden until they are seen. Only these changes are applied, in column, row and entity order. `metadata.visibleCells` retains the current normalized `x * size + y` cells for renderers, including empty ground. It is replaced on each sight update and cleared when creating another level.
<!-- source-types -->

## Change

```ts src/engine/systems/visibility.ts
type Change = {
  x: number;
  y: number;
  entityId: number;
  to: Fog["visibility"];
};
```

## Sight

```ts src/engine/systems/visibility.ts
type Sight = {
  occlusion: number;
  size: number;
  x: number;
  y: number;
  radius: number;
  cells: Position[];
  indexes?: Set<number>;
  obstructions: ReturnType<typeof getObstruction>[];
};
```
