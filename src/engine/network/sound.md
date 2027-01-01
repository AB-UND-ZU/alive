# Predicted sound

A successful local turn releases the [native sound events](../../game/sound/events.md) it captured. A failed calculation discards them. The client runs the usual distance, volume and audio activity checks. If a target could have moved beyond the forecast, contact waits for evidence. An arrow resolves its impact at the end of its flight.

The sound player keeps its history outside [movement prediction](prediction.md). A command keeps its identity if the host assigns a later turn. Each phase counts its own occurrences, so separate spell impacts remain audible. Contact uses one slot per attacker command even if the target or block outcome changes. Visible autonomous actions use the actor and world turn.

The client tracks 256 command numbers and the current and previous eight world turns. It ignores repeated event IDs, the initial history and events over 500 ms old. Repair retains heard slots. Changing player or realm starts a fresh history. Rejection cancels pending impacts and future notes. A sound that has already started cannot be taken back.

The key reaching a lock is timed by the local animation. The host supplies the final door sound. Music runs independently of the sound player.
<!-- source-types -->

## Pending

```ts src/engine/network/sound.ts
type Pending = { remaining: number; resolve: () => void };
```

## Preview

```ts src/engine/network/sound.ts
type Preview = (seq: number, phase: string, occurrence: number, sound: SoundEvent) => void;
```

## WorldCue

```ts src/engine/network/sound.ts
type WorldCue = { sound: SoundEvent; phase: string; occurrence: number };
```

## WorldPreview

```ts src/engine/network/sound.ts
type WorldPreview = (actor: number, turn: number, cue: WorldCue) => void;
```
