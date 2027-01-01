# Simulation time and identity

A simulation point contains the game epoch, elapsed milliseconds and the last completed commit. The epoch names a game within the running process. New games get fresh epochs. Restoring a game keeps its epoch. The wall clock used to allocate an epoch never decides when a turn runs.

A standalone world counts completed positive updates. The [host](network/host.md) commits once after all its realms and transfers finish a step. Preloading a restored world with zero elapsed time leaves its commit unchanged. A [snapshot](snapshot.md) restores elapsed time and starts the render clock there. Installing a network view leaves the client's local motion clock alone.

## Replay contracts

The replay tests use the following keys. The live protocol still uses its existing sequence numbers and event IDs.

- An actor lifetime combines the epoch, realm and authoritative ECS ID. An ID from another realm can have the same number. Replacing the actor creates a different lifetime.
- A resolved player attempt uses its committing update as its turn identifier in the fixed-step engine. A player's input keeps its identity if its predicted turn shifts. The connection opening commit distinguishes reused connection and command numbers after restart.
- An autonomous actor uses its own decision number. A predicted child can use the spawning effect and a child index while awaiting an authoritative ID.
- An effect has an action, phase and occurrence within that phase. A repeated delivery has the same key. Two impacts from one action have different occurrences.

For a sound, the intended reconciliation rule is to keep scheduled and heard effects outside rollback. Cancel rejected scheduled effects. Keep heard keys until the command, replay and repair windows all close. The actor causing a contact can differ from its sound's spatial source. The current game still uses the existing sound delivery path.

## Reproducible choices

`decisionDraw` takes a seed, actor or child identity, decision number, choice name and draw index. The fixed tuple is JSON encoded. FNV-1a mixes each UTF-16 code unit into a 32-bit seed for the existing Mulberry32 generator. Asking for one index never consumes another. Replaying a decision uses the original index and identity.

The [command replay](../testing/replay.md) exercises these draws. The [local host](localHost.md) and remote authority use these draws for movement decisions. Private outcomes and cosmetic choices use separate sources of randomness.
<!-- source-types -->

## SimulationPoint

```ts src/engine/simulation.ts
export type SimulationPoint = Readonly<{
  epoch: number;
  elapsed: number;
  commit: number;
}>;
```

## Lifetime

```ts src/engine/simulation.ts
export type Lifetime = readonly [epoch: number, realm: LevelName, entity: number];
```

## Action

```ts src/engine/simulation.ts
export type Action = Readonly<{
  actor: Lifetime;
  turn: number;
  // Connections and scopes restart after load. Keep the opening commit.
  command?: CommandKey & { scope: number; openedAt: number };
}>;
```

## Spawn

```ts src/engine/simulation.ts
export type Spawn = readonly [cause: string, child: number];
```
