# Replica presentation

The replica keeps cosmetic sequence state outside authoritative components. Snapshot patches maintain the active sequence marker so each render visits only entities with running sequences. It creates existing stacked-sprite particles with negative IDs, preserving the server's positive ID space and allocation counter. Snapshot patches leave these particles alone; stop, actor changes and world changes dispose them. No movement, combat, AI or quest system runs on a client.

Smoke, weather, portal dots, highlights, splash phases, fire, confirmed hit markers and audited read-only popup builders animate using server start times and local presentation time. Weather cannot alter terrain here; fire cannot deal damage. For ambient rain the host sends the launch time, center cell, count and random seed for each batch that reaches the view. Both sides generate the same landing cells and fall speeds. The client uses server time to switch each drop to a splash at impact. The host retains recent batches so a new viewer can join during either phase. Only the host waters soil and extinguishes fire. Ambient snow is generated locally. Falling particles stay over their world cells as the camera moves. Popup particles remain private to their reader.

The client uses the confirmed origin, destination and start time to animate a respawning soul between updates. The same camera follows the player through death and revival in one realm. Only the host moves the ghost on the map and decides when to revive the hero.

The renderer shows complete spells, fire and fountain effects in the scene even when the source is outside the player's sight. These effects leave terrain and unit visibility unchanged. Fishing lines and experience bursts still use each viewer's sight. A late view rebuilds beam bolts, wave rings and the four visible stages of each fountain arc from the sequence clock.

Dropped items follow the sequence clock. The collector previews the flight immediately, even when another player can reach the stack. Confirmation keeps the flight moving toward the recipient and allows the collection message to appear. If a teammate wins the pickup, the client discards its preview and shows the confirmed recipient.

Starting and finishing an unlock prompts an update for nearby players. Each viewer plays the key flight and keyhole animation from receipt. Visible units can show warnings above their heads even beyond talking distance.

When a potion starts, the host spends one dose and sends the potion type, material, stat and start time to nearby clients. Each client animates the flask rising and the stat symbol returning, even after the last dose has left the inventory. Only the host restores health or mana and confirms the gain.

The light mask follows the local vision animation between snapshots. The solo peer publishes changes in the visible area during the opening animation. During hosted travel, the client uses the portal clock to show the destination overlay while the host generates the world. The overlay stays up until the client installs a complete view.

Local visual revisions are separate from authoritative render counters. This avoids invalidating popup content caches on their own redraws and keeps server state intact. Presentation sequences require their initial arguments and start times; server test saves must be reset when changing that format.

Discovery, interaction prompts and player chat are also local presentations. Discovery checks the local player's personal prompt, so another player's interaction cannot hide its marker. A nearby target can show its interaction prompt before the host confirms it. Confirmation preserves the prompt animation. Open shops refresh their offers as stock changes. Dialog typing and untyping change only local particles; the server retains message lifetime and cleanup. NPC dialog progression remains authoritative.
