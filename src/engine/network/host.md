# Authoritative host

The dedicated server prepares Menu, Dungeon, Island and Glacier before accepting players. It restores saved realms first and uses the epoch and level to seed missing ones. The [local host](../localHost.md) runs solo games on the device.

Input and [deadlines](../deadlines.md) wake the simulation. Each step advances occupied levels, applies transfers and completes one commit. Empty levels keep their remaining time until a player arrives. Each character's turn follows its own reference clock.

The [save journal](../journal.md) captures completed progress for persistence. [Viewer projections](views.md) use a separate set of changed records so that sending an update cannot consume a pending save.

Authenticated account IDs bind to the optional `PLAYER.accountId` component field. Existing actors reconnect by account ID. Death and respawn carry ownership to the replacement ghost and hero. The host records a world epoch, completed simulation commit and elapsed milliseconds independently of peer revisions. A realm and its monotonically allocated ECS ID identify an entity within that epoch. The saved host includes each level world’s snapshot and spawn template, plus elapsed simulation time. Reconnect credentials remain separate in server persistence.

A hosted traveler steps onto the portal and sees the destination text as vision shrinks. The three-second sequence belongs to the traveler so other players can still use the portal. When it ends, the host transfers the character at the simulation boundary. The first visit to each world opens vision from the portal radius. Returning restores the full radius immediately, including equipment bonuses.

Menu, Dungeon, Island and Glacier have independent worlds. Another character may remain in a previous level. Solo play loads the destination directly on the device. A transfer creates a native hero at the destination spawn, carries persistent player data and inventory, remaps equipment to the new item IDs and primes applied equipment bonuses. Owned pets also travel with their character, retaining their skills, stats and inventory. Conditions, open interfaces, cumulative effect counters and temporary sequences do not carry across levels. Source cleanup completes before ownership resolves to the new actor. Each actor gets new private interfaces in the destination world.

The host initializes each player's viewport and three more cells on every side before publishing the new position. It loads the remaining margin gradually. Each snapshot uses the player’s own sight, exploration and quest offers. Clients discard old entity identities when changing levels because different worlds can reuse the same numeric ID.

Reconnecting resumes the character in its saved world. NPC scripts choose their active dialog owner or the closest living character. Dungeon hints follow each character’s room. During a fight the barriers close until combat ends. An interrupted fight can restart when the party returns. Late arrivals use the shared Dungeon checkpoint. Each player entering the Island for the first time starts at the original landing and gets a personal waypoint to the sign, then the chief. Returning players use the checkpoint.

[Quest progression](../systems/cooperation.md) belongs to each character. The host remembers which unique bosses have fallen across all levels and checks finished workstations in the current world. Players turn in their own items and choose their own rewards.

Players can share a cell. The host and the client use `getContactTarget` to skip other players unless the moving player has a sword, spear or wand equipped and the other player is hostile. A blocked attack still takes a turn. Spears thrust and wands cast a bolt. Against a target without `AFFECTABLE`, a wand deals one point of true damage directly. Spikes on a player only affect another player who attacks them. Walls and monsters keep their normal collisions.

A hosted `PLAYER.connected` flag distinguishes saved characters from active participants. Disconnecting releases their NPC dialog, removes them from targeting and passability checks and hides their actor in other client views. Characters remain in the authoritative save at their last position. Damage over time is ignored while disconnected without accumulating a burst for reconnect, and passive potions are not consumed. Restarted hosts mark all saved characters offline until authenticated. Pausing stops only input and leaves the character in play.

The transport configures username selection and administration callbacks on each realm. `identify` applies account names and runtime permissions; `requestUsername` opens the owner’s native chat prompt. Admin replies use a separate private INFO window and viewpoint. Host saves retain usernames but omit derived rosters and runtime admin flags; restored players start without permission until transport applies the startup allowlist.

Cameras, focus rings, interaction prompts and personal windows travel only in their owner's snapshot. Avatars remain part of the shared view. Within one publication, players can share the same terrain snapshot when their player and camera windows, visible cells and projected fog all match. Each player receives their own [sight and exploration](../systems/visibility.md) through the existing fog fields and visible cell updates. Each client draws the direction arrow for its own character. A change to health, mana, experience, level or frozen status triggers an update for that player at the next publication, even while standing still. Spike hits and damage over time also alert observers of the hit cell.

Each reader of a public popup has a separate selection, scroll position, viewpoint and forging progress. Shops share stock and brewing stations share queues. Each reader keeps their own quest offer open. The host closes saved readers and removes private views before restoring systems.

The [nearby region](interest.md) covers the player's location and active camera. The host shares nearby rows before projecting private state. Opening the map requests explored terrain and landmarks separately. The save retains all levels.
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
type Realm = { world: World; spawn: Spawn; dormant?: boolean; entering?: boolean; journal?: ReturnType<typeof createJournal> };
```

## HostedWorld

```ts src/engine/network/host.ts
export type HostedWorld = SimulationPoint & {
  realms: { snapshot: WorldSnapshot; spawn: Spawn; elapsed?: number; dormant?: boolean }[];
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
