# Authoritative player input

Browser, touch and terminal controls use `requestAction` and `setMovementOrientations`. Solo and multiplayer send the same commands through the [protocol](../protocol/index.md). The host uses `createPlayerInput` to fill the actor's slot before the next simulation update. The [movement rules](../systems/movement.md) and action systems decide when the actor can act.

A command carries a server-issued scope, a sequence number and a verb. The host checks ownership and limits intake. A receipt acknowledges queuing. The outcome records the decision when the actor can act. Eligible attempts on the same target follow receipt order. The server keeps recent outcomes for reconnects and never replays old actions.

The client samples held directions and swipes on the local player clock. Only the step chosen for a turn crosses the connection. A spell or skill can include its aim. An interaction names the visible prompt so a late input cannot activate a different one. Releasing a direction stops repeats on the client. See [visual prediction](prediction.md).

The host accepts up to three outstanding steps per player. Each step needs its own turn. An unused step expires after 750 ms. Pause, disconnect and transfer clear the queue.

For an anvil strike, the client sends the swing start and hit times on its render clock. Both sides use their difference for the hammer cell. The host resolves the result in normal command order.

The client keeps the cursor and chat draft for each open popup. While a dialog opens, the client holds submissions in order until the host confirms the same dialog. Each confirmation identifies the view, tab, row, transaction step and selected items. The host checks these against the current view and inventory before running the action. Closing applies only to that opening of the dialog. Chat submits one complete line. Equipping a map brings in explored terrain and visible landmarks. Opening the personal menu refreshes them. Tabs, scrolling and zoom stay local.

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
