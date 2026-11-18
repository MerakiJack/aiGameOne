// Run the test suites one after another (each is its own process: they start their own server
// and browser). `node tests/run.mjs` runs them all; name some to run only those:
//   node tests/run.mjs api rules        ONLY="sandstorm" node tests/run.mjs world
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const all = ['build', 'api', 'smoke', 'rules', 'features', 'world', 'operator', 'frontline', 'nemesis', 'loot', 'coop'];
const pick = process.argv.slice(2), suites = pick.length ? pick : all;
const unknown = suites.filter(s => !all.includes(s));
if (unknown.length) { console.error(`unknown suite: ${unknown.join(', ')} (there are: ${all.join(', ')})`); process.exit(2); }
const started = Date.now(), failed = [];
for (const s of suites) {
  console.log(`\n== ${s}`);
  const r = spawnSync(process.execPath, [path.join(here, s + '.test.mjs')], { stdio: 'inherit', timeout: 15 * 60 * 1000 });
  if (r.status !== 0) failed.push(s + (r.signal ? ' (timed out)' : ''));
}
console.log(`\n${suites.length - failed.length}/${suites.length} suites passed in ${((Date.now() - started) / 1000).toFixed(0)} s` + (failed.length ? `. FAILED: ${failed.join(', ')}` : ''));
process.exit(failed.length ? 1 : 0);
