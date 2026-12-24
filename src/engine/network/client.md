# Network client

`connectServer` maintains an authenticated WebSocket connection, sends bounded player intents, and applies confirmed snapshots to a replica. Reconnect credentials belong to local storage; reconnects clear held movement and never replay actions.

The client acknowledges a revision after applying a full view or delta. A gap or invalid state requests a fresh view. Handshake, initial state and repair watchdogs retire stalled sockets; the active-play watchdog ignores time spent paused. Heartbeats keep the connection live, not the player moving.

After reconnect, the server sends a fresh full view. The client can query the outcomes of previously sent actions, but never resends those actions. Movement prediction and action feedback affect presentation only; see [prediction.md](prediction.md).

<!-- source-types -->

## ConnectionStatus

```ts src/engine/network/client.ts
export type ConnectionStatus = "connecting" | "connected" | "reconnecting" | "rejected" | "closed";
```
