# Tornado

The desert and Glacier use the same tornado factory and wind sequence. Their callers decide how the tornado travels and when its radius changes. Disposing a tornado also removes its exertable cells.
<!-- source-types -->

## Route

```ts src/engine/systems/tornado.ts
type Route = {
  orientation?: Orientation;
  biome: BiomeName;
  lastMove: number;
  withinBiome?: boolean;
};
```
