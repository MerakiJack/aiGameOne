// The things around the game: the offline file list, the module chain, and the itch.io package.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { serve, launch, openGame, ROOT, test, assert, eq, run } from './harness.mjs';
import { moduleOrder, bundle, build } from '../tools/package.mjs';

const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-build-'));
let pkg, browser;

test('modules: main.js lists every file in js/, and each one loads after the one before it', () => {
  const order = moduleOrder(), onDisk = fs.readdirSync(path.join(ROOT, 'js')).filter(f => f !== 'main.js').map(f => 'js/' + f).sort();
  eq(order.slice().sort(), onDisk, 'main.js and js/ agree');
  assert(/^import '\.\/game\.js';$/m.test(read('js/main.js')) && order[order.length - 1] === 'js/game.js', 'main.js enters at the end of the chain');
  order.forEach((f, i) => {
    const first = (read(f).match(/^import\s.*$/m) || [''])[0];
    if (i === 0) assert(!/^import '/.test(first), `${f} is first and chains to nothing`);
    else assert(first.startsWith(`import './${path.basename(order[i - 1])}';`), `${f} must first import ${order[i - 1]} (found: ${first})`);
  });
});

test('randomness: nothing shuffles with a random sort comparator, or bypasses the seeded generator', () => {
  // engines call a random comparator a varying number of times, which makes seeded towns differ between runs
  const bad = [];
  for (const f of moduleOrder()) read(f).split('\n').forEach((l, i) => {
    if (/\.sort\(\s*\(\s*\)\s*=>/.test(l)) bad.push(`${f}:${i + 1} sorts with a random comparator (use shuffle)`);
    if (/Math\.random\(/.test(l) && !/^js\/(util|mapgen)\.js$/.test(f)) bad.push(`${f}:${i + 1} uses Math.random (use rnd)`);
  });
  eq(bad, []);
});

test('offline: the service worker caches every file the page loads, and nothing that is missing', () => {
  const sw = read('sw.js'), files = [...sw.slice(sw.indexOf('const FILES'), sw.indexOf('];')).matchAll(/'([^']+)'/g)].map(m => m[1]);
  const html = read('index.html');
  const need = ['index.html', 'js/main.js', ...moduleOrder(), ...[...html.matchAll(/(?:src|href)="((?!https?:)[^"#]+\.(?:js|css|png|webmanifest))"/g)].map(m => m[1])];
  eq(need.filter(f => !files.includes(f)), [], 'missing from sw.js');
  eq(files.filter(f => f !== './' && !fs.existsSync(path.join(ROOT, f))), [], 'listed in sw.js but not on disk');
  eq(files.length, new Set(files).size, 'no duplicates');
});

test('page: every element the scripts look up by id exists in index.html', () => {
  const html = read('index.html'), ids = new Set([...html.matchAll(/\bid="([\w-]+)"/g)].map(m => m[1]));
  const missing = [];
  for (const f of ['js/main.js', ...moduleOrder()]) for (const m of read(f).matchAll(/(?:getElementById|\$)\('([\w-]+)'\)/g)) if (!ids.has(m[1])) missing.push(`${f}: #${m[1]}`);
  // a few are created by the scripts themselves at run time
  const made = new Set(); for (const f of moduleOrder()) for (const m of read(f).matchAll(/id="([\w-]+)"|\.id = '([\w-]+)'/g)) made.add(m[1] || m[2]);
  eq([...new Set(missing)].filter(x => !made.has(x.split('#')[1])), []);
});

test('package: builds a folder and a zip with one classic script', () => {
  pkg = build(out);
  const names = fs.readdirSync(pkg.dir).sort(); eq(names, ['icons', 'index.html', 'js', 'style.css', 'vendor']);
  const html = fs.readFileSync(path.join(pkg.dir, 'index.html'), 'utf8'), js = bundle();
  assert(/<script src="js\/game\.bundle\.js"><\/script>/.test(html) && !/type="module"|serviceWorker|rel="manifest"/.test(html), 'index.html points at the bundle only');
  assert(!/^(import|export)\b/m.test(js) && js.length > 500000, 'no module syntax left in the bundle');
  // the zip's directory lists every file
  const z = fs.readFileSync(pkg.zipPath), end = z.length - 22; eq(z.readUInt32LE(end), 0x06054b50); eq(z.readUInt16LE(end + 10), pkg.files);
  assert(pkg.bytes < 2.5e6, 'small enough to upload anywhere');
});

test('package: the bundled game boots and plays, served or opened straight from disk', async () => {
  browser = await launch();
  const server = await serve(pkg.dir);
  for (const [how, url] of [['http', server.url], ['file', pathToFileURL(path.join(pkg.dir, 'index.html')).href]]) {
    const page = await openGame(browser, url, 'seed=4242');
    const r = await page.evaluate(() => {
      IV.World.s.tutorialDone = true; game.cheats.god = true; game.start('raid');
      for (let i = 0; i < 120; i++) { game.pathBudget = 1; game.update(1 / 30); game.input.endFrame(); }
      return { state: game.state, crates: game.raid.crates.length, people: game.survivors.filter(s => s.npcId).length, ai: IV.AI.state, modules: !!document.querySelector('script[type=module]') };
    });
    assert(r.state === 'playing' && r.crates >= 10 && r.people >= 5 && !r.modules, `${how}: ${JSON.stringify(r)}`);
    assert(!page.errors.length, `${how} page errors:\n` + page.errors.join('\n'));
    await page.context().close();
  }
  server.server.close();
});

const failed = await run('build');
if (browser) await browser.close();
fs.rmSync(out, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
