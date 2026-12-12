# Spatial playback

A world sound follows its emitting entity. The listener follows the active viewpoint, including room, dialog, and ghost views. Distance uses the shortest wrapped displacement and the map’s cell aspect ratio. Adjacent interactions play at their usual volume. Volume falls gently within the player’s current vision radius and more steeply beyond it. Fixed room views soften sounds at the center and reduce the drop in volume toward the edges. The orb’s beam carries farther than footsteps or crackling fire. World sounds fade to silence over the last two units of their hearing range. The default range is ten units. The Large Giant's largest attacks carry across its arena. Horizontal displacement controls the stereo pan. Distant casts produce no audio nodes. Entering earshot during a beam starts the remaining audio at its elapsed time.

Viewpoint changes and emitter movement update the gain and pan of sounds already playing. Emitters in the same building share a filter. When the player enters a building, sounds from outside that room become muffled. The room filter and the music backing begin their fades together. Web Audio performs the movement ramps and room transitions. Each note leaves the active set when it ends. UI sounds bypass this set and play at their normal volume. The hero’s actions keep their requested timing. Level, fountain and totem tones retain their pitch. Other cues vary by up to 15 cents in five-cent steps. Other world sounds receive a small random delay.
<!-- source-types -->

## SoundSource

```ts src/game/sound/spatial.ts
export type SoundSource = NonNullable<ReturnType<typeof getSoundSource>>;
```

## Voice

```ts src/game/sound/spatial.ts
type Voice = {
  source: SoundSource;
  gain: GainNode;
  panner: StereoPannerNode;
  master: GainNode;
  output: BiquadFilterNode;
  volume: number;
};
```
