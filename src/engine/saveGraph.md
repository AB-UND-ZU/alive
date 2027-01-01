# Save graph

A base starts a chain. Each following segment names its parent and carries headers for all realms. The graph commit tracks durable writes independently of the [simulation clock](simulation.md).

Negative row keys represent entity IDs. A null row removes the entity. Positive keys represent shared records and arrays. The worker follows newly allocated links from each page until it has visited every reachable record. Links into the previous checkpoint reuse their original IDs.

Restoring checks the chain and the required world roots. It allocates records first and connects them in a second pass, preserving cycles, aliases, missing fields and infinite values. References to ECS entities keep their [snapshot tokens](snapshot.md) until the world is installed. Private server fields and derived query markers stay outside the graph.
<!-- source-types -->

## SaveHeader

```ts src/engine/saveGraph.ts
export type SaveHeader = Omit<WorldSnapshot, "entities">;
```

## Fields

```ts src/engine/saveGraph.ts
export type Fields = Record<string, unknown>;
```

## SaveRow

```ts src/engine/saveGraph.ts
export type SaveRow = [number, Fields | null];
```

## SavePage

```ts src/engine/saveGraph.ts
export type SavePage = { realm: number; rows: SaveRow[] };
```

## SaveSegment

```ts src/engine/saveGraph.ts
export type SaveSegment = {
  parent: number | null;
  commit: number;
  headers: SaveHeader[];
  pages: SavePage[];
};
```

## PageRequest

```ts src/engine/saveGraph.ts
export type PageRequest = { realm: number; offset: number; limit: number };
```

## PageReply

```ts src/engine/saveGraph.ts
export type PageReply = SavePage & { first: number; rootsDone: boolean };
```
