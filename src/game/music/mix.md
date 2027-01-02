# Music mix

The mixer scores terrain, creatures and items around the active viewpoint. It uses the viewer's own fog and the existing layer groups to choose which parts of the [music](player.md) play together.
<!-- source-types -->

## Terrain

```ts src/game/music/mix.ts
type Terrain =
  | "sand"
  | "stone"
  | "rubble"
  | "path"
  | "water"
  | "ice"
  | "trees"
  | "plants";
```

## TerrainLayer

```ts src/game/music/mix.ts
type TerrainLayer = (typeof terrainLayers)[number];
```

## MobLayer

```ts src/game/music/mix.ts
type MobLayer = (typeof mobLayers)[number];
```

## ItemLayer

```ts src/game/music/mix.ts
type ItemLayer = (typeof itemLayers)[number];
```

## Scores

```ts src/game/music/mix.ts
type Scores<Layer extends MusicLayer> = Partial<Record<Layer, number>>;
```
