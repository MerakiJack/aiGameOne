'use strict';
// Offline support: serve from the network when possible (so updates show up
// right away) and fall back to the cached copy when offline.
const CACHE = 'iron-vanguard-v16';
const FILES = [
  './', 'index.html', 'style.css', 'manifest.webmanifest',
  'vendor/three.min.js',
  'js/util.js', 'js/audio.js', 'js/mapgen.js', 'js/textures.js', 'js/level.js', 'js/props.js', 'js/effects.js', 'js/graphics.js', 'js/post.js', 'js/weapons.js', 'js/enemies.js', 'js/squad.js',
  'js/world.js', 'js/upgrades.js', 'js/survivors.js', 'js/raid.js', 'js/missions.js', 'js/tutorial.js', 'js/endgame.js', 'js/voice.js', 'js/classic.js', 'js/dialogue.js', 'js/touch.js', 'js/gamepad.js', 'js/aimassist.js', 'js/stats.js', 'js/game.js',
  'icons/apple-touch-icon.png', 'icons/icon-192.png', 'icons/icon-512.png',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).pathname.includes('/api/')) return;
  e.respondWith(
    fetch(req).then(res => {
      if (res.ok && (new URL(req.url).origin === location.origin || req.url.startsWith('https://fonts.'))) {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(req, copy));
      }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || (req.mode === 'navigate' ? caches.match('index.html') : Response.error())))
  );
});
