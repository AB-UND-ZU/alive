# WebSocket transport

The [server](start.md) prepares all levels before opening the listener. Incoming commands and simulation deadlines wake the host. Players in the same event loop turn can share one publication. During catch-up the host yields between groups of steps and limits the work spent publishing.

The server checks the build at join. A returning claim replaces the previous connection. Inactive sockets time out after five seconds. A new registration on a persistent server waits for [storage](persistence.md) before the token is issued.

Each connection retains its last regional view. A slow socket can skip publications and compare against its last delivered view later. A connection that exceeds the buffer limit closes. After a restart clients reconnect with new view and command state.
