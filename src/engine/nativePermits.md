# Simultaneous actions

`runActors` gathers the input slots for one world. It checks the waiting attempts after AI has chosen its moves. Conflicting actions follow [turn order](nativeOrder.md). The systems apply the effects, then each slot finishes its attempt.
<!-- source-types -->

## Actor

```ts src/engine/nativePermits.ts
type Actor = TypedEntity<"POSITION" | "PLAYER" | "ACTIONABLE">;
```

## Candidate

```ts src/engine/nativePermits.ts
type Candidate = {
  id: number;
  intent: NativeIntent;
  cells: number[];
  exclusive?: boolean;
};
```

## ActorSlot

```ts src/engine/nativePermits.ts
export type ActorSlot = {
  world: World;
  id: number;
  seat: number;
  input: ReturnType<typeof createPlayerInput>;
};
```
