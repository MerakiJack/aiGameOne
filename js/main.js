// Entry point. The game is 47 modules that grew up as ordered scripts, and some of them
// still do work as they load (registering event hooks, extending a class from an earlier file).
// So the order is kept exactly: each module's first import is the one before it in this list,
// which makes them run top to bottom whatever else they import from one another.
//   util → modeldata → models → settings → audio → mapgen → textures → destruct → level → props →
//   effects → graphics → post → weapons → enemies → foes → squad → world →
//   progress → upgrades → survivors → raid → missions → tutorial → endgame → voice →
//   classic → dialogue → people → events → factions → screens → chatter → operator → frontline → nemesis → loot → coop →
//   touch → gamepad → aimassist → stats → input → player → entities → hud →
//   game
import './game.js';
import * as util from './util.js';
import * as modeldata from './modeldata.js';
import * as models from './models.js';
import * as settings from './settings.js';
import * as audio from './audio.js';
import * as mapgen from './mapgen.js';
import * as textures from './textures.js';
import * as destruct from './destruct.js';
import * as level from './level.js';
import * as props from './props.js';
import * as effects from './effects.js';
import * as graphics from './graphics.js';
import * as post from './post.js';
import * as weapons from './weapons.js';
import * as enemies from './enemies.js';
import * as foes from './foes.js';
import * as squad from './squad.js';
import * as world from './world.js';
import * as progress from './progress.js';
import * as upgrades from './upgrades.js';
import * as survivors from './survivors.js';
import * as raid from './raid.js';
import * as missions from './missions.js';
import * as tutorial from './tutorial.js';
import * as endgame from './endgame.js';
import * as voice from './voice.js';
import * as classic from './classic.js';
import * as dialogue from './dialogue.js';
import * as people from './people.js';
import * as events from './events.js';
import * as factions from './factions.js';
import * as screens from './screens.js';
import * as chatter from './chatter.js';
import * as operator from './operator.js';
import * as frontline from './frontline.js';
import * as nemesis from './nemesis.js';
import * as loot from './loot.js';
import * as coop from './coop.js';
import * as touch from './touch.js';
import * as gamepad from './gamepad.js';
import * as aimassist from './aimassist.js';
import * as stats from './stats.js';
import * as input from './input.js';
import * as player from './player.js';
import * as entities from './entities.js';
import * as hud from './hud.js';
import * as game from './game.js';

// Everything the tests and the console need, by name: IV.World, IV.Perks, ...
const modules = [util, modeldata, models, settings, audio, mapgen, textures, destruct, level, props, effects, graphics, post, weapons, enemies, foes, squad, world, progress, upgrades, survivors, raid, missions, tutorial, endgame, voice, classic, dialogue, people, events, factions, screens, chatter, operator, frontline, nemesis, loot, coop, touch, gamepad, aimassist, stats, input, player, entities, hud, game];
window.IV = new Proxy({}, { get: (_, k) => { for (const m of modules) if (k in m) return m[k]; return undefined; }, has: () => true });
