# Iron Vanguard — Operation Dustline

A single-player, modern-military first-person shooter that runs in the browser. You're the last operator holding a desert supply compound against waves of hostile soldiers that keep getting bigger and deadlier.

Built with [three.js](https://threejs.org) (vendored in `vendor/`). There are no other dependencies, no build step and no asset files: every texture and sound is generated in code.

## Play

Open `index.html` in a desktop browser (Chrome, Edge or Firefox). It works straight from the file system.

If your browser blocks local files, serve the folder instead:

```sh
python3 -m http.server 8000
# then open http://localhost:8000
```

Click **DEPLOY**, and the mouse is captured for aiming. Press `Esc` to release it and pause.

### iPhone / iPad

The game has touch controls and can be installed as a full-screen web app. It must be served over HTTPS (for example GitHub Pages):

1. Open the game's URL in Safari.
2. Tap **Share**, then **Add to Home Screen**.
3. Launch it from the new icon: it runs full screen with no browser bars, in landscape, and works offline after the first load.

Touch controls:

| Control | Action |
| --- | --- |
| Left side of the screen | Floating stick: drag to move; push it up past the ring to sprint |
| Right side of the screen | Drag to look |
| **FIRE** (two buttons) | Hold to fire; drag while holding to aim |
| **AIM** | Toggle aim down sights |
| **JUMP** / **CROUCH** | Jump / crouch (slide while sprinting) |
| **RELOAD**, **SWAP**, **NADE**, **KNIFE** | Reload, next weapon, grenade, melee |
| **STRIKE** / **USE** | Appear when an airstrike is ready or you're at the ammo crate |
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
| `E` | Resupply at the ammo crate near spawn |
| `Esc` / `P` | Pause |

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

## Project layout

```
index.html        page, HUD markup, menus
style.css         HUD and menu styling
js/util.js        math helpers, ray/box intersection, procedural textures
js/audio.js       synthesized sound effects (Web Audio)
js/level.js       map construction, colliders, navigation grid + A*
js/effects.js     particles, decals, tracers, explosions
js/weapons.js     weapon stats, first-person viewmodels, firing/reload logic
js/enemies.js     enemy soldier model and AI
js/touch.js       touch controls (stick, look, buttons) for phones and tablets
js/game.js        input, player controller, HUD, waves, streaks, main loop
manifest.webmanifest, sw.js, icons/   home-screen web app + offline cache
vendor/           three.js r160 (MIT)
```

Weapon stats live in the `WEAPONS` table at the top of `js/weapons.js`. Wave scaling is set in `startWave()` in `js/game.js`.
