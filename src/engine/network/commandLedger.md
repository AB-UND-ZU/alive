# Command outcomes

A connection and sequence number identify an input. Admission records its place in line. Completion replaces that entry with a bounded record of the outcome. The [transport](protocol.md) sends accepted and rejected sequence numbers with the world changes.
<!-- source-types -->

## CommandKey

```ts src/engine/network/commandLedger.ts
export type CommandKey = { conn: number; seq: number };
```

## NoCommitReason

```ts src/engine/network/commandLedger.ts
type NoCommitReason =
  | "native-block" | "not-ready" | "stale-scope" | "paused" | "busy"
  | "cooldown" | "invalid-target" | "rate"
  | "disconnect" | "transfer";
```

## Commit

```ts src/engine/network/commandLedger.ts
type Commit = {
  status: "applied" | "started";
  reason: "ok";
  attemptTick: number;
  commitTick: number;
  effectId?: number;
  action?: import("../simulation").Action;
  commit?: number;
  time?: number;
};
```

## NoCommit

```ts src/engine/network/commandLedger.ts
type NoCommit = {
  status: "blocked" | "rejected" | "expired" | "canceled";
  reason: NoCommitReason;
  attemptTick: number | null;
  commitTick: null;
};
```

## TerminalResult

```ts src/engine/network/commandLedger.ts
export type TerminalResult = Commit | NoCommit;
```

## CommandReceipt

```ts src/engine/network/commandLedger.ts
export type CommandReceipt = CommandKey & {
  type: "receipt";
  assignedTick: number;
  ordinal: number;
};
```

## CommandOutcome

```ts src/engine/network/commandLedger.ts
export type CommandOutcome = CommandKey & {
  type: "outcome";
} & (
  | ({ scope: number } & TerminalResult)
  | { scope: null; status: "unknown"; reason: "unknown"; attemptTick: null; commitTick: null }
);
```
