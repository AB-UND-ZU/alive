# Authoritative player input

The dedicated server accepts `cmd` messages with a server-issued scope, a connection-local sequence, and a control or action verb. Clients cannot send authoritative positions, effects, damage or time. The server validates and bounds intake, then drains accepted commands in receipt order at the start of a simulation tick. Native systems still decide eligibility and apply the rules at each actor's own reference cadence. When eligible attempts conflict, native permits preserve receipt order; an ineligible player does not reserve the target.

A receipt means the command was queued, not executed. Outcomes report what happened. The host retains a bounded window of outcomes for status queries on rejoin; it does not replay inputs. `createPlayerInput` adapts admitted commands to native actor systems.

Browser and terminal send direction changes and releases immediately. While held, a direction renews every half turn or 100 ms, whichever is shorter. A renewal identifies the original press and only extends its lifetime. It consumes no command slot. The host allows two actor turns, a renewal interval and one simulation frame from arrival. A queued press or tap still expires at 350 ms. Release, pause, disconnect and scope changes end the hold. After expiry the player must press again. See [prediction.md](prediction.md) for what the client can preview.

The client keeps the cursor and chat draft for each open popup. Confirmations identify the open view, tab, row, transaction step and selected items. The host checks these against the current view and inventory before running a native action. Chat submits one complete line. Map zoom requests fresh rows from the host.

<!-- source-types -->

## InputAction

```ts src/engine/network/input.ts
export type InputAction = {
  target?: PopupTarget;
  item?: number;
  kind: (typeof inputActions)[number];
  index?: number;
  indices?: number[];
  offset?: number;
  tab?: number;
};
```
