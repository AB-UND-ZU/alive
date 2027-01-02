# World updates

The [host](host.md) sends JSON over WebSockets. A reset identifies the level, controlled actor and view. Each update gives the simulation time in milliseconds, the commit number and the next entity ID. A frozen level keeps its own time.

| Field | Meaning |
| --- | --- |
| `cells` | Add or remove terrain rectangles and supply tile numbers |
| `sight` | Cells lost and gained by this viewer |
| `set` | Replace a component using the entity ID, component number and packed values |
| `patch` | Change one field by index within a component |
| `remove` | Remove a component |
| `leave` | Remove an entity from this view |
| `ok`, `reject` | Resolve pending commands |

Repeated artwork uses its first occurrence in the same packet as a reference. Each packet can be decoded independently.

The codec defines the component and field order for the build. `applyUpdate` installs a complete revision into the confirmed records. The [replica](replica.md) then uses that state to replay unconfirmed input.
<!-- source-types -->

## Rectangle

```ts src/engine/network/protocol.ts
type Rectangle = [number, number, number, number];
```

## Row

```ts src/engine/network/protocol.ts
type Row = [number, number, ...unknown[]];
```

## Pair

```ts src/engine/network/protocol.ts
type Pair = [number, number];
```

## Update

```ts src/engine/network/protocol.ts
export type Update = {
  t: number;
  tick: number;
  next: number;
  clock?: number;
  reset?: {
    view: number; player: number; level: number; epoch: number; size: number;
    game: number; sequence: number; render: number;
  };
  cells?: { add: Rectangle[]; remove: Rectangle[]; tiles: number[] };
  sight?: [number[], number[]];
  set?: Row[];
  patch?: [number, number, number, unknown][];
  remove?: Pair[];
  leave?: number[];
  sounds?: StateFrame["sounds"];
  map?: ReturnType<typeof mapData>;
  ok?: number[];
  reject?: number[];
};
```

## Records

```ts src/engine/network/protocol.ts
type Records = Map<number, Record<string, unknown>>;
```

## Frame

```ts src/engine/network/protocol.ts
export type Frame = {
  reset: NonNullable<Update["reset"]>;
  t: number;
  tick: number;
  next: number;
  rows: Records;
  cells: Map<number, number>;
  visible: Set<number>;
  source?: Source;
  edited?: { keys: number[]; leave: number[]; before?: Records };
};
```
