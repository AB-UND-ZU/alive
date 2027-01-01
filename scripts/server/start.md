# Dedicated LAN server

Run `npm run server` from the repository. It builds the same native engine into a temporary Node bundle, starts WebSockets on port 3001 and prints the localhost and LAN addresses. It serves the simulation only; run the browser application separately with `npm start`.

For a local test without a save, run `PORT=0 npm run server -- --transient` and use the printed `127.0.0.1` address. Transient mode binds only to IPv4 loopback, disables admins and ignores `ALIVE_SERVER_SAVE`. Reconnect claims are valid only until the server stops or the character has been disconnected for ten minutes. To start over after a server restart, remove the old address from the Servers menu and add it again.

`HOST` and `PORT` override the listening address. `ALIVE_SERVER_SAVE` selects the server save file; the default is `~/.alive/server.save`. The manifest and its sibling files hold all level worlds and account hashes. Keep them together for [backup and restore](persistence.md). Reconnect bearer tokens stay in each browser's local storage, keyed by normalized server URL. SIGINT/SIGTERM finish a save and remove the temporary bundle.

In the browser game, pause the local menu and choose Servers, then enter the printed LAN address. Engine and transport behavior is documented in [host.md](../../src/engine/network/host.md) and [transport.md](transport.md).

`--admin <uuid>` (repeat once per player ID) grants server Test Mode and commands to those authenticated player IDs. Joining usernames and IDs print without reconnect tokens. Invalid flags fail startup.
