# World Context

Owns level creation, pause/suspension state and the world context used by the HUD, controls and renderer.

| Prop | Behavior |
| --- | --- |
| `createInitialWorld` | Inject a composed world instead of generating the menu |
| `serverStorage` | Optional reconnect-credential store; defaults to browser localStorage |
| `persistent` | Allow save writes and erasure. Defaults off for injected worlds and on for ordinary play |
| `children` | UI mounted inside the world context |

The static entry frame displays “Loading files…” until React mounts. Startup shows the shared sound catalog count, then the menu generator’s sprite line. Browser sessions run each level generator in a worker, restore its snapshot, attach systems and preload the result. A persistent solo session takes a fresh checkpoint of the installed world on arrival. Resume input is ignored until loading finishes. Returning to the menu reuses the sound buffers. Injected scenes keep their own world and skip this startup phase. Pending menu generation is cancelled when the world unmounts or is replaced.

In solo play the controls and renderer use the local world. Active play requests an [IndexedDB save](../../game/saves/storage.md) every ten seconds. Pausing, hiding the page or returning to the menu also requests a save. The Save button upgrades a delayed pause request to a clean checkpoint. Remote worlds never enter this queue. Continue restores a snapshot, reconnects UI callbacks and systems, preloads the world, then remounts its children.

Wiki presets and feature previews use read-only saves. Before generating the main menu, World loads the summaries for Continue. Restoring a save installs a playable copy with the same storage permissions.

Persistent sessions expose `joinServer` and `serverStatus` in the world context. Joining a server closes the memory connection and attaches the remote replica. During a transfer the client keeps its last complete view until the new snapshot arrives. Changing levels remounts the scene and controls. The loading message stays visible until the renderer draws its first frame. Pausing stops input and sound while the shared world stays visible behind the overlay. A pause requested during a join carries over to the new connection. The server owns the save. Connection loss clears input and leaves the view paused through reconnect until the player resumes. Returning to Menu closes the connection and ignores late callbacks from it.

On a dev server or preview built with `ALIVE_CHEATS=true`, adding `?test` enables `window.aliveChat("hello")`, which submits a line for the current hero. Slash commands such as `window.aliveChat("/stat hp 12")` use the same submission function as chat and wiki command previews. The binding follows level changes and is removed when the world unmounts; it is absent in normal play.

Call `window.aliveChat()` or `window.aliveChat("")` to clear the speech bubble without adding a history entry.
