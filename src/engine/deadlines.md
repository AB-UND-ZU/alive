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
