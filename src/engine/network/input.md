# Authoritative player input

`createPlayerInput` owns one bounded intent mailbox for one authenticated entity ID. Its transport-facing `receive` method validates actions and movement, rejects duplicate sequence numbers, and never updates the world clock or performs gameplay. `onUpdate` is driven by the simulation, with at most one action per actor reference generation. The native trigger, movement and magic systems retain their normal eligibility and cooldown checks.

Movement steps occupy one bounded slot until an eligible actor reference advances. The first direction remains committed through later direction changes or floods; `movementSequence` reports a processed step, including blocked movement. Reading a frame does not finalize the step. Held `move` state remains available for dialog navigation. At most 16 action intents per actor can be pending, including an action already handed to a native rule. The mailbox rejects overflow without acknowledging those actions. Queued or already-triggered intents wake a suspended actor reference without shortening its tick; a second reference-gated action must wait for another native generation. Dialog-only commands are ignored when no dialog is open, and releasing input clears both the mailbox and transient actor triggers. Inputs expire after one second of server time without a fresh message. Clients refresh held dialog movement; stopping, disconnecting and pausing must release it. `received` acknowledges receipt, not action execution. Character IDs, positions, stats, inventory and client clock deltas are deliberately absent from the accepted payload.

The dedicated host, WebSocket transport, browser replica and Servers menu use these primitives.

## Integration decisions

Use a dedicated server running the same simulation. Keep its fast frame loop for sequence side effects and the existing, independently offset actor reference clocks for gameplay. The 350 ms world reference is not the simulation frame rate. The networked version retains authoritative sequences on the server; separating decorative sequence execution is safe only after auditing each sequence for gameplay effects.

Clients render confirmed snapshots and retarget native presentation springs toward confirmed positions. They must not run authoritative systems. A single outstanding movement step may preview one cell; see [prediction](prediction.md). Reconnection should replace the client view with a full snapshot rather than replay disconnected inputs. Save credentials belong outside the world snapshot, with unguessable reconnect tokens stored as hashes on the server.

Full-world snapshots simplify the initial transport. Backpressure must discard intermediate unsent snapshots rather than queueing an unbounded history. A separate message-size and message-rate limit is still necessary even with bounded gameplay input. Dialog state, interaction prompts and camera selection are owned by the acting player.

These choices apply the fixed server timestep described by [Gabriel Gambetta](https://www.gabrielgambetta.com/entity-interpolation.html) and confirmed-state rendering described by [Glenn Fiedler](https://gafferongames.com/post/snapshot_interpolation/). [Colyseus](https://docs.colyseus.io/state) demonstrates server-owned state synchronization, while its [reconnection lifecycle](https://docs.colyseus.io/room/reconnection) uses full-state restoration. [Socket.IO delivery guarantees](https://socket.io/docs/v4/delivery-guarantees/) distinguish ordered delivery from delivery across disconnects. The [ws API](https://github.com/websockets/ws/blob/master/doc/ws.md) exposes payload limits and buffered bytes needed for transport backpressure. These references guide the design; no multiplayer framework is installed.


## Current implementation references

Colyseus 0.18’s [server-input contract](https://docs.colyseus.io/netcode/server-input) separates fixed simulation stepping, validated bounded input, receipt/consumption acknowledgements and idle input policy. Holding movement through small packet gaps does not justify repeating edge-triggered actions. Alive adopts those boundaries while keeping native per-character cooldowns. Its [prediction documentation](https://docs.colyseus.io/netcode/client-prediction) also separates predicted simulation from presentation smoothing; Alive predicts one committed grid step and reconciles it by execution sequence, without server rollback.

The public [Mk48.io server input](https://github.com/SoftbearStudios/mk48/blob/main/server/src/world_inbound.rs) validates commands against server-owned player and entity state, while its [outbound world view](https://github.com/SoftbearStudios/mk48/blob/main/server/src/world_outbound.rs) builds each player’s view from authoritative world data. This supports separating world ownership from a player’s camera and interface. Alive keeps that separation, but sends complete level worlds instead of Mk48’s sensor-filtered contacts. Its public repository notes that releases may be newer than the published source. No code from either project is copied into Alive.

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
