# Co-op

Experimental local-network co-op supports up to [[data:8]] connected players. A host computer runs the shared world. Each browser controls its own character.

## Join a server

Open the Servers portal in the [Menu](menu.md). Enter the host address, then choose a username if this browser has not joined before. Choose [[button:ENTER]]. The host supplies a WebSocket address such as `ws://192.168.1.10:3001`.

Choose a username in the chat prompt when first connecting. The server remembers it with your reconnect key.

A new character arrives in the shared [Menu](menu.md). Use [Portals](portals.md) to choose a character and enter the [Dungeon](dungeon.md). Returning players reconnect to their own character in its current level.

Use the same browser profile, game address and server address when returning. The browser stores a secret reconnect key; keep its site data to retain access to the character. Different browser profiles create different characters. Connecting the same character in another tab replaces its older connection.

## Playing together

Players share changes to the world and ordinary ground loot. Each character has their own explored map and quest progress.

Each player has their own character, equipment, quick items, dialogs, camera, controls, pause screen and chat input.

Bring your own items and choose your own reward for each [quest](quests.md). You can turn in a quest immediately if another player has already defeated its boss or built the requested workstation. Later arrivals in the Dungeon start at the shared checkpoint and can still accept earlier quests. Your first trip to the Island always starts at the landing.

The first tutorial stick belongs to whoever collects it. Other players can break fences to get their own sticks and wooden swords. Dungeon quest hints follow the room each character enters.

Each player can read the same dialog independently. Players share shop stock and brewing queues. If a player leaves with a key, it stays in their inventory. Teammates can pass through each other. Fight barriers close when combat begins and players outside wait until the fight ends.

[[key:C]] Open chat.

[[key:Enter]] Send chat.

On touch screens, open the use window and choose [[button:CHAT]]. Messages appear above the speaking character for [[data:3]] seconds. A new message replaces the previous one. Server admins can run commands; for other players, messages starting with `/` remain chat.

## Pause, leave and return

Pausing silences the game and stops your input. You can still watch the shared world behind the pause screen. Your character can still be attacked. Choose [[button:LEAVE]] in the Servers portal to return to the single-player menu. Closing the connection leaves the character on the server, hidden from active play until it reconnects.

The server saves automatically. Its save contains the shared worlds and every character. The browser's single-player save list does not contain server characters. See [Savegames](savegames.md) for local games.

Your character can keep walking through a brief delay. If the server blocks a step, the camera follows the correction. After a longer interruption, release and press again. Reconnecting restores the latest server state.

You can scroll, change tabs and type a message locally. The server checks purchases, item use and hits. A spell or skill can start its animation before the server confirms the result.
