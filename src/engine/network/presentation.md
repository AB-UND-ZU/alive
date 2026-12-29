# Replica presentation

The replica keeps cosmetic sequence state outside authoritative components. Snapshot patches maintain the active sequence marker so each render visits only entities with running sequences. It creates existing stacked-sprite particles with negative IDs, preserving the server's positive ID space and allocation counter. Snapshot patches leave these particles alone; stop, actor changes and world changes dispose them. No movement, combat, AI or quest system runs on a client.

Smoke, weather, portal dots, highlights, splash phases, fire, confirmed hit markers and audited read-only popup builders animate using server start times and local presentation time. Weather cannot alter terrain here; fire cannot deal damage. Each client spawns ambient weather near its own player while keeping falling particles over their world cells, independent of the player's interpolated pose. Popup particles remain private to their reader.

The client uses the confirmed origin, destination and start time to animate a respawning soul between updates. The same camera follows the player through death and revival in one realm. Only the host moves the ghost on the map and decides when to revive the hero.

A dropped or collected item first drawn partway through its flight starts at the corresponding point on its path. Its landing still follows the sequence clock.

The light mask follows the local vision animation between snapshots. The solo peer publishes changes in the visible area during the opening animation. During hosted travel, the client uses the portal clock to show the destination overlay while the host generates the world. The overlay stays up until the client installs a complete view.

Local visual revisions are separate from authoritative render counters. This avoids invalidating popup content caches on their own redraws and keeps server state intact. Presentation sequences require their initial arguments and start times; server test saves must be reset when changing that format.

Discovery, interaction prompts and player chat are also local presentations. Discovery checks the local player's personal prompt, so another player's interaction cannot hide its marker. Interaction animations accept skipped frames. Dialog typing and untyping change only local particles; the server retains message lifetime and cleanup. NPC dialog progression remains authoritative.
