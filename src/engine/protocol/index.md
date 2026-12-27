# Protocol catalog

Each entry lists the rules the host runs, what the view can draw locally and the data it needs. Some callbacks still mix rules and drawing. For those, the protocol can send complete changed components and particles until the two jobs are split.

## Transports

The [client](../network/client.md) sends JSON through `Channel`. A `Receiver` handles incoming messages. The [host](../network/host.md) sends replies through `ReplyChannel`. The two implementations live in `websocket.ts` and `memory.ts`.

Both use `createMessageReader` to validate input, `createPeer` to process commands and publish state, and `createClient` to apply replies to a separate [replica](../network/replica.md). The renderer only reads the replica and its local presentation. Predicted movement and popup cursors never write to the simulation.

- In solo play, the browser or terminal runs one host with one player. The memory channel queues replies until the sender has recorded its command or revision. Pausing stops the local clock. The device saves the simulation.
- In multiplayer, the server authenticates each player and runs the clock. WebSockets carry the same messages. Heartbeats detect a stalled connection. Pausing releases that player's input while the world keeps running. The server saves the simulation.

## Messages

The client sends one step per walking turn, a pause request or an action. An action can identify a view, revision, tab, row, selection path and items. A receipt means queued. The outcome reports the actual decision and its tick. Key changes and swipes stay on the client. The player never sends a position, hit, reward or elapsed time.

A reset binds the view to an actor and level. The first state arrives in parts. Deltas name their base revision and include entity and component changes, removals, visibility, clocks, movement and ordered effects. The client acknowledges installed revisions and requests repair on a gap. Map rows travel separately. A reconnect can query outstanding decisions. It cannot replay them.

Use a confirmed state change for anything needed after a reconnect. Use an event ID and tick for a brief cue such as a hit or sound. A visual driven by a known state needs no per-frame message. Keep private prompts and drafts out of other players' views.

## Systems

Entries follow the update order in `createSystems`. Input drains before the tick. After AI, the host grants contested actions before Trigger. Direct input, network arrival and frame painting cannot grant an extra turn.

`Initialize`

- Authority - Activate cells around players
- View - Show available terrain
- Data - Cell membership and new entities

`Tick`

- Authority - Advance references and generations
- View - Estimate the next owner turn
- Data - Tick, delta and suspension

`Freeze`

- Authority - Gate frozen actors
- View - Show incapacitation
- Data - Condition and expiry

`Cooperation`

- Authority - Deliver shared rewards once
- View - Show personal progress
- Data - Quest state, stats and items

`Ai`

- Authority - Choose targets and behavior
- View - Animate confirmed poses
- Data - Facing, moves and attacks

`Trigger`

- Authority - Check costs and start actions
- View - Preview wind-up
- Data - Verb outcome and cast

`Popup`

- Authority - Validate deals and changes
- View - Navigate and edit locally
- Data - View revision, stock and items

`Fishing`

- Authority - Decide bites and catches
- View - Move line and hook
- Data - Bait, catch and phase

`Vessel`

- Authority - Resolve mount and boat motion
- View - Follow vessel
- Data - Rider, vessel and position

`Build`

- Authority - Validate and place structures
- View - Preview a plan
- Data - Structure and spent items

`Harvest`

- Authority - Resolve tool impact
- View - Show scratches
- Data - Resource state and drops

`Click`

- Authority - Resolve marked targets
- View - Show pointer feedback
- Data - Resulting action or move

`Collect`

- Authority - Transfer eligible loot
- View - Animate pickup
- Data - Carrier and amount

`Consume`

- Authority - Apply costs, stats and light
- View - Preview counts and cues
- Data - Item, stats and light

`Push`

- Authority - Resolve displacement chains
- View - Animate forced motion
- Data - Final cells and momentum

`Spike`

- Authority - Check contact and damage
- View - Show impact
- Data - Hit, health and condition

`Damage`

- Authority - Resolve attacks and deaths
- View - Show hit and recoil
- Data - Stats, effects and death

`Ballistics`

- Authority - Advance projectiles and hits
- View - Interpolate flight
- Data - Shot pose and impact

`Homing`

- Authority - Track targets and steer
- View - Animate turns
- Data - Pose and target changes

`Movement`

- Authority - Consume one eligible step
- View - Predict owner, smooth peers
- Data - Cell, facing and turn result

`Enter`

- Authority - Set building occupancy
- View - Reveal interiors
- Data - Building and occupant state

`Burn`

- Authority - Apply ignition and spread
- View - Animate flames
- Data - Burn state and terrain

`Action`

- Authority - Find eligible targets
- View - Draw available actions
- Data - Owner actions and target IDs

`Interact`

- Authority - Check reach and commit
- View - Preview cached views
- Data - Open view or world change

`Text`

- Authority - Choose active dialog state
- View - Type and erase text
- Data - Content, timing and audience

`Magic`

- Authority - Resolve spell areas and hits
- View - Animate confirmed casts
- Data - Area, effects and costs

`Sequence`

- Authority - Own lifetimes and callbacks
- View - Run audited visuals
- Data - State, clocks and removals

`Focus`

- Authority - Pick a tracked target
- View - Move highlight
- Data - Owner target and position

`Needle`

- Authority - Resolve compass bearing
- View - Rotate pointer
- Data - Bearing or tracked position

`Fate`

- Authority - Handle death and revival
- View - Follow soul and grave
- Data - Ghost, soul and spawn

`Drop`

- Authority - Create loot and remains
- View - Draw containers
- Data - Entities and contents

`Leveling`

- Authority - Grant XP and upgrades
- View - Show progress
- Data - Stats and XP change

`Immersion`

- Authority - Resolve water contact
- View - Show submerged pose
- Data - Liquid and swimmer state

`Visibility`

- Authority - Determine explored cells
- View - Render fog and light
- Data - Visible cells or sight delta

`Renderer`

- Authority - Invalidate changed state
- View - Notify local subscribers
- Data - Generation changes only

`Map`

- Authority - Maintain grids and removals
- View - Rebuild affected cells
- Data - Position and removal IDs

## Supporting modules

These helpers run inside systems or callbacks. They have no independent update interval.

`evilPet`

- Authority - Resolve requests and theft
- View - Show requests
- Data - Items and dialog

`evilPetCombat`

- Authority - Choose attacks and pursuit
- View - Show hostile pose
- Data - Steps and hits

`giantAscension`

- Authority - Advance boss transition
- View - Animate ascent
- Data - Phase and entities

`giantBoss`

- Authority - Control arena and phases
- View - Show encounter
- Data - Boss state and barriers

`giantCombat`

- Authority - Choose attacks and hit cells
- View - Telegraph attacks
- Data - Hazards and timing

`giantFinal`

- Authority - Resolve final fight
- View - Animate waves
- Data - Arena changes and hits

`giantHazards`

- Authority - Place and retire hazards
- View - Show warnings
- Data - Cells and lifetimes

`giantMaze`

- Authority - Advance maze paths
- View - Draw maze trails
- Data - Active cast cells

`giantRevival`

- Authority - Demolish and revive
- View - Show transition
- Data - Terrain and boss state

`giantTowers`

- Authority - Control tower attacks
- View - Show tower fire
- Data - Tower and projectile state

`petAI`

- Authority - Choose companion moves
- View - Show follower
- Data - Pose and behavior

`petCare`

- Authority - Apply feeding and revival
- View - Show pet condition
- Data - Stats and ownership

`petSkills`

- Authority - Resolve pet skills
- View - Animate fetch or attack
- Data - Items and effects

`popupInput`

- Authority - Check selected identities
- View - Edit local cursor
- Data - Targeted confirmation

`spawner`

- Authority - Choose spawn and placement
- View - Show arrivals
- Data - New entities

`tornado`

- Authority - Manage weather hazards
- View - Draw gusts
- Data - Center and lifetime

`water`

- Authority - Change water and shoreline
- View - Draw surface and splash
- Data - Changed cells and liquid

## Sequence callbacks

Keep frame lifetime, random gameplay choices, hit cells and disposal on the authority. A local callback may use private particles and private elapsed time. Never replay a mixed callback against the simulation to catch up a visual.

The current local playback list covers menuNpc on remote clients, castBeam1, zapCondition, blockCondition, shovelCondition, buildCondition, castBolt1, castBlast, castDash, castWave1, trapAura, totemAura, lightningFlash, unitFreeze, creatureDecay, creatureEvaporate, doorUnlock, itemCollect, flaskConsume, tornadoSpin, chargeSpear, chargeSlash without a boss sweep, weatherStorm, smokeWind, vortexDots, focusCircle, pointerArrow, bubbleSplash, fireBurn, amountMarker, transientMessage, discoveryIdle, popupInteract, dialogText and supported displayPopup tabs. Only the host creates and removes hit areas, applies damage and spends items. Check `isPresentationSequence` for ownership and tab conditions. Other entries describe possible splits. They still rely on projected state.

`swordAttack`

- Authority - Finish swing and reset weapon
- View - Rotate sword
- Data - Facing and swing interval

`zapCondition`

- Authority - Expire zap
- View - Blink spark
- Data - Condition start and end

`blockCondition`

- Authority - Resolve block and expiry
- View - Blink and burst bubble
- Data - Condition and burst

`toolCondition`

- Authority - Apply harvest on contact
- View - Swing tool and scratch
- Data - Tool, impact and result

`shovelCondition`

- Authority - Resolve digging
- View - Swing shovel
- Data - Facing and changed tile

`buildCondition`

- Authority - Resolve construction
- View - Show tool stroke
- Data - Placement and result

`hookCondition`

- Authority - Place bait and resolve line
- View - Animate cast and reel
- Data - Hook path and catch

`arrowShot`

- Authority - Advance shot and collide
- View - Tween arrow
- Data - Pose and impact

`tornadoSpin`

- Authority - Move force cells and gusts
- View - Draw rotating debris
- Data - Gust paths and force cells

`chargeSlash`

- Authority - Create and retire attack area
- View - Sweep ring
- Data - Center, timing and hits

`chargeSpear`

- Authority - Manage thrust and area
- View - Extend weapon
- Data - Facing and reach

`castBeam1`

- Authority - Resolve beam cells and expiry
- View - Animate beam edges
- Data - Path and duration

`trapAura`

- Authority - Arm and trigger trap
- View - Blink warning
- Data - Cell and trigger time

`castDash`

- Authority - Lock, move and release actor
- View - Show trail
- Data - Path and resulting position

`castBolt1`

- Authority - Advance spell area
- View - Draw bolt
- Data - Path and impacts

`castBlast`

- Authority - Move blast and area
- View - Animate blast sides
- Data - Heading and area

`totemAura`

- Authority - Drain totem and move area
- View - Pulse aura
- Data - Center, HP and radius

`amountMarker`

- Authority - Keep marker lifetime
- View - Float number and scratch
- Data - Amount, color and start

`transientMessage`

- Authority - Start each queued line and share combat numbers with other players
- View - Animate the letters
- Data - Line, audience, stack number and start time

`creatureDecay`

- Authority - Enable loot after decay
- View - Show decay
- Data - Deadline and lootability

`creatureEvaporate`

- Authority - Retire effect
- View - Fade remains
- Data - Start and duration

`creatureVanish`

- Authority - Resolve remains and cleanup
- View - Animate limbs and shout
- Data - Footprint and phase

`weatherStorm`

- Authority - Resolve landings and terrain
- View - Draw precipitation
- Data - Weather, region and time

`bubbleSplash`

- Authority - Retire splash
- View - Animate bubbles
- Data - Cell and start

`levelUp`

- Authority - Apply stat progression
- View - Show rising cross
- Data - Stat changes and phase

`acquireXp`

- Authority - Credit arriving XP
- View - Animate orbs
- Data - Amount, origin and time

`displayPopup`

- Authority - Validate active reader
- View - Route to tab renderer
- Data - Owner, source and revision

`castWave1`

- Authority - Advance wave area
- View - Draw wavefront
- Data - Center, range and timing

`fireBurn`

- Authority - Apply effects and expiry
- View - Animate flame and sparks
- Data - Burn phase and intensity

`unitFreeze`

- Authority - Reduce freeze counter
- View - Draw ice
- Data - Counter and condition

`smokeWind`

- Authority - Retain frame until expiry
- View - Drift and fade puffs
- Data - Origin, wind and start

`lightningFlash`

- Authority - Keep flash lifetime
- View - Blink lightning and play cue
- Data - Endpoints and timing

`doorUnlock`

- Authority - Keep unlock timing
- View - Animate key and hole
- Data - Door, key and start

`enterPortal`

- Authority - Dispatch load or transfer
- View - Show transition
- Data - Destination and new view

`changeRadius`

- Authority - Set light for visibility
- View - Blend light
- Data - Light endpoints and time

`tragicDeath`

- Authority - Enable revival
- View - Show grave text
- Data - Availability and timing

`artilleryWarning`

- Authority - Keep impact timing
- View - Pulse warning
- Data - Cell and impact tick

`entityDispose`

- Authority - Remove expired entity
- View - Stop displaying
- Data - Removal ID only

`itemCollect`

- Authority - Transfer item on arrival
- View - Animate pickup
- Data - Item, path and owner

`flaskConsume`

- Authority - Apply healing or mana
- View - Show flask and amount
- Data - Resource change and time

`soulRespawn`

- Authority - Move soul and mark ready
- View - Follow soul
- Data - Position and readiness

`focusCircle`

- Authority - Keep focus lifetime
- View - Rotate highlight
- Data - Owner and target

`popupInteract`

- Authority - Maintain prompt state
- View - Animate button and bar
- Data - Action, anchor and owner

`discoveryIdle`

- Authority - Choose prompt availability
- View - Float hint
- Data - Anchor, text and force flag

`dialogText`

- Authority - Manage text and expiry
- View - Type and untype bubble
- Data - Text, timing and owner

`pointerArrow`

- Authority - Track target
- View - Rotate and highlight
- Data - Target or bearing

`vortexDots`

- Authority - Keep emitter lifetime
- View - Orbit dots
- Data - Position and start

`fountainSplash`

- Authority - Apply periodic healing
- View - Animate droplets
- Data - Start and healing result

`oakBranch`

- Authority - Grow colliding limbs
- View - Draw connected branches
- Data - Limb positions and phase

`unitLimbs`

- Authority - Maintain damage cells
- View - Pose limbs
- Data - Limb offsets and active area

`giantRingSpikes`

- Authority - Place damaging ring
- View - Show spikes
- Data - Cells and activation time

`giantMegaSpell`

- Authority - Resolve large spell
- View - Animate attack
- Data - Area and phase

## NPCs and quests

The script cursor stays with the simulation. The view only needs each change the script makes visible. Quest hints can belong to one actor even when progress is shared.

`menuNpc`

- Authority - Handle title blocks and portal access
- View - Highlight the local player’s row and switch device settings
- Data - Menu layout, player position and confirmed bumps

`tutorialNpc`

- Authority - Gate rooms and enemies
- View - Frame room and hints
- Data - Room state, doors and spawns

`earthTownNpc`

- Authority - Handle arrival and items
- View - Show town prompt
- Data - Waypoint and items

`earthChiefNpc`

- Authority - Advance linked quests
- View - Show tasks
- Data - Quest, costs and rewards

`earthDruidNpc`

- Authority - Update recipes and quests
- View - Show ingredients
- Data - Deals and quest state

`earthSmithNpc`

- Authority - Set forge offers
- View - Draw forge
- Data - Recipes and progress

`fireHavenNpc`

- Authority - Register arrival
- View - Show town notice
- Data - Spawn and waypoint

`waterChiefNpc`

- Authority - Offer quests and rewards
- View - Show tasks
- Data - Quest, deals and items

`waterTraderNpc`

- Authority - Set trade offers
- View - Draw shop
- Data - Prices and stock

`fireChiefNpc`

- Authority - Advance boss quests
- View - Show objectives
- Data - Quest and rewards

`fireJettyGuardNpc`

- Authority - Choose guard movement
- View - Animate guard
- Data - Position and pose

`fireGateGuardNpc`

- Authority - Check access quest
- View - Show gate dialog
- Data - Requirement and state

`fireSmithNpc`

- Authority - Select requests
- View - Show tasks
- Data - Chosen request and reward

`fireDruidNpc`

- Authority - Select requests
- View - Show tasks
- Data - Chosen request and reward

`fireNomadNpc`

- Authority - Resolve hostility and loot
- View - Show warnings
- Data - Stance, movement and chest

`worldNpc`

- Authority - Handle gates and progression
- View - Guide camera and hints
- Data - Gate, focus and phase

`tombstoneNpc`

- Authority - Advance grave script
- View - Show grave message
- Data - Text and time

`oakRoom`

- Authority - Gate fight and release
- View - Frame fight
- Data - Barriers and boss state

`chestNpc`

- Authority - Resolve awakening and reset
- View - Show warning
- Data - Vulnerability and pose

`oscillatingStormNpc`

- Authority - Move weather region
- View - Animate storm
- Data - Center and weather

`wanderingTornadoNpc`

- Authority - Choose storm path
- View - Follow vortex
- Data - Center and heading

`wormRoom`

- Authority - Gate lake encounter
- View - Frame lake and quake
- Data - Arena, phase and reward

`glacierRoomsNpc`

- Authority - Advance room puzzles
- View - Show chamber state
- Data - Terrain and gates

`giantDemolition`

- Authority - Resolve destruction
- View - Show collapse
- Data - Affected cells and timing

`giantRevival`

- Authority - Restore boss
- View - Animate revival
- Data - Phase, pose and stats

`giantAscension`

- Authority - Advance transformation
- View - Show ascent
- Data - Phase and entities

`largeGiantFight`

- Authority - Orchestrate final fight
- View - Show attacks
- Data - Phase and arena state

`menuQuest`

- Authority - Track menu steps
- View - Highlight next portal
- Data - Hint and target

`centerQuest`

- Authority - Check key and door
- View - Highlight route
- Data - Hint and target

`north1Quest`

- Authority - Track training and shop
- View - Show next objective
- Data - Hint and target

`north2Quest`

- Authority - Check enemy and chest
- View - Show next objective
- Data - Hint and target

`north2East1Quest`

- Authority - Check side room
- View - Show next objective
- Data - Hint and target

`spawnQuest`

- Authority - Track town arrival
- View - Point to town
- Data - Hint and target

`waypointQuest`

- Authority - Check destination
- View - Show waypoint
- Data - Target and progress

`tombstoneQuest`

- Authority - Restore interrupted quest
- View - Mark grave
- Data - Target and active quest

## Popup handlers

These handlers share displayPopup. Browse locally when the view has enough data. A choice that spends, grants, teleports or changes shared progress must identify the original selection and pass the current checks. Device storage belongs to the local game.

`displayBuy`

- Authority - Check stock and pay
- View - Browse offers
- Data - Deal, price and stock

`displaySell`

- Authority - Check owned item
- View - Browse sale value
- Data - Item and price

`displayInspect`

- Authority - Check subject
- View - Show details
- Data - Subject and attributes

`displayPlant`

- Authority - Check seed and cell
- View - Preview planting
- Data - Seed, location and result

`displayStats`

- Authority - Supply stats
- View - Format totals
- Data - Stats and equipment

`displayGear`

- Authority - Supply loadout
- View - Show gear
- Data - Slots and items

`displayMap`

- Authority - Prepare map on zoom
- View - Draw map
- Data - Map revision and rows

`displayUse`

- Authority - Check quick item
- View - Preview count
- Data - Item ID and amount

`displayEquip`

- Authority - Resolve slot change
- View - Browse gear
- Data - Item ID and slot

`displayClass`

- Authority - Validate unlock and choice
- View - Preview class
- Data - Options and choice

`displayStyle`

- Authority - Apply style choice
- View - Preview hair
- Data - Available colors and style

`displayDialog`

- Authority - Supply topics
- View - Read pages
- Data - Topics and lines

`displayCredits`

- Authority - No gameplay change
- View - Scroll credits
- Data - Active tab only

`displayBrew`

- Authority - Commit deposit or pickup
- View - Show queue
- Data - Recipe, progress and items

`displayWarp`

- Authority - Validate destination
- View - Browse portals
- Data - Destination and transfer

`displayInfo`

- Authority - Supply information
- View - Read lines
- Data - Owner and lines

`displayQuest`

- Authority - Check objective and pay
- View - Show progress
- Data - Quest, goals and reward

`displayChat`

- Authority - Check submitted line
- View - Edit draft locally
- Data - One line and response

`displayBuild`

- Authority - Validate placement
- View - Show plan
- Data - Recipe and placement

`displayLoad`

- Authority - Load or erase local save
- View - Browse slots
- Data - Selected row and confirmation, with the save ID held locally

`displayForge`

- Authority - Judge timed hit
- View - Move hammer
- Data - Recipe, phase and strike

`displayCraft`

- Authority - Validate ingredients
- View - Select components
- Data - Recipe and item IDs

`displaySpriteBuilder`

- Authority - Keep edits local
- View - Preview layers
- Data - No shared edits
