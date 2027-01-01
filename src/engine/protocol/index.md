# Protocol catalog

Each entry lists the host's rules, the client's drawing work and the data they share. Both transports use the same commands and the same view callbacks.

## Transports

The [client](../network/client.md) sends JSON through `Channel`. A `Receiver` handles incoming messages. The [host](../network/host.md) sends replies through `ReplyChannel`. The two implementations live in `websocket.ts` and `memory.ts`.

Both use `createMessageReader` to validate input and `createPeer` to publish state. The WebSocket server keeps the command session in the simulation and runs publication in a worker. Both transports use `createClient` to apply replies to a separate [replica](../network/replica.md). The renderer only reads the replica and its local presentation. Predicted movement and popup cursors never write to the simulation.

- Offline play uses the same world for input, simulation and rendering. Pausing stops its clock. The device saves that world. It does not create a peer or predict actions.
- In protocol tests, the memory channel queues replies until the sender has recorded its command or revision. It passes detached state directly to the same validation and restore steps used for network messages. Recording a protocol trace uses the WebSocket encoding so the trace can be replayed.
- In multiplayer, the server authenticates each player and runs the clock. WebSockets carry the same messages. Heartbeats detect a stalled connection. Pausing releases that player's input while the world keeps running. The server saves the simulation.

## Messages

The client sends one step per walking turn, a pause request or an action. An action can identify a view, revision, tab, row, selection path and items. A receipt means queued. The outcome reports the actual decision and its tick. Key changes and swipes stay on the client. The player never sends a position, hit, reward or elapsed time.

A WebSocket client sends a numbered ping on welcome and once a second thereafter. The pong echoes its number and the last commit. Pongs and new command receipts include server time, the next deadline and simulation backlog. The client estimates clock offset and arrival time from these observations and its own send and receive times. Backlog limits prediction. The memory peer shares the host schedule.

A WebSocket hint describes visible committed steps, contacts or launches. It carries the simulation time and commit, actor turn and next deadline. The client can begin motion or a spell immediately. Hints can be skipped and never change the acknowledged revision. The next state supplies the authoritative trajectory and sequence.

An outcome and its public effects can share an action identity. A cue records the phase, occurrence and commit alongside the event ID. The owner can match the command. Other viewers only receive visible actor identities and turns. A confirmed decay sequence carries its start and speed. A receipt or a hit alone cannot confirm removal.

The host expires movement commands while a character is frozen. Holding a direction sends fresh steps after thawing.

A reset binds the view to an actor and level. On the wire, the first state arrives in parts. Deltas name their base revision and include entity and component changes, removals, visibility, clocks, movement and ordered effects. When a hero dies or revives in the same level, the host changes the actor and command scope. It can send just the changes since the previous scene by naming its tick in `baseTick`. A client missing that scene requests a complete replacement before accepting input. The client acknowledges installed revisions and requests repair on a gap. Explored terrain and visible landmarks travel separately when a map is equipped. A reconnect can query outstanding decisions. It cannot replay them.

The host keeps at most four unacknowledged updates per view. During movement it reserves two slots for player feedback so surrounding activity cannot delay both of the next two landings.

A visible monster step can trigger an early update within the server's snapshot budget. A multiplayer delta can include up to one second of recent steps as `[tick, actor, cell]` entries since the previous revision. The replica uses them for animation only. A full update starts from the current positions.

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

`cooperation`

- Authority - Select outstanding offers and record claims and defeats per player
- View - Show the current player's quest progress
- Data - Quest prerequisites, prior offers and completed claims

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

Local playback uses the confirmed start time and inputs. The host sends changed targets, phases and the end of the effect. It alone decides contacts, healing, damage, loot and item costs. The view animates between updates. A late view can join an effect in progress.

Five sequences only change the world. The view interpolates arrow positions, follows the portal camera, types grave text through dialogText, removes expired entities and displays the Oak's solid branches. It never advances those five sequences.

`swordAttack`

- Authority - Finish swing and reset weapon
- Local playback - Rotate sword
- Data - Facing and swing interval

`zapCondition`

- Authority - Expire zap
- Local playback - Blink spark
- Data - Condition start and end

`blockCondition`

- Authority - Resolve block and expiry
- Local playback - Blink and burst bubble
- Data - Condition and burst

`toolCondition`

- Authority - Apply harvest on contact
- Local playback - Swing tool and scratch
- Data - Tool, impact and result

`shovelCondition`

- Authority - Resolve digging
- Local playback - Swing shovel
- Data - Facing and changed tile

`buildCondition`

- Authority - Resolve construction
- Local playback - Show tool stroke
- Data - Placement and result

`hookCondition`

- Authority - Place bait and resolve line
- Local playback - Animate cast and reel
- Data - Hook path and catch

`arrowShot`

- Authority - Advance shot and collide
- View - Tween arrow
- Data - Pose and impact

`tornadoSpin`

- Authority - Move force cells and gusts
- Local playback - Draw rotating debris
- Data - Gust paths and force cells

`chargeSlash`

- Authority - Create and retire attack area
- Local playback - Sweep ring
- Data - Center, timing and hits

`chargeSpear`

- Authority - Manage thrust and area
- Local playback - Extend weapon
- Data - Facing and reach

`castBeam1`

- Authority - Resolve beam cells and expiry
- Local playback - Animate beam edges
- Data - Path and duration

`trapAura`

- Authority - Arm and trigger trap
- Local playback - Blink warning
- Data - Cell and trigger time

`castDash`

- Authority - Reserve the destination, move the caster and apply damage
- Local playback - Show the trail and start the local landing motion on the reserved turn
- Data - Origin, direction, start time, duration and reserved distance

`dashTime`

- Shared timing - Each dash phase lasts 50 ms. The caster lands on the first update in the last phase.

`castBolt1`

- Authority - Advance spell area
- Local playback - Draw bolt
- Data - Path and impacts

`castBlast`

- Authority - Move blast and area
- Local playback - Animate blast sides
- Data - Heading and area

`totemAura`

- Authority - Drain totem and move area
- Local playback - Pulse aura
- Data - Center, HP and radius

`amountMarker`

- Authority - Keep marker lifetime
- Local playback - Float number and scratch
- Data - Amount, color and start

`transientMessage`

- Authority - Start each queued line and share combat numbers with other players
- Local playback - Animate the letters
- Data - Line, audience, stack number and start time

`creatureDecay`

- Authority - Enable loot after decay
- Local playback - Show decay
- Data - Deadline and lootability

`creatureEvaporate`

- Authority - Retire effect
- Local playback - Fade remains
- Data - Start and duration

`creatureVanish`

- Authority - Resolve remains and cleanup
- Local playback - Animate limbs and shout
- Data - Limb offsets and start ticks

`rainLifetime`

- Shared timing - Retain the launch through the longest fall and its full splash.

`weatherStorm`

- Authority - Resolve landings and terrain
- Local playback - Draw precipitation
- Data - Ambient rain batches carry a launch time, center, count and seed. Targeted rain carries individual drops.

`bubbleSplash`

- Authority - Retire splash
- Local playback - Animate bubbles
- Data - Cell and start

`levelUp`

- Authority - Apply stat progression
- Local playback - Show rising cross
- Data - Stat changes and phase

`acquireXp`

- Authority - Credit arriving XP
- Local playback - Animate orbs
- Data - Amount, origin and time

`displayPopup`

- Authority - Validate active reader
- Local playback - Route to tab renderer
- Data - Owner, source and revision

`castWave1`

- Authority - Advance wave area
- Local playback - Draw wavefront
- Data - Center, range and timing

`fireBurn`

- Authority - Apply effects and expiry
- Local playback - Animate flame and sparks
- Data - Burn phase and intensity

`unitFreeze`

- Authority - Reduce freeze counter
- Local playback - Draw ice
- Data - Counter and condition

`smokeWind`

- Authority - Retain frame until expiry
- Local playback - Drift and fade puffs
- Data - Origin, wind and start

`lightningFlash`

- Authority - Keep flash lifetime
- Local playback - Blink lightning and play cue
- Data - Endpoints and timing

`doorUnlock`

- Authority - Keep unlock timing
- Local playback - Animate key and hole
- Data - Door, key and start

`enterPortal`

- Authority - Dispatch load or transfer
- View - Show transition
- Data - Destination and new view

`changeRadius`

- Authority - Set light for visibility
- Local playback - Blend light
- Data - Light endpoints and time

`tragicDeath`

- Authority - Enable revival
- View - Show grave text
- Data - Availability and timing

`artilleryWarning`

- Authority - Keep impact timing
- Local playback - Pulse warning
- Data - Cell and impact tick

`entityDispose`

- Authority - Remove expired entity
- View - Stop displaying
- Data - Removal ID only

`itemCollect`

- Authority - Transfer item on arrival
- Local playback - Animate pickup
- Data - Item, path and owner

`flaskConsume`

- Authority - Apply healing or mana
- Local playback - Show flask and amount
- Data - Resource change and time

`soulRespawn`

- Authority - Move soul and mark ready
- Local playback - Follow soul
- Data - Position and readiness

`focusCircle`

- Authority - Keep focus lifetime
- Local playback - Rotate highlight
- Data - Owner and target

`popupInteract`

- Authority - Maintain prompt state
- Local playback - Animate button and bar
- Data - Action, anchor and owner

`discoveryIdle`

- Authority - Choose prompt availability
- Local playback - Float hint
- Data - Anchor, text and force flag

`projectedLaunch`

- Authority - Resolve the arrow collision or totem placement and assign the final entity
- Preview - Draw the native launch path until the host updates the view
- Data - Sprite, facing, cells and movement interval

`discLaunch`

- Authority - Create projectiles and resolve hits
- Preview - Show the launch at the predicted origins until the host responds
- Data - Origins, facing, projectile type and targeting

`tooltipDelay`

- Shared timing - Keep a persistent tooltip visible for 500 ms after it becomes inactive

`dialogText`

- Authority - Manage text and expiry
- Local playback - Type and untype bubble
- Data - Text, timing and owner

`pointerArrow`

- Authority - Track target
- Local playback - Rotate and highlight
- Data - Target or bearing

`vortexDots`

- Authority - Keep emitter lifetime
- Local playback - Orbit dots
- Data - Position and start

`fountainSplash`

- Authority - Apply periodic healing
- Local playback - Animate droplets
- Data - Start and healing result

`oakBranch`

- Authority - Grow colliding limbs
- View - Draw connected branches
- Data - Limb positions and phase

`unitLimbs`

- Authority - Maintain damage cells
- Local playback - Pose limbs
- Data - Limb offsets and facing

`giantRingSpikes`

- Authority - Place damaging ring
- Local playback - Show spikes
- Data - Cells and activation time

`giantMegaSpell`

- Authority - Resolve large spell
- Local playback - Animate attack
- Data - Area and phase

## NPCs and quests

Local playback here covers the remote menu, Worm artillery and the Giant's debris. The script cursor stays with the simulation. The view only needs each change the script makes visible. Quest hints can belong to one actor even when progress is shared.

`nomadOrdersNpc`

- Authority - Advance the Nomad's orders and retain earlier offers
- View - Show the player's available order
- Data - Quest history, current step and popup

`menuNpc`

- Authority - Handle title blocks and portal access
- Local playback - Highlight the local player’s row and switch device settings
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
- Local playback - Frame the lake, blink the marker and animate artillery
- Data - Arena, phase and reward

`glacierRoomsNpc`

- Authority - Advance room puzzles
- View - Show chamber state
- Data - Terrain and gates

`giantDemolition`

- Authority - Resolve destruction
- Local playback - Show collapse and flying debris
- Data - Affected cells and timing

`giantRevival`

- Authority - Restore boss
- View - Animate revival
- Data - Phase, pose and stats

`giantAscension`

- Authority - Advance transformation
- Local playback - Show ascent and flying debris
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

These handlers draw through displayPopup. The sprite builder runs in the local wiki. Browse locally when the view has enough data. A choice that spends, grants, teleports or changes shared progress must identify the original selection and pass the current checks. Device storage belongs to the local game.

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

- Authority - Send explored terrain on equip and refresh it on open
- View - Draw the map, zoom and blink the player marker
- Data - Map revision, terrain and landmarks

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
- View - Draw the swing from its confirmed start. Lead to the estimated arrival of the strike, up to one world tick. Use the measured round trip until a clock sample is available. Hold the hammer on input until the host judges the strike.
- Data - Recipe, phase and strike

`displayCraft`

- Authority - Validate ingredients
- View - Select components
- Data - Recipe and item IDs

`displaySpriteBuilder`

- Authority - Keep edits local
- View - Preview layers
- Data - No shared edits
