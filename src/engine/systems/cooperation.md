# Cooperative progression

Each character pays the requested items, chooses a reward and collects experience once. The host keeps completed stages in `PLAYER.completedQuests`. The record follows the character through portals, death and reconnects.

## Quest offers

A story script runs once for the world. When the first player claims a stage, the giver keeps the original offer in `POPUP.previousQuests`, including the randomly chosen prices and targets. The script can then unlock a workstation, open a shop or advance to the next stage.

`playerPopup` finds the first offer that the reader still needs. The interaction prompt, network view and turn-in check use this same offer. The private reader owns the deals, selections and completion screen. Claiming requires an active reader owned by the character, a matching stage and all the required items. A second confirmation cannot repeat a reward.

The Earth Druid, Smith and Fire Gate Guard check the reader’s progress with the Earth Chief. The guard’s delivery clears that player’s reminder. If the Nomad dies or his chest disappears, a sign at his home continues his crop and steel requests.

## World changes

A defeated unique boss counts for everyone. Hosted levels share the same defeat record so that the Water Chief can recognize the giant’s defeat in the Glacier. Ordinary kill counts belong to the last player or pet owner to attack the unit. Existing workstations count when they meet the requested type and location.

Limited quest drops stay at their original cells. `PLAYER.questDrops` records the drop IDs collected by each character per level. Collection, collision and network snapshots ignore a drop after that player takes it. The first Dungeon stick and all ground keys are shared loot. The Guide sells one iron key from shared shop stock. Disconnecting keeps the key in the buyer’s inventory.
