# Multiplayer simulation prototype

This experimental room runs locally in the Three.js client. Start two terminals in the same checkout.

```sh
PORT=3101 CLIENT_PORT=3100 npm run server
```

```sh
PORT=3100 npm start
```

Open `http://localhost:3100/?room=3101&rtt=125` in two independent tabs. Type the URL in each tab. Duplicating a tab can copy its session key and reconnect the same character. The game server listens on loopback by default. The browser uses its own host and the port given by `room`.

- Use `?room=solo` for a direct simulation with no socket, network snapshots or replay.
- Use `?room=3101` for the local connection. The optional `rtt` value adds milliseconds of round-trip delay, split evenly between directions.
- Reload a tab to reconnect its character. The room stops advancing while both clients are away. Restart the game server to reset both slots, stock and terrain.
- Open the normal game without `room`. Room play never writes a saved game. The room uses immediate respawn with the same inventory. Accounts, world transfers and durable multiplayer saves are outside this prototype.

## Routes from spawn

The first player starts at (36, 36), the second at (37, 36). Use the arrow keys to walk or attack, Enter to interact or confirm, Tab to change tabs, and Escape to close a popup.

| Destination | Interaction |
| --- | --- |
| Coin | Approach (36, 34) from below and from the right. Use 400 ms on one connection and 0 on the other. Step into the coin together, then change direction. Check that just one bag gains a coin. |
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
