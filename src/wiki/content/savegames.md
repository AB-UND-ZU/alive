# Savegames

```widget
popup pause load
```

[[key:Escape]] Pause and save the game.

The pause screen opens immediately and shows SAVING until the save finishes. Use Continue in the main menu to load it.

| Action | Result |
| --- | --- |
| [[button:RESUME]] | Return to play |
| [[button:SAVE]] | Save again without leaving the pause screen |
| [[button:MENU]] | Save and return to the main menu |

In solo play, the game also saves every ten seconds while you play. Switching browser tabs pauses the game and requests a save. Saving is unavailable in the main menu, during loading and while stepping through a portal.

Each new game gets one save. Saving again replaces it. The name below [[button:SAVE]] is the last save's local date and time: [[data:20261011-151323]] means [[data:11 October 2026 at 15:13:23]].

## Continue

The main menu's Continue portal opens when a save exists. Select a save and confirm [[button:LOAD]]. Play resumes at the saved position, with the saved world, stats and items.

[[key:Enter]] Continue the selected save.

| Save list | Shows |
| --- | --- |
| Order | Most recently saved first |
| Hero | Class, tamed [pet](animals.md#pet), equipped gear and level |
| World | Current level |
| Totals | Deaths, kills and time played |
| Dark red entry | Saved by a newer game version; cannot load |

Saved games update automatically the first time you start a new version. Your saved world and progress stay intact.

To delete a selected save, choose [[button:ERASE]], then [[button:YES]]. [[button:BACK]] cancels. Erased saves cannot be restored.

Saves stay in this browser on this device. Clearing site data deletes them. The wiki [Play](play.md) page lets you try presets or load an existing save through Continue. Progress in a preview lasts for that session.

## Server characters

[Multiplayer](multiplayer.md) characters and shared worlds are saved on the server. Pausing stops only your input. Reconnect through [[button:SERVERS]] using the same browser profile and address to resume your character.
