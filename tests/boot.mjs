// Quick diagnostic: load the game and print whatever goes wrong (node tests/boot.mjs [query]).
import { serve, launch } from './harness.mjs';
const { server, url } = await serve();
const browser = await launch();
const page = await (await browser.newContext({ viewport: { width: 960, height: 540 }, serviceWorkers: 'block' })).newPage();
const errs = [];
page.on('pageerror', e => errs.push('pageerror: ' + (e.stack || e.message).split('\n').slice(0, 4).join(' | ')));
page.on('console', m => { if (m.type() === 'error' && !/favicon|fonts\.g|ERR_|Failed to load/.test(m.text())) errs.push('console: ' + m.text().slice(0, 300)); });
await page.goto(url + (process.argv[2] ? '?' + process.argv[2] : ''));
await page.waitForTimeout(+(process.argv[3] || 14000));
const st = await page.evaluate(() => ({ game: !!window.game, state: window.game && window.game.state, err: document.getElementById('menuErr').textContent })).catch(e => ({ evalError: String(e) }));
console.log(JSON.stringify(st)); for (const e of errs.slice(0, 12)) console.log(e);
await browser.close(); server.close();
