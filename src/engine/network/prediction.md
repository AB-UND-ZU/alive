# Visual prediction

The local player uses the same [steering rules](../systems/movement.md) and [reference clock](../systems/tick.md) as the host. A direction change updates held input. The first step keeps the time already spent in the current update, even after standing still. During a dash the client tracks changes and releases, then samples the held direction when the player can walk again. The next eligible turn chooses a walkable cell. A spring animates the result. If the next paint comes 15 ms after a turn, the player, camera and any pushed box have already moved for 15 ms. A server correction starts from the pose on screen.

The client advances a private copy of the player and world clocks. Terrain and auras affect the step interval. A spell or other action can take the next turn. After a missed paint the client keeps the remaining time up to one turn and sends at most one step per paint. Releasing a short tap early in cooldown cancels it, even if a later action wakes the clock. A late tap counts even if the player releases before the turn.

Each walking turn sends one numbered step and previews the same direction. A reply never restarts the local clock. The client keeps up to three unconfirmed steps. When a frame arrives, it removes the steps the host processed and replays the rest from the confirmed cell. This also works when two opposite steps return to the same cell.

During a predicted step, the renderer traces the local player's view from the displayed cell. Loaded cells inside that trace reveal terrain, creatures, loot and other players immediately, including cells hidden by unexplored or remembered fog. A missing cell blocks only the rays passing through it. A refused step restores the confirmed view. The host still controls exploration and room discovery.

When a delayed update confirms three strides at the predicted destination, the client keeps the movement spring and held direction. During a stall the client waits at the third predicted tile while the player holds the key. It sends no extra turns for missed frames. A committed step stays visible until the corresponding position arrives. A genuine teleport still clears the prediction.

On a WebSocket connection the client estimates when a step will reach the host. It advances copies of the world and player clocks for the earliest and latest likely arrival, including earlier steps still waiting for a turn. A receipt replaces that range with the first update that can process the input. The player may still be on cooldown. A receipt for a pending step restarts the preview timeout so the host has time to play the queued turns after a network stall.

The host checks contact damage before it moves monsters, then moves players last. If a prism leaves on update 43, an attack on update 43 can still hit it. On update 44 the player can walk into the vacated cell. If the prism enters an empty cell on update 43 instead, it can block that step. An attack aimed at that cell can hit it on update 44.

The client rules out stationary training dummies and checks known travel directions before treating a cell as contested. If a monster could step into the next cell, the player starts moving a fifth of a tile toward it. The displayed cell stays put until the step is resolved. The spring continues into a clear cell or returns to the starting point.

A step toward a visible pickup hides the selected stack and animates it toward the player. If another player could reach the same stack, the client waits for the host to confirm the recipient before showing the collection message. A refused pickup reveals the stack again. The host chooses the item and updates the inventory.

The shop previews stock and player balances immediately. The item receipt appears only when the host confirms the transaction. Each pending trade belongs to one command. Confirmation replaces those amounts with the host's counts. Rejection removes the pending trade.

Equipping a tool starts its animation immediately. A shovel previews dry or wet soil at impact. The host decides whether digging succeeds and creates the farmable tile. A numbered step toward a visible resource swings the tool and shows the impact halfway through the turn. While the equip action is pending, the client uses the same tool strength as the host. It counts pending swings even after the animation ends. The host checks the target again at impact and decides how much remains.

The planting and building menus preview a valid selection. The host checks materials and places the crop or construction. A planted crop can show its next growth stage on the scheduled world turn.

An active axe strikes a box in place. Using a pickaxe on the box or striking it again after depletion costs a turn without pushing it. Otherwise the player tries to push a box before attacking it, even against a wall. The client previews the box and player together while the map retains their confirmed positions. A cast fishing line can also consume a step, so aiming the hook takes priority over walking or swinging. After a lethal hit, weapon contact with the decaying unit spends a turn and keeps the player in place, even with a second direction held. The host acknowledges that turn as blocked. The client checks the confirmed decay and item flight against the earliest update that could spend the next step. Collection and movement run before the sequence update, so the item must already have landed to be collected and the unit must already be gone to walk into its cell. Loot or another obstacle can still block movement afterward.

XP dots follow the displayed player. Once a dot arrives, replaying its path for the same recipient keeps it collected. Each quarter of XP stays in the display only until the host removes that dot or changes its recipient.

A numbered step toward a visible enemy can preview a sword swing, a spear thrust or a wand bolt and the expected health change. A spear or wand cast can be confirmed before it deals damage. The client matches the animation to the turn when the host cast it. A late reply cannot replay a finished attack or replace a newer swing. The wand preview stops at the adjacent target. If another hit changes a hostile player’s health, the client recalculates the pending hit while the player remains in reach. When a wand cannot affect the target with a bolt, the client previews one point of true damage.

The client can preview one visible step along a prism’s heading, a direct chase or a rose’s escape route. An adjacent orb or violet can retreat before a strike if its path is clear. A newly alerted bandit camp spends a turn raising the alarm. It checks the world clock and any initial wait before treating a neighbor as a possible blocker. A target that cannot leave before contact can show a predicted sword hit. If the timing is uncertain, the swing or cast starts locally and damage waits for confirmation. A random turn, another player or a change outside the visible area can still change the result.

Other direct hits also preview damage text. A predicted killing blow also starts decay and the flight of known [drops](../systems/drop.md). When the host confirms the hit, the client keeps the animation clocks and attaches each flying item to its confirmed ground container. If the destination changed, the item travels there from its current position. A rejected hit clears the preview. Only the host changes health and inventory.

The water overlay, swimming sprite and shadow follow the displayed cell on known terrain. A blocked step corrects from the displayed pose. Teleports, actor changes and repairs discard the old prediction. Water vessels use their own clock. Each steering command sets a course, and the passenger and boat share a predicted path until shore or a correction. Unknown terrain and ghosts rely on confirmed movement. The client uses the same door and ice checks as the movement system. Each slide takes one normal turn, even if the player releases the key or the landing arrives early. The client previews the building interior and camera on the same step. It sends another direction only after the automatic turns end.

The owner can preview one [pet turn](../systems/petAI.md) at a time. The pet's movement clock controls pursuit, gathering and delivery. A thrown stick uses the same route as the host. Its wait ends on a world turn, and the pet returns the stick on its next movement turn.

[Homing discs](../systems/homing.md) follow their confirmed waypoints one cell per world turn. A missed paint can span several turns. Each leg starts at its scheduled time and a matching partial update leaves the spring in motion. A changed route cancels the remaining preview. A moving target gives the client only one step to preview. The marked limbs tell the client where Ilex will fire. The host chooses the limbs, creates the projectiles and decides which targets take damage. A nearby player sees another player's killing blow when the server update arrives. A late command can allow another attack before the kill.

Cached dialogs, food counts and spell or skill effects can appear before confirmation. Starting a spell, skill or item preview adds no movement of its own. Contact actions such as melee and pickups still show their usual bump. The matching result adopts or removes the preview. Only the host spends resources and applies hits. See [player input](input.md) and [client replica](replica.md).

The approach follows [Gambetta’s reconciliation example](https://www.gabrielgambetta.com/client-side-prediction-server-reconciliation.html) with the game's discrete player turns.
<!-- source-types -->

## Input

```ts src/engine/network/prediction.ts
type Input = {
  seq: number;
  attempted?: boolean;
  slideFrom?: Position;
  tick?: number;
  arrival?: Arrival;
  dirs: Orientation[];
  preview?: ReturnType<typeof previewMelee> | ReturnType<typeof previewPickup> | ReturnType<typeof previewHarvest> | ReturnType<typeof previewLine> | ReturnType<typeof previewTouch>;
};
```
