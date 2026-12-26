# Network client

`createClient` sends player input and applies confirmed snapshots to a replica. Solo play uses `connectLocal` and multiplayer uses `connectServer`. Both use the same [protocol](../protocol/index.md).

The client acknowledges a revision after applying a full view or delta. A gap or invalid state requests a fresh view. On WebSockets, timeouts cover the handshake, initial state and repair. The active-play timeout ignores pauses. Heartbeats keep the connection live. Held movement needs separate renewals.

The device stores reconnect credentials for each server. Reconnecting clears held movement and requests a fresh view. The client can query previous outcomes without sending the actions again. [Prediction](prediction.md) affects presentation only.

<!-- source-types -->

## ConnectionStatus

```ts src/engine/network/client.ts
export type ConnectionStatus = "connecting" | "connected" | "reconnecting" | "rejected" | "closed";
```
