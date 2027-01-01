# Replica presentation

The replica keeps cosmetic sequence state outside authoritative components. Snapshot patches maintain the active sequence marker so each render visits only entities with running sequences. It creates existing stacked-sprite particles with negative IDs, preserving the server's positive ID space and allocation counter. Snapshot patches leave these particles alone; stop, actor changes and world changes dispose them. No movement, combat, AI or quest system runs on a client.

Smoke, weather, portal dots, highlights, splash phases, fire, confirmed hit markers and audited read-only popup builders animate using server start times and local presentation time. Weather cannot alter terrain here; fire cannot deal damage. The host groups rain by launch time and sends the landing cells in each view. The low bit of each entry selects a 600 ms or 1200 ms fall. Each client changes the falling sprite into a splash in the same cell at impact. The host keeps the batch for 2.2 seconds so a new viewer can join during either phase. Only the host waters soil and extinguishes fire. Ambient snow is generated locally. Falling particles stay over their world cells as the camera moves. Popup particles remain private to their reader.

The client uses the confirmed origin, destination and start time to animate a respawning soul between updates. The same camera follows the player through death and revival in one realm. Only the host moves the ghost on the map and decides when to revive the hero.

The renderer shows complete spells, fire and fountain effects in the scene even when the source is outside the player's sight. These effects leave terrain and unit visibility unchanged. Fishing lines and experience bursts still use each viewer's sight. A late view rebuilds beam bolts, wave rings and the four visible stages of each fountain arc from the sequence clock.

Dropped items follow the sequence clock. When two players can reach the same stack, the pickup flight starts when the client receives the active collection. It travels from the stack toward the recipient’s current position on screen. If the entire flight passes between updates, the client shows the confirmed inventory without replaying the flight.

When a potion starts, the host spends one dose and sends the potion type, material, stat and start time to nearby clients. Each client animates the flask rising and the stat symbol returning, even after the last dose has left the inventory. Only the host restores health or mana and confirms the gain.

The light mask follows the local vision animation between snapshots. The solo peer publishes changes in the visible area during the opening animation. During hosted travel, the client uses the portal clock to show the destination overlay while the host generates the world. The overlay stays up until the client installs a complete view.

Local visual revisions are separate from authoritative render counters. This avoids invalidating popup content caches on their own redraws and keeps server state intact. Presentation sequences require their initial arguments and start times; server test saves must be reset when changing that format.

Discovery, interaction prompts and player chat are also local presentations. Discovery checks the local player's personal prompt, so another player's interaction cannot hide its marker. Interaction animations accept skipped frames. Dialog typing and untyping change only local particles; the server retains message lifetime and cleanup. NPC dialog progression remains authoritative.
