# Client commands

A client sends JSON over a WebSocket. The first message contains `join` with the build version and optionally a username or a returning claim. The server sends the character ID and issues a private token for a new account.

Each command names the view and a sequence number. Movement sends one turn's directions. Spell and skill commands can include aim. A popup submission identifies the opening and selection the user saw. The server checks these against the actor it controls.

```json
{"view":1,"seq":0,"move":"right"}
```

The [response](../network/protocol.md) includes command results with the changes to the visible world. Solo play uses the game inputs directly.
<!-- source-types -->

## AxesVerb

```ts src/engine/protocol/index.ts
export type AxesVerb = {
  kind: "axes";
  dirs: Orientation[];
};
```

## Claim

```ts src/engine/protocol/index.ts
export type Claim = { id: string; token: string };
```

## CommandVerb

```ts src/engine/protocol/index.ts
export type CommandVerb = NativeVerb | AxesVerb | { kind: "pause"; paused: boolean };
```

## Command

```ts src/engine/protocol/index.ts
export type Command = { type: "cmd"; scope: number; seq: number; verb: CommandVerb };
```

## ClientMessage

```ts src/engine/protocol/index.ts
export type ClientMessage =
  | { type: "join"; claim?: Claim; username?: string; version: string }
  | Command
  | { type: "ping"; id: number };
```
