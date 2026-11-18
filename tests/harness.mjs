// Shared test harness: a static file server for the repo and a headless Chromium page with the
// game booted. Used by every test file (run them with `npm test`).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };

// Wrap a Node request/response the way Vercel hands them to a serverless function.
export function vercelize(req, res, bodyText) {
  const url = new URL(req.url, 'http://x');
  req.query = Object.fromEntries(url.searchParams);
  try { req.body = bodyText ? JSON.parse(bodyText) : undefined; } catch { req.body = bodyText; }
  res.status = (c) => { res.statusCode = c; return res; };
  res.json = (o) => { if (!res.headersSent) res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(o)); return res; };
  return [req, res];
}

// opts.api: { name: handler } mounts serverless functions at /api/name (otherwise /api/* is a 404,
// which is what the game sees on a host with no functions)
export function serve(root = ROOT, opts = {}) {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    let p = path.normalize(path.join(root, decodeURIComponent(url.pathname)));
    if (!p.startsWith(root)) { res.writeHead(403); return res.end(); }
    if (url.pathname.startsWith('/api/')) {
      const fn = opts.api && opts.api[url.pathname.slice(5)];
      if (!fn) { res.writeHead(404, { 'content-type': 'application/json' }); return res.end('{"error":"no api in tests"}'); }
      let text = ''; req.on('data', c => { text += c; });
      req.on('end', () => { Promise.resolve(fn(...vercelize(req, res, text))).catch(e => { if (!res.headersSent) res.writeHead(500); res.end(String(e)); }); });
      return;
    }
    if (fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, 'index.html');
    fs.readFile(p, (err, buf) => {
      if (err) { res.writeHead(404); return res.end('not found'); }
      res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream', 'cache-control': 'no-store' });
      res.end(buf);
    });
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}/` })));
}

export async function launch() {
  let chromium;
  try { ({ chromium } = require('playwright')); }
  catch { ({ chromium } = require(path.join(process.env.NODE_PATH || '/opt/node22/lib/node_modules', 'playwright'))); }
  const opts = { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--mute-audio', '--disable-features=WebRtcHideLocalIpsWithMdns', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'] };
  if (process.env.CHROME_PATH) opts.executablePath = process.env.CHROME_PATH;
  return chromium.launch(opts);
}

// Opens the game and waits for it to boot. Console errors and page errors are collected in
// page.errors; tests assert that it stays empty.
export async function openGame(browser, baseUrl, query = '', opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 960, height: 540 }, serviceWorkers: 'block', ...opts.context });
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', e => page.errors.push('pageerror: ' + (e.stack || e.message)));
  page.on('console', m => {
    if (m.type() !== 'error') return;
    const t = m.text();
    if (/favicon|fonts\.g|net::ERR|Failed to load resource|GPU stall|WebGL: INVALID|GL_INVALID|GL Driver Message/.test(t)) return;
    page.errors.push('console: ' + t);
  });
  await page.addInitScript(() => { try { if (!sessionStorage.getItem('__keep')) localStorage.clear(); } catch (e) { /* ignore */ } });
  if (opts.init) await page.addInitScript(opts.init);
  // nothing outside the test server (web fonts would hang the load in a sandbox); { online: true } lets them through
  const home = baseUrl.startsWith('file:') ? baseUrl.slice(0, baseUrl.lastIndexOf('/') + 1) : baseUrl;   // a file:// URL names index.html itself
  if (!opts.online) await page.route(u => !u.href.startsWith(home), r => r.abort());
  // tests check the game's logic, so by default it runs without drawing (software rendering is slow);
  // pass { render: true } to draw every frame as a player's browser would
  const q = [query, 'fastboot', opts.render ? '' : 'norender'].filter(Boolean).join('&');
  await page.goto(baseUrl + '?' + q, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => window.game && window.game.level && window.IV, null, { timeout: 60000 });
  // searching a crate opens the loot screen and takes time; most suites test other things and
  // want the old one-press take-all. tests/loot.test.mjs switches this off.
  if (!opts.realLoot) await page.evaluate(() => { if (IV.Loot) IV.Loot.instant = true; });
  return page;
}

// Step the game's own update loop without waiting for real time.
export const step = (page, seconds, dt = 1 / 30) => page.evaluate(([s, d]) => {
  const g = window.game;
  for (let t = 0; t < s; t += d) { if (g.state === 'playing' || g.state === 'dead') g.update(d); g.input.endFrame(); }
  return g.state;
}, [seconds, dt]);

// ---- a tiny test runner ----
const tests = [];
export const test = (name, fn) => tests.push({ name, fn });
export function assert(cond, msg) { if (!cond) throw new Error('assertion failed: ' + msg); }
export function eq(a, b, msg) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${msg || 'not equal'}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); }
export async function run(label) {
  const only = process.env.ONLY ? new RegExp(process.env.ONLY, 'i') : null;
  let failed = 0, ran = 0;
  const t0 = Date.now();
  for (const t of tests) {
    if (only && !only.test(t.name)) continue;
    ran++;
    const s = Date.now();
    try { await t.fn(); console.log(`  ok   ${t.name} (${Date.now() - s} ms)`); }
    catch (e) { failed++; console.log(`  FAIL ${t.name}\n       ${String(e.stack || e).split('\n').slice(0, 6).join('\n       ')}`); }
  }
  console.log(`${label}: ${ran - failed}/${ran} passed in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  return failed;
}
