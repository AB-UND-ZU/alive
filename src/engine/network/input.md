# Authoritative player input

Browser, touch and terminal controls use `requestAction` and `setMovementOrientations`. Solo play passes actions directly to the game. For multiplayer, the [client](client.md) sends [commands](../protocol/index.md) with the current view and sequence number. A direction represents one step on the local actor clock. Releasing it stops repeats.

The host checks ownership and queues eligible commands in [actor input](../actorInput.md). Up to three steps can wait at once. Each step needs a turn and expires after 750 ms. A spell or skill can include aim. An interaction can identify a specific prompt.

For an anvil strike, the client sends the swing start and hit times on its render clock. Both sides use their difference for the hammer cell. The host resolves the result in normal command order.

A [popup submission](../systems/popupInput.md) carries the current selection. Scrolling, tabs and typing stay local. Chat submits the completed line.
<!-- source-types -->

## PopupTarget

```ts src/engine/network/input.ts
export type PopupTarget = {
  popup: number;
  reference: number;
  revision: number;
  tab: number;
  row: number;
  path: number[];
  items: number[];
  swing?: { start: number; hit: number };
};
```

## InputAction

```ts src/engine/network/input.ts
export type InputAction = {
  target?: PopupTarget;
  item?: number;
  focus?: number;
  kind: (typeof inputActions)[number];
  index?: number;
  indices?: number[];
  offset?: number;
  tab?: number;
};
```

## NativeVerb

```ts src/engine/network/input.ts
export type NativeVerb =
  | { kind: "spell" | "skill"; direction?: Orientation }
  | { kind: "interact"; focus?: number }
  | { kind: "close"; target: PopupTarget }
  | { kind: "right" | "left"; target: PopupTarget; indices?: number[] }
  | { kind: "use"; index?: number; item?: number; target?: PopupTarget }
  | {
      kind: Exclude<
        InputAction["kind"],
        "spell" | "skill" | "interact" | "close" | "right" | "left" | "scroll" | "content" | "type" | "use" | "tab" | "backtab" | "up" | "down"
      >;
    };
```
