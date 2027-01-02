# Sound events

The host captures native `play` calls before synthesis. `withSoundSource` identifies the emitter or private UI owner. `withSoundCause` identifies the action that earned the sound. For example, a sword strike sounds at the victim, while the attack and any resulting death belong to the attacker. Both scopes restore the previous value when the callback returns or throws.

The host retains up to 512 events per level and sends at most one second of history. Only the acting player receives the command number. A viewer can hear an event without learning the identity of a hidden attacker. The [client simulation](../../engine/network/replica.md) matches these events to local playback.
<!-- source-types -->

## SoundSource

```ts src/game/sound/events.ts
export type SoundSource = {
  owner?: number;
  entity?: number;
  position?: Position;
};
```

## Cue

```ts src/game/sound/events.ts
export type Cue = {
  action: import("../../engine/simulation").Action;
  commit: number;
  phase: string;
  worldTurn?: number;
  occurrence: number;
};
```

## SoundEvent

```ts src/game/sound/events.ts
export type SoundEvent = {
  cue?: Cue;
  direct?: true;
  preset: SoundPreset;
  options: Omit<SfxOptions<SoundPreset>, "actor">;
  source?: SoundSource;
};
```

## SoundSink

```ts src/game/sound/events.ts
export type SoundSink = (event: SoundEvent, cause?: Entity, phase?: string) => void;
```
