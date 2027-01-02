# Client simulation

The client starts with a confirmed [regional view](views.md). It applies local input immediately when the actor can act. Each command has a sequence number and a [checkpoint](region.md) before its effects. The local simulation advances through [deadlines](../deadlines.md) between updates.

When updates arrive, the client settles accepted and rejected commands and replays remaining input from confirmed data. A refusal with no intervening changes can return directly to its checkpoint. A level or actor change clears obsolete input.

Replaying commands suppresses duplicate audio. [Sound events](../../game/sound/events.md) carry the source and action that produced a cue. The swing starts immediately. Its impact sound waits for confirmation if an enemy may move before the command arrives or a whole enemy turn is missing. A pickup receipt waits for the host and the end of the flight. The overlay releases controls and mutes output while the simulation continues.
<!-- source-types -->

## Pending

```ts src/engine/network/replica.ts
type Pending = {
  seq: number;
  at: number;
  verb: CommandVerb;
  before?: {
    region: ReturnType<ReturnType<typeof createRegion>["checkpoint"]>;
    input: () => void;
  };
  result?: boolean;
  confirmed?: () => void;
  scheduled?: AbortController;
  contact?: { start: number; target?: number };
};
```
