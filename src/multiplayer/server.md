# Multiplayer simulation prototype

This experimental room runs locally in the Three.js client. Start two terminals in the same checkout.

```sh
PORT=3101 CLIENT_PORT=3100 npm run server
```

```sh
PORT=3100 npm start
```

Open `http://localhost:3100/` in two independent tabs. Walk down to **Servers** between **New Game** and **Continue**, then move right to the portal. Open **LIST** and choose **ADD**. Type or paste `127.0.0.1:3101` in **URL** and choose **NEXT**. In **NAME**, enter a different name for each player and choose **ENTER**.

- The server listens on all IPv4 interfaces by default. On a phone on the same Wi-Fi, use the game URL and server address printed for the computer’s LAN IP. Set `HOST=127.0.0.1` to restrict the server to this computer. Enter a hostname or IP address with an optional port. The page selects `ws://` on HTTP and `wss://` on HTTPS. The touch keyboard has numbers and punctuation on its second layout.
- Use **CLEAR** to empty a field and **BACK** to return to the previous screen. Escape opens the pause menu. The room keeps running with audio muted. Use **MENU** to leave.
- Above **USE**, the top number shows round-trip time in milliseconds. The lower number counts corrections to predicted actions, player position or room since joining.
- Select a saved address with **ENTER** to rejoin. The character belongs to the current tab while the server runs. Duplicating a tab can copy its session key. **ERASE** forgets the address and the current tab’s key.
- After five seconds without traffic, the server removes the player from the room and the browser retries a lost connection. Each join and departure logs the character’s UUID and name. The private reconnect token stays out of the log.
- The room stops advancing while both clients are away. Restart the game server to reset both slots, stock and terrain. Room play never writes a saved game. Characters respawn with their inventory. Accounts, world transfers and durable multiplayer saves are outside this prototype.

## Routes from spawn

The first player starts at (36, 36), the second at (37, 36). Use the arrow keys to walk or attack, Enter to interact or confirm, Tab to change tabs, and Escape to close a popup.

| Destination | Interaction |
| --- | --- |
| Coin | Approach (36, 34) from below and from the right. Step into the coin together, then change direction. Check that just one bag gains a coin. |
| Workshop | Open the door at (36, 31). The bench is to the left, the trader to the right. Make a stick from three leaves or try buying the last berry together. |
| Grove | Travel west. Press Shift to ready the axe and hold a direction against a tree. Use Q and Enter to switch tools. Mine the mountain southwest of spawn or dig on empty ground. Look for the plant mobs farther west. |
| Enclosure | Go east through the gate at (41, 36). The iron key at (44, 38) opens the door at (45, 37). |
| Pond | Stand at (37, 38) with a dry cell ahead. Equip the hook, press Shift, then Down. Press Shift again at the bite and walk down to collect the catch. |
| Meadow | Go east along row 32. Chase an Eye, use Space for the beam, then keep going east past the Orb and across the wrapped edge. |

## Execution

`simulation.ts` gates each action on the actor's movement reference. A 350 ms world tick drives independent decisions. The server wakes on input and simulation deadlines. It owns hidden habitat stock, target commitments, contested pickups and trades.

Each browser runs the same ordered systems in a 41 by 27 region of the 72 by 72 room. `protocol.ts` sends compact component rows, field replacements and entering and leaving strips over one WebSocket. An absent cell outside coverage differs from a known empty one. Other players expose their equipped gear and active attacks without their bag or menu selections.

The server includes its simulation time in every update. The client filters ping spikes and estimates both the current server time and the time its next command will arrive. It predicts movement at arrival time.

`effects.ts` defines which sequences play on the presentation clock. The server sends their starts once with the original time and command number when applicable. Sword swings, impacts and tool swings start immediately. Lightning uses its server phase. A future start waits until its scheduled time. Predictions keep playing through confirmation. Rejection cancels any unmatched effect. A lethal impact can finish at the hit cell even after the victim disappears.

`client.ts` keeps the confirmed region and snapshots before up to six outstanding actions. Each result corrects the confirmed region before replay. Several updates can share a single replay. The renderer sees only the final position. The camera, nearby prompts and tooltips keep their local animation state across updates. Audio stays silent during replay, and a private pickup message waits for both confirmation and arrival. Disconnect rolls back unresolved work. Rejoining starts a new view with no queued commands.

Run `npm test -- --watchAll=false --runInBand --runTestsByPath src/multiplayer/simulation.test.ts` to force the coin and key races, a missed lethal hit, delayed receipts, interrupted input and region changes at exact game times.
