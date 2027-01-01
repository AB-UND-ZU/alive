# Checkpoint comparison

This test helper compares an incremental reconstruction with an independent full save. It deliberately inspects every row, including unchanged render generations. It runs only in Node tests. Production saves still capture the full game.

Each change names the game epoch, base commit, completed commit and elapsed time. Each realm carries its spawn, snapshot header, entity order and replacement rows. The order lists live IDs, so an omitted row ID is a removal. Omitting an entire realm removes that realm. A replacement row contains the complete remaining set of components.

Both ends of shared references travel together. The test writer checks sharing in both snapshots so it can preserve new aliases and split old ones. It detaches the change through the same structured serialization used in the server tests. The reader checks the parent before applying a change. It preserves order, cycles and infinite values.

See [command replay](replay.md) for the follow-up comparison.
<!-- source-types -->

## Realm

```ts src/testing/checkpoints.ts
type Realm = HostedWorld["realms"][number];
```

## Row

```ts src/testing/checkpoints.ts
type Row = WorldSnapshot["entities"][number];
```

## RealmChanges

```ts src/testing/checkpoints.ts
type RealmChanges = {
  name: LevelName;
  spawn: Realm["spawn"];
  header: Omit<WorldSnapshot, "entities">;
  order: number[];
  changed: Row[];
};
```

## Checkpoint

```ts src/testing/checkpoints.ts
export type Checkpoint = SimulationPoint & {
  parent: number;
  realms: RealmChanges[];
};
```
