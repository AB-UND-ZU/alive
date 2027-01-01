# WebSocket engine transport

`createGameServer` wires an engine host to a WebSocket server and durable server persistence. Its default address is loopback and an ephemeral port. The `manual` option disables automatic simulation/publishing for deterministic socket tests. `npm run server` launches the dedicated backend on port 3001. For a local test without a save, use `PORT=0 npm run server -- --transient` and connect from Servers using the printed loopback address. The native terminal and the two embedded browser previews use this same WebSocket path. The previews are separate clients, not an in-browser host or a fallback when the server is absent.

The world reference ticks at 350 ms. The server advances movement and other references in 30 Hz steps. After a stall it retains at most ten steps and yields to socket callbacks between them. The server never accepts client time or rolls back.

The step clock reports the milliseconds accumulated toward the next update, including time since the last timer check. A pong or new command receipt can carry this phase. The server omits it while catching up. Client timestamps never determine the order of commands.

The simulation requests publication after each step. It seals one consistent set of world changes at a time. While the worker is busy, the next request follows the latest step. The journal keeps intervening changes and removals. Each request for data returns up to 256 records, stopping after roughly 128 KiB of estimated fields or a short time slice. A single record can exceed either budget.

A worker maintains one indexed copy of each realm. It applies the whole change before building any views. It yields between groups of peers and can defer quiet views until a world tick. The worker sends encoded parts directly to the socket worker. If publication stops making progress for 15 seconds, the server restarts the worker and builds fresh views from the authority. Simulation and command decisions continue during recovery.

A separate worker owns WebSockets, timestamps complete messages before parsing and forwards input in arrival order. Only the simulation admits commands and decides outcomes. Its replies go directly to the socket worker. That worker can send a short hint for visible movement, hits and launches between state parts. It checks sight for the same commit and ignores work from a superseded actor or connection.

`publicationStats` reports pending requests, age, coalescing and restarts. The last completed request shows sealing, page handoff, queue delay, worker application, view time and worker heap use. Total handoff adds the individual page times. It excludes time waiting for the worker.

Nearby players share a terrain window and a public snapshot. The server encodes the public changes once for viewers with the same previous snapshot. It sends each player's input state, exact clock, dialogs and private feedback separately. The client combines both parts before applying the revision.

A peer may have four unapplied deltas, with at most one waiting for its socket write. The next delta compares the current world to the last sent frame. Deltas over 128 KiB and up to 384 KiB travel in parts. The client acknowledges the complete revision. Larger changes start a fresh view. Publication waits at 64 KiB buffered to leave room for a state envelope and control messages. The socket closes at the 256 KiB hard send cap or after 4.5 seconds without applying the oldest outstanding state. WebSocket pings detect dead connections.

The server accepts 125 players by default and allows six extra sockets during authentication. A full roster rejects a new player without automatic retries. An owner can still reclaim an active seat. The server stores up to 256 accounts and accepts up to 120 messages per second per connection, each up to 4 KiB. Clients authenticate with their own reconnect token and send input, pause requests and heartbeats. A receipt acknowledges that the input reached the mailbox. The outcome reports the gameplay decision.

A held-direction refresh leaves one open slot and one rate token for a new direction edge. This reserves capacity within the existing direction limits; it does not increase quotas, change arrival order, or extend an expired lease. A burst can refuse a redundant refresh without refusing the player's next direction change.

The in-process server exposes `simulation.progress` for the last completed game step and `checkpoint` for the last successful disk save. Each includes the world epoch, commit and elapsed simulation milliseconds. A pending or failed write leaves the previous checkpoint in place. These fields stay on the server.

A dedicated writer starts a base during loading. The server requests changes every five seconds and an independent clean checkpoint every minute. Each request covers accounts and all prepared realms. Only one write and one coalesced successor may be outstanding. New credentials wait for a durable save. Gameplay continues through storage failures. Restart and shutdown drain the requested boundary with a 30-second timeout.

`persistenceStats` exposes queue depth, oldest request age, time since success, failures and coalescing. The last successful write includes seal time, total handoff time, longest page, worker CPU where available, serialization and storage time, bytes and segment count. See [server persistence](persistence.md) for the file layout.

New account state is persisted before its credential is returned. Interrupted joins remove their unclaimed actor. An authenticated reconnect replaces the old connection for the same account. The old socket loses ownership before closing, so its close callback cannot disconnect the new session. Unauthenticated sockets expire after five seconds. Closing the server releases sockets and writes the current authoritative state. Use WSS on untrusted networks because reconnect tokens are bearer credentials.

Socket tests exercise shared actions, bounded input and release, stale commands, ownership on reconnect, persistent restarts and state repair. Hosted gameplay is described in `src/engine/network/host.md`.

An optional join `username` is used only for an unnamed account. Otherwise the saved username wins. Blank, invalid or duplicate names open the private native chat prompt; unnamed players cannot move or use gameplay actions. Administration is delegated to `administration.cjs`. Its commands run after simulation steps; restart replaces the host from its saved state without changing startup flags.

Each connection retains its last sent baseline. Later packets contain changed components, removed component names and removed entity IDs. Small sight changes update the installed visibility mask. A retained sequence can send its exact elapsed time and a retained dialog can also send scalar timing changes; changes to text or sequence structure still send the component. A reconnect, realm change or repair starts a fresh view with a full snapshot. The server waits for the replacement scene acknowledgement before admitting commands again. Views do not send derived spatial grids or particles rebuilt by audited presentation sequences. Other offset-only particles follow their owning sequence into the view. An equipped Map sends the native DOS palette and rows to the reader separately; opening or zooming it does not widen or replace the gameplay view. The client installs rows only when the matching popup and zoom are confirmed, and drops late rows after close or a view change.

When a client negotiates WebSocket deflate, the server can reuse its compression context on that connection. Only state and Map envelopes of at least 1 KiB use it; welcome, credentials and other control envelopes are never compressed. The server uses deflate level 1 and the client send direction does not reuse context.

## Group checkpoint test

Run `ALIVE_BENCHMARK=1 node --test --test-name-pattern="retains committed movement" scripts/server/wire.test.cjs` for 1, 2, 5, 10 and 50 simultaneous WebSocket clients. The ordinary suite covers 1 and 10. The test admits each group, waits for every receipt, advances one shared movement turn, loads the file before shutdown and checks the actor IDs and positions again after reconnect. The test uses an isolated save and a manual clock. Its duration includes setup and restart.

For sustained comparisons, use the same build settings, server resources and seeded input schedule. Run clustered, dispersed and mixed-realm groups separately after warming up. Measure elapsed and CPU time for steps, publication, capture and serialization. Count completed steps and successful saves separately over a fixed wall interval. Include lateness, pending writes, peak memory, wire bytes and the last restored commit. Compare equivalent turns for correctness when one run falls behind.
