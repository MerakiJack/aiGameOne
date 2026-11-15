# Iron Vanguard — Al-Qasr

A single-player, modern-military first-person shooter that runs in the browser, with two modes:

- **Extraction:** raid an abandoned desert town, scavenge supplies, take jobs from the survivors who live there, and get out alive. The survivors remember how you treat them and gossip with each other. Their dialogue can be written live by Claude.
- **Survival:** the original wave-defence mode. Hold the compound against waves of hostile soldiers that keep getting bigger and deadlier.

Built with [three.js](https://threejs.org) (vendored in `vendor/`). There's no build step and no asset files: every texture and sound is generated in code. The only server code is one optional serverless function for AI dialogue.

## Play

Open `index.html` in a desktop browser (Chrome, Edge or Firefox). It works straight from the file system, with scripted dialogue. AI dialogue needs the server function (see below).

If your browser blocks local files, serve the folder instead:

```sh
python3 -m http.server 8000
# then open http://localhost:8000
```

Pick **EXTRACTION** or **SURVIVAL**. Once you deploy, the mouse is captured for aiming. Press `Esc` to release it and pause.

### iPhone / iPad

The game has touch controls and can be installed as a full-screen web app. It must be served over HTTPS (for example on Vercel, see below):

1. Open the game's URL in Safari.
2. Tap **Share**, then **Add to Home Screen**.
3. Launch it from the new icon: it runs full screen with no browser bars, in landscape, and works offline after the first load.

Touch controls:

| Control | Action |
| --- | --- |
| Left side of the screen | Floating stick: drag to move; push it up past the ring to sprint |
| Right side of the screen | Drag to look |
| Aim at an enemy | Fires automatically after a short pause on target (hostiles only; the crosshair turns red) |
| Quick tap on the right side | Fire one shot at whatever you're aiming at. At a survivor who isn't hostile, the first tap asks you to tap again to confirm |
| **AIM** | Toggle aim down sights |
| Tap the ammo counter | Reload |
| **⇄** | Switch weapon |
| **JUMP** | Jump |
| **USE** | Talk to a survivor, search a crate, or resupply |
| **HEAL** / **STRIKE** | Appear when you have a medkit and are hurt, or an airstrike is ready |
| **II** | Pause |

If there's no sound, check that the phone's silent switch is off.

## Controls

| Key | Action |
| --- | --- |
| `W A S D` | Move |
| Mouse | Look / aim |
| Left mouse | Fire |
| Right mouse | Aim down sights |
| `Shift` | Sprint |
| `C` | Crouch (slide if pressed while sprinting) |
| `Space` | Jump |
| `R` | Reload |
| `1` `2` `3` / `Q` / wheel | Switch weapon |
| `G` | Throw frag grenade |
| `V` | Melee |
| `F` | Call in an airstrike at your crosshair (when earned) |
| `E` | Talk, search a crate, or resupply (Survival) |
| `H` | Use a medkit (Extraction) |
| `Esc` / `P` | Pause |

## Controller

Any controller the browser reports with the standard layout works (Xbox, PlayStation, Steam Deck, clip-on phone pads). Press a button and the game switches its prompts to controller buttons. Aim assist turns on by default while you use one.

| Input | Action | Input | Action |
|---|---|---|---|
| Left stick | Move (click to sprint) | Right stick | Look (click for melee) |
| RT | Fire | LT | Aim |
| A | Jump | B | Crouch / slide |
| X | Use; reload when there's nothing to use | Y | Switch weapon |
| RB | Grenade | LB | Airstrike |
| D-pad up | Medkit | D-pad down | Reload |
| Start | Pause | Back | Skip the tutorial |

In menus and conversations the d-pad or left stick moves a focus ring, A selects, and B goes back. The controller rumbles when you fire and when you're hit, where the browser supports it. Typing your own lines in AI dialogue still needs a keyboard; the quick replies work with a controller.

## Cheats

The main menu has a **CHEATS** row for testing. Cheats can only be set there, before a game starts. They can't be changed from the pause menu, the safehouse or between Survival waves.

- **GOD MODE:** hits still register on screen but do no damage. It is locked in when you press EXTRACTION or SURVIVAL and lasts until you return to the main menu. "GOD MODE" shows on the HUD. Abandoning a raid still works.
- **GIVE ALL UPGRADE MATERIALS:** tops your stash up to exactly what every remaining workshop upgrade costs. Pressing it twice adds nothing more.

## Extraction mode

Every raid takes place in a newly generated town (see **The town** below). You enter at one end of the main street. Scavenge crates, deal with the survivors, and reach one of the two green flares on the far side. Standing on a flare brings up **CALL FOR EXFIL** (`E` / USE). Once you call it, hold position for 15 seconds. Stepping off the flare aborts it, and you have to call again. Calling exfil gets noticed: a squad of raiders heads straight for you, with more and tougher ones later in the raid. Running across a flare without calling does nothing. Whatever you carry when you extract goes into your stash. If you die, your pack stays where you fell, and someone else may pick it up before your next raid.

**The survivors**

| | Who | Where to find them |
| --- | --- | --- |
| **Marlow** | Trader. Keeps a ledger of every favour and debt. Has a hidden supply cache he'll only reveal to someone he really trusts. | A shop with a **TRADING POST** sign over the door |
| **Ines** | Medic keeping the settler families alive. Generous to anyone who helps the sick. | A building with a **CLINIC** sign over the door |
| **Vex** | Boss of the Rust Dogs, a scavenger crew. Stops you at the warehouse: talk, pay, or fight. Picks up dead operators' gear. | A warehouse on the far side of town, with their dog-skull emblem painted on every wall |

Raiders patrol the streets and are hostile to everyone.

### The harbour, night raids and the way out

The **NEXT RAID** row on the safehouse screen chooses where and when you go.

- **Harbour** (opens after 2 extractions): a second district of cranes, container stacks and warehouses. Sable and her Dockers hold the harbour office. Crates here hold mostly fuel, radio parts, scrap and watches, and tougher raiders arrive sooner.
- **Night** (opens after 1 extraction): you carry a torch. Fewer raiders are out, but the first ones are Enforcers, tougher ones arrive two minutes sooner, and they see half as far. Crates hold more and rarer loot.

**The radio tower** stands in the harbour yard, and repairing it is how you finish the game:

| Stage | What it takes |
|---|---|
| 1. Transmitter | 4 Radio Parts |
| 2. Generator | 4 Fuel Cans |
| 3. Antenna | 8 Scrap and 2 Gold Watches |
| 4. Broadcast | Start it at the tower and stay within 14 m for 2 minutes while raiders converge every 18 seconds. Leaving pauses the clock. |
| 5. Evacuation | Reach a flare and call for exfil |

Parts are installed from your bag at the tower. When you deploy to the harbour, the parts the current stage needs are taken from your stash and carried with you, so dying on the way loses them. After the evacuation you get an ending screen and can keep playing the same world or start a new one.

### Your first raid

The first raid of a new world is guided. Marlow waits just inside the gate, and a box on screen walks you through five steps: walk to him, talk, search a crate he marks, deal with a single raider, and call for exfil. The town stays quiet until you've done the first four. Tap **SKIP** (or press `T`) to drop straight into a normal raid.

### How raiders fight

Raiders in the same fight work together:

- **Suppress:** the nearest one with eyes on you holds position and keeps firing, even at the cover you ducked behind.
- **Flank:** others run round to come at you from the side. The kill feed shows their callouts ("Flanking left!").
- **Fall back:** a badly hurt Raider or Enforcer breaks for cover once. Elites never do.
- **Flush you out:** stay in one spot for more than about 7 seconds in a fight and a grenade comes your way.
- **Push:** Elites advance while you reload.

Hits land harder too: raiders stagger and twist away from each shot (Enforcers less, Elites barely), headshots snap them back, gunfire echoes off the buildings, and big hits rock your camera away from the shooter.

### Jobs the survivors invent

Besides their standing jobs, each survivor can come up with new work. The game works out which jobs are possible right now from six building blocks, and what each pays. The survivor only chooses one, names it and explains why they want it. With AI dialogue the name, the pitch and how generous the pay is come from what that character remembers about you. Classic dialogue uses written lines.

| Job | What you do |
|---|---|
| Supply run | Bring the survivor specific items |
| Thin them out | Kill a number of raiders (sometimes Enforcers or Elites) in one raid |
| Listening post | Plant a device on the back wall of a rival's building, then report back. If one of the rival's people sees you, they remember it. |
| Lost shipment | Recover a sealed package from a marked crate deep in town |
| Cut off the head | Kill a marked raider lieutenant and his escort |
| Safe passage | One of the survivor's people follows you; call exfil with them beside you, alive |

You can hold one invented job per survivor. They last 3 days, show on the HUD and safehouse screen, and breaking one costs trust that other survivors hear about.

### Allies and bounties

- **Allies:** a survivor who trusts you enough can send one of their people with you for a raid (ask "Can you spare someone to watch my back?"). The ally follows you, shoots raiders and draws some of their fire. If they die, their boss remembers.
- **Bounties:** a survivor who distrusts you can put a price on your head, and anyone who comes to hate you does it between raids. For the next 3 raids, bounty hunters arrive about a minute in and come straight for you. Kill every hunter to break the contract, pay the survivor to call it off, or wait it out.

### A town that changes

Each group has a strength that follows what you do. Finished jobs and gifts build it up; robbing them or killing their guards wears it down. The safehouse screen shows where each group stands.

- **Settlers:** as they grow they take over the houses nearest the clinic, each with a SETTLERS sign, a settler at the door and supplies inside.
- **Traders:** Marlow hires guards and keeps better stock.
- **Rust Dogs:** more guards on the warehouse door.
- **Raiders:** more of them when nobody thins them out, fewer when you kill 5 or more in a raid. If Vex dies, raiders move into the warehouse.

### Voices

Survivors speak their lines aloud using the device's built-in voices, each with a different voice, pitch and pace. Speech is quieter while you're firing. Turn it off with **VOICES** on the main menu.

### Survival: an upgrade every wave

In Survival, clearing a wave grants one random upgrade for the rest of that run: body armour, running shoes, any weapon attachment, Mk II/III damage, or a new gun. A new gun (SMG or Marksman rifle) is an offer: press `E` / tap USE before the next wave starts to swap it for your main gun, or ignore it to keep yours. Once everything is maxed, you get a full ammo and frag refill instead. Survival upgrades are separate from your safehouse upgrades and reset every run.

### Workshop: upgrades from your loot

The safehouse screen has a **WORKSHOP** section where you spend stash items on permanent upgrades. Upgrades only apply in Extraction, and you keep them when you die. NEW WORLD resets them. Costs are in `UPGRADES` in `js/upgrades.js`.

| Group | Upgrade | Effect |
|---|---|---|
| Stash house | Workbench (2 levels) | Required for weapon upgrades. Level 2 unlocks Mk III guns and the Marksman rifle. |
| | Med cabinet (2) | Take 3, then 4, medkits into a raid (base 2) |
| | Radio room (2) | L1: the two richest crates are marked when a raid starts. L2: Enforcers and Elites always show on the minimap. |
| | Kitchen | Tick "eat before deploying" to spend 1 Canned Food for +25 max health that raid |
| | Generator | +1 Scrap in your stash every day |
| Player | Bigger backpack (2) | Bag holds 18, then 22 items (base 14) |
| | Body armour (2) | Max health 115, then 130 |
| | Running shoes (2) | Move and sprint 5%, then 10%, faster |
| | Secure pouch (2) | When you die, your 1 (then 2) most valuable items go home instead of into your lost pack |
| | Signal beacon (2) | Extraction takes 10 s, then 7 s (base 15 s) |
| Weapons | Red-dot sight | Carbine and SMG: dot sight instead of iron sights, tighter aim |
| | Extended magazines | +50% magazine size on every gun |
| | Compensator | Main gun: 30% less recoil |
| | Foregrip | Main gun and shotgun: less hip-fire spread, faster aiming |
| | Choke | Shotgun: tighter spread, longer range |
| | Gun upgrade (2) | Mk II / Mk III: +12% / +24% damage on every gun |
| | SMG | New main gun: 900 rpm, strong up close |
| | Marksman rifle | New main gun: scoped, semi-auto, 75 damage, two headshots drop an Elite |

Each attachment is visible on the gun. Once you own the SMG or Marksman rifle, choose your main gun under **LOADOUT**. The shotgun and pistol always come along.

### Raider tiers: the longer you stay, the harder it gets

Reinforcements arrive every minute or so. Who shows up depends on how long you've been in the raid:

| Tier | Arrives from | Look | Toughness | Drops |
|---|---|---|---|---|
| **Raider** | Start of the raid | Olive fatigues, open helmet | 100 HP | 40% chance of a pack with 1 item |
| **Enforcer** | About 2:30 | Grey urban kit, plate carrier, amber goggles | 150 HP, more accurate, hits harder, reacts faster | 75% chance of a pack with 2 items |
| **Elite** | About 5:00 | Black armour, pauldrons, glowing red visor, radio antenna | 220 HP, the most accurate and fastest | Always a pack with 3 items, weighted to rare loot |

A banner warns you when each tier first moves in. After that, a growing share of each wave is Enforcers and Elites. Tougher kills also score more and show their tier in the kill feed. Survival mode and the survivors don't use tiers. The timings are in `TIER_TIMES` in `js/raid.js`, and the stats are in `ENEMY_TIERS` in `js/enemies.js`.

## The town

The town is procedurally generated for every Extraction raid and every Survival game. It always sits inside the same 100 × 100 m walled compound.

- **Streets:** a main street runs from your entry wall to the far wall. It's joined by a cross street, a T-junction or a narrow alley, and a power line runs alongside it.
- **Buildings:** chosen from a kit of houses, sheds and warehouses, rotated so their doors face a street and spaced so there are always paths between them. Doors, windows, shutters, awnings and rooftop clutter are generated to match each building.
- **Factions:** the Rust Dogs always hold a warehouse on the far side of town, with their emblem on every outside wall and two guards at the door. Marlow and Ines move into a different house each raid, with their signs over whichever door their building has.
- **Cover and props:** containers (sometimes stacked), parked cars, jersey barriers, sandbag lines, crate stacks, ruined walls, a monument at some crossroads, palms, barrels, tires, burning barrels and rubble.
- **Loot:** crate spots come from the layout (building corners, behind containers, next to cars and ruins). What a crate holds depends on where it is:
  - **near the clinic:** medical supplies
  - **by cars:** fuel
  - **warehouses and yards:** scrap and radio parts
  - **houses:** food and valuables

  Crates deeper into town, closer to the raiders, hold more and rarer loot. Every raid still includes enough fuel, radio parts, antibiotics and food for the jobs.
- **Marlow's hidden cache** is tucked behind cover somewhere in each town. If he's told you about it, it's marked on your map.
- **A lost pack** turns up at the nearest reachable spot to where you fell, since the town has changed since then.

**Every map is checked before you play it:** the game builds the walking grid and makes sure you can reach every survivor, the cache, at least two extraction zones and enough loot spots from the entry point. If a map fails, the next seed is used.

**Seeds:** the stats bar (**SHOW STATS**) shows the map's seed. Add `?seed=1234` to the URL to play a specific map again, for example to report a bad layout.

**The Rust Dogs' checkpoint:** if you stand on Rust Dogs ground (within about 11 m of Vex) for 15 seconds without talking to him, they open fire. A countdown shows on screen. Once you've talked to Vex during a raid, the timer stops for good, and what you say decides how it goes.

**How they remember you**

- Everything you do to a survivor becomes a memory: finishing or abandoning a job, gifts, trades, theft they saw, opening fire on them.
- Between raids, memories spread along their relationships (Marlow and Ines are close; Marlow trades with Vex; Ines barely talks to Vex). Secondhand gossip counts for half.
- Each survivor has a trust score from -100 to 100 that unlocks or blocks jobs, trades and favours.
- The safehouse screen between raids shows each survivor's trust, recent memories and the private notes they've made about you.

**Who decides what**

The game owns every rule: items, prices, jobs, combat and what's possible right now. For each line of dialogue, the game builds the list of actions that are legal at that moment (for example, Marlow can only offer to reveal his cache once trust is 40 or more, and Vex can only sell your pack back if he has it). The AI writes what the character says and picks one action from that list. It can't invent items, change prices or bypass a rule:

1. The request's JSON schema only allows action ids from the list.
2. The browser checks the reply again before anything happens.
3. Changes to trust are capped per line and per conversation.

**Classic dialogue (no AI)**

Classic mode never calls the AI. Instead of typing, you pick from preset replies, and every line is written in advance. Both the replies on offer and the answers branch on the game state:

- **First meeting or not:** survivors introduce themselves the first time, then greet you according to how much they trust you (five tiers).
- **Grudges:** if they saw you wrong them, they confront you, and you can apologise. If they only heard gossip, they ask for your side, and you can deny it (believed only if they already trust you) or own up to it. Either way, your answer becomes a new memory.
- **Situation:** Vex's checkpoint (ask to pass, pay or refuse the toll, or threaten him, which only works if he respects you or you've been killing raiders), your lost pack, jobs, trades you can afford, Ines patching you up when you're hurt, and Marlow's cache once he trusts you.

Classic mode uses the same list of allowed actions as AI mode, so the rules are identical.

**Which mode you get**

- If the server has no `ANTHROPIC_API_KEY` (for example, a Vercel deploy without the variable, or opening the game as a file), the game uses Classic dialogue and never sends a request to the AI.
- If a key is set, AI dialogue is the default. The **DIALOGUE** button in the safehouse switches between AI and Classic, and your choice is remembered on that device.
- In AI mode, if the server stops responding, typed lines are answered by a small scripted fallback.

## AI dialogue setup (Vercel)

`api/npc.js` is a Vercel serverless function that calls Claude with the [Anthropic TypeScript SDK](https://github.com/anthropics/anthropic-sdk-typescript). Character personalities live in `api/_personas.js` on the server, so players can't edit them from the browser.

1. Import the repo into Vercel: **Framework Preset: Other**, no build command, root directory `./`.
2. In **Settings → Environment Variables**, add `ANTHROPIC_API_KEY`. Without it, the game runs in Classic dialogue mode.
3. Optional variables:
   - `GAME_ACCESS_CODE`: players must enter this code in the safehouse before AI dialogue works. Set it so strangers who find your URL can't spend your API credits.
   - `NPC_MODEL`: defaults to `claude-opus-5-5`.
   - `NPC_EFFORT`: `low` (default), `medium` or `high`.
4. Redeploy. The safehouse screen shows **AI DIALOGUE ONLINE** when it's working.

Each line of dialogue is one API request. Requests use server-side refusal fallbacks (`fallbacks: "default"`), so if the model declines a line, the API retries it on a fallback model.

## Features

- **Gunplay:** aim-down-sights zoom with a red-dot optic and iron sights, recoil that partly recovers, spread that blooms as you fire, muzzle flash, tracers, bullet holes, impact dust and sparks.
- **Weapons:**
  - AR-7 Carbine: full-auto rifle.
  - M12 Breacher: pump shotgun that reloads one shell at a time, and firing interrupts the reload.
  - P9 Sidearm: semi-auto pistol.
  - Frag grenades and a melee strike.
- **Movement:** sprint (with a short delay before you can fire after sprinting), crouch, slide, jump, head bob and landing dip.
- **Health:** health regenerates after a few seconds out of fire. The screen turns red and loses colour as you take damage, and a heartbeat plays at low health. Directional indicators show where you're being hit from, and a warning appears when a grenade lands nearby.
- **Enemy AI:**
  - Enemies find routes with A* pathfinding over a navigation grid, hunt you down and react to gunfire.
  - In a fight they strafe, advance, fall back and crouch behind cover, and fire in bursts with a reaction delay.
  - They throw grenades when you hide, and their accuracy drops while you move, sprint or slide.
  - A headshot knocks their helmet off.
- **Waves:** each wave has more enemies, who are more accurate and react faster. Clearing a wave earns bonus points and grenades.
- **Kill streaks:** every 3 kills in a streak gives you a UAV, which shows every enemy on the minimap for 30 seconds. Every 6 gives you an airstrike. The streak resets if your health drops below 30.
- **HUD:**
  - Minimap that turns with you. Enemies appear on it when they fire.
  - Killfeed, score popups and hitmarkers (red on a kill).
  - Ammo and grenade counters, plus low-ammo and reload prompts.
- **Pickups:** dead enemies may drop ammo. The crate at spawn refills all ammo and grenades, then needs 45 seconds to recharge.

## Debug stats

Tick **SHOW STATS** in the main menu to show a readout across the top of the screen:

- **FPS:** frames per second, coloured green at 50+, yellow at 30–49, red below 30
- **MS:** average and worst frame time (ms) over the last half second
- **RES:** the canvas size in real pixels, after automatic resolution scaling
- **SCALE:** the current automatic resolution scale
- **DPR:** the pixel ratio in use
- **CALLS / TRIS:** draw calls and triangles per frame, including shadows and the first-person weapon
- **CAPPED:** shown when lowering resolution didn't speed frames up, which means something else is limiting the frame rate (on iPhone, usually Low Power Mode)

The setting is saved on the device.

## Aim assist

A light aim assist helps you stay on target. It's on by default on phones and tablets and off for mouse; switch it under **AIM ASSIST** in the main menu.

- Look sensitivity eases off slightly while the crosshair is over an enemy.
- While you move, turn, fire or aim down sights, the view drifts gently toward the enemy nearest the crosshair.
- Aiming down sights gives a brief, slightly stronger nudge.

It only works on hostile enemies you can see: never through walls, and never toward survivors who aren't fighting you.

## Graphics

Everything is still generated in code. At startup the game also builds:

- **Surfaces:** every material has a colour map, a normal map and a roughness map generated together at up to 1024 px (`js/textures.js`): rippled sand with stones, stucco with cracks and patches fallen away to brick, cast concrete with pores and form seams, cracked asphalt, planked wood, corrugated container steel with rust, burlap sandbags, palm bark, cloth and gunmetal. Phones use half the resolution. Generating them takes roughly a second at startup.
- **Post-processing** (`js/post.js`): the frame is drawn into an HDR, multisampled target, then gets ambient occlusion from the depth buffer (skipped on phones), bloom from the bright parts (the sun, flames, tracers, muzzle flashes), tone mapping, a mild film grade tinted per time of day, a vignette and fine grain. Devices that can't render to float textures skip all of this and draw straight to the screen.
- **Sky lighting:** ambient light and reflections taken from the sky, so shade is lit by the sky and the ground's bounce light, and metal has a sheen.
- **Contact shadows:** soft darkening on the ground around walls, containers, cars and barriers.
- **Sharper sun shadows:** during play, the shadow map covers only the area around you, which roughly doubles shadow detail at the same cost.
- **Scattered detail:** instanced rocks, and rubble along the base of walls.
- **Props:** palm trees, power poles with sagging wires, oil barrels, tire stacks and rubble piles (`js/props.js`). Each kind is merged into a single mesh, and the solid ones have collision.
- **Characters and weapon:** soldiers and survivors are built from rounded parts (helmets, vests with pouches, packs, knee pads) and sway slightly as they walk. The first-person rifle has a railed handguard, a muzzle brake, a curved magazine and a proper stock. Weapons, gear and gloves use soft-edged parts with worn steel, polymer and cloth materials that reflect the sky.
- **Sky and haze:** a sun disc bright enough to bloom with a glow around it, drifting clouds lit from the sun's side, stars at night, a dusty band along the horizon, and exponential fog, so distance fades into the air.
- **Weathering:** walls fade unevenly, carry rain streaks and collect dust around the base. It's placed in world space in the shader, so no two stretches of wall match.
- **Less visible tiling:** ground, roads and dunes blend their texture at two scales with a slow large-scale variation.
- **Dust in the air:** a few sunlit motes drift around the player.
- **Colour:** AgX tone mapping, which handles bright sun and highlights more naturally than ACES. Smoke and dust take the colour of the light they hang in.
- **Bevelled edges:** walls, crates, barriers, sandbags and containers have chamfered edges that catch the light instead of hard 90° corners.
- **Building detail:** trim around every door and window, painted shutters, striped cloth awnings, rooftop water tanks, AC units and satellite dishes, a TRADING POST sign over Marlow's door, a CLINIC sign for Ines, and Rust Dogs graffiti on the warehouse. Cars have a proper silhouette with glass, bumpers and lights.
- **Wind and life:** palms sway and their fronds flutter, awnings flap, cloud shadows drift across the ground and walls, sand blows along the ground, dust devils wander through, birds circle overhead, and burning barrels give off flames and smoke.
- **Time of day:** each raid is randomly morning, midday, golden hour or a dusty overcast day, with its own sun angle and colour, sky, haze, cloud cover and sky lighting. The banner at the start of the raid names it. Survival is always midday.
- **Ground:** gentle terrain rolls beyond the walls, soft sand drifts pile against wall bases, and roads carry tire tracks with oil stains under parked cars, and their ragged edges fade into the sand.

Frame rate is protected automatically: if frames take longer than about 22 ms, the render resolution steps down (to as low as 60%), and it steps back up after a few seconds of headroom. Each step down is a trial: if frames don't actually get faster, the step is undone. After two trials that don't help, the game treats the frame rate as capped and keeps full resolution. This happens, for example, when an iPhone's Low Power Mode limits web pages to 30 fps. The stats bar then shows **CAPPED**. The rocks and rubble don't cast shadows (that was their main cost), and phones and tablets get fewer of them.

## Project layout

```
index.html        page, HUD markup, menus
style.css         HUD and menu styling
js/util.js        math helpers, ray/box intersection, procedural textures
js/audio.js       synthesized sound effects (Web Audio)
js/mapgen.js      procedural town generator (seeded): streets, buildings, factions, cover, loot spots
js/textures.js    procedural colour, normal and roughness maps for every surface
js/level.js       builds a generated map (plus the static ground/walls/horizon), colliders, navigation grid + A*
js/effects.js     particles, decals, tracers, explosions
js/graphics.js    sky lighting, time of day, contact shadows, scattered detail, weathering and anti-tiling shaders, dust, resolution scaling
js/post.js        HDR render target, ambient occlusion, bloom, tone mapping and film grade
js/props.js       palm trees, power lines, barrels, tires, rubble piles
js/weapons.js     weapon stats, first-person viewmodels, firing/reload logic
js/enemies.js     soldier model and AI (raiders patrol in Extraction)
js/world.js       Extraction rules and saved world: items, jobs, trades, memories, gossip, allowed AI actions
js/survivors.js   talkable survivors, loot crates, extraction zones
js/upgrades.js    workshop upgrades: costs, effects and the safehouse WORKSHOP section
js/squad.js       squad tactics: suppress, flank, fall back, grenades for campers
js/tutorial.js    guided first raid
js/endgame.js     the radio tower: repair stages, broadcast defence, evacuation ending
js/missions.js    invented jobs, allies, bounties and faction strength
js/voice.js       spoken survivor lines (browser speech synthesis)
js/raid.js        one raid (spawning, looting, theft, checkpoint, extract/death) and the safehouse screen
js/dialogue.js    conversation UI, AI client, scripted fallback for typed lines
js/classic.js     Classic (no-AI) dialogue: preset choices and branching lines
api/npc.js        Vercel function: asks Claude for a line + one allowed action
api/_personas.js  survivor personalities (server-only)
js/gamepad.js     controller support (Gamepad API) and menu focus
js/touch.js       touch controls (stick, look, buttons) for phones and tablets
js/game.js        input, player controller, HUD, waves, streaks, main loop
manifest.webmanifest, sw.js, icons/   home-screen web app + offline cache
vendor/           three.js r160 (MIT)
```

Extraction rules (items, jobs, trades, survivors, gossip links) live at the top of `js/world.js`. Weapon stats live in the `WEAPONS` table at the top of `js/weapons.js`. Wave scaling is set in `startWave()` in `js/game.js`.
