# Sound

Synthesizes sound effects from named presets. `play` does nothing until the game's sound state permits playback.

| Export        | Contract                                            |
| ------------- | --------------------------------------------------- |
| npcVariants   | Sound variants associated with NPC types            |
| pickupOptions | Per-pickup variant and intensity defaults           |
| soundPresets  | Native game preset names derived from their methods |
| SoundPreset   | Name of a native game preset                        |
| loadSounds    | Load the preset catalog once before menu generation |
| play          | Returns whether the cue is audible and accepted for playback |

| Option    | Meaning                                      |
| --------- | -------------------------------------------- |
| actor     | Unit that caused a cue at another entity, for immediate player feedback |
| delay     | Delay before playback, in milliseconds       |
| intensity | Preset-specific strength                     |
| offset    | Elapsed playback time in milliseconds for an ongoing cue |
| volume    | Relative playback gain, defaults to 1        |
| variant   | Preset variation, typed per preset           |
| seed      | One of the four numeric seeds (0–3), picked if absent |
| notes     | Number of notes to synthesize                |
| spacing   | Milliseconds between notes                   |
| pattern   | True entries play; false entries leave rests |

With multiple notes, the note index selects each variant. Every note is scheduled on the audio clock, so melodies keep their timing when frames lag. Use the existing preset and options rather than encoding new audio in a UI component.

`loadSounds` prepares every listed variant with each seed before the menu is generated. The loading overlay shows the music-note glyph and the count of prepared sounds out of the deduplicated total. A [dedicated worker](loading.md) restores the deduplicated catalog from browser storage or synthesizes it on a cache miss. Unavailable or failed workers fall back to main-thread synthesis. The same loading step prepares the [Copper Tracks layers](../music/player.md) and counts them alongside sound effects. Repeated calls reuse the same promise and buffers. `play` does not launch background work.

`variant` only accepts the values listed for its preset, so new values need to be added to that list. A sound with additional synthesis parameters, such as a new `intensity`, is synthesized when played and kept.

Use `play(world, attacker, "hit")` for a sound on the map and `play(world, undefined, "confirm")` for centered UI feedback. Moving the listener or the emitting entity adjusts ongoing sounds through [spatial playback](spatial.md). All positions and playback volumes share the same cached samples. Buffers retain the original 44,100 samples per second and leave out their silent tail.
<!-- source-types -->

## Seed

```ts src/game/sound/index.ts
type Seed = (typeof seeds)[number];
```

## SoundOptions

```ts src/game/sound/index.ts
type SoundOptions = {
  delay?: number;
  intensity?: number;
  variant?: number;
  seed?: number;
  notes?: number;
  spacing?: number;
  pattern?: boolean[];
};
```

## SfxOptions

```ts src/game/sound/index.ts
export type SfxOptions<P extends SoundPreset> = SoundOptions & {
  actor?: TypedEntity;
  offset?: number;
  volume?: number;
  variant?: SoundVariant<P>;
  seed?: Seed;
};
```

## SoundPreset

```ts src/game/sound/index.ts
export type SoundPreset = Exclude<keyof Presets, keyof Params>;
```

## SoundVariant

```ts src/game/sound/index.ts
type SoundVariant<P extends SoundPreset> = (typeof soundVariants)[P][number];
```

## SoundProgress

```ts src/game/sound/index.ts
type SoundProgress = (current: number, total: number) => void;
```
