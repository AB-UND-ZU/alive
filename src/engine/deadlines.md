# Simulation timing

An input has a server receipt time and an ordinal. A simulation commit identifies completed work. Equal times can have different commits. A view revision identifies the client's installed state. None of these numbers is a render frame.

## Phase inventory

The order follows [the ECS](ecs.md). A state change can enable later phases in the same pass. Earlier phases must wait for another opportunity.

| Source | Systems and work |
| --- | --- |
| Receipt or lifecycle | Join, detach, pause, release, queue verbs and directions. Reject an ordinary unspent command at receipt plus 750 ms, including equality. Close has no expiry. |
| View or level change | Initialize terrain and register cells. |
| Deadline | Tick advances each awake reference. Freeze and AI observe generations. A suspended clock can accumulate one ready turn. |
| Native attempt | Grant permits after AI. Trigger, popup, fishing, vessel and build handle input and state changes. Harvest, click and collect precede consume and push. Spike and damage precede ballistics, homing and movement. A contact spends the movement opportunity. |
| State and deadlines | Enter, burn, action, interact, text and magic react to occupancy, input, active effects and reference changes. |
| Sequence | Dispatch the callbacks below. A new effect begins at its creation time. Remove finished particles, state and unused references. |
| State and cleanup | Focus, needle, fate, drop, leveling, immersion, visibility, renderer and map consume changes. Record defeats, finish native attempts and then transfer actors. Check unlocks at save boundaries. |
| Presentation | The browser samples springs, particles and camera movement on paint. The authority owns damage, rewards, doors and travel. |

## Sequence inventory

| Wake source | Callbacks |
| --- | --- |
| Weapon and condition time | swordAttack, zapCondition, blockCondition, toolCondition, shovelCondition, buildCondition, hookCondition, chargeSlash, chargeSpear |
| Flight, contact or expiry | arrowShot, tornadoSpin, castBeam1, castDash, castBolt1, castBlast, castWave1, discLaunch, trapAura, totemAura, artilleryWarning, giantRingSpikes, giantMegaSpell |
| Status and environment | fireBurn, unitFreeze, smokeWind, lightningFlash, weatherStorm, bubbleSplash, fountainSplash |
| Reward, disposal or travel | creatureDecay, creatureEvaporate, creatureVanish, levelUp, acquireXp, doorUnlock, enterPortal, changeRadius, tragicDeath, entityDispose, itemCollect, flaskConsume, soulRespawn |
| Display and message time | amountMarker, transientMessage, focusCircle, popupInteract, discoveryIdle, dialogText, pointerArrow, vortexDots, oakBranch, unitLimbs |
| Interface state or timed transaction | displayPopup, displayBuild, displayLoad, displayForge, displayCraft, displayBuy, displaySell, displayInspect, displayPlant, displayStats, displayGear, displayMap, displayUse, displayEquip, displayClass, displayStyle, displayDialog, displayCredits, displayBrew, displayWarp, displayInfo, displayQuest, displayChat |
| Script condition, state change or world turn | menuNpc, tutorialNpc, earthTownNpc, earthChiefNpc, earthDruidNpc, earthSmithNpc, fireHavenNpc, waterChiefNpc, waterTraderNpc, fireChiefNpc, fireJettyGuardNpc, fireGateGuardNpc, fireSmithNpc, fireDruidNpc, fireNomadNpc, nomadOrdersNpc, worldNpc, tombstoneNpc, oakRoom, chestNpc, oscillatingStormNpc, wanderingTornadoNpc, wormRoom |
| Quest condition | menuQuest, centerQuest, north1Quest, north2Quest, north2East1Quest, spawnQuest, waypointQuest, tombstoneQuest |

## Timing reference

In the previous fixed update loop a fresh 250 ms reference fired at 266.67, 500, 766.67 and 1000 ms. A 350 ms reference fired at 366.67, 733.33 and 1066.67 ms. The intended deadlines are multiples of the actual period. Preserve fractional time between turns. Input can wake a ready actor once and cannot spend the same turn again.

## Event order and recovery

The timeline rounds absolute event times to integer microseconds. References retain their signed remainder in milliseconds, so rounding one turn does not shift every subsequent turn. An input received exactly at a deadline enters the same update before permits. Inputs with equal times keep their receipt order. Each commit recomputes the next deadline from active references, pending command expiry and sequence state. Replacing an actor or removing an effect therefore removes its old deadline. Saved worlds rebuild the schedule from these components.

A late wake runs each owed event in order. A due milestone in an earlier phase gets a new opportunity one microsecond later. The timeline rejects a nonadvancing deadline. An overdue drain can yield between commits while keeping its original cutoff. The [host](network/host.md) shares one timeline across active realms. First arrival starts a dormant realm without accumulating time since boot.

## Multiplayer pursuit

An eligible challenger must be closer on two consecutive world decisions. Ties retain the current player. The mob announces a change two turns ahead and keeps the deadline through subsequent crossings. If the old target leaves, the mob waits for the announced turn. If the candidate leaves, the announcement is cancelled. Only a visible target's identity is shared. A hidden identity cannot redirect a predicted attack to the nearest visible player.
