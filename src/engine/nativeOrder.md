# Turn order

An attempt is ranked by its first eligible turn, then its receipt order. The host and [client simulation](network/replica.md) use the same callbacks to record a move or action when the relevant system runs. A callback resolves once, even when several systems observe the same input.
<!-- source-types -->

## NativeRank

```ts src/engine/nativeOrder.ts
export type NativeRank = { eligible: number; ordinal: number };
```

## NativeOrder

```ts src/engine/nativeOrder.ts
export type NativeOrder = {
  movement?: NativeRank;
  action?: NativeRank;
  motion?: (result: Motion["result"], nativeRef: number) => void;
  verb?: (effectId?: number) => void;
};
```
