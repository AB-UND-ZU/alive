# Authoritative player input

The dedicated server accepts version 2 `cmd` messages. Commands carry a server-issued scope, a connection-local sequence and a control or action verb. They cannot carry authoritative positions, effects, damage or client time. The server validates and bounds intake, then drains the accepted commands in server receipt order at the start of a simulation tick. The native systems still decide eligibility and apply the rules at the actor's normal reference cadence. When eligible attempts conflict, native permits preserve receipt order; a player who is not eligible does not reserve the target.

A receipt means a command was queued. An outcome tells the client when it was applied, started, rejected or canceled. A receipt is not a result. The host retains a bounded window of outcomes for status queries on rejoin; it does not replay inputs. `createPlayerInput` adapts accepted commands to native rules, rather than accepting gameplay effects from the socket.

Browser and native terminal share the same control sender. It sends a direction change or release immediately and repeats held intent on the player-input clock (`systemsFrame`, 30 samples per second), independently of rendering and acknowledgments. The host has its own 30 Hz clock. Native movement references use their own intervals; a refresh extends the same 350 ms lease without creating a move or changing its rank. Neutral, pause, disconnect, an expired lease or a scope change fences stale intent. After a lost grant, the client needs a new press.

## Integration decisions

Use a dedicated server running the same simulation. Keep its fast frame loop for sequence side effects and the existing, independently offset actor reference clocks for gameplay. The 350 ms world reference is not the simulation frame rate. The networked version retains authoritative sequences on the server; separating decorative sequence execution is safe only after auditing each sequence for gameplay effects.

Clients render confirmed snapshots and retarget native presentation springs toward confirmed positions. They must not run authoritative systems. A single outstanding movement step may preview one cell; see [prediction](prediction.md). Reconnection should replace the client view with a full snapshot rather than replay disconnected inputs. Save credentials belong outside the world snapshot, with unguessable reconnect tokens stored as hashes on the server.

The replica assembles and validates a bounded full view before applying it. Deltas name the last sent revision as their base, with at most four sent revisions waiting for application. Missing or invalid state starts a fresh lineage; old revisions do not enter it. State acknowledgments indicate application, not socket receipt. Each view filters other players' private dialog state and account identifiers. The wire codec lists repeated component fields once per message without sharing distinct components or changing the save format.

These choices apply the fixed server timestep described by [Gabriel Gambetta](https://www.gabrielgambetta.com/entity-interpolation.html) and confirmed-state rendering described by [Glenn Fiedler](https://gafferongames.com/post/snapshot_interpolation/). [Colyseus](https://docs.colyseus.io/state) demonstrates server-owned state synchronization, while its [reconnection lifecycle](https://docs.colyseus.io/room/reconnection) uses full-state restoration. [Socket.IO delivery guarantees](https://socket.io/docs/v4/delivery-guarantees/) distinguish ordered delivery from delivery across disconnects. The [ws API](https://github.com/websockets/ws/blob/master/doc/ws.md) exposes payload limits and buffered bytes needed for transport backpressure. These references guide the design; no multiplayer framework is installed.


## Current implementation references

Colyseus 0.18’s [server-input contract](https://docs.colyseus.io/netcode/server-input) separates fixed simulation stepping, validated bounded input, receipt/consumption acknowledgements and idle input policy. Holding movement through small packet gaps does not justify repeating edge-triggered actions. Alive adopts those boundaries while keeping native per-character cooldowns. Its [prediction documentation](https://docs.colyseus.io/netcode/client-prediction) also separates predicted simulation from presentation smoothing; Alive predicts one committed grid step and reconciles it by execution sequence, without server rollback.

The public [Mk48.io server input](https://github.com/SoftbearStudios/mk48/blob/main/server/src/world_inbound.rs) validates commands against server-owned player and entity state, while its [outbound world view](https://github.com/SoftbearStudios/mk48/blob/main/server/src/world_outbound.rs) builds each player’s view from authoritative world data. This supports separating world ownership from a player’s camera and interface. Alive sends nearby entities and the references needed to render and play from that view. No code from either project is copied into Alive.

UI indices are checked against native window and keyboard bounds, and explicit tab selection must fit the actor’s current popup. Scroll positions are finite ratios from zero to one. Invalid UI intents are discarded without occupying the actor’s action slot. Frozen, sliding or dead actors cannot retain a spell trigger to execute after recovering; ghost respawn interaction remains available.

`complete` accepts the server-selected command suffix through the normal bounded action mailbox. Unnamed actors accept only chat editing/submission intents; movement, tab changes and gameplay actions are rejected.

Clipboard text uses one bounded text action containing up to 128 native key indices. The server validates each index and applies its existing prompt length limit. Pasting does not enqueue one network packet per character.

Scrollbar and text edits use the same bounded FIFO as other actions. The host can apply a batch of leading text edits without waiting for the actor's movement reference, but cannot move them ahead of an earlier action.

The mailbox exposes its movement execution sequence after the actor tick. Transport receipts do not confirm movement execution. Neither acknowledgment lets a client choose gameplay results or simulation time.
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

## PlayerInput

```ts src/engine/network/input.ts
export type PlayerInput = {
  sequence: number;
  move?: Orientation[];
  step?: Orientation[];
  action?: InputAction;
};
```
