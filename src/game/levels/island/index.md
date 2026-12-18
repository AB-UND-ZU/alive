# Island generation

The island generator creates the terrain, settlements and residents in stages. Water Town places three workshops opposite the Chief’s igloo and a storehouse. Each workshop sets its quest’s bounds and focus. The Trader starts with a bench plot. Bandit camps each supply a book for the Water Chief.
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
