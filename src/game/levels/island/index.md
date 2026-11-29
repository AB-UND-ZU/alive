# Island generation

The island generator creates the terrain, settlements and residents in stages. Water Town uses the igloo layout to set each workshop quest’s bounds and focus. The Trader starts with a bench plot. Bandit camps each supply a book for the Water Chief.
<!-- source-types -->

## IslandPass

```ts src/game/levels/island/index.ts
type IslandPass =
  | "terrain"
  | "biomes"
  | "water"
  | "units"
  | "jungle"
  | "desert"
  | "glacier";
```
