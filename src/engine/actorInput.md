# Actor input

The input slot holds one actor's queued actions and directions. A move waits for that actor's turn and expires after 750 ms. The slot reports how the movement or trigger system resolved the attempt. Closing a dialog is tied to its opening and can survive a stall.

A checkpoint captures the input cursor and waiting attempts alongside the [region](network/region.md). Releasing input clears held steps. Replaying from a checkpoint runs the rules locally without resending a command.
<!-- source-types -->

## QueuedInput

```ts src/engine/actorInput.ts
type QueuedInput = {
  ordinal: number;
  eligible?: number;
  deadline?: number;
  resolve?: (result: TerminalResult) => void;
};
```

## QueuedAction

```ts src/engine/actorInput.ts
type QueuedAction = QueuedInput & { action: NativeVerb };
```

## QueuedStep

```ts src/engine/actorInput.ts
type QueuedStep = QueuedInput & { dirs: Orientation[]; seq: number; deadline: number };
```

## Motion

```ts src/engine/actorInput.ts
export type Motion = { axisSeq: number | null; nativeRef: number; tick: number; result: "moved" | "blocked" | "idle" };
```

## NativeIntent

```ts src/engine/actorInput.ts
export type NativeIntent = { rank: NativeRank; defer: () => void } & (
  | { kind: "motion"; dirs: Orientation[]; resolve?: (result: Motion["result"], nativeRef: number) => void }
  | { kind: "verb"; verb: InputAction["kind"]; resolve?: (effectId?: number) => void }
);
```
