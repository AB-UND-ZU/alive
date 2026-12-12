# Scene enumeration

`collectScene` lists entities around a viewport as `[x, y, inside, id, entity]`. Coordinates preserve wrapped copies of the world. Fractional camera offsets, overscan and flying padding keep cells available during movement.

Projectiles use a retained quadrant record so crossing a map seam does not jump their rendered position. The caller owns that record and replaces it when changing worlds. The renderers handle sprite visibility and projection after enumeration.

Set `fragmentHealth` to show a unit’s shared health bar when any fragment is visible. The optional sixth field is `visible` when an existing root entry should show its bar, or `only` when the root is outside the collected cells and supplies just the bar. Each wrapped copy keeps one bar at the root’s usual position.
<!-- source-types -->

## SceneEntity

```ts src/renderers/interface/scene.ts
export type SceneEntity = [
  x: number,
  y: number,
  inside: boolean,
  id: string | number,
  entity: TypedEntity<"POSITION">,
  health?: "visible" | "only"
];
```

## SceneViewport

```ts src/renderers/interface/scene.ts
export type SceneViewport = {
  position: Position;
  fraction: Position;
  overscan: Position;
  columns: number;
  rows: number;
  viewable?: { MOVABLE?: { flying?: boolean } } | null;
  structure?: number;
  fragmentHealth?: boolean;
};
```
