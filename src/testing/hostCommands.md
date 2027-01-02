# Host commands

Tests use `sendHostCommand` to send an action to a named player. Advance the host to check its effect. Acceptance into the queue alone cannot prove that an action succeeded. Use the [command session](../engine/network/commandSession.md) directly to test the connection and sequence numbers.
<!-- source-types -->

## Host

```ts src/testing/hostCommands.ts
type Host = ReturnType<typeof createHost>;
```
