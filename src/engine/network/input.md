# Authoritative player input

The dedicated server accepts `cmd` messages with a server-issued scope, a connection-local sequence, and a control or action verb. Clients cannot send authoritative positions, effects, damage or time. The server validates and bounds intake, then drains accepted commands in receipt order at the start of a simulation tick. Native systems still decide eligibility and apply the rules at each actor's own reference cadence. When eligible attempts conflict, native permits preserve receipt order; an ineligible player does not reserve the target.

A receipt means the command was queued, not executed. Outcomes report what happened. The host retains a bounded window of outcomes for status queries on rejoin; it does not replay inputs. `createPlayerInput` adapts admitted commands to native actor systems.

Browser and native terminal share a control sender. It sends a direction change or release immediately and repeats held intent on the player-input clock (`systemsFrame`, 30 samples per second), independently of rendering and acknowledgments. The host uses 30 Hz substeps. A refresh extends the same lease without creating a move or changing its rank. The lease is 450 ms from the last accepted sample's server arrival: one 350 ms spike plus 100 ms for sampling, jitter and dispatch. A queued edge, refresh or tap still expires at 350 ms. A release for the current grant stops it even if the release drains late. Pause, disconnect and scope changes also stop the hold without waiting for the lease. After an expired grant, movement requires a new press. See [prediction.md](prediction.md) for what the client can preview.

UI actions use native popup and keyboard bounds. Map zoom keys send one `up` or `down` action per press instead of opening a movement lease. A held direction does not consume that action. The host applies it only while the owned Map is still open; an earlier Close or tab change can invalidate it. Unnamed characters can edit and submit their name but cannot move or use gameplay actions. Pasting sends up to 128 native key indices in one action. The host can apply leading text edits without waiting for the actor's movement reference, but cannot skip an earlier action.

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
