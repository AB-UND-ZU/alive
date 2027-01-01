# Authoritative host

`createHost` accepts a generated or restored solo world with its systems attached. On a dedicated server it creates the menu or restores the saved worlds and installs their systems. Both use the same [protocol](../protocol/index.md). `nextEvent` finds the earliest [deadline](../deadlines.md) across active realms and pending commands. Each scheduled `step` advances those realms by the elapsed time through one event and assigns a commit number. Actor periods are independent of the world reference. Transport handlers only place validated intent into actor mailboxes. They cannot provide positions, clock deltas, inventory or character IDs.

Before accepting players the dedicated server restores saved realms, prepares missing ones and installs a publication baseline. Entry terrain is ready in advance. Distant encounters still activate on approach. The epoch and level determine the generation seed for each missing destination. A never-entered realm has systems and a spatial index, but its first update waits for arrival. Saving or restarting preserves that distinction. The [save journal](../journal.md) captures every realm at one completed host step after transfers and unlock checks.

The dedicated server uses a second journal for publication. It includes transient sequence and activity markers. It omits generated spatial grids and account credentials. The worker indexes cells and tracks which entities refer to changed records. A moving viewport reuses unchanged cells. Inventory and equipment links bring in carried items. The worker applies each viewer's visibility, quest and interface rules before sharing eligible changes.

Authenticated account IDs bind to the optional `PLAYER.accountId` component field. Existing actors reconnect by account ID. Death and respawn carry ownership to the replacement ghost and hero. The host records a world epoch, completed simulation commit and elapsed milliseconds independently of peer revisions. A realm and its monotonically allocated ECS ID identify an entity within that epoch. The saved host includes each level world’s snapshot and spawn template, plus elapsed simulation time; reconnect credentials remain separate in server persistence.

A hosted traveler steps onto the portal and sees the destination text as vision shrinks. The three-second sequence belongs to the traveler so other players can still use the portal. When it ends, the host transfers the character at the simulation boundary. The first visit to each world opens vision from the portal radius. Returning restores the full radius immediately, including equipment bonuses.

Menu, Dungeon, Island and Glacier have independent worlds; another character may remain in a previous level. Solo play loads the destination directly on the device. A transfer creates a native hero at the destination spawn, carries persistent player data and inventory, remaps equipment to the new item IDs and primes applied equipment bonuses. Owned pets also travel with their character, retaining their skills, stats and inventory. Conditions, open interfaces, cumulative effect counters and temporary sequences do not carry across levels. Source cleanup completes before ownership resolves to the new actor. Each actor gets new private interfaces in the destination world.

The host initializes each player's viewport and three more cells on every side before publishing the new position. It loads the remaining margin gradually. Each snapshot uses the player’s own sight, exploration and quest offers. Clients discard old entity identities when changing levels because different worlds can reuse the same numeric ID.

Reconnecting resumes the character in its saved world. NPC scripts choose their active dialog owner or the closest living character. Dungeon hints follow each character’s room. During a fight the barriers close until combat ends. An interrupted fight can restart when the party returns. Late arrivals use the shared Dungeon checkpoint. Each player entering the Island for the first time starts at the original landing and gets a personal waypoint to the sign, then the chief. Returning players use the checkpoint.

[Quest progression](../systems/cooperation.md) belongs to each character. The host remembers which unique bosses have fallen across all levels and checks finished workstations in the current world. Players turn in their own items and choose their own rewards.

Players can share a cell. The host and the client use `getContactTarget` to skip other players unless the moving player has a sword, spear or wand equipped and the other player is hostile. A blocked attack still takes a turn. Spears thrust and wands cast a bolt. Against a target without `AFFECTABLE`, a wand deals one point of true damage directly. Spikes on a player only affect another player who attacks them. Walls and monsters keep their normal collisions.

A hosted `PLAYER.connected` flag distinguishes saved characters from active participants. Disconnecting releases their NPC dialog, removes them from targeting and passability checks and hides their actor in other client views. Characters remain in the authoritative save at their last position. Damage over time is ignored while disconnected without accumulating a burst for reconnect, and passive potions are not consumed. Restarted hosts mark all saved characters offline until authenticated. Pausing stops only input and leaves the character in play.

The transport configures username selection and administration callbacks on each realm. `identify` applies account names and runtime permissions; `requestUsername` opens the owner’s native chat prompt. Admin replies use a separate private INFO window and viewpoint. Host saves retain usernames but omit derived rosters and runtime admin flags; restored players start without permission until transport applies the startup allowlist.

Cameras, focus rings, interaction prompts and personal windows travel only in their owner's snapshot. Avatars remain part of the shared view. Within one publication, players can share the same terrain snapshot when their player and camera windows, visible cells and projected fog all match. Each player receives their own [sight and exploration](../systems/visibility.md) through the existing fog fields and visible cell updates. Each client draws the direction arrow for its own character. A change to health, mana, experience, level or frozen status triggers an update for that player at the next publication, even while standing still. Spike hits and damage over time also alert observers of the hit cell.

Each reader of a public popup has a separate selection, scroll position, viewpoint and forging progress. Shops share stock and brewing stations share queues. Each reader keeps their own quest offer open. The host closes saved readers and removes private views before restoring systems.

Each view covers nearby cells around the player and camera. Outside the dungeon, shared windows use an eight-cell grid. The host refreshes the window when the player moves more than six cells from its center, leaving room for predicted steps while the next strip arrives. It includes casts whose range overlaps the window, even when their origin lies outside it. It keeps named entities, points of interest, non-spatial state and referenced parents and particles. In the Dungeon, the view follows each step and retains the centered room camera when it extends beyond the player window. It keeps one distant cover tile per room name and follows inventories and equipment from their owners. Opening the map requests explored rows separately. Saves retain the complete world.

The local peer confirms movement in the same render, so it keeps a smaller margin around the player and camera. Carried items travel with their owners. Distant landmarks keep their names and fog for quests, while closed dialogs load on approach. The dungeon keeps every nearby cover tile and one distant tile per room name for chat completion.
<!-- source-types -->

## Spawn

```ts src/engine/network/host.ts
type Spawn = {
  POSITION: Position;
  SPAWNABLE: Spawnable;
  BELONGABLE: Belongable;
};
```

## Realm

```ts src/engine/network/host.ts
type Realm = { world: World; spawn: Spawn; dormant?: boolean; journal?: ReturnType<typeof createJournal> };
```

## HostedWorld

```ts src/engine/network/host.ts
export type HostedWorld = SimulationPoint & {
  realms: { snapshot: WorldSnapshot; spawn: Spawn; dormant?: boolean }[];
};
```

## Transfer

```ts src/engine/network/host.ts
type Transfer = {
  accountId: string;
  level: LevelName;
  classKey: ClassKey;
  hairColor: string;
  resetClass: boolean;
};
```
