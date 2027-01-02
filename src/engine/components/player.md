# Player

Stores player input, quick items, popup state, chat history, combat counters and exploration.

In a shared world, `sight` holds the cells currently visible to this player. `explored` keeps discovered cells in groups of 256 indices and records discovered rooms by level across portals, death and revival. [Visibility](../systems/visibility.md) rebuilds sight from active lights each update. Both records stay on the host.

Quick slots store item attributes. A slot with `type: "drop"` drops one item. Slots without a type use or equip the item.

[Trigger](../systems/trigger.md) consumes queued actions. [Consume](../systems/consume.md) and combat update received stats and counters. [Saved games](../../game/saves/index.md) stores whole-game kills and deaths.

| Field           | Meaning                                                        |
| --------------- | -------------------------------------------------------------- |
| `kills`         | Whole-game kill count used by save summaries.                  |
| `deaths`        | Whole-game death count used by save summaries.                 |
| `completedQuests` | Stages this character has turned in. |
| `questDrops` | Limited pickups collected by this character in each level. |
| `defeatedUnits` | Personal totals used by quests.                               |
| `receivedStats` | Cumulative received amounts observed by effects and UI caches. |

The optional `accountId` is a public server-owned account binding, not a reconnect secret. It survives ghost and hero replacement. Only authenticated server code assigns it; client input messages cannot set player identity.

`username` is the saved server display name. `admin` is authoritative runtime permission; host saves omit it. `naming` and `nameError` hold the initial private chat prompt. Names and permissions survive death, revival and portal transfers. `interface.server` identifies the private administration output window.

`interface.readSigns` stores discovery references for the current level. Each server player can read a sign and advance their quest independently. Replacing the sign creates a fresh discovery.
<!-- source-types -->

## Interaction

```ts src/engine/components/player.ts
export type Interaction = {
  position: Position;
  size: Position;
  active?: number;
  last?: number;
  origin: Position;
};
```

## Player

```ts src/engine/components/player.ts
export type Player = {
  accountId?: string;
  unlockedClasses?: ClassKey[];
  unlockedLevels?: LevelName[];
  visitedLevels?: LevelName[];
  // Cell indices are local to the level. Only exploration travels between realms.
  sight?: Record<number, true>;
  explored?: Partial<Record<LevelName, {
    cells: Record<number, Record<number, true>>;
    rooms: Record<string, true>;
  }>>;
  username?: string;
  admin?: boolean;
  naming?: boolean;
  nameError?: string;
  questDrops?: Partial<Record<LevelName, Record<number, true>>>;
  completedQuests?: Partial<Record<QuestId, true>>;
  connected?: boolean;
  interface?: {
    use: number;
    inspect: number;
    server?: number;
    camera?: number;
    focus?: number;
    prompts?: Record<number, number>;
    room?: Position & { name: string; actor: number };
    readSigns?: number[];
  };
  interact?: Interaction;
  ghost: boolean;
  appliedStats?: Pick<Countable, "maxHp" | "maxMp"> & {
    haste?: number;
    visibility?: number;
  };
  receivedStats: Record<
    keyof (Pick<Countable, "hp" | "maxHp" | "mp" | "maxMp" | "xp"> &
      Pick<Castable, "melee" | "magic" | "true" | "heal">),
    number
  >;
  defeatedUnits: Partial<Record<UnitKey, number>>;
  // Total kills and deaths across all levels.
  kills: number;
  deaths: number;
  popup?: EntityId<TypedEntity<"POPUP">>;
  mount?: number;
  quickItems: Partial<
    Record<string, Omit<Item, "bound" | "amount" | "carrier"> & { type?: "drop" }>
  >;
  chatHistory: number[][];
  actionTriggered?:
    | "inspect"
    | "use"
    | "map"
    | "gear"
    | "stats"
    | "equip"
    | "chat"
    | "close"
    | "tab"
    | "backtab"
    | "left"
    | "right"
    | "up"
    | "down"
    | "content"
    | "scroll"
    | "type"
    | "build";
  tabTriggered?: number;
  contentTriggered?: number;
  offsetTriggered?: number;
};
```
