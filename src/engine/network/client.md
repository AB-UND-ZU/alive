# Network client

Each connection starts with a build check and a new or returning identity. Credentials are stored under the normalized [server URL](url.md). An interruption closes the old input stream. Reconnecting installs a fresh view and starts a new command sequence.

A ping carries the local send time. The reply includes time in the active level. The difference estimates which server time an input sent now will reach. The client smooths samples and ignores unusually slow replies. A level change starts a new estimate.

The [replica](replica.md) receives updates in order and reconciles once before the next paint. A new controlled entity in the same level can reuse the existing scene.
<!-- source-types -->

## ConnectionStatus

```ts src/engine/network/client.ts
export type ConnectionStatus = "connecting" | "connected" | "reconnecting" | "rejected" | "closed";
```

## Options

```ts src/engine/network/client.ts
type Options = {
  storage?: Pick<Storage, "getItem" | "setItem">;
  username?: string;
  socket?: (url: string) => WebSocket;
  onStatus?: (status: ConnectionStatus) => void;
  onReady?: (world: World) => void;
};
```
