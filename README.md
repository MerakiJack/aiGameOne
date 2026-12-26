# Iron Vanguard — Al-Qasr

A modern-military first-person shooter that runs in the browser: an extraction shooter in a desert city whose people remember what you did.

- **Extraction:** raid one of three districts of Al-Qasr, scavenge supplies, take jobs from the survivors who live there, and get out alive. The survivors remember how you treat them and gossip with each other. Their dialogue can be written live by Claude, or it falls back to written lines.
- **Survival:** hold the compound against waves that bring tougher raiders, specialists, and a warlord every fifth wave.
- **Daily raid:** the same town and the same kit for everyone, once a day, with a score and a leaderboard.
- **Co-op:** a second player can join your raid or your Survival run, browser to browser.

Built with [three.js](https://threejs.org) (vendored in `vendor/`). There's no build step: every texture and sound is generated in code, and the 3D models (guns, people, props) are made in Blender and packed into one script, `js/modeldata.js`. The server side is three small optional serverless functions (AI dialogue, leaderboard, co-op room codes); the game runs without them.

## Play

The game is plain ES modules, so it needs to be served over HTTP (browsers don't load modules from `file://`):

```sh
python3 -m http.server 8000
# then open http://localhost:8000
```

That gives you the whole game with written dialogue. AI dialogue, the leaderboard and co-op room codes need the server functions (see [Server setup](#server-setup-vercel)): run `npm install` and `npm run dev` (Vercel's dev server), or deploy to Vercel.

To play straight from disk with no server at all, build the single-file package: `npm run package`, then open `dist/itch/index.html`.

Pick **EXTRACTION**, **SURVIVAL**, **DAILY RAID** or **CO-OP**. Once you deploy, the mouse is captured for aiming. Press `Esc` to release it and pause. There is a [landing page](landing/index.html) at `/landing/`.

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
| **HEAL** / **STRIKE** / **DRONE** | Appear when you have a medkit and are hurt, an airstrike is ready, or your recon drone is charged |
| **NADE** / **⟳** | Throw a grenade / change the grenade type |
| **KNIFE** | Melee, or a silent takedown from behind |
| **DUCK** | Crouch (slide while sprinting) |
| **◁** / **▷** | Lean left / right |
| Tap the minimap | Full map (tap it to place a ping) |
| Tap the bag counter | Inventory |
| **II** | Pause |

If there's no sound, check that the phone's silent switch is off.

## Controls

Every key can be rebound in **SETTINGS → CONTROLS**. These are the defaults.

| Key | Action |
| --- | --- |
| `W A S D` | Move |
| Mouse | Look / aim |
| Left mouse | Fire |
| Right mouse | Aim down sights (hold, or toggle in Settings) |
| Unbound | **Fire (key)** and **Aim (key)**: optional keys that do what the mouse buttons do |
| `Shift` | Sprint |
| `C` | Crouch (slide if pressed while sprinting) |
| `Space` | Jump; vault low cover or pull yourself up a ledge when you're against one |
| Walk into a ladder | Climb it (look down to descend) |
| `Z` / `X` | Lean left / right |
| `R` | Reload |
| `Y` | Inspect your weapon |
| `1` `2` `3` / `Q` / wheel | Switch weapon (one per scroll; the wheel can be turned off in Settings) |
| `G` | Throw a grenade |
| `B` | Change grenade type (frag, smoke, flash) |
| `V` | Melee. From behind, on a raider who hasn't noticed you, it's a silent takedown |
| `F` | Call in an airstrike at your crosshair (when earned) |
| `E` | Talk, search a crate, pick up a dropped gun, or resupply (Survival) |
| `H` | Use a medkit (Extraction) |
| `N` | Field upgrade: the recon drone (operator skill) |
| `J` | Fit an armour plate (Extraction) |
| `Tab` | Inventory: use or drop what's in your bag |
| `M` | Full map. Click it to place a ping |
| `Esc` / `P` | Pause (Settings are reachable from the pause menu) |

### Trackpads

On a laptop trackpad, open **SETTINGS → CONTROLS** and press **APPLY PRESET** next to **TRACKPAD**. It puts aim on Left Alt (Option on a Mac) as a toggle and stops scrolling from switching weapon; use `1` `2` `3` or `Q` instead. Fire stays on click: press the pad down rather than tapping, because a tap can't be held for automatic fire. You can also bind **Fire (key)** and **Aim (key)** to any keys yourself.

## Controller

Any controller the browser reports with the standard layout works (Xbox, PlayStation, Steam Deck, clip-on phone pads). Press a button and the game switches its prompts to controller buttons. Aim assist turns on by default while you use one.

| Input | Action | Input | Action |
|---|---|---|---|
| Left stick | Move (click to sprint) | Right stick | Look (click for melee) |
| RT | Fire | LT | Aim |
| A | Jump / climb over | B | Crouch / slide |
| X | Use; reload when there's nothing to use | Y | Switch weapon |
| RB | Grenade | LB | Airstrike (the recon drone when no airstrike is ready) |
| D-pad up | Medkit | D-pad down | Reload |
| D-pad left | Change grenade type | D-pad right | Map |
| Start | Pause | Back | Skip the tutorial |

Every button can be reassigned in **SETTINGS → CONTROLS**.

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

Cover and aim:

- **Cover counts.** Every shot that would hit you is checked against your head, chest and hips. Whatever the cover hides is safe, and the round sparks off the cover instead. Crouched, your eyes are below a sandbag line, so ducking behind one hides you completely. Standing behind it, only your head and chest can be hit.
- **Aim settles.** A raider's first shots after he spots you go wide. Over about a second and a half of keeping you in sight he gets steady, and breaking line of sight resets it. Peek, shoot, duck, and move.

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

### Operator skills, MIA and the field economy

Beside the XP perks there's a second, bigger tree: the **operator**. It's earned differently and it can be lost.

- **One skill point per extraction.** Kills and loot don't count; getting out alive does. Worlds that already had extractions start with that many points waiting.
- **Five branches of four**, each ending in a capstone. Learn them in order within a branch.

| Branch | Skills |
|---|---|
| Point man | Bandolier (+50% reserve ammo, an extra frag) → Hardline (UAV every 2 kills, airstrike every 5) → Bloodlust (+15 health per kill) → **Overkill** (+15% damage) |
| Ghost | Soft step (raiders notice you 25% slower) → Cold-blooded (the exfil flare draws less, less often) → Executioner (takedowns pay $250 and a frag) → **Ghost** (crouched, unnoticeable beyond 12 m; silent running) |
| Field medic | Tough (+15 health) → Plate carrier (90-point plates, 150 armour) → Self-revive (deploy with a kit) → **Combat medic** (regen twice as fast and soon; revive on full health) |
| Quartermaster | Deep pockets (+3 bag) → Cash flow (+50% cash) → Connections (buy stations 30% off) → **Loot magnet** (40% chance of an extra item per crate; the pouch keeps one more) |
| Field ops | Recon drone (field upgrade: raiders within 45 m on the minimap) → Quick exfil (35% faster) → Supply drone (the drone tops up ammo) → **Overwatch** (half the cooldown; marks crates) |

**MIA.** When you die, every operator skill you had goes missing with your dog tags. You play without them (your XP perks still work) until you get them back:

- **Recover the tags:** they're marked on the map where you fell. Pick them up and extract with them and everything comes back. Die on the way and they drop again where you fell this time.
- **Pay the ransom** at the safehouse: $300 plus $250 per skill, and 50% more each extra time you've been lost before recovering.

New points earned while MIA can go into other skills. Permadeath worlds don't use MIA: the world ends instead.

**Cash.** Kills ($60 / $140 / $260 by tier, more for specialists and warlords), crates and contracts pay cash during a raid. It's banked when you extract and lost if you die. Every extraction in a row adds 10% to the cash you make (up to +50%); dying resets the streak.

- **Buy stations** (one by the gate, one mid-town, `$` on the map): armour plates, medkits, keys, an ammo resupply, a self-revive kit, a UAV, an airstrike, or a private exfil that lands beside the station.
- **Contract phones** (two per raid, `☎` on the map): take one field contract at a time. **Hunt squad** (kill three marked raiders, $1,200), **Secure intel** (hold an uplink for 30 s while raiders come, $1,500), **Supply cache** (open a marked cache, $800), **Most Wanted** (every raider in town is sent at you for 2 minutes, $2,500).
- **Self-revive:** a killing blow with a kit puts you down instead. You can crawl but not shoot, and you're back up after 4 seconds unless they finish you.
- **The broker** at the safehouse buys stash items for cash and packs gear for your next raid (a self-revive kit, plates, keys, a UAV on arrival).

The code is in `js/operator.js`; the costs and contract payouts are the tables at its top.

### Missions, the armory, modifiers, mercs and rogue squads

The **front line** sections of the safehouse give a single-player run longer goals.

**Missions** come in three tiers of five. Only the current tier counts, and finishing it pays out and opens the next:

| Tier | Missions | Reward |
|---|---|---|
| Recruit | 10 headshot kills · 2 field contracts · 5 shotgun kills · extract with $1,500+ raid cash · extract with a modifier on | $2,500 and an operator point |
| Veteran | 8 Enforcer/Elite kills · 3 rogue operators · extract with a merc alive · a gun to level 3 · extract from a night raid | $5,000, an operator point, a second insurance slot |
| Elite | a high-value target · survive Most Wanted · extract holding contraband · wipe a rogue squad · extract with 3 modifiers on | $10,000, two operator points, a free merc on every raid |

**Gun levels.** Every gun levels up with its own kills (10, 25, 50, 90): Tuned (10% less recoil) → Extended (+20% magazine) → Match barrel (+8% damage) → Mastered (15% faster reload and aim, and a ★ on its name). Levels apply at once, mid-raid.

**Contraband and insurance.** Any gun you take off a dead specialist or warlord and carry out goes into your **armory**. Choose one with **TAKE IN** to deploy with it as your main gun. Die with it and it's gone, unless it's **insured** ($1,000 and one contraband copy per slot). An insured gun is always yours, but after a death it's back only after two raids.

**Raid modifiers** are opt-in and stack. Each pays extra cash (and half that in extra XP):

| Modifier | What it does | Bonus |
|---|---|---|
| Radiation storm | From 7:00 anywhere but an exfil flare burns 4 health a second | +40% |
| Blackout | Always night, and no minimap | +35% |
| High-value target | A triple-health Elite with an escort roams town; his marked pack has a one-of-a-kind item, and he's worth $2,000 | +25% |
| Hardened | Enforcers and Elites arrive two and a half minutes sooner | +30% |
| Contested | Two rogue squads instead of the usual chance of one | +35% |

**Mercs.** Hire one at the safehouse ($1,200, one raid) and he follows you and shoots anything that shoots at you. Nobody in town minds if he dies or catches a stray round.

**Rogue operators.** From day 3 there's often a rival squad of three (Enforcer or Elite, plated) working the town. They go from crate to crate emptying them into their packs, and they fight you on sight. Each one you drop leaves a pack with a share of what they took, an armour plate and $400.

The code is in `js/frontline.js`; the mission list, gun levels and modifiers are tables at its top.

### Nemeses: raiders who remember you

Some raiders get a name.

- **How they're made:** the raider who kills you becomes a nemesis, and so does the raider you hurt worst (40% of his health or more) and left standing when you extract. The death or after-action report tells you who he is now.
- **What they learn:** each nemesis picks up a counter to how you fought him, and adds another every time he survives a fight with you.

| Counter | Learned when | Effect |
|---|---|---|
| Hunter | He killed you | Every so often he heads straight for wherever you are |
| Heavy helmet | You shot him in the head | Headshots do 45% less |
| Closes in | You hit him from over 25 m | Much faster on his feet |
| Marksman | You fought him inside 10 m | Shoots a lot straighter |
| Grenadier | You hit him from a rooftop | Throws grenades far more often |
| Plated | You hit him anywhere else | Body shots do 30% less |
| Tough | Nothing new to learn | +25% health |

- **They come back:** a nemesis who killed you is waiting in that district on your next raid there. The others turn up some of the time, more often the higher their rank. Each arrives 35–80 seconds in with an escort, announces himself over the radio, and has his name, rank and counters over his head.
- **They rise:** Marked → Sergeant → Lieutenant → Captain. They rank up by surviving you, killing you, or (one in three, at most every three days) being left alone. Rank makes them tougher and brings Enforcer or Elite kit and a second escort.
- **Killing one** ends him for good: cash ($400, plus $400 per rank and $300 per time he killed you), XP, and his marked pack. The town hears about it.
- **The town talks:** survivors you've met pick up the gossip, and it goes into the news and the Radio Al-Qasr bulletin.
- **The NEMESES board** at the safehouse lists who's out there, by district and warlord, with their record, their counters and what they'll say when they show up.

At most six are alive at once. When a seventh appears, the weakest is "found dead, settled by his own side".

**With or without AI.** Every rule above is the same either way. With AI dialogue off, a nemesis's lines are written ones assembled from his own record. With it on, Claude rewrites his intro, kill and last-words lines from that same record. This happens between raids, when the safehouse opens, so a fight never waits on the network. A new event in his record makes the old lines stale, and the written ones are used until Claude's new ones arrive. The board marks Claude's lines. The code is in `js/nemesis.js`.

### Raider tiers: the longer you stay, the harder it gets

Reinforcements arrive every minute or so. Who shows up depends on how long you've been in the raid:

| Tier | Arrives from | Look | Toughness | Drops |
|---|---|---|---|---|
| **Raider** | Start of the raid | Olive fatigues, open helmet | 100 HP | 40% chance of a pack with 1 item |
| **Enforcer** | About 2:30 | Grey urban kit, plate carrier, amber goggles | 150 HP, more accurate, hits harder, reacts faster | 75% chance of a pack with 2 items |
| **Elite** | About 5:00 | Black armour, pauldrons, glowing red visor, radio antenna | 220 HP, the most accurate and fastest | Always a pack with 3 items, weighted to rare loot |

A banner warns you when each tier first moves in. After that, a growing share of each wave is Enforcers and Elites. Tougher kills also score more and show their tier in the kill feed. Survival mode and the survivors don't use tiers. The timings are in `TIER_TIMES` in `js/raid.js`, and the stats are in `ENEMY_TIERS` in `js/enemies.js`.

## What else is in the city

### Settings, difficulty and accessibility

**SETTINGS** is on the main menu and the pause menu.

- **Game:** difficulty (Recruit, Veteran, Hardcore: damage taken, raider accuracy, health regeneration, loot and XP), aim toggle, hold-to-crouch.
- **Controls:** rebind every key and controller button; sensitivity; invert Y.
- **Audio:** separate master, music, effects and voice volumes.
- **Video:** field of view and a graphics preset (Auto, Low, Medium, High).
- **Accessibility:** colourblind-safe HUD colours, subtitle size, reduced camera shake, reduced flashes.

### Three districts

The **town**, the **harbour** and the **refinery** are separate raids chosen at the safehouse, each generated from a seed. The refinery (storage tanks, pipe racks, a flare stack, and a lot of fuel) belongs to the Stillmen and their foreman, Okoro. Buildings have stairs and ladders now, and the rooftops hold stashes and snipers.

### Guns and gear

- Seven guns, each with its own sound and reload: carbine, pump shotgun, sidearm, SMG, marksman rifle, the bolt-action **L96 Longbow** and the belt-fed **M60 "Hog"**.
- A **suppressor** (workshop upgrade W6): raiders only hear a shot within 11 m instead of 45 m.
- **Frag, smoke and flash** grenades. Smoke blocks sight for both sides; a flash blinds whoever is looking at it, including you.
- **Fuel drums explode** and set off their neighbours; wooden crates and thin cover break under fire.
- **Armour plates** soak part of each hit until they crack.

### Who you're fighting

- **Specialists:** rooftop snipers (watch for the glint), rushers who close fast, armoured heavies with machine guns, and riot shields that have to be flanked. The Rust Dogs keep attack dogs.
- **A warlord in each district:** the Butcher (town), Captain Moroz (harbour), the Foreman (refinery). Each has a health bar, a fighting style, and something worth taking.
- **Stealth:** raiders notice you gradually (a detection meter shows who is close to spotting you), investigate noises, and shout before they open fire. Crouching, a suppressor and staying out of sight keep a raid quiet.
- **Callouts:** raiders speak, and you hear where from: reloading, flanking, grenade out, man down.

### Things that happen mid-raid

- **Sandstorms** roll in with a warning. Visibility collapses for everyone, raiders included.
- **Events:** a supply drop that both sides race for, a firefight between raiders and a faction you can join, a convoy moving a strongbox across town, a captive to cut loose.

### Loot, inventory and map

- **Searching takes time.** Opening a crate, a body's pack or a dropped bag brings up the loot screen, and the raid keeps running behind it. Items turn up one at a time: 0.5 s for scrap, up to 1.4 s for the valuable finds. Your own dropped bags and your lost pack show everything at once, and a container you've already searched stays searched.
- **Choose what you carry.** On the loot screen, **TAKE** moves one item into your bag and **TAKE ALL** (`Space`) takes everything found so far, most valuable first, until the bag is full. **LEAVE** puts an item from your bag into the container, so when you're full you can leave your cheapest things and take the better loot. `E`, `Tab` or `Esc` closes it. Moving away or going down closes it too. A container only pays its XP and cash the first time you take something from it.
- Rarer finds: weapon parts, attachment kits that skip the workbench, armour plates, **rusted keys** for strongboxes and the locked storeroom, and four one-of-a-kind items that particular survivors want.
- `Tab` opens the **inventory**: eat, patch up, fit a plate, or drop things for later.
- `M` opens the **full map** with everything you've discovered; click to place a ping that shows in the world.
- Extracting shows an **after-action report**: loot value, kills, accuracy, time, XP, and what the city made of it.

### Progression

- **Operator skills:** a second, 20-skill tree earned one point per extraction, lost (MIA) when you die until you recover your dog tags or pay the ransom. See [Operator skills](#operator-skills-mia-and-the-field-economy).
- **Missions, gun levels, contraband, modifiers, mercs and rogue squads:** see [Missions, the armory…](#missions-the-armory-modifiers-mercs-and-rogue-squads).
- **Nemeses:** raiders who kill you or get away earn a name, learn counters and climb the ranks. See [Nemeses](#nemeses-raiders-who-remember-you).
- **XP and perks:** kills, jobs and extractions earn XP; each level gives a point for the perk tree at the safehouse (faster hands, steadier aim, a bigger bag, a second wind…).
- **Contracts:** three daily and one weekly challenge, each paying XP and scrap.
- **Achievements and records** are on the main menu under **RECORDS**.

### People

- Four more survivors: **Tamsin** (a gunsmith with a workshop), **Haddad** (the well-keeper, who knows where the warlord is), **Okoro** (the refinery foreman) and **Juno** (a medic's apprentice).
- **Juno can be recruited.** Once she trusts you she comes on raids, fights, levels up, and remembers how each one went.
- **Overheard conversations:** stand near two survivors and they talk about what the world actually remembers, including you.
- **Radio Al-Qasr:** a bulletin at the safehouse after every raid, written by Claude from the day's real events when AI dialogue is on.
- With AI dialogue on, lines **stream in as they're written**, and you can **speak** your side with the microphone button (where the browser supports speech recognition).

### Factions and endings

Pledge to a faction at the safehouse and your standing with its rivals shifts. Wars between factions are fought between raids, with or without your help. The story can end four ways: the evacuation from the radio tower, a convoy out with the Stillmen, taking the city with the Rust Dogs, or holding it with the settlers.

### Saves, New Game+ and permadeath

- **Three save slots** (main menu → **SAVES**), each a separate world with its own difficulty. Worlds can be exported to a text file and imported again.
- **Permadeath** is a per-world option: one death ends the world.
- After an ending, **New Game+** restarts the story with your upgrades, XP and perks, harder raiders, and optional mutators (glass cannon, no regeneration, elite city, scarce loot, hunted, thick fog).

### Daily raid

One fixed town a day, the same for every player, with a standard loadout so only the run counts. Your world is untouched. The score is loot value plus kills, headshots, silent takedowns and speed. With a store configured on the server (see below) scores go on a daily leaderboard; scores are reported by the browser, so treat the board as friendly rather than cheat-proof.

### Co-op

**CO-OP** on the main menu connects two browsers directly (WebRTC). The host creates an invite; the guest joins with a five-letter room code when the server has a store configured, or by pasting the host's invite text and sending a reply code back when it doesn't. The host's game is the real one: the guest sees the same town, raiders and loot, shares the fight, and each player carries their own bag. The host talks to survivors and calls the exfil; be on the flare when it lands, and what the guest carried out goes into the host's stash. Most home networks connect; some strict or mobile networks can't without a relay server, which this doesn't include.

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

## Server setup (Vercel)

Three serverless functions live in `api/`. All are optional.

- `api/npc.js` asks Claude for a survivor's next line and one allowed action, using the [Anthropic TypeScript SDK](https://github.com/anthropics/anthropic-sdk-typescript). Character personalities live in `api/_personas.js` on the server, so players can't read or change them. It also writes the radio bulletin and the nemeses' radio lines.
- `api/leaderboard.js` keeps the daily raid's top scores.
- `api/signal.js` holds co-op room codes for a few minutes so two players can find each other.

1. Import the repo into Vercel: **Framework Preset: Other**, no build command, root directory `./`.
2. In **Settings → Environment Variables**, add `ANTHROPIC_API_KEY`. Without it, the game runs in Classic dialogue mode.
3. Optional variables:

| Variable | What it does |
| --- | --- |
| `GAME_ACCESS_CODE` | Players must enter this code in the safehouse before AI dialogue works. Set it so strangers who find your URL can't spend your API credits. |
| `NPC_MODEL` | Defaults to `claude-opus-5-5`. |
| `NPC_EFFORT` | `low` (default), `medium` or `high`. |
| `NPC_RATE_PER_MIN`, `NPC_RATE_PER_DAY` | Requests allowed per IP address. Defaults: 30 a minute, 600 a day. |
| `NPC_DAILY_BUDGET_USD` | A daily spend cap. When the day's estimated cost reaches it, dialogue falls back to Classic until midnight UTC. Unset means no cap. |
| `NPC_PRICE_IN`, `NPC_PRICE_OUT` | Dollars per million tokens, used for that estimate, if you run a model whose price isn't built in. |
| `KV_REST_API_URL` + `KV_REST_API_TOKEN` (or `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN`) | A Redis store (Vercel KV or Upstash). With it, rate limits and the spend cap hold across every server instance, and the leaderboard and co-op room codes are switched on. Without it, limits are kept per instance in memory (best effort) and those two features are off. |

4. Redeploy. The safehouse screen shows **AI DIALOGUE ONLINE** when it's working.

Each line of dialogue is one API request, streamed to the browser as it's written. Requests use server-side refusal fallbacks (`fallbacks: "default"`), so if the model declines a line, the API retries it on a fallback model. Whatever the model returns is checked against the list of actions the game allowed for that moment before anything happens.

## Features

- **Gunplay:** aim-down-sights zoom with a red-dot optic and iron sights, recoil that partly recovers, spread that blooms as you fire, muzzle flash, tracers, bullet holes, impact dust and sparks.
- **Weapons:**
  - AR-7 Carbine: full-auto rifle.
  - M12 Breacher: pump shotgun that reloads one shell at a time, and firing interrupts the reload.
  - P9 Sidearm: semi-auto pistol.
  - SMG and marksman rifle (workshop), the bolt-action L96 Longbow and the belt-fed M60 "Hog".
  - Frag, smoke and flash grenades, and a melee strike that is a silent takedown from behind.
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

## Testing

```sh
npm install
npx playwright install chromium   # once
npm test                          # everything (about 3 minutes)
npm run test:quick                # the server functions and the build checks only
npm run lint
```

The game is tested in a real headless Chromium. Most suites run the simulation without drawing it (`?norender`), which keeps them fast on machines with no GPU.

| Suite | What it covers |
| --- | --- |
| `tests/build.test.mjs` | Module load order, the offline file list, element ids, and that the itch.io package boots (served and from disk) |
| `tests/api.test.mjs` | The server functions against stand-ins for the Messages API and Redis: streaming, validation, rate limits, spend cap, leaderboard, signalling |
| `tests/smoke.test.mjs` | Boot, a minute of Survival, a full raid and extraction |
| `tests/rules.test.mjs` | Thirty map seeds across the three districts; what survivors are allowed to do; gossip; deadlines; upgrade costs; loot |
| `tests/features.test.mjs` | Guns, grenades, movement, destruction, stealth, specialists, bosses, audio, settings |
| `tests/operator.test.mjs` | The operator tree, MIA and recovery, the ransom, cash, buy stations, self-revive, contract phones, the drone, the broker |
| `tests/frontline.test.mjs` | Mission tiers, gun levels, contraband and insurance, raid modifiers, mercs, rogue squads |
| `tests/world.test.mjs` | The tutorial, districts, events, weather, progression, saves, factions and endings, every survivor, the companion, the daily raid, streamed AI dialogue end to end |
| `tests/coop.test.mjs` | Two browsers connected over WebRTC playing a raid and a Survival wave together |

`node tests/run.mjs world` runs one suite; `ONLY="sandstorm" node tests/run.mjs world` runs the tests whose names match. Handy URL switches: `?seed=1234` (a fixed town), `?fastboot`, `?norender`, `?clean` (no HUD). In the browser console, `IV` holds every module's exports (`IV.World.s`, `IV.Perks`, …) and `game` is the running game. CI (`.github/workflows/ci.yml`) runs lint, the tests and the package build on every pull request.

## Models

The guns (with the arms that hold them), the people and the props are modelled in Blender. They are built by script, so every shape is in the repository as readable Python instead of only as a binary file:

| File | What it holds |
|---|---|
| `tools/blender/kit.py` | The modelling kit: primitives, lofts, lathes, booleans, bevels, remeshing |
| `tools/blender/parts.py` | Shared pieces: the gloved hands and sleeves, rails, sights, scopes, muzzle devices |
| `tools/blender/guns.py` | The seven guns and their lighter world versions |
| `tools/blender/characters.py` | Raiders, their gear, survivors, the dog |
| `tools/blender/environment.py` | Crates, barrels, vehicles, barriers, loot and other props |
| `tools/blender/export.py` | Bakes ambient occlusion into vertex colours, packs the meshes, renders previews |
| `tools/blender/iron-vanguard.blend` | Everything above, built: open it in Blender to look at or edit the models |

To rebuild after a change, with Blender's Python module installed (`pip install bpy`):

```sh
python tools/blender/build.py                              # rebuilds js/modeldata.js and the .blend
python tools/blender/build.py --only rifle --render out/   # work on one model and render previews of it
```

A model is a set of rigid parts, each with a pivot (a magazine, a bolt, a thigh), and each part's meshes are grouped by material name. The game supplies the materials, so a raider's uniform can change colour with their faction, and it animates the parts itself. Shading that doesn't change (the dark in a crevice, wear on an edge) is baked into vertex colours. Texture coordinates are not stored: `js/models.js` projects the game's own surface textures onto the models.

## Launch kit

- **Landing page:** `landing/index.html`, served at `/landing/`. Its screenshots are captured from the game by `npm run shots`.
- **Trailer:** `npm run trailer` plays seven scripted scenes in the real game and writes `dist/trailer.mp4` (needs `ffmpeg`). It renders frame by frame, so the video is smooth on any machine; with a GPU it takes a few minutes. The scenes and captions are at the top of `tools/trailer.mjs`. The video is silent.
- **itch.io:** `npm run package` writes `dist/iron-vanguard-itch.zip`. Upload it as an HTML5 game ("This file will be played in the browser"), 1280×720, with fullscreen and mouse capture enabled. The package has no server behind it, so it uses written dialogue, and the leaderboard and room codes are off.

## Project layout

```
index.html        page, HUD markup, menus
style.css         HUD and menu styling
js/main.js        entry point: loads the modules below in order, exposes them as window.IV
js/util.js        math helpers, seeded randomness, the event bus, ray/box intersection
js/modeldata.js   the Blender models, packed (generated by tools/blender/build.py; do not edit)
js/models.js      unpacks the models: geometry by part and material, pivots, attachment points
js/settings.js    settings, key and controller bindings, difficulty levels, the settings screen
js/audio.js       synthesized sound (Web Audio): guns, footsteps, ambience, adaptive music, HRTF, occlusion, reverb
js/mapgen.js      procedural district generator (seeded): streets, buildings, factions, cover, loot spots
js/textures.js    procedural colour, normal and roughness maps for every surface
js/destruct.js    things that break: crates, fuel drums, the storeroom door
js/level.js       builds a generated map (plus the static ground/walls/horizon), colliders, navigation grid + A*
js/props.js       palm trees, power lines, barrels, tires, rubble piles
js/effects.js     particles, decals, tracers, explosions
js/graphics.js    sky lighting, time of day, contact shadows, scattered detail, weathering and anti-tiling shaders, dust, resolution scaling
js/post.js        HDR render target, ambient occlusion, bloom, tone mapping and film grade
js/weapons.js     weapon stats, first-person viewmodels, firing/reload logic, casings
js/enemies.js     soldier model and AI: patrols, stealth states, combat, physics deaths
js/foes.js        specialists (sniper, rusher, heavy, shield), attack dogs, the three warlords
js/squad.js       squad tactics: suppress, flank, fall back, grenades for campers
js/world.js       Extraction rules and saved worlds: items, jobs, trades, memories, gossip, allowed AI actions, save slots
js/progress.js    XP and perks, achievements, daily and weekly contracts
js/upgrades.js    workshop upgrades: costs, effects and the safehouse WORKSHOP section
js/survivors.js   talkable survivors, loot crates, extraction zones
js/raid.js        one raid (spawning, looting, theft, checkpoint, extract/death) and the safehouse screen
js/missions.js    invented jobs, allies, bounties and faction strength
js/tutorial.js    guided first raid
js/endgame.js     the radio tower: repair stages, broadcast defence, evacuation ending
js/voice.js       spoken lines (browser speech synthesis): survivors, raider callouts, overheard talk
js/classic.js     Classic (no-AI) dialogue: preset choices and branching lines
js/dialogue.js    conversation UI, AI client (streaming), voice input, scripted fallback for typed lines
js/people.js      Tamsin, Haddad, Okoro and Juno; the companion
js/events.js      sandstorms and mid-raid events (supply drop, firefight, convoy, captive)
js/factions.js    allegiance, faction wars, the four endings
js/screens.js     inventory, full map, records, save slots, new world / New Game+, after-action report, daily raid, radio bulletin
js/chatter.js     overheard conversations
js/operator.js    operator skill tree (earned by extracting), MIA dog tags and ransom, cash, buy stations, contract phones, self-revive, recon drone, broker
js/frontline.js   mission tiers, gun levels, contraband and insurance, raid modifiers, mercs, rogue operator squads
js/nemesis.js     nemeses: named raiders who remember you, learn counters, rank up; written or Claude-written radio lines
js/loot.js        the loot screen: timed search, take / take all / leave
js/coop.js        two-player co-op over WebRTC (host-authoritative)
js/touch.js       touch controls (stick, look, buttons) for phones and tablets
js/gamepad.js     controller support (Gamepad API) and menu focus
js/aimassist.js   aim assist for controller and touch
js/stats.js       debug stats overlay
js/input.js       keyboard and mouse, translated through the player's bindings
js/player.js      the player: movement, lean, vault, ladders, armour, damage
js/entities.js    grenades (frag, smoke, flash, fire), pickups, dropped guns
js/hud.js         HUD: vitals, minimap, detection meter, boss bar, banners, pings
js/game.js        the game itself: world queries, combat, waves, streaks, main loop
api/npc.js        Vercel function: asks Claude for a line + one allowed action; radio bulletin; nemesis lines; rate limits and spend cap
api/leaderboard.js  Vercel function: daily raid scores
api/signal.js     Vercel function: co-op room codes
api/_personas.js  survivor personalities (server-only)
api/_store.js     Redis (REST) store with an in-memory fallback, rate limiting
tests/            test suites, the harness, and stand-ins for the Messages API and Redis
tools/blender/     the models' source: Python scripts that build every model in Blender, and the .blend they produce
tools/package.mjs builds the single-file itch.io package
tools/trailer.mjs captures the trailer and the landing page's screenshots
landing/          the landing page
manifest.webmanifest, sw.js, icons/   home-screen web app + offline cache
vendor/           three.js r160 (MIT)
```

The modules were ordered scripts once, and some still do work as they load, so `js/main.js` keeps that order: each module's first import is the one before it in the list. When you add a module, add it to `js/main.js`, chain it the same way, and list it in `sw.js` (a test checks all three).

Extraction rules (items, jobs, trades, survivors, gossip links) live at the top of `js/world.js`. Weapon stats live in the `WEAPONS` table at the top of `js/weapons.js`. Wave scaling is set in `startWave()` in `js/game.js`.
