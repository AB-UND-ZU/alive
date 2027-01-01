# Network client

`createClient` sends player input and applies confirmed snapshots to a replica. Solo play advances the [local host](../localHost.md) directly. Multiplayer uses `connectServer`. Tests exercise the same [protocol](../protocol/index.md) over an in-memory connection.

The client acknowledges a revision only after installing the full view or delta. A gap or invalid state requests a fresh view. After two seconds without a new revision, the WebSocket client repeats the latest acknowledgment. If an initial view or multipart update stops arriving for two and a half seconds, the client requests a fresh view. A stalled repair leads to a reconnect.

The device stores reconnect credentials for each server. A repair on the same connection can resume a direction still held for the same actor and level. Releasing during the repair cancels it. Reconnecting clears held movement and requests a fresh view. [Prediction](prediction.md) draws each step while the host checks it.

## Missing decisions

A receipt means the host queued the command. The client asks for outstanding action and pause decisions every two seconds, even if ordinary world updates are arriving. Each status query covers up to 16 commands. The client never resends a purchase, item use or movement command. If the host cannot account for a pending action on the current connection, or receives a command across a sequence gap, the client reconnects. A command that never arrived can be lost. The new view shows what the host actually applied.

## Missing map data

The host sends explored terrain separately when the player equips a map or opens the reader. If that transfer is missing after three seconds, the client sends a `resync` request with `mapOnly` set to true. This refreshes the map without replacing the player view. The client retries every three seconds until the map arrives or the player unequips it.

<!-- source-types -->

## ConnectionStatus

```ts src/engine/network/client.ts
export type ConnectionStatus = "connecting" | "connected" | "reconnecting" | "rejected" | "closed";
```
