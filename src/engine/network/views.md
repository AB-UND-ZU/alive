# Viewer projection

The host shares the work of capturing a [region](interest.md) among nearby players. It adds the viewer's private inventory, controls and dialogs and projects [fog](../systems/visibility.md) from that character's sight and exploration.

A retained region uses changed rows and changed sight cells. A new viewer, skipped publication or changed region can compare against all current rows. The map uses a separate projection when equipped or opened.
<!-- source-types -->

## ViewInput

```ts src/engine/network/views.ts
export type ViewInput = { world: World; id: number; input: { motion: Motion | null } };
```

## ViewSound

```ts src/engine/network/views.ts
export type ViewSound = SoundEvent & { id: number; tick: number; time: number };
```

## WindowRows

```ts src/engine/network/views.ts
type WindowRows = {
  region: NetworkRegion;
  personal: Set<number>;
  snapshot: WorldSnapshot;
  rows: Map<number, Record<string, unknown>>;
  terrain: number[];
  cells: Map<number, number>;
  changed: WorldSnapshot["entities"];
  leave: number[];
  key: object;
};
```

## Source

```ts src/engine/network/views.ts
export type Source = {
  window: object;
  sight?: Record<number, true>;
  exploration: number;
  personal: Set<number>;
};
```

## StateFrame

```ts src/engine/network/views.ts
export type StateFrame = ReturnType<ReturnType<typeof createViews>["frame"]>;
```
