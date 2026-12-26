# Authoritative player input

Browser, touch and terminal controls use `requestAction` and `setMovementOrientations`. Solo and multiplayer send the same commands through the [protocol](../protocol/index.md). The host uses `createPlayerInput` to fill the actor's slot before the next simulation update. The [movement rules](../systems/movement.md) and action systems decide when the actor can act.

A command carries a server-issued scope, a sequence number and a verb. The host checks ownership and limits intake. A receipt acknowledges queuing. The outcome records the decision when the actor can act. Eligible attempts on the same target follow receipt order. The server keeps recent outcomes for reconnects and never replays old actions.

A change of direction or release goes out immediately. When several turns arrive together, the host keeps the last direction and its place in the queue. For a burst of taps, it keeps a release before the final press. Actions and pauses separate turns. A held direction renews every half turn or 100 ms, whichever is shorter. Each renewal identifies the original press. The host allows two turns, one renewal interval and one simulation frame from arrival. A queued press or tap expires after 350 ms. Release, pause, disconnect and transfer end the hold. After expiry the player must press again. See [visual prediction](prediction.md).

The client keeps the cursor and chat draft for each open popup. A confirmation identifies the view, tab, row, transaction step and selected items. The host checks these against the current view and inventory before running the action. Closing applies only to that opening of the dialog. Chat submits one complete line. Map zoom requests fresh rows from the host.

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
};
```

## InputAction

```ts src/engine/network/input.ts
export type InputAction = {
  target?: PopupTarget;
  item?: number;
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
  | { kind: "close"; target: PopupTarget }
  | { kind: "right" | "left"; target: PopupTarget; indices?: number[] }
  | { kind: "use"; index?: number; item?: number; target?: PopupTarget }
  | { kind: "tab"; tab?: number }
  | {
      kind: Exclude<
        InputAction["kind"],
        "close" | "right" | "left" | "scroll" | "content" | "type" | "use" | "tab"
      >;
    };
```
