# Command session

A session checks the current view, sequence, queue limits and input rate before admitting a [command](../protocol/index.md). During a simulation step, it drains the eligible entries into the [actor input](../actorInput.md) slot in order. A transfer invalidates the previous scope. A new connection starts with an empty queue.
<!-- source-types -->

## Command

```ts src/engine/network/commandSession.ts
type Command = Extract<ClientMessage, { type: "cmd" }>;
```

## Envelope

```ts src/engine/network/commandSession.ts
type Envelope = { command: Command; ordinal: number; arrival: number };
```

## Failure

```ts src/engine/network/commandSession.ts
type Failure = Extract<TerminalResult, { commitTick: null }>;
```

## Input

```ts src/engine/network/commandSession.ts
type Input = ReturnType<typeof createPlayerInput>;
```
