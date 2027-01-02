# Multiplayer simulation prototype

This experimental room runs locally in the Three.js client. Start two terminals in the same checkout.

```sh
PORT=3101 CLIENT_PORT=3100 npm run server
```

```sh
PORT=3100 npm start
```

Open `http://localhost:3100/` in two independent tabs. In each game, walk down to **Servers** below **Continue** and move right to the portal. Press Enter or tap **JOIN**. Type or paste `127.0.0.1:3101` and confirm with **JOIN**. The touch keyboard has numbers and punctuation on its second layout.

- The server listens on loopback by default. Enter a full `ws://` or `wss://` address for a custom endpoint. A bare host uses the page's security setting.
- Choose **SOLO** with the field empty to play the same room locally without a connection or replay.
- Use **BACK** to cancel a connection or correct an address. Use **MENU** from pause to leave. Joining the same server again in the same tab resumes the character. Duplicating a tab can copy its session key.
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

Each browser runs the same ordered systems in a 41 by 27 region of the 72 by 72 room. `protocol.ts` sends compact component rows, field replacements and entering and leaving strips over one WebSocket. An absent cell outside coverage differs from a known empty one. Other players expose their equipped gear without their bag or menu selections.

`client.ts` keeps the confirmed region and snapshots before up to six outstanding actions. Each result corrects the confirmed region before replay. Several updates can share a single replay. The renderer sees the final position. Audio stays silent during replay, and a private pickup message waits for both confirmation and arrival. Disconnect rolls back unresolved work. Rejoining starts a new view with no queued commands.

Run `npm test -- --watchAll=false --runInBand --runTestsByPath src/multiplayer/simulation.test.ts` to force the coin and key races, a missed lethal hit, delayed receipts, interrupted input and region changes at exact game times.
