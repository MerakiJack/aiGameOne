// Package the game for itch.io (or any static host that wants one zip).
//
//   node tools/package.mjs        → dist/itch/            the playable folder
//                                   dist/iron-vanguard-itch.zip   upload this as an HTML5 game
//
// The package is the same game with the modules joined into one classic script, so it also runs
// when index.html is opened straight from disk. It has no server behind it: survivors use their
// written lines instead of AI dialogue, and the leaderboard and co-op room codes are unavailable
// (co-op still connects by copying the invite text by hand).
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

// the modules in load order, as main.js lists them
export function moduleOrder() {
  return [...read('js/main.js').matchAll(/^import \* as \w+ from '\.\/([\w.]+)';$/gm)].map(m => 'js/' + m[1]);
}

// one classic script: imports dropped, exports unwrapped. Top-level names stay global, as they
// were before the game was split into modules, so nothing has to be rewritten.
export function bundle() {
  const parts = ["'use strict';"];
  for (const f of moduleOrder()) {
    const src = read(f).split('\n').filter(l => !/^import\s.*;\s*(\/\/.*)?$/.test(l)).join('\n').replace(/^export (?=(const|let|var|class|function|async function)\b)/gm, '');
    if (/^(import|export)\b/m.test(src)) throw new Error(`${f}: an import or export the bundler doesn't understand (keep each on one line)`);
    parts.push(`// ---- ${f}\n${src.trim()}`);
  }
  parts.push('window.IV = new Proxy({}, { get: (_, k) => { try { return (0, eval)(String(k)); } catch (e) { return undefined; } }, has: () => true });');
  return parts.join('\n\n') + '\n';
}

// ---- a minimal zip writer (deflate), so packaging needs nothing installed -----------------------
const crcTable = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
export function zip(entries) {   // [{ name, data: Buffer }]
  const local = [], central = []; let offset = 0;
  for (const { name, data } of entries) {
    const nm = Buffer.from(name), comp = zlib.deflateRawSync(data, { level: 9 }), crc = crc32(data);
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt16LE(8, 8); h.writeUInt16LE(0, 10); h.writeUInt16LE(0x21, 12);
    h.writeUInt32LE(crc, 14); h.writeUInt32LE(comp.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(nm.length, 26); h.writeUInt16LE(0, 28);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(8, 10); c.writeUInt16LE(0, 12); c.writeUInt16LE(0x21, 14);
    c.writeUInt32LE(crc, 16); c.writeUInt32LE(comp.length, 20); c.writeUInt32LE(data.length, 24); c.writeUInt16LE(nm.length, 28); c.writeUInt32LE(offset, 42);
    local.push(h, nm, comp); central.push(c, nm); offset += 30 + nm.length + comp.length;
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, cd, end]);
}

export function build(outDir = path.join(ROOT, 'dist')) {
  const dir = path.join(outDir, 'itch');
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(path.join(dir, 'js'), { recursive: true });
  // index.html: one script instead of the module entry, and no service worker or install manifest
  // (itch serves the game inside a frame on its own domain)
  let html = read('index.html');
  const swap = (re, to, what) => { if (!re.test(html)) throw new Error('index.html: could not find ' + what); html = html.replace(re, to); };
  swap(/<script type="module" src="js\/main\.js"><\/script>/, '<script src="js/game.bundle.js"></script>', 'the module entry');
  swap(/<script>\s*if \('serviceWorker' in navigator[\s\S]*?<\/script>\n?/, '', 'the service worker registration');
  swap(/<link rel="manifest"[^>]*>\n?/, '', 'the manifest link');
  fs.writeFileSync(path.join(dir, 'index.html'), html);
  fs.writeFileSync(path.join(dir, 'js/game.bundle.js'), bundle());
  for (const f of ['style.css', 'vendor/three.min.js', ...fs.readdirSync(path.join(ROOT, 'icons')).map(f => 'icons/' + f)]) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.copyFileSync(path.join(ROOT, f), path.join(dir, f));
  }
  const files = []; const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else files.push(p); } }; walk(dir);
  const zipPath = path.join(outDir, 'iron-vanguard-itch.zip');
  fs.writeFileSync(zipPath, zip(files.sort().map(p => ({ name: path.relative(dir, p).split(path.sep).join('/'), data: fs.readFileSync(p) }))));
  return { dir, zipPath, files: files.length, bytes: fs.statSync(zipPath).size };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = build();
  console.log(`wrote ${path.relative(ROOT, r.dir)}/ (${r.files} files) and ${path.relative(ROOT, r.zipPath)} (${(r.bytes / 1024).toFixed(0)} KB)`);
  console.log('itch.io: upload the zip, tick "This file will be played in the browser", viewport 1280×720, enable fullscreen and mouse capture.');
}
