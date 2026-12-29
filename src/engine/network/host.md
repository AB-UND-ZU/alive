# Authoritative host

`createHost` accepts a generated or restored solo world with its systems attached. On a dedicated server it creates the menu or restores the saved worlds and installs their systems. Both use the same [protocol](../protocol/index.md). `step` advances a fixed 30 Hz simulation, retaining the slower world reference and each actor's own reference phase. Transport handlers only place validated intent into actor mailboxes. They cannot provide positions, clock deltas, inventory or character IDs.

Authenticated account IDs bind to the optional `PLAYER.accountId` component field. Existing actors reconnect by account ID. Death and respawn carry ownership to the replacement ghost and hero. The saved host includes each level world’s snapshot and spawn template, plus elapsed simulation time; reconnect credentials remain separate in server persistence.

A hosted traveler steps onto the portal and sees the destination text as vision shrinks. The three-second sequence belongs to the traveler so other players can still use the portal. When it ends, the host transfers the character at the simulation boundary. The first visit to each world opens vision from the portal radius. Returning restores the full radius immediately, including equipment bonuses.

Menu, Dungeon, Island and Glacier have independent worlds; another character may remain in a previous level. Solo play loads the destination on the device and starts a new memory session. A transfer creates a native hero at the destination spawn, carries persistent player data and inventory, remaps equipment to the new item IDs and primes applied equipment bonuses. Owned pets also travel with their character, retaining their skills, stats and inventory. Conditions, open interfaces, cumulative effect counters and temporary sequences do not carry across levels. Source cleanup completes before ownership resolves to the new actor. Each actor gets new private interfaces in the destination world.

Terrain initializes around every hosted player, rather than one global camera. Fog remains cooperative. Snapshots are selected by the authenticated account’s current world, and a client discards old entity identities when changing realms. The same numeric ID may refer to different entities in different worlds.

Reconnecting resumes the character in its own saved world; game progression remains shared within that world. NPC scripts choose their active dialog owner or the closest living character. Hosted dungeon rooms reveal once, while quest hints follow each character’s own room. An interrupted fight can restart when the party returns. Dungeon fights close their entrances; characters outside the barrier wait until it opens. Late arrivals use the current shared checkpoint and current defeated-unit quest counts.

`setupCooperation` delivers quest rewards from a persistent per-level log. The completing player pays the native quest costs and chooses the reward; all characters receive that same reward and experience. Each player stores a receipt offset per level. Offline living characters receive their rewards in the saved world; ghosts receive pending rewards after revival. New arrivals catch up without replaying rewards already received. Loot on the ground remains shared. Single-player quests retain their native reward and experience animations.

Players can share a cell. The host and the client use `getContactTarget` to skip other players unless the moving player has a sword, spear or wand equipped and the other player is hostile. A blocked attack still takes a turn. Spears thrust and wands cast a bolt. Against a target without `AFFECTABLE`, a wand deals one point of true damage directly. Spikes on a player only affect another player who attacks them. Walls and monsters keep their normal collisions.

A hosted `PLAYER.connected` flag distinguishes saved characters from active participants. Disconnecting releases their NPC dialog, removes them from targeting and passability checks and hides their actor in other client views. Characters remain in the authoritative save at their last position. Damage over time is ignored while disconnected without accumulating a burst for reconnect, and passive potions are not consumed. Restarted hosts mark all saved characters offline until authenticated. Pausing stops only input and leaves the character in play.

The transport configures username selection and administration callbacks on each realm. `identify` applies account names and runtime permissions; `requestUsername` opens the owner’s native chat prompt. Admin replies use a separate private INFO window and viewpoint. Host saves retain usernames but omit derived rosters and runtime admin flags; restored players start without permission until transport applies the startup allowlist.

Cameras, focus rings, interaction prompts and personal windows travel only in their owner's snapshot. Avatars remain part of the shared view. Within one publication, players can share the same terrain snapshot when their player and camera windows, visible cells and projected fog all match. Each player receives their own [sight and exploration](../systems/visibility.md) through the existing fog fields and visible cell updates. Each client draws the direction arrow for its own character. A change to health, mana, experience, level or frozen status triggers an update for that player at the next publication, even while standing still. Spike hits and damage over time also alert observers of the hit cell.

Each reader of a public popup has a separate selection, scroll position, viewpoint and forging progress. Quest, shop and brewing data remain linked to the source. Saved readers are closed and private views are removed before restoring authoritative systems. Dungeon barriers close for multiplayer fights, and each actor has a room camera. Named players use their username in tooltips.

Each view covers nearby cells around the player and camera. Outside the dungeon, shared windows use an eight-cell grid. The host refreshes the window when the player moves more than six cells from its center, leaving room for predicted steps while the next strip arrives. It keeps named entities, points of interest, non-spatial state and referenced parents and particles. In the dungeon, the view follows each step with five extra cells around the viewport. It keeps one distant cover tile per room name and follows inventories and equipment from their owners. Opening the map requests explored rows separately. Saves retain the complete world.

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
type Realm = { world: World; spawn: Spawn };
```

## HostedWorld

```ts src/engine/network/host.ts
export type HostedWorld = {
  elapsed: number;
  realms: { snapshot: WorldSnapshot; spawn: Spawn }[];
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
