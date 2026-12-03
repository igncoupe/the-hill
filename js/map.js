// The Hill, St. Louis. Real streets, parks and landmarks from OpenStreetMap (see tools/build_map.py).
// Road graph, pathfinding, static collision, and named story locations. x = east, z = south. No rendering here.
import DATA from './mapdata.js';
import { G, clamp, dist } from './util.js';

const [BX0, BZ0, BX1, BZ1] = DATA.bounds;
export const BOUNDS = { x0: BX0, z0: BZ0, x1: BX1, z1: BZ1 };
const SPEED = [30, 15, 19, 16, 13, 10, 6]; // by road class
export const CLS = { motorway: 0, link: 1, primary: 2, secondary: 3, tertiary: 4, residential: 5, alley: 6 };

export const M = G.map = { BOUNDS, nodes: [], edges: [], buildings: [], trees: DATA.trees, lamps: DATA.lamps, areas: [], rails: DATA.rails, pois: DATA.pois, LOC: {}, signs: [] };
const LOC = M.LOC;

// ---------- road graph ----------
M.nodes = DATA.nodes.map(([x, z], id) => ({ id, x, z, nb: [], all: [] }));
for (const [a, b, ri] of DATA.edges) {
  const [name, cls, w, oneway] = DATA.roads[ri], A = M.nodes[a], B = M.nodes[b];
  const len = dist(A.x, A.z, B.x, B.z);
  const e = { a, b, name, cls, w, oneway: !!oneway, len, fx: (B.x - A.x) / len, fz: (B.z - A.z) / len, speed: SPEED[cls], x0: A.x, z0: A.z, x1: B.x, z1: B.z };
  M.edges.push(e);
  A.nb.push({ to: b, e }); A.all.push({ to: b, e }); B.all.push({ to: a, e });
  if (!oneway) B.nb.push({ to: a, e });
}
const GC = 64;
const gk = (x, z) => (Math.floor(x / GC) + 512) * 1024 + Math.floor(z / GC) + 512;
function gridInsert(grid, x0, z0, x1, z1, item) {
  for (let cx = Math.floor(Math.min(x0, x1) / GC); cx <= Math.floor(Math.max(x0, x1) / GC); cx++)
    for (let cz = Math.floor(Math.min(z0, z1) / GC); cz <= Math.floor(Math.max(z0, z1) / GC); cz++) {
      const k = (cx + 512) * 1024 + cz + 512; let a = grid.get(k); if (!a) grid.set(k, a = []); a.push(item);
    }
}
const edgeGrid = new Map(), nodeGrid = new Map();
for (const e of M.edges) gridInsert(edgeGrid, e.x0, e.z0, e.x1, e.z1, e);
for (const n of M.nodes) if (n.nb.length || n.all.length) gridInsert(nodeGrid, n.x, n.z, n.x, n.z, n);

// Nearest road edge to a point (optionally filtered). Returns {e, x, z, d, t} or null within `range`.
export function nearestEdge(x, z, range = 120, filter = null) {
  let best = null;
  const r = Math.ceil(range / GC);
  const cx = Math.floor(x / GC), cz = Math.floor(z / GC);
  for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) {
    const a = edgeGrid.get((cx + i + 512) * 1024 + cz + j + 512); if (!a) continue;
    for (const e of a) {
      if (filter && !filter(e)) continue;
      const t = clamp(((x - e.x0) * e.fx + (z - e.z0) * e.fz), 0, e.len);
      const px = e.x0 + e.fx * t, pz = e.z0 + e.fz * t, d = dist(x, z, px, pz);
      if (d < range && (!best || d < best.d)) best = { e, x: px, z: pz, d, t };
    }
  }
  return best;
}
const drivable = e => e.cls !== CLS.alley;
export function nearestNode(x, z, filter = null) {
  for (let r = 1; r <= 12; r += 2) {
    let best = null, bd = 1e12;
    const cx = Math.floor(x / GC), cz = Math.floor(z / GC);
    for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) {
      const a = nodeGrid.get((cx + i + 512) * 1024 + cz + j + 512); if (!a) continue;
      for (const n of a) {
        if (!n.nb.length || (filter && !filter(n))) continue;
        const d = (n.x - x) ** 2 + (n.z - z) ** 2; if (d < bd) { bd = d; best = n; }
      }
    }
    if (best) return best;
  }
  throw new Error(`no road node near ${x},${z}`);
}
const notAlleyNode = n => n.nb.some(l => l.e.cls !== CLS.alley);

// A* over road nodes (directed, honours one-way streets). Returns node ids, or null if unreachable.
export function findPath(from, to) {
  if (from === to) return [from];
  const T = M.nodes[to], g = new Map([[from, 0]]), came = new Map(), done = new Set();
  const heap = [[0, from]];
  const push = it => { heap.push(it); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => {
    const top = heap[0], last = heap.pop();
    if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = i * 2 + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } }
    return top;
  };
  while (heap.length) {
    const cur = pop()[1];
    if (cur === to) { const path = [cur]; let c = cur; while (came.has(c)) { c = came.get(c); path.unshift(c); } return path; }
    if (done.has(cur)) continue; done.add(cur);
    for (const l of M.nodes[cur].nb) {
      const t = g.get(cur) + l.e.len / l.e.speed * (l.e.cls === CLS.alley ? 3 : 1);
      if (t < (g.get(l.to) ?? 1e12)) { came.set(l.to, cur); g.set(l.to, t); const N = M.nodes[l.to]; push([t + dist(N.x, N.z, T.x, T.z) / 30, l.to]); }
    }
  }
  return null;
}
// GPS polyline between two points.
export function route(x, z, tx, tz) {
  const a = nearestNode(x, z, notAlleyNode), b = nearestNode(tx, tz, notAlleyNode);
  const path = findPath(a.id, b.id);
  const pts = [[x, z]];
  if (path) for (const n of path) pts.push([M.nodes[n].x, M.nodes[n].z]);
  pts.push([tx, tz]);
  return pts;
}
// Point in the driving lane going from node a to node b, s metres from a.
export function lanePoint(a, b, s, out = {}) {
  const A = M.nodes[a], l = A.all.find(q => q.to === b), e = l.e;
  const sgn = e.a === a ? 1 : -1, fx = e.fx * sgn, fz = e.fz * sgn;
  const off = laneOffset(e);
  out.x = A.x + fx * s - fz * off; out.z = A.z + fz * s + fx * off; out.h = Math.atan2(fx, fz); out.len = e.len; out.e = e;
  return out;
}
// Distance of the driving lane from the centre line. Narrow streets drive nearer the middle, leaving the kerb for parked cars.
export const laneOffset = e => e.oneway ? 0 : e.cls >= 4 ? Math.min(e.w / 4, e.w / 2 - 3.3) : e.w / 4;
export function streetAt(x, z) { const n = nearestEdge(x, z, 40); return n ? n.e.name : ''; }
export const groundY = () => 0;

// ---------- districts (real neighbourhoods, by the real streets that bound them) ----------
function streetLine(name, axis) { // returns f(other coordinate) -> coordinate of that street
  const pts = [];
  for (const e of M.edges) if (e.name === name) pts.push([e.x0, e.z0], [e.x1, e.z1]);
  if (!pts.length) throw new Error('street not in map: ' + name);
  const o = axis === 'x' ? 1 : 0, v = axis === 'x' ? 0 : 1;
  pts.sort((p, q) => p[o] - q[o]);
  return c => { let best = pts[0]; for (const p of pts) if (Math.abs(p[o] - c) < Math.abs(best[o] - c)) best = p; return best[v]; };
}
const xHampton = streetLine('Hampton Avenue', 'x'), xKings = streetLine('South Kingshighway Boulevard', 'x');
const zI44 = streetLine('Interstate 44', 'z'), zI64 = () => BZ0 + 40, zManch = streetLine('Manchester Avenue', 'z'); // the map now stops just short of I-64
const zSouthwest = streetLine('Southwest Avenue', 'z'), zArsenal = streetLine('Arsenal Street', 'z');
export function districtAt(x, z) {
  if (z < zI64(x)) return x > xKings(z) ? 'Central West End' : 'Forest Park';
  if (x > xKings(z)) return z < zI44(x) ? 'The Grove' : z < 250 ? 'Botanical Heights' : z < zArsenal(x) ? (x > 1300 ? 'Shaw' : 'Southwest Garden') : 'Tower Grove South';
  if (x < xHampton(z)) return z < zManch(x) ? 'Dogtown' : z < zArsenal(x) ? 'Clifton Heights' : 'Lindenwood Park';
  if (z < zManch(x)) return 'Dogtown';
  if (z < zI44(x)) return 'Kings Oak';
  if (z < zSouthwest(Math.min(x, 500))) return 'The Hill';
  return z < zArsenal(x) ? 'Southwest Garden' : 'North Hampton';
}

// ---------- static collision: wall segments + round obstacles in a spatial hash ----------
const CC = 32, wallGrid = new Map(), circGrid = new Map();
function cInsert(grid, x0, z0, x1, z1, item) {
  for (let cx = Math.floor(Math.min(x0, x1) / CC); cx <= Math.floor(Math.max(x0, x1) / CC); cx++)
    for (let cz = Math.floor(Math.min(z0, z1) / CC); cz <= Math.floor(Math.max(z0, z1) / CC); cz++) {
      const k = (cx + 1024) * 2048 + cz + 1024; let a = grid.get(k); if (!a) grid.set(k, a = []); a.push(item);
    }
}
// Closed polygon (array of [x,z]) becomes solid walls of height h.
export function addSolid(poly, h, tag = null) {
  let area = 0; const n = poly.length;
  for (let i = 0; i < n; i++) { const p = poly[i], q = poly[(i + 1) % n]; area += p[0] * q[1] - q[0] * p[1]; }
  const s = area > 0 ? 1 : -1;
  for (let i = 0; i < n; i++) {
    const p = poly[i], q = poly[(i + 1) % n], len = dist(p[0], p[1], q[0], q[1]); if (len < 0.01) continue;
    const dx = (q[0] - p[0]) / len, dz = (q[1] - p[1]) / len;
    const w = { x0: p[0], z0: p[1], x1: q[0], z1: q[1], dx, dz, len, nx: dz * s, nz: -dx * s, h, tag, stamp: 0 };
    cInsert(wallGrid, w.x0, w.z0, w.x1, w.z1, w);
  }
}
export function addBox(x0, z0, x1, z1, h, tag = null) { addSolid([[x0, z0], [x1, z0], [x1, z1], [x0, z1]], h, tag); }
export function addRound(x, z, r, h = 6) { cInsert(circGrid, x - r, z - r, x + r, z + r, { x, z, r, h }); }

// Push a circle out of the static world. Returns true on contact; res gets corrected x,z and the contact normal.
export function collideCircle(x, z, r, res) {
  let hit = false; res.nx = 0; res.nz = 0;
  for (let pass = 0; pass < 2; pass++) {
    const cx0 = Math.floor((x - r) / CC), cx1 = Math.floor((x + r) / CC), cz0 = Math.floor((z - r) / CC), cz1 = Math.floor((z + r) / CC);
    for (let cx = cx0; cx <= cx1; cx++) for (let cz = cz0; cz <= cz1; cz++) {
      const k = (cx + 1024) * 2048 + cz + 1024;
      const ws = wallGrid.get(k);
      if (ws) for (const w of ws) {
        const t = clamp((x - w.x0) * w.dx + (z - w.z0) * w.dz, 0, w.len);
        const px = w.x0 + w.dx * t, pz = w.z0 + w.dz * t;
        const side = (x - px) * w.nx + (z - pz) * w.nz; // >0 outside
        const d2 = (x - px) ** 2 + (z - pz) ** 2;
        if (d2 >= r * r || side < -2.5) continue;
        if (side <= 0.001 && (t <= 0 || t >= w.len)) continue; // behind a corner: the adjacent wall handles it
        hit = true;
        if (side > 0.001) { const d = Math.sqrt(d2); x = px + (x - px) / d * r; z = pz + (z - pz) / d * r; res.nx = (x - px) / r; res.nz = (z - pz) / r; }
        else { x = px + w.nx * r; z = pz + w.nz * r; res.nx = w.nx; res.nz = w.nz; }
      }
      const cs = circGrid.get(k);
      if (cs) for (const c of cs) {
        const dx = x - c.x, dz = z - c.z, rr = r + c.r, d2 = dx * dx + dz * dz;
        if (d2 >= rr * rr) continue;
        const d = Math.sqrt(d2) || 0.001; hit = true;
        res.nx = dx / d; res.nz = dz / d; x = c.x + res.nx * rr; z = c.z + res.nz * rr;
      }
    }
  }
  if (x < BX0 + r) { x = BX0 + r; hit = true; res.nx = 1; res.nz = 0; }
  if (x > BX1 - r) { x = BX1 - r; hit = true; res.nx = -1; res.nz = 0; }
  if (z < BZ0 + r) { z = BZ0 + r; hit = true; res.nx = 0; res.nz = 1; }
  if (z > BZ1 - r) { z = BZ1 - r; hit = true; res.nx = 0; res.nz = -1; }
  res.x = x; res.z = z;
  return hit;
}
let stamp = 0;
// Ray against walls and the ground. Returns distance to the first hit, or maxT if clear.
export function rayCast(ox, oy, oz, dx, dy, dz, maxT) {
  stamp++;
  let best = maxT;
  const steps = Math.ceil(maxT / (CC * 0.5));
  for (let s = 0; s <= steps; s++) {
    const t = Math.min(maxT, s * CC * 0.5);
    if (t > best + CC) break;
    const ws = wallGrid.get((Math.floor((ox + dx * t) / CC) + 1024) * 2048 + Math.floor((oz + dz * t) / CC) + 1024); if (!ws) continue;
    for (const w of ws) {
      if (w.stamp === stamp) continue; w.stamp = stamp;
      const den = dx * w.dz - dz * w.dx; if (Math.abs(den) < 1e-9) continue;
      const tt = ((w.x0 - ox) * w.dz - (w.z0 - oz) * w.dx) / den;
      if (tt < 0 || tt >= best) continue;
      const u = ((w.x0 - ox) * dz - (w.z0 - oz) * dx) / den;
      if (u < 0 || u > w.len) continue;
      const y = oy + dy * tt; if (y > w.h || y < 0) continue;
      best = tt;
    }
  }
  if (dy < -1e-6) { const tg = (oy - 0.02) / -dy; if (tg < best) best = tg; }
  return best;
}
export function lineOfSight(ax, ay, az, bx, by, bz) {
  const d = Math.hypot(bx - ax, by - ay, bz - az); if (d < 0.01) return true;
  return rayCast(ax, ay, az, (bx - ax) / d, (by - ay) / d, (bz - az) / d, d) >= d - 0.05;
}
export function isClear(x, z, r) { const res = {}; return !collideCircle(x, z, r, res); }

// ---------- buildings ----------
const unflat = f => { const p = []; for (let i = 0; i < f.length; i += 2) p.push([f[i], f[i + 1]]); return p; };
for (const [flat, h, name, kind] of DATA.buildings) M.buildings.push({ poly: unflat(flat), h, name, kind, color: (flat[0] * 7 + flat[1] * 13 | 0) & 15, real: true });
const STYLE = ['house', 'shop', 'warehouse'];
function rectPoly(x, z, w, d, face) { // face = heading the front looks toward
  const fx = Math.sin(face), fz = Math.cos(face), rx = -fz, rz = fx, hw = w / 2, hd = d / 2;
  return [[x + fx * hd - rx * hw, z + fz * hd - rz * hw], [x + fx * hd + rx * hw, z + fz * hd + rz * hw], [x - fx * hd + rx * hw, z - fz * hd + rz * hw], [x - fx * hd - rx * hw, z - fz * hd - rz * hw]];
}
const houses = DATA.houses.map(([x, z, w, d, face, h, st, col]) => ({ x, z, w, d, face, h, kind: STYLE[st], color: col, gone: false }));
for (const [kind, name, flat] of DATA.areas) M.areas.push({ kind, name, poly: unflat(flat) });

// ---------- story places ----------
function crossing(a, b) {
  for (const n of M.nodes) { let ha = false, hb = false; for (const l of n.all) { if (l.e.name === a) ha = true; if (l.e.name === b) hb = true; } if (ha && hb) return n; }
  throw new Error(`no crossing of ${a} and ${b}`);
}
function frontage(x, z, out) { // LOC for a door at x,z facing heading `out`
  const ne = nearestEdge(x, z, 80, drivable) || nearestEdge(x, z, 200);
  if (!ne) throw new Error(`no road near place at ${x},${z}`);
  const e = ne.e, side = ((x - ne.x) * -e.fz + (z - ne.z) * e.fx) > 0 ? 1 : -1; // which side of the street we are on
  // lane nearest us: traffic direction keeps us on its right
  const dir = side > 0 ? 1 : -1, off = e.w / 2 - 1.0; // parked at the kerb on our side
  const fx = e.fx * (e.oneway ? 1 : dir), fz = e.fz * (e.oneway ? 1 : dir);
  return { x, z, out, rx: ne.x + (x - ne.x) / ne.d * off, rz: ne.z + (z - ne.z) / ne.d * off, rh: Math.atan2(fx, fz), street: e.name };
}
function brand(key, o) {
  let b;
  if (o.poi) { // a real named building
    b = M.buildings.find(q => q.name === o.poi); if (!b) throw new Error('no building named ' + o.poi);
    let cx = 0, cz = 0; for (const p of b.poly) { cx += p[0]; cz += p[1]; } cx /= b.poly.length; cz /= b.poly.length;
    const ne = nearestEdge(cx, cz, 300, drivable);
    // door: the point of the footprint nearest the street, pushed out a little
    let best = null, bd = 1e9; const n = b.poly.length;
    for (let i = 0; i < n; i++) { const p = b.poly[i], q = b.poly[(i + 1) % n]; const mx = (p[0] + q[0]) / 2, mz = (p[1] + q[1]) / 2, d = dist(mx, mz, ne.x, ne.z); if (d < bd) { bd = d; best = [mx, mz]; } }
    const out = Math.atan2(ne.x - best[0], ne.z - best[1]);
    LOC[key] = { ...frontage(best[0] + Math.sin(out) * 2, best[1] + Math.cos(out) * 2, out), name: o.poi, bx: cx, bz: cz };
    b.key = key; if (o.sign) M.signs.push({ x: best[0] + Math.sin(out) * 0.3, z: best[1] + Math.cos(out) * 0.3, y: Math.min(b.h - 1, 4.6), h: out, text: o.sign, w: 12 });
    return;
  }
  const N = crossing(o.cross[0], o.cross[1]);
  const tx = N.x + (o.dx || 0), tz = N.z + (o.dz || 0);
  let h = null, hd = 1e9;
  for (const q of houses) { if (q.gone || q.key) continue; const d = dist(q.x, q.z, tx, tz) + (o.on && nearestEdge(q.x + Math.sin(q.face) * (q.d / 2 + 6), q.z + Math.cos(q.face) * (q.d / 2 + 6), 30, drivable)?.e.name !== o.on ? 400 : 0); if (d < hd) { hd = d; h = q; } }
  if (!h || hd > 260) throw new Error('no lot for ' + key);
  // rebuild the lot to the requested size, keeping the front line; clear neighbours it swallows
  const fx = Math.sin(h.face), fz = Math.cos(h.face);
  const w = o.w || h.w, d = o.d || h.d, frontX = h.x + fx * h.d / 2, frontZ = h.z + fz * h.d / 2;
  h.x = frontX - fx * d / 2; h.z = frontZ - fz * d / 2; h.w = w; h.d = d; h.h = o.h || h.h; h.kind = o.style || 'shop'; h.key = key;
  h.sign = o.sign || ''; h.awning = o.awning; if (o.color !== undefined) h.rgb = o.color;
  const R = Math.hypot(w, d) / 2 + 1;
  for (const q of houses) if (q !== h && !q.key && dist(q.x, q.z, h.x, h.z) < R + Math.hypot(q.w, q.d) / 2) {
    // precise test in the new building's frame
    const lx = (q.x - h.x) * -fz + (q.z - h.z) * fx, lz = (q.x - h.x) * fx + (q.z - h.z) * fz;
    if (Math.abs(lx) < w / 2 + Math.max(q.w, q.d) / 2 + 1 && Math.abs(lz) < d / 2 + Math.max(q.w, q.d) / 2 + 1) q.gone = true;
  }
  for (const b2 of M.buildings) if (b2.real && !b2.key) { const p = b2.poly[0]; const lx = (p[0] - h.x) * -fz + (p[1] - h.z) * fx, lz = (p[0] - h.x) * fx + (p[1] - h.z) * fz; if (Math.abs(lx) < w / 2 + 2 && Math.abs(lz) < d / 2 + 2) b2.gone = true; }
  LOC[key] = { ...frontage(frontX + fx * 1.8, frontZ + fz * 1.8, h.face), name: o.sign || key, bx: h.x, bz: h.z };
}
// Offset from a place: fwd metres out toward the street, right metres to the right when facing out.
export function at(loc, fwd = 0, right = 0) {
  const L = typeof loc === 'string' ? LOC[loc] : loc;
  if (!L) throw new Error('unknown place ' + loc);
  const ox = Math.sin(L.out), oz = Math.cos(L.out);
  return { x: L.x + ox * fwd - oz * right, z: L.z + oz * fwd + ox * right, h: L.out };
}
// Where to park / spawn a car in front of a place.
export function road(loc, along = 0) {
  const L = typeof loc === 'string' ? LOC[loc] : loc;
  if (!L) throw new Error('unknown place ' + loc);
  return { x: L.rx + Math.sin(L.rh) * along, z: L.rz + Math.cos(L.rh) * along, h: L.rh };
}

// Real landmarks keep their real names. Story businesses are fictional, set at real street corners.
const PLACES = {
  church: { poi: 'Saint Ambrose Catholic Church' },
  bocce: { poi: 'Italia-America Bocce Club' },
  policehq: { poi: 'Metropolitan Police Department Second District' },
  bakery: { cross: ['Marconi Avenue', 'Daggett Avenue'], on: 'Marconi Avenue', w: 16, d: 15, h: 7, sign: "CARUSO'S BAKERY", color: 0xb5533c, awning: 0xc23b2e },
  club: { cross: ['Marconi Avenue', 'Bischoff Avenue'], on: 'Marconi Avenue', w: 20, d: 17, h: 7, sign: 'MORETTI SOCIAL CLUB', color: 0x8c4a3a, awning: 0x1f5a36 },
  safehouse: { cross: ['Edwards Street', 'Elizabeth Avenue'], w: 8, d: 13, h: 6.6, style: 'house', color: 0x9a4e3c },
  chop: { cross: ['Macklind Avenue', 'Northrup Avenue'], w: 28, d: 22, h: 8, style: 'garage', sign: 'TWO-TONE AUTO BODY', color: 0x7d8a8f },
  guns: { cross: ['Macklind Avenue', 'Southwest Avenue'], w: 15, d: 14, h: 6, sign: 'HILL ARMS & TACKLE', color: 0x6e6a5c, awning: 0x333333 },
  respray: { cross: ['South Kingshighway Boulevard', 'Southwest Avenue'], w: 24, d: 20, h: 7, style: 'garage', sign: 'KINGSHIGHWAY PAINT & BODY', color: 0x4d7a9c },
  pub: { cross: ['Tamm Avenue', 'Clayton Avenue'], w: 18, d: 16, h: 7, sign: 'THE CLOVER LEAF', color: 0x4a5d3a, awning: 0x1e6b2e },
  garage: { cross: ['Tamm Avenue', 'Manchester Avenue'], w: 24, d: 20, h: 7, style: 'garage', sign: 'DOGTOWN MOTORS', color: 0x55604f },
  meat: { cross: ['Sublette Avenue', 'Manchester Avenue'], w: 52, d: 36, h: 11, style: 'warehouse', sign: 'LOMBARDO MEAT PACKING', color: 0xa39f93 },
  imports: { cross: ['Knox Industrial Drive', 'Knox Avenue'], w: 40, d: 28, h: 10, style: 'warehouse', sign: 'MORETTI IMPORTS', color: 0x8b6f55 },
  mansion: { cross: ['Clifton Avenue', 'Simpson Avenue'], w: 26, d: 18, h: 9, style: 'mansion', color: 0xd8cfbb },
  stash1: { cross: ['January Avenue', 'Southwest Avenue'], w: 16, d: 14, h: 6, style: 'warehouse', color: 0x7a6f66 },
  stash2: { cross: ['Morganford Road', 'Arsenal Street'], w: 18, d: 14, h: 6, style: 'warehouse', color: 0x6f7477 },
  stash3: { cross: ['Brannon Avenue', 'Columbia Avenue'], w: 16, d: 14, h: 6, style: 'warehouse', color: 0x857565 },
  jewelry: { cross: ['Manchester Avenue', 'Tower Grove Avenue'], w: 20, d: 16, h: 7, sign: 'GROVE DIAMOND EXCHANGE', color: 0xd9d2c4, awning: 0x1c2a4a },
  depot: { cross: ['Manchester Avenue', 'South Kingshighway Boulevard'], dx: 120, w: 34, d: 20, h: 8, style: 'civic', sign: 'GATEWAY BUS DEPOT', color: 0xb9b2a4 },
  cigars: { cross: ['Hampton Avenue', 'Columbia Avenue'], w: 13, d: 14, h: 6, sign: "PAULIE'S CIGARS", color: 0x70503c, awning: 0x6b1f1f },
  grotto: { cross: ['Shaw Avenue', 'Macklind Avenue'], w: 22, d: 18, h: 7, sign: 'RISTORANTE LA GROTTA', color: 0x9c6b4f, awning: 0x7a1f1f },
  hotel: { cross: ['South Kingshighway Boulevard', 'Shaw Boulevard'], w: 36, d: 30, h: 46, style: 'tower', sign: 'PARKVIEW HOTEL', color: 0xc8b89a },
  hospital: { cross: ['South Kingshighway Boulevard', 'Oakland Avenue'], w: 44, d: 34, h: 30, style: 'tower', sign: 'ST. LOUIS GENERAL HOSPITAL', color: 0xd8dde2 },
  deli: { cross: ['Shaw Avenue', 'Edwards Street'], w: 13, d: 14, h: 7, sign: 'VITALE BROS. SALUMERIA', color: 0xb58b6a, awning: 0xc23b2e },
  barber: { cross: ['Marconi Avenue', 'Wilson Avenue'], dz: -60, w: 11, d: 14, h: 7, sign: "GINO'S BARBER SHOP", color: 0x9aa7ad, awning: 0x24457a },
  laundry: { cross: ['Macklind Avenue', 'Bischoff Avenue'], w: 13, d: 14, h: 6, sign: 'MACKLIND LAUNDROMAT', color: 0xb9b9a8, awning: 0x2d6f8f },
};
for (const k in PLACES) brand(k, PLACES[k]);

function areaLoc(key, name) {
  const a = M.areas.find(q => q.name === name); if (!a) throw new Error('no area ' + name);
  let cx = 0, cz = 0, n = 0; for (const p of a.poly) { if (p[0] < BX0 || p[0] > BX1 || p[1] < BZ0 || p[1] > BZ1) continue; cx += p[0]; cz += p[1]; n++; } cx /= n; cz /= n;
  const ne = nearestEdge(cx, cz, 900, drivable);
  LOC[key] = { ...frontage(cx, cz, Math.atan2(ne.x - cx, ne.z - cz)), name, bx: cx, bz: cz };
}
areaLoc('berra', 'Berra Park'); areaLoc('imo', 'Piazza Imo'); areaLoc('garden', 'Missouri Botanical Garden');
areaLoc('towergrove', 'Tower Grove Park'); areaLoc('sublettepark', 'Sublette Park');
areaLoc('cemetery', 'Hillcrest Abbey');
{ // the rail yards: the longest stretch of track
  let best = null, bl = 0;
  for (const r of M.rails) { let l = 0; for (let i = 2; i < r.length; i += 2) l += dist(r[i - 2], r[i - 1], r[i], r[i + 1]); if (l > bl) { bl = l; best = r; } }
  const i = (best.length >> 2) * 2, x = best[i], z = best[i + 1], ne = nearestEdge(x, z, 900, drivable);
  LOC.railyard = { ...frontage(x, z, Math.atan2(ne.x - x, ne.z - z)), name: 'Rail Yards', bx: x, bz: z };
}

// finalize buildings + collision
for (const h of houses) if (!h.gone) M.buildings.push({ poly: rectPoly(h.x, h.z, h.w, h.d, h.face), h: h.h, kind: h.kind, color: h.color, rgb: h.rgb, face: h.face, x: h.x, z: h.z, w: h.w, d: h.d, sign: h.sign, awning: h.awning, key: h.key, name: '' });
M.buildings = M.buildings.filter(b => !b.gone);
for (const b of M.buildings) addSolid(b.poly, b.h + 3, b.key || null);
for (const [x, z] of M.trees) addRound(x, z, 0.35, 5);

// Checkpoints around a park's perimeter, snapped to the streets that border it.
export function raceLoop(name) {
  const a = M.areas.find(q => q.name === name); if (!a) throw new Error('no area ' + name);
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const p of a.poly) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
  x0 = Math.max(x0, BX0 + 40); x1 = Math.min(x1, BX1 - 40); z0 = Math.max(z0, BZ0 + 40); z1 = Math.min(z1, BZ1 - 40); // parks can run past the edge of the map
  const ok = n => n.nb.some(l => l.e.cls >= 2 && l.e.cls <= 5), mx = (x0 + x1) / 2, mz = (z0 + z1) / 2, m = 14;
  const raw = [[x0 - m, z0 - m], [mx, z0 - m], [x1 + m, z0 - m], [x1 + m, mz], [x1 + m, z1 + m], [mx, z1 + m], [x0 - m, z1 + m], [x0 - m, mz]];
  const pts = []; for (const [x, z] of raw) { const n = nearestNode(x, z, ok); if (!pts.length || pts[pts.length - 1].id !== n.id) pts.push({ x: n.x, z: n.z, id: n.id }); }
  pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length]; p.h = Math.atan2(q.x - p.x, q.z - p.z); });
  return pts;
}
