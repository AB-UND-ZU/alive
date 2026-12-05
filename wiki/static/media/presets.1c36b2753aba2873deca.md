# Play Presets

`getPresetLoadout` supplies each scenario table and the world factory with the same level, equipment and carried items. Playable presets use the level worker to generate their Dungeon or Island. After the snapshot is restored, `preparePreset` equips the hero and moves it near the selected location. Static references and tests use the same generator and preparation through `createPresetWorld`. Island settlements use their existing identifiers; bosses use the generated level's cell types. The Bandit preset starts inside the tutorial boss room so its normal encounter sequence runs.

Dungeon starts empty-handed at level 1. The other playable scenarios use the [built-in kits](../../wiki/kits.md). Earth Town uses Island Spawn, and Fire Haven uses Fire Nomad. The scenario table and game preview use the same seeded choices, level and quantities. Starting health and mana come from native class leveling.

Giant starts at level 7 inside the Giant’s room with a gold sword and shield, an iron Fire Wave and Slash.

The Worm Boss preset starts beside the one-health bait worm in the generated cave. Attacking the bait starts the ordinary encounter sequence.

Every preset starts a new world with wiki seed 2026, temporarily scoping the native random source during generation. The Island preview and static Island/town references share that seed. Menu uses the ordinary game menu. Play presets and feature snippets use read-only save access. Continue in the main menu can load an existing game.

The generation tests verify each Island preset has a playable hero and valid start position, and that defeating the Worm Boss bait starts its encounter.
<!-- source-types -->

## PresetName

```ts src/wiki/presets.ts
export type PresetName = keyof typeof presets;
```
