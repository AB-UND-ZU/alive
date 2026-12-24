# Authoritative player input

The dedicated server accepts `cmd` messages with a server-issued scope, a connection-local sequence, and a control or action verb. Clients cannot send authoritative positions, effects, damage or time. The server validates and bounds intake, then drains accepted commands in receipt order at the start of a simulation tick. Native systems still decide eligibility and apply the rules at each actor's own reference cadence. When eligible attempts conflict, native permits preserve receipt order; an ineligible player does not reserve the target.

A receipt means the command was queued, not executed. Outcomes report what happened. The host retains a bounded window of outcomes for status queries on rejoin; it does not replay inputs. `createPlayerInput` adapts admitted commands to native actor systems.

Browser and native terminal share a control sender. It sends a direction change or release immediately and repeats held intent on the player-input clock (`systemsFrame`, 30 samples per second), independently of rendering and acknowledgments. The host has its own 30 Hz clock. A refresh extends the same 350 ms lease without creating a move or changing its rank. Release, pause, disconnect, lease expiry and scope changes stop a hold. After an expired grant, movement requires a new press. See [prediction.md](prediction.md) for what the client can preview.

UI actions use native popup and keyboard bounds. Unnamed characters can edit and submit their name but cannot move or use gameplay actions. Pasting sends up to 128 native key indices in one action. The host can apply leading text edits without waiting for the actor's movement reference, but cannot skip an earlier action.

<!-- source-types -->

## InputAction

```ts src/engine/network/input.ts
export type InputAction = {
  kind: (typeof inputActions)[number];
  index?: number;
  indices?: number[];
  offset?: number;
  tab?: number;
};
```
