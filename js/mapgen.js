'use strict';
// Procedural town generator. generateMap(seed) returns a plain-data plan; js/level.js turns the
// plan into geometry. Everything random here goes through Math.random, which withSeed() swaps for
// a seeded generator, so the same seed always produces the same town.
//
// Layout: the 100 m walled compound stays. Inside it: a main road from the player's entry wall to
// the far wall, plus a cross street, T-junction or alley; buildings from the kit facing the streets;
// the Rust Dogs' warehouse always on the far side; cover, props and loot spots in the open ground.

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function withSeed(seed, fn) {
  const orig = Math.random;
  Math.random = mulberry32(seed);
  try { return fn(); } finally { Math.random = orig; }
}
function newSeed() { return (Math.random() * 2147483647) >>> 0; }

const MAPGEN = {
  limit: 46.5,      // building/item footprints stay inside this (perimeter inner face is 49.5, towers reach 47)
  bldGap: 4.5,      // street-wide gap between buildings
  roadGap: 1.5,     // gap between buildings and asphalt
  itemGap: 1.5,     // walkable gap around cover items
};

const BUILDING_KIT = [
  { kind: 'house', w: 14, d: 12, h: 4.2 },
  { kind: 'house', w: 12, d: 10, h: 3.6 },
  { kind: 'house', w: 14, d: 10, h: 3.6 },
  { kind: 'house', w: 10, d: 9, h: 3.6 },
  { kind: 'house', w: 12, d: 14, h: 4.2 },
  { kind: 'shed', w: 6, d: 5, h: 3 },
  { kind: 'shed', w: 7, d: 6, h: 3.2 },
];
const WAREHOUSE = { kind: 'warehouse', w: 20, d: 9, h: 5 };

function generateMap(seed, opts = {}) {
  const L = MAPGEN.limit;
  const rect = (cx, cz, w, d) => ({ x0: cx - w / 2, x1: cx + w / 2, z0: cz - d / 2, z1: cz + d / 2 });
  const hit = (a, b, gap = 0) => a.x0 - gap < b.x1 && a.x1 + gap > b.x0 && a.z0 - gap < b.z1 && a.z1 + gap > b.z0;
  const within = (r, lim = L) => r.x0 >= -lim && r.x1 <= lim && r.z0 >= -lim && r.z1 <= lim;
  const rectDist = (r, x, z) => Math.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.z0 - z, 0, z - r.z1));
  const plan = {
    seed, roads: [], buildings: [], containers: [], cars: [], barriers: [], sandbags: [], crates: [], ruins: [], monuments: [],
    palms: [], powerLine: [], barrelGroups: [], tires: [], fires: [], rubble: [], signs: [], emblems: [], sites: {},
    extracts: [], crateSpots: [], spawnPoints: [], keepAway: [], doors: [],
    biome: ['harbour', 'refinery'].includes(opts.biome) ? opts.biome : 'town', cranes: [], tower: null,
    // ways up and what's on the roofs; things that blow up; the refinery's plant; the locked storeroom
    stairs: [], ladders: [], roofSpots: [], roofLoot: [], fuelBarrels: [], tanks: [], pipes: [], flare: null, locked: null, well: null, bossSpot: null,
  };
  const harbour = plan.biome === 'harbour', refinery = plan.biome === 'refinery', town = plan.biome === 'town';

  // ---------------------------------------------------------------- streets
  const axis = pick(['x', 'z']);                 // main road runs along this axis
  const off = rand(-12, 12);
  const main = axis === 'x' ? { x0: -49.5, x1: 49.5, z0: off - 3.5, z1: off + 3.5 } : { x0: off - 3.5, x1: off + 3.5, z0: -49.5, z1: 49.5 };
  main.main = true;
  plan.roads.push(main);
  const pattern = pick(['cross', 'cross', 'T', 'T', 'alley']);
  plan.pattern = pattern;
  const p2 = rand(-20, 20) * (Math.random() < 0.5 ? 1 : -1) * 0.9;
  const half2 = pattern === 'alley' ? 2.25 : 3;
  const branch = pick([-1, 1]);
  let sec;
  if (axis === 'x') {
    const z0 = pattern === 'cross' ? -49.5 : branch > 0 ? off : -49.5, z1 = pattern === 'cross' ? 49.5 : branch > 0 ? 49.5 : off;
    sec = { x0: p2 - half2, x1: p2 + half2, z0, z1 };
  } else {
    const x0 = pattern === 'cross' ? -49.5 : branch > 0 ? off : -49.5, x1 = pattern === 'cross' ? 49.5 : branch > 0 ? 49.5 : off;
    sec = { x0, x1, z0: p2 - half2, z1: p2 + half2 };
  }
  plan.roads.push(sec);
  const junction = axis === 'x' ? [p2, off] : [off, p2];
  const roads = plan.roads;
  const roadDist = (r) => Math.min(...roads.map(rd => hit(r, rd) ? 0 : Math.max(0, Math.max(rd.x0 - r.x1, r.x0 - rd.x1), Math.max(rd.z0 - r.z1, r.z0 - rd.z1))));
  const onRoad = (x, z, pad = 0) => roads.some(rd => x > rd.x0 - pad && x < rd.x1 + pad && z > rd.z0 - pad && z < rd.z1 + pad);

  // ---------------------------------------------------------------- entry and "depth" into town
  const s = pick([-1, 1]);                           // which end of the main road you enter from
  const inw = axis === 'x' ? [-s, 0] : [0, -s];      // unit vector pointing into town
  const perp = axis === 'x' ? [0, 1] : [1, 0];
  const depth = (x, z) => 49.5 - s * (axis === 'x' ? x : z);       // 0 at the entry wall, 99 at the far wall
  const world = (dp, lat) => axis === 'x' ? [s * (49.5 - dp), lat] : [lat, s * (49.5 - dp)];
  const [sx, sz] = world(4, off + rand(-1.5, 1.5));
  plan.start = { x: sx, z: sz, yaw: Math.atan2(-inw[0], -inw[1]) };
  const [rx, rz] = world(5, off + 5.5 * pick([-1, 1]));
  plan.resupply = { x: rx, z: rz };
  const nearStart = (x, z, r) => Math.hypot(x - sx, z - sz) < r;

  // ---------------------------------------------------------------- buildings
  const placed = [];       // footprints of everything solid, for spacing checks
  function placeBuilding(tpl, region, score, tries = 120) {
    let best = null, bestS = 1e9;
    for (let i = 0; i < tries; i++) {
      const swap = Math.random() < 0.5;
      const w = swap ? tpl.d : tpl.w, d = swap ? tpl.w : tpl.d;
      const cx = rand(-L + w / 2, L - w / 2), cz = rand(-L + d / 2, L - d / 2);
      const r = rect(cx, cz, w, d);
      if (!within(r)) continue;
      if (roads.some(rd => hit(r, rd, MAPGEN.roadGap))) continue;
      if (plan.buildings.some(b => hit(r, b.rect, MAPGEN.bldGap))) continue;
      if (nearStart(cx, cz, 12 + Math.max(w, d) / 2)) continue;
      if (!region(cx, cz, r)) continue;
      const sc = score(cx, cz, r);
      if (sc < bestS) { bestS = sc; best = { ...tpl, w, d, cx, cz, rect: r }; }
    }
    if (best) { plan.buildings.push(best); placed.push(best.rect); }
    return best;
  }
  const dogs = !town ? null : placeBuilding(WAREHOUSE, (x, z) => depth(x, z) > 62, (x, z, r) => roadDist(r) * 1.5 + Math.abs(depth(x, z) - 78) * 0.2 + rand(0, 3), 200);
  if (dogs) dogs.role = 'dogs';
  const houses = BUILDING_KIT.filter(k => k.kind === 'house');
  const marlow = !town ? null : placeBuilding(pick(houses), (x, z) => depth(x, z) > 16 && depth(x, z) < 72, (x, z, r) => roadDist(r) + rand(0, 4));
  if (marlow) marlow.role = 'marlow';
  const ines = !town ? null : placeBuilding(pick(houses), (x, z) => depth(x, z) > 16 && depth(x, z) < 80 && (!marlow || Math.hypot(x - marlow.cx, z - marlow.cz) > 24),
    (x, z, r) => roadDist(r) + rand(0, 4));
  if (ines) ines.role = 'ines';
  // the harbour has one group, the Dockers, in the old harbour office
  const sable = harbour ? placeBuilding(pick(houses), (x, z) => depth(x, z) > 22 && depth(x, z) < 62, (x, z, r) => roadDist(r) + rand(0, 4)) : null;
  if (sable) sable.role = 'sable';
  // the refinery belongs to Okoro's Stillmen, who run it from the old control room
  const okoro = refinery ? placeBuilding(pick(houses), (x, z) => depth(x, z) > 22 && depth(x, z) < 62, (x, z, r) => roadDist(r) + rand(0, 4)) : null;
  if (okoro) okoro.role = 'okoro';
  const sheds = BUILDING_KIT.filter(k => k.kind === 'shed');
  // Tamsin the gunsmith works out of a shed in town
  const tamsin = town ? placeBuilding(pick(sheds), (x, z) => depth(x, z) > 14 && depth(x, z) < 76, (x, z, r) => roadDist(r) + rand(0, 4)) : null;
  if (tamsin) tamsin.role = 'tamsin';
  // a locked storeroom, tucked away from the streets: it needs a key
  const store = placeBuilding(pick(sheds), (x, z) => depth(x, z) > 36, (x, z, r) => -Math.min(roadDist(r), 12) + rand(0, 4), 90);
  if (store) store.role = 'storeroom';
  // ordinary buildings: near the streets, but spread out rather than bunched together
  const spread = (x, z) => Math.min(30, ...plan.buildings.map(b => Math.hypot(b.cx - x, b.cz - z)));
  const extra = harbour ? randi(4, 6) : refinery ? randi(4, 5) : randi(4, 6);
  for (let i = 0; i < extra; i++) {
    const tpl = Math.random() < (harbour ? 0.6 : refinery ? 0.4 : 0.18) ? WAREHOUSE : pick(BUILDING_KIT);
    placeBuilding(tpl, (x, z) => depth(x, z) > 10, (x, z, r) => roadDist(r) * 0.35 - spread(x, z) * 0.35 + rand(0, 6), 70);
  }

  // ---------------------------------------------------------------- doors and windows
  const SIDES = {
    n: (b) => ({ len: b.w, nx: 0, nz: -1, px: (at) => b.cx + at, pz: () => b.cz - b.d / 2 }),
    s: (b) => ({ len: b.w, nx: 0, nz: 1, px: (at) => b.cx + at, pz: () => b.cz + b.d / 2 }),
    w: (b) => ({ len: b.d, nx: -1, nz: 0, px: () => b.cx - b.w / 2, pz: (at) => b.cz + at }),
    e: (b) => ({ len: b.d, nx: 1, nz: 0, px: () => b.cx + b.w / 2, pz: (at) => b.cz + at }),
  };
  const doorPoint = (b, side, at) => { const S = SIDES[side](b); return { x: S.px(at), z: S.pz(at), nx: S.nx, nz: S.nz }; };
  // room to walk out of a wall: distance from that wall to the compound edge / other buildings
  const sideRoom = (b, side) => {
    const S = SIDES[side](b), mx = S.px(0) + S.nx * 2, mz = S.pz(0) + S.nz * 2;
    if (Math.abs(mx) > L || Math.abs(mz) > L) return 0;
    return 1;
  };
  for (const b of plan.buildings) {
    // face the nearest street (or the middle of town if no street is close)
    let tx = 0, tz = 0, bestD = 1e9;
    for (const rd of roads) {
      const qx = clamp(b.cx, rd.x0, rd.x1), qz = clamp(b.cz, rd.z0, rd.z1), dd = Math.hypot(qx - b.cx, qz - b.cz);
      if (dd < bestD) { bestD = dd; tx = qx; tz = qz; }
    }
    if (bestD > 20) { tx = 0; tz = 0; }
    const vx = tx - b.cx, vz = tz - b.cz;
    let face = Math.abs(vx) / b.w > Math.abs(vz) / b.d ? (vx > 0 ? 'e' : 'w') : (vz > 0 ? 's' : 'n');
    if (!sideRoom(b, face)) face = pick(['n', 's', 'e', 'w'].filter(sd => sideRoom(b, sd))) || face;
    const spec = { n: [], s: [], e: [], w: [] };
    const wh = b.kind === 'warehouse';
    // a warehouse's loading doors go on a long wall: turn to whichever long wall best faces the street
    if (wh && SIDES[face](b).len < 12) {
      const longs = ['n', 's', 'e', 'w'].filter(sd => SIDES[sd](b).len >= 12 && sideRoom(b, sd));
      if (longs.length) face = longs.sort((p, q) => (SIDES[q](b).nx * vx + SIDES[q](b).nz * vz) - (SIDES[p](b).nx * vx + SIDES[p](b).nz * vz))[0];
    }
    const FL = SIDES[face](b).len;
    if (wh) {
      spec[face].push({ at: -FL / 4, w: 3.2, b: 0, top: 2.4 }, { at: FL / 4, w: 3.2, b: 0, top: 2.4 }, { at: 0, w: 2, b: 1.1, top: 2.1 });
      // end doors sit off-centre, leaving room for the Rust Dogs emblem on every wall
      for (const sd of ['n', 's', 'e', 'w']) { const sl = SIDES[sd](b).len; if (sl < 12 && sd !== face && sideRoom(b, sd)) spec[sd].push({ at: pick([-1, 1]) * (sl / 2 - 2), w: 1.9, b: 0, top: 2.4 }); }
    } else {
      spec[face].push({ at: rand(-(FL / 2 - 2), FL / 2 - 2), w: 1.9, b: 0, top: 2.4 });
      if (Math.random() < 0.35) {
        const sd = pick(['n', 's', 'e', 'w'].filter(x => x !== face && sideRoom(b, x)));
        if (sd) { const sl = SIDES[sd](b).len; spec[sd].push({ at: rand(-(sl / 2 - 2), sl / 2 - 2), w: 1.9, b: 0, top: 2.4 }); }
      }
      for (const sd of ['n', 's', 'e', 'w']) {
        const sl = SIDES[sd](b).len;
        for (let a = -sl / 2 + 1.5; a <= sl / 2 - 1.5; a += 3.4) {
          const at = a + rand(-0.3, 0.3);
          if (spec[sd].some(o => Math.abs(o.at - at) < o.w / 2 + 1.3)) continue;
          if (Math.random() < 0.55) spec[sd].push({ at, w: 1.4, b: 1.1, top: 2.1 });
        }
      }
    }
    if (b.role === 'storeroom') for (const sd of ['n', 's', 'e', 'w']) spec[sd] = sd === face ? [{ at: 0, w: 1.9, b: 0, top: 2.4 }] : [];
    b.spec = spec; b.face = face;
    b.mainDoor = spec[face].find(o => o.b === 0);
    b.mat = wh ? 'plasterB' : pick(['plasterA', 'plasterB', 'plasterC']);
    b.deco = wh || b.role === 'dogs' ? { awnings: 0, shutters: null } : { awnings: b.role ? 1 : 0.5 };
    for (const sd of ['n', 's', 'e', 'w']) for (const o of spec[sd]) if (o.b === 0) {
      const dp = doorPoint(b, sd, o.at);
      plan.doors.push({ x: dp.x + dp.nx * 2, z: dp.z + dp.nz * 2 });
    }
  }

  // ---------------------------------------------------------------- faction sites, signs, emblems
  const T = 0.35;
  function site(b, id) {
    const dp = doorPoint(b, b.face, b.mainDoor.at);
    const inX = -dp.nx, inZ = -dp.nz;
    const pos = [dp.x + inX * 2.3, dp.z + inZ * 2.3];
    const yaw = Math.atan2(-dp.nx, -dp.nz);               // facing out of the door
    const corners = [[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([a, c]) => [b.cx + a * (b.w / 2 - 1.1), b.cz + c * (b.d / 2 - 1.1)]);
    corners.sort((p, q) => Math.hypot(q[0] - dp.x, q[1] - dp.z) - Math.hypot(p[0] - dp.x, p[1] - dp.z));
    const ext = (dp.nx ? b.w : b.d) / 2 + 1.3;           // just outside the wall opposite the door
    const st = { pos, yaw, crate: corners[0], door: [dp.x, dp.z], out: [dp.nx, dp.nz], back: [b.cx - dp.nx * ext, b.cz - dp.nz * ext] };
    {
      const ax = dp.nz, az = -dp.nx;                      // along the wall
      // places to stand outside the door; how many are used depends on the faction's strength
      st.posts = [-1, 1, -2, 2].map(k => [dp.x + dp.nx * 3 + ax * 2.6 * k, dp.z + dp.nz * 3 + az * 2.6 * k]);
      if (id === 'vex') st.guards = st.posts.slice(0, 2);
    }
    plan.sites[id] = st;
    return { dp, b };
  }
  if (dogs) site(dogs, 'vex');
  for (const [b, id, kind] of [[marlow, 'marlow', 'trading'], [ines, 'ines', 'clinic'], [sable, 'sable', 'harbour'], [tamsin, 'tamsin', 'workshop'], [okoro, 'okoro', 'control']]) {
    if (!b) continue;
    const { dp } = site(b, id);
    plan.signs.push({ kind, x: dp.x + dp.nx * (T / 2 + 0.06), y: Math.min(2.95, b.h - 0.45), z: dp.z + dp.nz * (T / 2 + 0.06), ry: Math.atan2(dp.nx, dp.nz) });
  }
  // Juno, when she's recovering at the clinic, waits just outside its door
  if (plan.sites.ines) { const st = plan.sites.ines; plan.sites.juno = { pos: st.posts[2], yaw: st.yaw, crate: null, door: st.door, out: st.out, back: st.back, posts: [] }; }
  // the locked storeroom: a door slab that a key opens, and what's inside
  if (store) {
    const dp = doorPoint(store, store.face, store.mainDoor.at), ax = dp.nz, az = -dp.nx;
    const inn = (k, side) => [dp.x - dp.nx * k + ax * side, dp.z - dp.nz * k + az * side];
    const deepIn = (dp.nx ? store.w : store.d) - 1.3;
    plan.locked = { x: dp.x, z: dp.z, nx: dp.nx, nz: dp.nz, w: 1.9, h: 2.4, alongX: !!dp.nz, cx: store.cx, cz: store.cz, crates: [inn(deepIn, -1.2), inn(deepIn, 1.2)], strongbox: inn(deepIn - 1.4, 0) };
  }
  // a growing settlement takes over the houses nearest the clinic
  plan.outposts = [];
  const settlers = (opts.power && opts.power.settlers) || 1;
  if (ines && settlers >= 2) {
    const near = plan.buildings.filter(b => !b.role && b.kind === 'house' && b.mainDoor)
      .sort((p, q) => Math.hypot(p.cx - ines.cx, p.cz - ines.cz) - Math.hypot(q.cx - ines.cx, q.cz - ines.cz)).slice(0, settlers - 1);
    for (const b of near) {
      b.role = 'settlers';
      const dp = doorPoint(b, b.face, b.mainDoor.at), ax = dp.nz, az = -dp.nx;
      plan.signs.push({ kind: 'settlers', x: dp.x + dp.nx * (T / 2 + 0.06), y: Math.min(2.95, b.h - 0.45), z: dp.z + dp.nz * (T / 2 + 0.06), ry: Math.atan2(dp.nx, dp.nz) });
      const corners = [[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([a, c]) => [b.cx + a * (b.w / 2 - 1.1), b.cz + c * (b.d / 2 - 1.1)]);
      corners.sort((p, q) => Math.hypot(q[0] - dp.x, q[1] - dp.z) - Math.hypot(p[0] - dp.x, p[1] - dp.z));
      plan.outposts.push({ faction: 'settlers', leader: 'ines', pos: [dp.x + dp.nx * 2.2 + ax * 1.8, dp.z + dp.nz * 2.2 + az * 1.8], yaw: Math.atan2(-dp.nx, -dp.nz), crate: corners[0] });
    }
  }
  // the Rust Dogs' emblem on every outside wall of their warehouse
  if (dogs) {
    for (const sd of ['n', 's', 'e', 'w']) {
      const S = SIDES[sd](dogs), ops = dogs.spec[sd].slice().sort((p, q) => p.at - q.at);
      let edges = [-S.len / 2 + 0.8], best = null;
      for (const o of ops) edges.push(o.at - o.w / 2 - 0.4, o.at + o.w / 2 + 0.4);
      edges.push(S.len / 2 - 0.8);
      for (let i = 0; i < edges.length; i += 2) {
        const g0 = edges[i], g1 = edges[i + 1];
        if (g1 - g0 >= 1.6 && (!best || g1 - g0 > best[1] - best[0])) best = [g0, g1];
      }
      if (!best) continue;
      const at = (best[0] + best[1]) / 2, ew = Math.min(2.6, best[1] - best[0] - 0.2);
      plan.emblems.push({ x: S.px(at) + S.nx * (T / 2 + 0.012), y: 2.0, z: S.pz(at) + S.nz * (T / 2 + 0.012), ry: Math.atan2(S.nx, S.nz), w: ew, h: ew * 0.58 });
    }
  }

  // ---------------------------------------------------------------- extraction candidates (far half)
  const cands = [];
  for (const lat of [-38, -24, -10, 6, 20, 36]) cands.push(world(rand(86, 89), lat + rand(-3, 3)));
  for (const dp of [55, 66, 77]) for (const sd of [-1, 1]) cands.push(world(dp + rand(-3, 3), sd * rand(44.5, 46)));
  const zoneOk = ([x, z]) => Math.abs(x) <= 46.5 && Math.abs(z) <= 46.5 && !plan.buildings.some(b => rectDist(b.rect, x, z) < 4.2) && depth(x, z) > 52;
  for (const c of cands.sort(() => Math.random() - 0.5)) {
    if (plan.extracts.length >= 4) break;
    if (zoneOk(c) && plan.extracts.every(e => Math.hypot(e[0] - c[0], e[1] - c[1]) > 22)) plan.extracts.push(c);
  }

  // ---------------------------------------------------------------- cover in the open
  const items = [];                 // footprints of placed cover
  const doorFronts = plan.doors;
  const siteSpots = Object.values(plan.sites).flatMap(st => [st.pos, ...(st.posts || [])]).concat(plan.outposts.map(o => o.pos));
  function free(r, opts = {}) {
    const lim = opts.lim || L;
    if (!within(r, lim)) return false;
    if (!opts.road && roads.some(rd => hit(r, rd, 0.6))) return false;
    if (plan.buildings.some(b => hit(r, b.rect, opts.bgap ?? 1.6))) return false;
    if (items.some(it => hit(r, it, opts.gap ?? MAPGEN.itemGap))) return false;
    const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2, rad = Math.hypot(r.x1 - r.x0, r.z1 - r.z0) / 2;
    if (nearStart(cx, cz, 9 + rad)) return false;
    if (Math.hypot(cx - plan.resupply.x, cz - plan.resupply.z) < 3 + rad) return false;
    if (doorFronts.some(d => Math.hypot(d.x - cx, d.z - cz) < 2.8 + rad)) return false;
    if (siteSpots.some(([x, z]) => Math.hypot(x - cx, z - cz) < 2.2 + rad)) return false;
    if (plan.extracts.some(([x, z]) => Math.hypot(x - cx, z - cz) < 4.5 + rad)) return false;
    return true;
  }
  const take = (r) => { items.push(r); placed.push(r); return r; };
  function scatter(n, make, tries = 40) {
    let made = 0;
    for (let k = 0; k < n * tries && made < n; k++) if (make()) made++;
    return made;
  }
  // ---------------------------------------------------------------- ways up: stairs and ladders
  const others = (r, own, gap) => plan.buildings.some(b => b !== own && hit(r, b.rect, gap));
  const openGround = (r, own) => within(r, L) && !roads.some(rd => hit(r, rd, 0.4)) && !others(r, own, 2.2) && !items.some(it => hit(r, it, 1.2))
    && !doorFronts.some(d => rectDist(r, d.x, d.z) < 2.2) && !siteSpots.some(([x, z]) => rectDist(r, x, z) < 1.8)
    && !plan.extracts.some(([x, z]) => rectDist(r, x, z) < 4) && !nearStart((r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2, 8);
  const T2 = T / 2;
  for (const b of plan.buildings) {
    const roofY = b.h + 0.3;
    plan.roofSpots.push({ x: b.cx + pick([-1, 1]) * (b.w / 2 - 1.2), z: b.cz + pick([-1, 1]) * (b.d / 2 - 1.2), y: roofY, depth: depth(b.cx, b.cz) });
    if (b.role === 'storeroom') continue;
    const sides = ['n', 's', 'e', 'w'].sort(() => Math.random() - 0.5);
    let made = false;
    if (b.kind === 'house' && Math.random() < 0.65) {
      const n = Math.ceil(roofY / 0.4), run = n * 0.62;
      for (const sd of sides) {
        const S = SIDES[sd](b);
        if (made || S.len < run + 0.6) continue;
        const dir = pick([-1, 1]), s0 = rand(-S.len / 2 + 0.3, S.len / 2 - 0.3 - run);
        if (b.spec[sd].some(o => o.b === 0 && o.at + o.w / 2 > s0 - 1.3 && o.at - o.w / 2 < s0 + run + 1.3)) continue;
        // the footprint, plus room to walk up to the bottom step
        const lo = s0 - (dir > 0 ? 1.5 : 0), hi = s0 + run + (dir > 0 ? 0 : 1.5);
        const alongX = !S.nx, c0 = (alongX ? S.pz() : S.px()) + (alongX ? S.nz : S.nx) * T2, c1 = c0 + (alongX ? S.nz : S.nx) * 1.25;
        const r = alongX ? { x0: b.cx + lo, x1: b.cx + hi, z0: Math.min(c0, c1), z1: Math.max(c0, c1) } : { x0: Math.min(c0, c1), x1: Math.max(c0, c1), z0: b.cz + lo, z1: b.cz + hi };
        if (!openGround(r, b)) continue;
        b.spec[sd] = b.spec[sd].filter(o => o.at + o.w / 2 < s0 - 0.2 || o.at - o.w / 2 > s0 + run + 0.2);
        plan.stairs.push({ alongX, a0: (alongX ? b.cx : b.cz) + s0, run, dir, c0, c1, n, top: roofY });
        take(r); made = true;
      }
    }
    if (!made && Math.random() < (b.kind === 'warehouse' ? 0.75 : b.kind === 'shed' ? 0.3 : 0.45)) {
      for (const sd of sides) {
        const S = SIDES[sd](b);
        if (made) continue;
        const at = rand(-S.len / 2 + 0.9, S.len / 2 - 0.9);
        if (b.spec[sd].some(o => Math.abs(o.at - at) < o.w / 2 + 0.7)) continue;
        const x = S.px(at) + S.nx * (T2 + 0.06), z = S.pz(at) + S.nz * (T2 + 0.06);
        const r = rect(x + S.nx * 0.8, z + S.nz * 0.8, 1.3, 1.3);
        if (!openGround(r, b)) continue;
        plan.ladders.push({ x, z, nx: S.nx, nz: S.nz, y0: 0, y1: roofY });
        take(rect(x + S.nx * 0.7, z + S.nz * 0.7, 0.9, 0.9)); made = true;
      }
    }
    if (made) plan.roofLoot.push({ x: b.cx + rand(-1, 1), z: b.cz + rand(-0.6, 0.6), y: roofY });
  }

  // old Haddad keeps the town's last working well
  if (town) scatter(1, () => {
    const [x, z] = world(rand(24, 70), rand(-38, 38)), r = rect(x, z, 6, 6);
    if (!free(r, { bgap: 2.5 })) return false;
    let ox = -x, oz = -z, bd = 1e9;
    for (const rd of roads) { const qx = clamp(x, rd.x0, rd.x1), qz = clamp(z, rd.z0, rd.z1), dd = Math.hypot(qx - x, qz - z); if (dd < bd && dd > 0.5) { bd = dd; ox = qx - x; oz = qz - z; } }
    const ol = Math.hypot(ox, oz) || 1; ox /= ol; oz /= ol;
    take(rect(x, z, 2.2, 2.2)); plan.well = { x, z };
    const st = { pos: [x + ox * 2.4, z + oz * 2.4], yaw: Math.atan2(-ox, -oz), crate: [x - ox * 2.1, z - oz * 2.1], door: [x + ox * 2.4, z + oz * 2.4], out: [ox, oz], back: [x - ox * 3.4, z - oz * 3.4], posts: [] };
    plan.sites.haddad = st; siteSpots.push(st.pos, st.crate);
    return true;
  }, 300);

  const mats = ['contRed', 'contBlue', 'contGreen', 'contTan'];
  if (refinery) {
    // storage tanks, pipe racks you can run under, and the flare stack
    scatter(randi(4, 6), () => {
      const rad = rand(3, 4.2), x = rand(-L + rad, L - rad), z = rand(-L + rad, L - rad);
      if (!free(rect(x, z, rad * 2 + 1.5, rad * 2 + 1.5), { bgap: 2.5 })) return false;
      take(rect(x, z, rad * 1.8, rad * 1.8)); plan.tanks.push({ x, z, r: rad, h: rand(5.5, 8) });
      return true;
    }, 120);
    scatter(randi(3, 5), () => {
      const alongX = Math.random() < 0.5, len = rand(14, 26), x = rand(-L + 6, L - 6), z = rand(-L + 6, L - 6);
      if (!free(rect(x, z, alongX ? len : 1.4, alongX ? 1.4 : len), { gap: 1.2, bgap: 1.2 })) return false;
      const n = Math.max(2, Math.round(len / 5.5)), sup = [];
      for (let i = 0; i <= n; i++) { const t = -len / 2 + len * i / n, sx = alongX ? x + t : x, sz = alongX ? z : z + t; sup.push([sx, sz]); take(rect(sx, sz, 0.6, 0.6)); }
      plan.pipes.push({ x, z, alongX, len, sup });
      return true;
    }, 120);
    scatter(1, () => {
      const [x, z] = world(rand(50, 84), rand(-34, 34));
      if (!free(rect(x, z, 5, 5), { bgap: 3 })) return false;
      take(rect(x, z, 1.6, 1.6)); plan.flare = { x, z };
      return true;
    }, 300);
  }
  if (harbour) {
    // the radio mast: deep in the yard, with clear ground around it
    scatter(1, () => {
      const [x, z] = world(rand(58, 84), rand(-34, 34)), r = rect(x, z, 7, 7);
      if (!free(r, { bgap: 3 })) return false;
      take(rect(x, z, 3.2, 3.2)); plan.tower = { x, z };
      return true;
    }, 400);
    // gantry cranes: only the legs are solid, so you can run underneath
    scatter(2, () => {
      const alongX = Math.random() < 0.5, x = rand(-L + 8, L - 8), z = rand(-L + 8, L - 8), r = rect(x, z, alongX ? 14 : 8, alongX ? 8 : 14);
      if (!free(r, { bgap: 2 })) return false;
      for (const a of [-1, 1]) for (const c of [-1, 1]) take(alongX ? rect(x + a * 6, z + c * 3, 1, 1) : rect(x + c * 3, z + a * 6, 1, 1));
      plan.cranes.push({ x, z, alongX });
      return true;
    }, 120);
  }
  scatter(harbour ? randi(15, 20) : randi(5, 8), () => {
    const alongX = Math.random() < 0.5, w = alongX ? 6 : 2.44, d = alongX ? 2.44 : 6;
    const x = rand(-L, L), z = rand(-L, L), r = rect(x, z, w, d);
    if (!free(r)) return false;
    take(r);
    const c = { x, z, alongX, mat: pick(mats), stack: Math.random() < (harbour ? 0.55 : 0.3) ? pick(mats) : null };
    plan.containers.push(c);
    // some stacks have a ladder up one end, and something worth the climb on top
    if (c.stack && Math.random() < 0.6) {
      const sg = pick([-1, 1]), lx = alongX ? x + sg * 3.06 : x, lz = alongX ? z : z + sg * 3.06, nx = alongX ? sg : 0, nz = alongX ? 0 : sg;
      if (free(rect(lx + nx * 0.8, lz + nz * 0.8, 1.2, 1.2), { gap: 0.4 })) {
        plan.ladders.push({ x: lx, z: lz, nx, nz, y0: 0, y1: 5.2 }); take(rect(lx + nx * 0.7, lz + nz * 0.7, 0.9, 0.9));
        plan.roofLoot.push({ x: x - (alongX ? sg : 0), z: z - (alongX ? 0 : sg), y: 5.2 });
      }
    }
    return true;
  });
  // red fuel drums: shoot one and it goes up, taking whatever is next to it along
  scatter(refinery ? randi(10, 14) : harbour ? randi(6, 9) : randi(4, 7), () => {
    let x = rand(-L, L), z = rand(-L, L);
    if (items.length && Math.random() < 0.6) { const it = pick(items), sx = pick([-1, 1]); x = sx > 0 ? it.x1 + 0.75 : it.x0 - 0.75; z = rand(it.z0, it.z1); }
    const r = rect(x, z, 0.8, 0.8);
    if (!free(r, { gap: 0.25 })) return false;
    take(r); plan.fuelBarrels.push([x, z]);
    return true;
  }, 60);
  // cars parked along street edges, a few off-road
  scatter(randi(4, 7), () => {
    const rd = pick(roads), alongX = rd.x1 - rd.x0 > rd.z1 - rd.z0;
    let x, z;
    if (Math.random() < 0.75) {
      if (alongX) { x = rand(rd.x0 + 4, rd.x1 - 4); z = Math.random() < 0.5 ? rd.z0 + 1.2 : rd.z1 - 1.2; }
      else { z = rand(rd.z0 + 4, rd.z1 - 4); x = Math.random() < 0.5 ? rd.x0 + 1.2 : rd.x1 - 1.2; }
    } else { x = rand(-L, L); z = rand(-L, L); }
    const r = rect(x, z, alongX ? 4.4 : 2, alongX ? 2 : 4.4);
    if (!free(r, { road: true, gap: 1.8 })) return false;
    take(r);
    plan.cars.push({ x, z, alongX, rusty: Math.random() < 0.45 });
    return true;
  });
  // jersey barriers: chicanes on the streets and lines beside them
  scatter(randi(5, 9), () => {
    const rd = pick(roads), roadAlongX = rd.x1 - rd.x0 > rd.z1 - rd.z0;
    const alongX = Math.random() < 0.6 ? roadAlongX : !roadAlongX;
    const x = roadAlongX ? rand(rd.x0 + 3, rd.x1 - 3) : rand(rd.x0 - 2, rd.x1 + 2);
    const z = roadAlongX ? rand(rd.z0 - 2, rd.z1 + 2) : rand(rd.z0 + 3, rd.z1 - 3);
    const r = rect(x, z, alongX ? 3 : 0.7, alongX ? 0.7 : 3);
    if (!free(r, { road: true, gap: 2.2 })) return false;
    take(r);
    plan.barriers.push({ x, z, alongX });
    return true;
  });
  scatter(randi(5, 8), () => {
    const alongX = Math.random() < 0.5, len = rand(3, 4.2);
    const x = rand(-L, L), z = rand(-L, L), r = rect(x, z, alongX ? len : 0.8, alongX ? 0.8 : len);
    if (!free(r)) return false;
    take(r);
    plan.sandbags.push({ x, z, alongX, len });
    return true;
  });
  // crate clusters
  scatter(randi(8, 12), () => {
    const x = rand(-L, L), z = rand(-L, L), r = rect(x, z, 2.6, 2.6);
    if (!free(r)) return false;
    take(r);
    const n = randi(1, 3);
    plan.crates.push({ x, z, s: 1.2, y: 0 });
    if (n > 1) plan.crates.push({ x: x + 1.2, z, s: 1.2, y: 0 });
    if (n > 2) plan.crates.push({ x: x + 0.6, z: z + (Math.random() < 0.5 ? 0 : 1.2), s: 1.2, y: Math.random() < 0.5 ? 1.2 : 0 });
    return true;
  });
  // low ruined walls, each with a rubble pile
  scatter(randi(3, 5), () => {
    const alongX = Math.random() < 0.5, len = rand(4, 8), h = rand(1.6, 2.2);
    const x = rand(-L, L), z = rand(-L, L), r = rect(x, z, alongX ? len : 0.4, alongX ? 0.4 : len);
    if (!free(r)) return false;
    take(r);
    plan.ruins.push({ x, z, w: alongX ? len : 0.4, d: alongX ? 0.4 : len, h, mat: pick(['plasterA', 'plasterB', 'plasterC']) });
    plan.rubble.push(alongX ? [x + rand(-len / 3, len / 3), z + pick([-1, 1]) * 1.4] : [x + pick([-1, 1]) * 1.4, z + rand(-len / 3, len / 3)]);
    return true;
  });
  // a monument with sandbags at a crossroads
  if (pattern === 'cross' && Math.random() < 0.6) {
    const [jx, jz] = junction;
    if (!nearStart(jx, jz, 14)) {
      plan.monuments.push({ x: jx, z: jz });
      items.push(rect(jx, jz, 3.4, 3.4));
    }
  }
  // furniture inside ordinary buildings (cover + loot spots)
  for (const b of plan.buildings) {
    if (b.role) continue;
    const dp = doorPoint(b, b.face, b.mainDoor.at);
    const corners = [[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([a, c]) => [b.cx + a * (b.w / 2 - 1.0), b.cz + c * (b.d / 2 - 1.0)])
      .filter(([x, z]) => Math.hypot(x - dp.x, z - dp.z) > 3.2).sort(() => Math.random() - 0.5);
    if (corners[0] && b.w > 6) plan.crates.push({ x: corners[0][0], z: corners[0][1], s: 1.2, y: 0 });
    for (const [x, z] of corners.slice(1, 3)) plan.crateSpots.push({ x: x + (b.cx - x) * 0.12, z: z + (b.cz - z) * 0.12, tag: b.kind === 'warehouse' ? 'warehouse' : 'house' });
  }

  // ---------------------------------------------------------------- loot spots next to cover
  const spotFree = (x, z) => Math.abs(x) < 47 && Math.abs(z) < 47 && !placed.some(r => rectDist(r, x, z) < 0.8) && !onRoad(x, z, 0.3)
    && !nearStart(x, z, 7) && !plan.extracts.some(([ex, ez]) => Math.hypot(ex - x, ez - z) < 4);
  const around = (r, tag) => {
    const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
    const opts = [[r.x0 - 1.3, cz], [r.x1 + 1.3, cz], [cx, r.z0 - 1.3], [cx, r.z1 + 1.3]].sort(() => Math.random() - 0.5);
    for (const [x, z] of opts) if (spotFree(x, z)) { plan.crateSpots.push({ x, z, tag }); return true; }
    return false;
  };
  plan.containers.forEach((c, i) => around(rect(c.x, c.z, c.alongX ? 6 : 2.44, c.alongX ? 2.44 : 6), 'yard'));
  plan.cars.forEach(c => around(rect(c.x, c.z, c.alongX ? 4.4 : 2, c.alongX ? 2 : 4.4), 'car'));
  plan.ruins.forEach(rn => around(rect(rn.x, rn.z, rn.w, rn.d), 'open'));
  plan.tanks.forEach(t => around(rect(t.x, t.z, t.r * 1.8, t.r * 1.8), 'yard'));
  plan.sandbags.forEach(sb => around(rect(sb.x, sb.z, sb.alongX ? sb.len : 0.8, sb.alongX ? 0.8 : sb.len), 'open'));

  // Marlow's hidden cache: tucked behind cover, well into town and away from the streets
  let cacheBest = null, cacheScore = -1;
  for (const r of items) {
    const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
    for (const [x, z] of [[r.x0 - 1.2, cz], [r.x1 + 1.2, cz], [cx, r.z0 - 1.2], [cx, r.z1 + 1.2]]) {
      if (!spotFree(x, z) || plan.crateSpots.some(sp => Math.hypot(sp.x - x, sp.z - z) < 3)) continue;
      const dp = depth(x, z);
      if (dp < 25 || dp > 90) continue;
      const sc = Math.min(...roads.map(rd => rectDist(rd, x, z))) + rand(0, 3);
      if (sc > cacheScore) { cacheScore = sc; cacheBest = [x, z]; }
    }
  }
  plan.cacheSpot = cacheBest;

  // ---------------------------------------------------------------- props (validated again at build time)
  for (let k = 0; k < 60 && plan.palms.length < (harbour ? 2 : refinery ? 3 : randi(7, 11)); k++) {
    const x = rand(-L, L), z = rand(-L, L);
    if (free(rect(x, z, 1.6, 1.6), { gap: 1.2 })) { plan.palms.push([x, z]); take(rect(x, z, 0.6, 0.6)); }
  }
  for (let k = 0; k < 8; k++) { const a = rand(0, TAU), r = rand(57, 78); plan.palms.push([Math.cos(a) * r, Math.sin(a) * r]); }
  // power line along one side of the main road, continuing out past both walls
  const lineSide = pick([-1, 1]) * 5.6;
  for (let t = -72; t <= 96; t += rand(20, 24)) plan.powerLine.push(axis === 'x' ? [t, off + lineSide] : [off + lineSide, t]);
  plan.lineAlongX = axis === 'x';
  scatter(randi(5, 8), () => { const x = rand(-L, L), z = rand(-L, L); if (!free(rect(x, z, 2, 2))) return false; take(rect(x, z, 2, 2)); plan.barrelGroups.push([x, z]); return true; });
  scatter(randi(3, 5), () => { const x = rand(-L, L), z = rand(-L, L); if (!free(rect(x, z, 1, 1))) return false; take(rect(x, z, 1, 1)); plan.tires.push([x, z]); return true; });
  // burning barrels: one by the Rust Dogs' door, a few more around town
  if (plan.sites.vex) {
    const st = plan.sites.vex, ax = st.out[1], az = -st.out[0];
    for (const k of [1, -1]) {
      const fx = st.door[0] + st.out[0] * 5 + ax * 4.5 * k, fz = st.door[1] + st.out[1] * 5 + az * 4.5 * k;
      if (free(rect(fx, fz, 0.7, 0.7), { road: true })) { plan.fires.push([fx, fz]); take(rect(fx, fz, 0.7, 0.7)); break; }
    }
  }
  scatter(randi(2, 3), () => { const x = rand(-L, L), z = rand(-L, L); if (!free(rect(x, z, 0.7, 0.7))) return false; take(rect(x, z, 0.7, 0.7)); plan.fires.push([x, z]); return true; });
  scatter(randi(2, 4), () => {
    const b = pick(plan.buildings); if (!b) return false;
    const x = b.cx + pick([-1, 1]) * (b.w / 2 + 1.3), z = b.cz + rand(-b.d / 3, b.d / 3);
    if (!free(rect(x, z, 1.4, 1.4), { bgap: 0.5 })) return false;
    plan.rubble.push([x, z]); return true;
  });

  // ---------------------------------------------------------------- raider spawn points (deeper in town)
  for (let k = 0; k < 400 && plan.spawnPoints.length < 26; k++) {
    const x = rand(-46, 46), z = rand(-46, 46);
    if (depth(x, z) < 30 || placed.some(r => rectDist(r, x, z) < 1.2) || plan.buildings.some(b => rectDist(b.rect, x, z) < 1)) continue;
    if (plan.spawnPoints.some(([px, pz]) => Math.hypot(px - x, pz - z) < 8)) continue;
    plan.spawnPoints.push([x, z]);
  }

  // the district's warlord holds ground deep in the map
  const deepSpots = plan.spawnPoints.slice().sort((p, q) => depth(q[0], q[1]) - depth(p[0], p[1]));
  plan.bossSpot = deepSpots[randi(0, Math.min(3, deepSpots.length - 1))] || null;

  // ---------------------------------------------------------------- spots props must keep clear of
  plan.keepAway.push([sx, sz], [plan.resupply.x, plan.resupply.z], ...plan.extracts, ...plan.crateSpots.map(c => [c.x, c.z]),
    ...plan.doors.map(d => [d.x, d.z]), ...siteSpots, ...Object.values(plan.sites).map(st => st.crate), ...plan.outposts.map(o => o.crate));
  if (plan.cacheSpot) plan.keepAway.push(plan.cacheSpot);
  for (const l of plan.ladders) plan.keepAway.push([l.x + l.nx * 0.9, l.z + l.nz * 0.9]);
  for (const st of plan.stairs) { const a = st.dir > 0 ? st.a0 - 0.9 : st.a0 + st.run + 0.9, c = (st.c0 + st.c1) / 2; plan.keepAway.push(st.alongX ? [a, c] : [c, a]); }
  if (plan.locked) plan.keepAway.push([plan.locked.x + plan.locked.nx * 1.5, plan.locked.z + plan.locked.nz * 1.5]);
  if (plan.well) plan.keepAway.push([plan.well.x, plan.well.z]);
  if (plan.tower) plan.keepAway.push([plan.tower.x, plan.tower.z], [plan.tower.x + 2.6, plan.tower.z], [plan.tower.x - 2.6, plan.tower.z], [plan.tower.x, plan.tower.z + 2.6], [plan.tower.x, plan.tower.z - 2.6]);
  plan.keepAway = plan.keepAway.filter(Boolean);
  plan.depthOf = null; // (functions aren't part of the plan)
  plan.entry = { axis, s, off };
  return plan;
}

// distance into town from the entry wall (0..99) for a plan
function planDepth(plan, x, z) { const e = plan.entry; return 49.5 - e.s * (e.axis === 'x' ? x : z); }
