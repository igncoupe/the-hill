// Builds the visible city from the map data: ground, streets, buildings, trees, lamps, sky, sun and the day/night cycle.
import * as THREE from 'three';
import { G, clamp, lerp, rng } from './util.js';
import { M, CLS, BOUNDS } from './map.js';
import { mergeGeometries } from '../lib/jsm/utils/BufferGeometryUtils.js';

// ---------- geometry builder ----------
class Builder {
  constructor() { this.p = []; this.n = []; this.u = []; this.c = []; this.i = []; }
  vert(x, y, z, nx, ny, nz, u, v, col) { this.p.push(x, y, z); this.n.push(nx, ny, nz); this.u.push(u, v); this.c.push(col.r, col.g, col.b); return this.p.length / 3 - 1; }
  quad(a, b, c, d, n, uv, col) { // a,b,c,d counter-clockwise seen from the normal side
    const i0 = this.vert(a[0], a[1], a[2], n[0], n[1], n[2], uv[0], uv[1], col), i1 = this.vert(b[0], b[1], b[2], n[0], n[1], n[2], uv[2], uv[1], col);
    const i2 = this.vert(c[0], c[1], c[2], n[0], n[1], n[2], uv[2], uv[3], col), i3 = this.vert(d[0], d[1], d[2], n[0], n[1], n[2], uv[0], uv[3], col);
    this.i.push(i0, i1, i2, i0, i2, i3);
  }
  tri(a, b, c, n, col) { const i0 = this.vert(a[0], a[1], a[2], n[0], n[1], n[2], 0, 0, col), i1 = this.vert(b[0], b[1], b[2], n[0], n[1], n[2], 1, 0, col), i2 = this.vert(c[0], c[1], c[2], n[0], n[1], n[2], 0.5, 1, col); this.i.push(i0, i1, i2); }
  // flat quad on the ground between two points with a width (world-space UVs)
  strip(x0, z0, x1, z1, w, y, col) {
    const len = Math.hypot(x1 - x0, z1 - z0) || 1, fx = (x1 - x0) / len, fz = (z1 - z0) / len, rx = -fz * w / 2, rz = fx * w / 2;
    const P = [[x0 + rx, z0 + rz], [x1 + rx, z1 + rz], [x1 - rx, z1 - rz], [x0 - rx, z0 - rz]];
    const ids = P.map(q => this.vert(q[0], y, q[1], 0, 1, 0, q[0] / 12, q[1] / 12, col));
    this.i.push(ids[0], ids[1], ids[2], ids[0], ids[2], ids[3]);
  }
  disc(x, z, r, y, col, seg = 10) {
    const c = this.vert(x, y, z, 0, 1, 0, x / 12, z / 12, col); let prev = -1, first = -1;
    for (let k = 0; k < seg; k++) { const a = k / seg * Math.PI * 2, px = x + Math.sin(a) * r, pz = z + Math.cos(a) * r; const id = this.vert(px, y, pz, 0, 1, 0, px / 12, pz / 12, col); if (prev >= 0) this.i.push(c, prev, id); else first = id; prev = id; }
    this.i.push(c, prev, first);
  }
  poly(pts, y, col) { // flat polygon facing up
    const contour = pts.map(q => new THREE.Vector2(q[0], q[1]));
    const tris = THREE.ShapeUtils.triangulateShape(contour, []);
    const base = this.p.length / 3;
    for (const q of pts) this.vert(q[0], y, q[1], 0, 1, 0, q[0] / 12, q[1] / 12, col);
    for (const t of tris) {
      const a = pts[t[0]], b = pts[t[1]], c = pts[t[2]];
      const up = (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]) > 0; // cross product y component
      if (up) this.i.push(base + t[0], base + t[1], base + t[2]); else this.i.push(base + t[0], base + t[2], base + t[1]);
    }
  }
  box(cx, y0, cz, w, h, d, col, rot = 0) {
    const c = Math.cos(rot), s = Math.sin(rot);
    const P = (lx, y, lz) => [cx + lx * c + lz * s, y, cz - lx * s + lz * c];
    const N = (lx, lz) => [lx * c + lz * s, 0, -lx * s + lz * c];
    const x = w / 2, z = d / 2, y1 = y0 + h, uv = [0, 0, 1, 1];
    this.quad(P(-x, y0, z), P(x, y0, z), P(x, y1, z), P(-x, y1, z), N(0, 1), uv, col);
    this.quad(P(x, y0, -z), P(-x, y0, -z), P(-x, y1, -z), P(x, y1, -z), N(0, -1), uv, col);
    this.quad(P(x, y0, z), P(x, y0, -z), P(x, y1, -z), P(x, y1, z), N(1, 0), uv, col);
    this.quad(P(-x, y0, -z), P(-x, y0, z), P(-x, y1, z), P(-x, y1, -z), N(-1, 0), uv, col);
    this.quad(P(-x, y1, z), P(x, y1, z), P(x, y1, -z), P(-x, y1, -z), [0, 1, 0], uv, col);
  }
  mesh(mat) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.i); g.computeBoundingSphere();
    return new THREE.Mesh(g, mat);
  }
  get empty() { return this.i.length === 0; }
}

// ---------- photo textures (Poly Haven, CC0) ----------
const TEX = {};
export async function loadTextures() {
  const L = new THREE.TextureLoader(), names = ['grass', 'asphalt', 'concrete', 'brick_red', 'brick_worn', 'corrugated_metal', 'roof_slates'];
  await Promise.all(names.flatMap(n => ['diff', 'nor'].map(async k => { const t = await L.loadAsync(`assets/tex/${n}_${k}.jpg`); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (k === 'diff') t.colorSpace = THREE.SRGBColorSpace; TEX[`${n}_${k}`] = t; })));
}
const rep = (t, r) => { const c = t.clone(); c.repeat.set(r, r); c.needsUpdate = true; return c; };

// ---------- procedural textures ----------
function canvasTex(w, h, draw, repeat = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
function noiseTex() {
  return canvasTex(256, 256, (g, w, h) => {
    const R = rng(5); const id = g.createImageData(w, h);
    for (let i = 0; i < w * h; i++) { const v = 205 + R() * 50; id.data[i * 4] = id.data[i * 4 + 1] = id.data[i * 4 + 2] = v; id.data[i * 4 + 3] = 255; }
    g.putImageData(id, 0, 0);
    for (let k = 0; k < 40; k++) { g.fillStyle = `rgba(0,0,0,${0.03 + R() * 0.05})`; g.beginPath(); g.ellipse(R() * w, R() * h, 8 + R() * 30, 4 + R() * 14, R() * 3, 0, 7); g.fill(); }
  });
}
// 2 windows x 2 floors of brick wall. Light brick so vertex colours can tint it.
// 2 windows x 2 floors of wall: real brick photo with windows painted over it. mode: 'diff' | 'nor' | 'emit'
function brickTex(mode, base = 'brick_red') {
  const t = canvasTex(1024, 1024, (g, w, h) => {
    if (mode === 'emit') { g.fillStyle = '#000'; g.fillRect(0, 0, w, h); }
    else { const img = TEX[base + (mode === 'nor' ? '_nor' : '_diff')].image, n = base === 'brick_red' ? 4 : 2, sz = 1024 / n; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) g.drawImage(img, x * sz, y * sz, sz, sz); if (mode === 'diff') { g.fillStyle = 'rgba(255,240,225,0.18)'; g.fillRect(0, 0, w, h); } }
    for (let fy = 0; fy < 2; fy++) for (let fx = 0; fx < 2; fx++) {
      const x = fx * 512 + 156, y = fy * 512 + 104, ww = 200, hh = 300;
      if (mode === 'emit') {
        if ((fx + fy) % 2 === 0) { const gr = g.createLinearGradient(0, y, 0, y + hh); gr.addColorStop(0, '#ffd99a'); gr.addColorStop(1, '#c98f4a'); g.fillStyle = gr; g.fillRect(x + 12, y + 12, ww - 24, hh - 24); g.fillStyle = '#000'; g.fillRect(x + ww / 2 - 6, y, 12, hh); g.fillRect(x, y + hh / 2 - 6, ww, 12); }
      } else if (mode === 'nor') { g.fillStyle = 'rgb(128,128,255)'; g.fillRect(x - 16, y - 28, ww + 32, hh + 48); }
      else {
        g.fillStyle = '#d9d2c4'; g.fillRect(x - 16, y - 28, ww + 32, 32); g.fillRect(x - 16, y + hh, ww + 32, 20);
        g.fillStyle = '#ece7dc'; g.fillRect(x, y, ww, hh);
        const gr = g.createLinearGradient(0, y, 0, y + hh); gr.addColorStop(0, '#34485a'); gr.addColorStop(1, '#141b24'); g.fillStyle = gr;
        g.fillRect(x + 12, y + 12, ww / 2 - 18, hh / 2 - 18); g.fillRect(x + ww / 2 + 6, y + 12, ww / 2 - 18, hh / 2 - 18);
        g.fillRect(x + 12, y + hh / 2 + 6, ww / 2 - 18, hh / 2 - 18); g.fillRect(x + ww / 2 + 6, y + hh / 2 + 6, ww / 2 - 18, hh / 2 - 18);
        g.fillStyle = 'rgba(255,255,255,0.10)'; g.beginPath(); g.moveTo(x + 12, y + hh * 0.4); g.lineTo(x + ww * 0.45, y + 12); g.lineTo(x + 12, y + 12); g.fill();
        g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x - 16, y + hh + 20, ww + 32, 6);
      }
    }
  });
  if (mode === 'nor') t.colorSpace = THREE.NoColorSpace;
  return t;
}
function glassTex(emissive) {
  return canvasTex(256, 256, (g, w, h) => {
    const R = rng(23);
    g.fillStyle = emissive ? '#000' : '#cfd6dc'; g.fillRect(0, 0, w, h);
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
      if (emissive) { if (R() < 0.3) { g.fillStyle = R() < 0.5 ? '#ffe2b0' : '#cfe4ff'; g.fillRect(x * 64 + 5, y * 64 + 8, 54, 44); } }
      else { const v = 40 + R() * 30; g.fillStyle = `rgb(${v},${v + 22},${v + 42})`; g.fillRect(x * 64 + 4, y * 64 + 6, 56, 48); g.fillStyle = 'rgba(255,255,255,0.10)'; g.fillRect(x * 64 + 4, y * 64 + 6, 56, 12); }
    }
  });
}
// one bay of storefront: big window, a door, dark trim
function shopTex(emissive) {
  return canvasTex(512, 256, (g, w, h) => {
    g.fillStyle = emissive ? '#000' : '#16191c'; g.fillRect(0, 0, w, h);
    const pane = (x, y, ww, hh) => { if (emissive) { const gr = g.createLinearGradient(0, y, 0, y + hh); gr.addColorStop(0, '#6b5a3a'); gr.addColorStop(1, '#b08a4a'); g.fillStyle = gr; } else { const gr = g.createLinearGradient(x, y, x + ww, y + hh); gr.addColorStop(0, '#3a4a58'); gr.addColorStop(0.5, '#1a222b'); gr.addColorStop(1, '#2c3844'); g.fillStyle = gr; } g.fillRect(x, y, ww, hh); if (!emissive) { g.fillStyle = 'rgba(255,255,255,0.07)'; g.beginPath(); g.moveTo(x, y + hh); g.lineTo(x + ww * 0.5, y); g.lineTo(x + ww * 0.7, y); g.lineTo(x + ww * 0.2, y + hh); g.fill(); } };
    pane(14, 22, 300, 178); pane(14, 6, 300, 10); pane(350, 30, 130, 220); pane(350, 6, 130, 18);
    if (!emissive) { g.fillStyle = '#0c0d0e'; g.fillRect(0, 204, 330, 52); g.fillStyle = '#b8a070'; g.fillRect(462, 140, 8, 34); g.strokeStyle = '#2a2d30'; g.lineWidth = 6; g.strokeRect(14, 22, 300, 178); g.strokeRect(350, 30, 130, 220); }
  });
}
function metalTex() {
  return canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = '#e4e4e4'; g.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 8) { g.fillStyle = 'rgba(0,0,0,0.13)'; g.fillRect(x, 0, 3, h); g.fillStyle = 'rgba(255,255,255,0.25)'; g.fillRect(x + 4, 0, 2, h); }
    g.fillStyle = 'rgba(60,30,10,0.10)'; for (let k = 0; k < 30; k++) g.fillRect(Math.random() * w, Math.random() * h, 2, 20 + Math.random() * 40);
  });
}
const SHOPNAMES = ['PIZZERIA', 'TRATTORIA', 'GELATO', 'BAKERY', 'MARKET', 'ESPRESSO', 'TAILOR', 'PHARMACY', 'HARDWARE', 'LIQUOR', 'RAVIOLI CO.', 'BARBER', 'TAVERN', 'FLORIST', 'PASTA HOUSE', 'IMPORTS'];
function signAtlas(names, dark) {
  const rows = names.length;
  const tex = canvasTex(1024, 64 * rows, (g, w, h) => {
    names.forEach((n, i) => {
      const y = i * 64;
      g.fillStyle = dark ? ['#16261c', '#2a1512', '#141c2c', '#222'][i % 4] : '#efe6d2'; g.fillRect(0, y, w, 64);
      g.strokeStyle = dark ? '#c9a55a' : '#7a1f1f'; g.lineWidth = 4; g.strokeRect(6, y + 6, w - 12, 52);
      g.fillStyle = dark ? '#f1dfae' : '#7a1f1f'; g.textAlign = 'center'; g.textBaseline = 'middle';
      let size = 40; g.font = `700 ${size}px Georgia, serif`;
      while (g.measureText(n).width > w - 60) { size -= 2; g.font = `700 ${size}px Georgia, serif`; }
      g.fillText(n, w / 2, y + 34);
    });
  }, false);
  return tex;
}

const BRICK = [0xffffff, 0xf2e2d8, 0xdccbc2, 0xfff2e2, 0xe9d2c2, 0xcdbdb4, 0xffe9da, 0xbfaea6, 0xf7e6dc, 0xd6c2b6, 0xffffff, 0xeedccf, 0xe2d6cc, 0xc9b6aa, 0xfaeee4, 0xd9c9bd].map(c => new THREE.Color(c));
const METAL = [0xcfcac0, 0xbdcacf, 0xdac4a8, 0xafb4b7, 0xe3dfd3, 0xc0b8ac, 0xccd4d9, 0xbab09f].map(c => new THREE.Color(c));
const TOWER = [0x9fb4c4, 0xc8b89a, 0x8a9aa8, 0xb0a898, 0x6f8496, 0xa9b6bf].map(c => new THREE.Color(c));
const ROOF = [0x3a3632, 0x4a403a, 0x2f3438, 0x5a4a40, 0x3d4a40, 0x44403c].map(c => new THREE.Color(c));
const ROOFT = [0xffffff, 0xd8c8b8, 0xb8b8c0, 0xe8d8c8, 0xc8d0c8, 0xa8a8a8].map(c => new THREE.Color(c));
const col = h => new THREE.Color(h);

const W = G.world = { mats: {}, time: 9, nightF: 0, sun: null, lampPools: [] };

export function buildWorld(scene) {
  const noise = noiseTex();
  const flatM = (k, map, nor, r) => new THREE.MeshStandardMaterial({ vertexColors: true, map: map ? rep(map, r) : noise, normalMap: nor ? rep(nor, r) : null, roughness: 0.95, metalness: 0, envMapIntensity: 0.35, polygonOffset: true, polygonOffsetFactor: -k, polygonOffsetUnits: -k * 4 });
  const mats = W.mats = {
    brick: new THREE.MeshStandardMaterial({ vertexColors: true, map: brickTex('diff'), normalMap: brickTex('nor'), emissiveMap: brickTex('emit'), emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.92, envMapIntensity: 0.3 }),
    brick2: new THREE.MeshStandardMaterial({ vertexColors: true, map: brickTex('diff', 'brick_worn'), normalMap: brickTex('nor', 'brick_worn'), emissiveMap: brickTex('emit'), emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.92, envMapIntensity: 0.3 }),
    glass: new THREE.MeshStandardMaterial({ vertexColors: true, map: glassTex(false), emissiveMap: glassTex(true), emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.18, metalness: 0.6, envMapIntensity: 1 }),
    metal: new THREE.MeshStandardMaterial({ vertexColors: true, map: rep(TEX.corrugated_metal_diff, 2.2), normalMap: rep(TEX.corrugated_metal_nor, 2.2), roughness: 0.6, metalness: 0.35, envMapIntensity: 0.5 }),
    plain: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, envMapIntensity: 0.3 }),
    roof: new THREE.MeshStandardMaterial({ vertexColors: true, map: rep(TEX.roof_slates_diff, 2), normalMap: rep(TEX.roof_slates_nor, 2), roughness: 0.85, envMapIntensity: 0.3 }),
    shop: new THREE.MeshStandardMaterial({ map: shopTex(false), emissiveMap: shopTex(true), roughness: 0.15, metalness: 0.55, emissive: 0xffffff, emissiveIntensity: 0, envMapIntensity: 1 }),
  };
  // ---- ground layers ----
  const ground = new Builder(), areasB = new Builder(), areas2 = new Builder(), walk = new Builder(), roadB = new Builder(), marks = new Builder();
  const pad = 1500;
  ground.quad([BOUNDS.x0 - pad, 0, BOUNDS.z1 + pad], [BOUNDS.x1 + pad, 0, BOUNDS.z1 + pad], [BOUNDS.x1 + pad, 0, BOUNDS.z0 - pad], [BOUNDS.x0 - pad, 0, BOUNDS.z0 - pad], [0, 1, 0], [(BOUNDS.x0 - pad) / 12, (BOUNDS.z1 + pad) / 12, (BOUNDS.x1 + pad) / 12, (BOUNDS.z0 - pad) / 12], col(0xb9c4a2));
  const AREA = { park: 0xd8f0b8, pitch: 0xc8ffb0, cemetery: 0xc8dca8, water: 0x2f5a78, parking: 0x4a4a4c, rail: 0x5a5046 };
  for (const a of M.areas) if (AREA[a.kind]) (a.kind === 'water' || a.kind === 'parking' || a.kind === 'rail' ? areas2 : areasB).poly(a.poly, 0, col(AREA[a.kind]));
  const cSide = col(0xd8d4cc), cRoad = [0xb0b0b4, 0xa8a8ac, 0x9a9a9e, 0x98989c, 0x949498, 0x909094, 0xa49e94].map(col), cYellow = col(0xc9a227), cWhite = col(0xcfcfcf), cGutter = col(0x343436), cKerb = col(0x8d8a83);
  for (const n of M.nodes) {
    if (!n.all.length) continue;
    let w = 0, cls = 6; for (const l of n.all) { w = Math.max(w, l.e.w); cls = Math.min(cls, l.e.cls); }
    roadB.disc(n.x, n.z, w / 2, 0, cRoad[cls]);
    if (cls >= 2 && cls <= 5) walk.disc(n.x, n.z, w / 2 + 3, 0, cSide);
  }
  for (const e of M.edges) {
    roadB.strip(e.x0, e.z0, e.x1, e.z1, e.w, 0, cRoad[e.cls]);
    if (e.cls >= 2 && e.cls <= 5) walk.strip(e.x0, e.z0, e.x1, e.z1, e.w + 6, 0, cSide);
    if (e.cls === CLS.alley || e.len < 14) continue;
    const trim = e.w * 0.7, x0 = e.x0 + e.fx * trim, z0 = e.z0 + e.fz * trim, x1 = e.x1 - e.fx * trim, z1 = e.z1 - e.fz * trim;
    if (e.cls >= 2 && e.cls <= 5) for (const sd of [1, -1]) { // gutter and kerb edge
      const g0 = (e.w / 2 - 0.2) * sd, k0 = (e.w / 2 + 0.12) * sd;
      marks.strip(x0 - e.fz * g0, z0 + e.fx * g0, x1 - e.fz * g0, z1 + e.fx * g0, 0.4, 0, cGutter); marks.strip(x0 - e.fz * k0, z0 + e.fx * k0, x1 - e.fz * k0, z1 + e.fx * k0, 0.18, 0, cKerb);
    }
    if (!e.oneway) { // double yellow
      if (e.cls <= 4) { marks.strip(x0 - e.fz * 0.18, z0 + e.fx * 0.18, x1 - e.fz * 0.18, z1 + e.fx * 0.18, 0.14, 0, cYellow); marks.strip(x0 + e.fz * 0.18, z0 - e.fx * 0.18, x1 + e.fz * 0.18, z1 - e.fx * 0.18, 0.14, 0, cYellow); }
    } else if (e.w >= 9) { // dashed lane lines
      const lanes = e.w >= 12 ? 3 : 2;
      for (let l = 1; l < lanes; l++) {
        const off = -e.w / 2 + e.w * l / lanes;
        for (let s = trim; s < e.len - trim - 3; s += 12) marks.strip(e.x0 + e.fx * s - e.fz * off, e.z0 + e.fz * s + e.fx * off, e.x0 + e.fx * (s + 3) - e.fz * off, e.z0 + e.fz * (s + 3) + e.fx * off, 0.15, 0, cWhite);
      }
    }
  }
  for (const nd of M.nodes) { // crosswalks on the bigger streets, stop bars on the side streets
    const rs = nd.all.filter(l => l.e.cls >= 2 && l.e.cls <= 5); if (rs.length < 3) continue;
    let wmax = 0, big = false; for (const l of rs) { wmax = Math.max(wmax, l.e.w); if (l.e.cls <= 4) big = true; }
    for (const l of rs) {
      const e = l.e, sgn = e.a === nd.id ? 1 : -1, fx = e.fx * sgn, fz = e.fz * sgn, d = wmax / 2 + 1.2; if (e.len < d * 2 + 6) continue;
      const cx = nd.x + fx * d, cz = nd.z + fz * d;
      if (big && e.cls <= 4) { const n = Math.floor((e.w - 0.8) / 1.1); for (let k = 0; k < n; k++) { const o = -e.w / 2 + 0.7 + k * 1.1; marks.strip(cx - fz * o, cz + fx * o, cx - fz * o + fx * 2.4, cz + fx * o + fz * 2.4, 0.5, 0, cWhite); } }
      else { const o = e.oneway ? 0 : e.w / 4, hw = e.oneway ? e.w / 2 - 0.5 : e.w / 4 - 0.25; marks.strip(cx + fz * (o - hw) * -1 - fz * 0, cz - fx * (o - hw) * -1, cx + fz * (o + hw) * -1, cz - fx * (o + hw) * -1, 0.35, 0, cWhite); }
    }
  }
  for (const r of M.rails) for (let i = 2; i < r.length; i += 2) {
    areas2.strip(r[i - 2], r[i - 1], r[i], r[i + 1], 3.2, 0, col(0x4f463c));
    const dx = r[i] - r[i - 2], dz = r[i + 1] - r[i - 1], L = Math.hypot(dx, dz) || 1, ox = -dz / L * 0.72, oz = dx / L * 0.72;
    marks.strip(r[i - 2] + ox, r[i - 1] + oz, r[i] + ox, r[i + 1] + oz, 0.12, 0, col(0x8a8a8a)); marks.strip(r[i - 2] - ox, r[i - 1] - oz, r[i] - ox, r[i + 1] - oz, 0.12, 0, col(0x8a8a8a));
  }
  const layers = [[ground, flatM(0, TEX.grass_diff, TEX.grass_nor, 2.4)], [areasB, flatM(1, TEX.grass_diff, TEX.grass_nor, 2.4)], [areas2, flatM(2)], [walk, (() => { const m = flatM(3, TEX.concrete_diff, TEX.concrete_nor, 3); m.color.setScalar(1.75); return m; })()], [roadB, flatM(4, TEX.asphalt_diff, TEX.asphalt_nor, 2)], [marks, flatM(5)]];
  layers.forEach(([b, mat], k) => { if (b.empty) return; const m = b.mesh(mat); m.receiveShadow = true; m.renderOrder = -10 + k; scene.add(m); });

  // ---- buildings, chunked for culling ----
  const CH = 400, chunks = new Map();
  const B = (x, z, mat) => { const k = `${Math.floor(x / CH)},${Math.floor(z / CH)},${mat}`; let b = chunks.get(k); if (!b) chunks.set(k, b = new Builder()); return b; };
  const keyed = M.buildings.filter(b => b.sign), keyedNames = keyed.map(b => b.sign).concat(M.signs.map(s => s.text));
  const genericAtlas = signAtlas(SHOPNAMES, false), keyAtlas = signAtlas(keyedNames.length ? keyedNames : ['-'], true);
  const signGeneric = new Builder(), signKeyed = new Builder();
  const R = rng(77);
  for (const b of M.buildings) {
    const P = b.poly, n = P.length, x0 = P[0][0], z0 = P[0][1];
    const kind = b.kind;
    const mat = kind === 'tower' ? 'glass' : (kind === 'warehouse' || kind === 'industrial' || kind === 'garage') ? 'metal' : (b.color % 3 === 1 && b.rgb === undefined && kind !== 'church') ? 'brick2' : 'brick';
    const pal = mat === 'glass' ? TOWER : mat === 'metal' ? METAL : BRICK;
    const c = b.rgb !== undefined ? col(b.rgb).lerp(col(0xffffff), mat === 'glass' ? 0 : 0.55) : kind === 'church' ? col(0xfff0e0) : kind === 'mansion' ? col(0xfff6e8) : pal[b.color % pal.length];
    const wb = B(x0, z0, mat), rb = B(x0, z0, 'plain'), gb = B(x0, z0, 'roof');
    let area = 0; for (let i = 0; i < n; i++) { const p = P[i], q = P[(i + 1) % n]; area += p[0] * q[1] - q[0] * p[1]; }
    const s = area > 0 ? 1 : -1;
    const floors = Math.max(1, Math.round(b.h / 3.3));
    for (let i = 0; i < n; i++) {
      const p = P[i], q = P[(i + 1) % n], len = Math.hypot(q[0] - p[0], q[1] - p[1]); if (len < 0.05) continue;
      const nx = (q[1] - p[1]) / len * s, nz = -(q[0] - p[0]) / len * s;
      const a = s > 0 ? q : p, d = s > 0 ? p : q; // order so the quad is CCW from outside
      let uv;
      if (mat === 'brick' || mat === 'brick2') uv = [0, 0, Math.max(1, Math.round(len / 3.4)) / 2, floors / 2];
      else if (mat === 'glass') uv = [0, 0, Math.max(1, Math.round(len / 3)) / 4, floors / 4];
      else uv = [0, 0, len / 6, b.h / 6];
      wb.quad([a[0], 0, a[1]], [d[0], 0, d[1]], [d[0], b.h, d[1]], [a[0], b.h, a[1]], [nx, 0, nz], uv, c);
    }
    const gable = kind === 'house' && b.face !== undefined;
    const rc = ROOF[b.color % ROOF.length], rc2 = ROOFT[b.color % ROOFT.length];
    if (gable) { // ridge runs front to back, with eaves, a door, steps, sometimes a porch and a chimney
      const rh = 2.1, y = b.h, ov = 0.4;
      const fx = Math.sin(b.face), fz = Math.cos(b.face), lx = fz, lz = -fx, hw = b.w / 2, hd = b.d / 2; // l = left to right seen from the street
      const pt = (r, yy, f) => [b.x + fx * f + lx * r, yy, b.z + fz * f + lz * r];
      gb.quad(pt(hw + ov, y - 0.25, hd + ov), pt(hw + ov, y - 0.25, -hd - ov), pt(0, y + rh, -hd - ov), pt(0, y + rh, hd + ov), [lx * 0.6, 0.8, lz * 0.6], [0, 0, b.d / 6, 0.8], rc2);
      gb.quad(pt(-hw - ov, y - 0.25, -hd - ov), pt(-hw - ov, y - 0.25, hd + ov), pt(0, y + rh, hd + ov), pt(0, y + rh, -hd - ov), [-lx * 0.6, 0.8, -lz * 0.6], [0, 0, b.d / 6, 0.8], rc2);
      rb.tri(pt(-hw, y, hd), pt(hw, y, hd), pt(0, y + rh, hd), [fx, 0, fz], c); rb.tri(pt(hw, y, -hd), pt(-hw, y, -hd), pt(0, y + rh, -hd), [-fx, 0, -fz], c);
      const trim = col([0xf2efe6, 0xe9e2d0, 0xdcd8cc, 0xffffff][b.color % 4]), doorC = col([0x3a2a20, 0x1f3a2c, 0x6a1f1f, 0x24324a, 0x2a2a2a, 0x5a3a24][(b.color + Math.floor(b.x)) % 6 < 0 ? 0 : Math.abs(b.color + Math.floor(b.x)) % 6]);
      const n = [fx, 0, fz], u = [0, 0, 1, 1], dx = (b.color % 2 ? -1 : 1) * b.w * 0.2, base = 0.6;
      rb.quad(pt(-hw - 0.04, 0, hd + 0.05), pt(hw + 0.04, 0, hd + 0.05), pt(hw + 0.04, base, hd + 0.05), pt(-hw - 0.04, base, hd + 0.05), n, u, col(0x8a877f)); // foundation
      rb.quad(pt(dx - 0.68, base, hd + 0.07), pt(dx + 0.68, base, hd + 0.07), pt(dx + 0.68, base + 2.32, hd + 0.07), pt(dx - 0.68, base + 2.32, hd + 0.07), n, u, trim);
      rb.quad(pt(dx - 0.5, base, hd + 0.09), pt(dx + 0.5, base, hd + 0.09), pt(dx + 0.5, base + 2.12, hd + 0.09), pt(dx - 0.5, base + 2.12, hd + 0.09), n, u, doorC);
      rb.box(b.x + fx * (hd + 0.75) + lx * dx, 0, b.z + fz * (hd + 0.75) + lz * dx, 1.7, base, 1.4, col(0xa6a39a), b.face); rb.box(b.x + fx * (hd + 1.65) + lx * dx, 0, b.z + fz * (hd + 1.65) + lz * dx, 1.7, base * 0.5, 0.45, col(0xa6a39a), b.face);
      if (b.color % 3 !== 0) { // porch roof on posts
        const py = base + 2.5, pw = 1.5;
        rb.quad(pt(dx - pw, py, hd + 1.55), pt(dx + pw, py, hd + 1.55), pt(dx + pw, py + 0.45, hd + 0.05), pt(dx - pw, py + 0.45, hd + 0.05), [fx * 0.3, 0.95, fz * 0.3], u, rc);
        rb.quad(pt(dx + pw, py, hd + 1.55), pt(dx - pw, py, hd + 1.55), pt(dx - pw, py + 0.45, hd + 0.05), pt(dx + pw, py + 0.45, hd + 0.05), [-fx * 0.3, -0.95, -fz * 0.3], u, trim);
        for (const sd of [-1, 1]) rb.box(b.x + fx * (hd + 1.42) + lx * (dx + sd * (pw - 0.12)), base, b.z + fz * (hd + 1.42) + lz * (dx + sd * (pw - 0.12)), 0.11, py - base, 0.11, trim, b.face);
      }
      if (b.color % 4 !== 1) rb.box(b.x - fx * hd * 0.45 + lx * hw * 0.5, y + 0.4, b.z - fz * hd * 0.45 + lz * hw * 0.5, 0.6, 1.9, 0.6, col(0x7a4a3c), b.face); // chimney
    } else {
      rb.poly(P, b.h, mat === 'glass' ? col(0x55585c) : rc);
      if ((mat !== 'brick' && mat !== 'brick2') || b.h > 8) { // parapet line / rooftop unit for variety
        if (b.w === undefined && R() < 0.5 && n >= 4) { const cx = (P[0][0] + P[2][0]) / 2, cz = (P[0][1] + P[2][1]) / 2; rb.box(cx, b.h, cz, 3 + R() * 3, 1.5 + R() * 1.5, 3 + R() * 3, col(0x77797c)); }
      }
    }
    if (b.face !== undefined && (kind === 'shop' || kind === 'garage' || kind === 'civic' || kind === 'warehouse' || kind === 'tower')) {
      const fx = Math.sin(b.face), fz = Math.cos(b.face), rx = fz, rz = -fx; // r runs left to right as seen from the street
      const front = (r, y, out) => [b.x + fx * (b.d / 2 + out) + rx * r, y, b.z + fz * (b.d / 2 + out) + rz * r];
      const hw = b.w / 2;
      if (kind === 'shop') {
        const sb = B(x0, z0, 'shop');
        sb.quad(front(-hw + 0.4, 0.05, 0.06), front(hw - 0.4, 0.05, 0.06), front(hw - 0.4, 2.7, 0.06), front(-hw + 0.4, 2.7, 0.06), [fx, 0, fz], [0, 0, Math.max(1, Math.round(b.w / 5)), 1], col(0xffffff));
        const ac = col(b.awning ?? [0xc23b2e, 0x1f5a36, 0x24457a, 0x333333, 0x7a1f1f, 0xb58b2a][b.color % 6]);
        rb.quad(front(-hw + 0.2, 2.75, 1.3), front(hw - 0.2, 2.75, 1.3), front(hw - 0.2, 3.3, 0.05), front(-hw + 0.2, 3.3, 0.05), [fx * 0.4, 0.9, fz * 0.4], [0, 0, 1, 1], ac);
        rb.quad(front(hw - 0.2, 2.75, 1.3), front(-hw + 0.2, 2.75, 1.3), front(-hw + 0.2, 3.3, 0.05), front(hw - 0.2, 3.3, 0.05), [-fx * 0.4, -0.9, -fz * 0.4], [0, 0, 1, 1], ac.clone().multiplyScalar(0.6));
      } else if (kind === 'garage') { // roll-up doors
        for (const r of [-b.w / 4, b.w / 4]) rb.quad(front(r - 3, 0, 0.05), front(r + 3, 0, 0.05), front(r + 3, 4, 0.05), front(r - 3, 4, 0.05), [fx, 0, fz], [0, 0, 1, 1], col(0x2c2f33));
      } else if (kind !== 'tower') rb.quad(front(-1.4, 0, 0.05), front(1.4, 0, 0.05), front(1.4, 2.6, 0.05), front(-1.4, 2.6, 0.05), [fx, 0, fz], [0, 0, 1, 1], col(0x2a2622));
      const sw = Math.min(b.w - 1, b.sign ? Math.max(8, b.sign.length * 0.62) : 6), sy = kind === 'shop' ? 3.45 : Math.min(b.h - 1.4, 5.2);
      if (b.sign) { const row = keyedNames.indexOf(b.sign), v0 = 1 - (row + 1) / keyedNames.length, v1 = 1 - row / keyedNames.length; signKeyed.quad(front(-sw / 2, sy, 0.08), front(sw / 2, sy, 0.08), front(sw / 2, sy + sw / 16, 0.08), front(-sw / 2, sy + sw / 16, 0.08), [fx, 0, fz], [0, v0, 1, v1], col(0xffffff)); }
      else if (kind === 'shop') { const row = b.color % SHOPNAMES.length + (Math.floor(b.x) & 1) * 0; const rr = (b.color * 5 + Math.floor(Math.abs(b.x))) % SHOPNAMES.length, v0 = 1 - (rr + 1) / SHOPNAMES.length, v1 = 1 - rr / SHOPNAMES.length; signGeneric.quad(front(-3, sy, 0.08), front(3, sy, 0.08), front(3, sy + 0.42, 0.08), front(-3, sy + 0.42, 0.08), [fx, 0, fz], [0, v0, 1, v1], col(0xffffff)); }
    }
    if (kind === 'church' && b.key === 'church') { // St. Ambrose's campanile
      const L = M.LOC.church, tx = L.x - Math.sin(L.out) * 5 - Math.cos(L.out) * 9, tz = L.z - Math.cos(L.out) * 5 + Math.sin(L.out) * 9;
      wb.box(tx, 0, tz, 5, 27, 5, c); rb.box(tx, 27, tz, 5.6, 0.6, 5.6, col(0xe8e0d0));
      rb.quad([tx - 2.8, 27.6, tz + 2.8], [tx + 2.8, 27.6, tz + 2.8], [tx, 31, tz], [tx, 31, tz], [0, 0.6, 0.8], [0, 0, 1, 1], col(0x7a4a3a));
      rb.quad([tx + 2.8, 27.6, tz - 2.8], [tx - 2.8, 27.6, tz - 2.8], [tx, 31, tz], [tx, 31, tz], [0, 0.6, -0.8], [0, 0, 1, 1], col(0x7a4a3a));
      rb.quad([tx + 2.8, 27.6, tz + 2.8], [tx + 2.8, 27.6, tz - 2.8], [tx, 31, tz], [tx, 31, tz], [0.8, 0.6, 0], [0, 0, 1, 1], col(0x7a4a3a));
      rb.quad([tx - 2.8, 27.6, tz - 2.8], [tx - 2.8, 27.6, tz + 2.8], [tx, 31, tz], [tx, 31, tz], [-0.8, 0.6, 0], [0, 0, 1, 1], col(0x7a4a3a));
      rb.box(tx, 31, tz, 0.25, 2.2, 0.25, col(0xd9c27a)); rb.box(tx, 32.2, tz, 1.3, 0.25, 0.25, col(0xd9c27a));
    }
  }
  for (const sgn of M.signs) { // signs on real buildings
    const fx = Math.sin(sgn.h), fz = Math.cos(sgn.h), rx = fz, rz = -fx, hw = sgn.w / 2;
    const row = keyedNames.indexOf(sgn.text), v0 = 1 - (row + 1) / keyedNames.length, v1 = 1 - row / keyedNames.length;
    const Pt = (r, y) => [sgn.x + rx * r, y, sgn.z + rz * r];
    signKeyed.quad(Pt(-hw, sgn.y), Pt(hw, sgn.y), Pt(hw, sgn.y + sgn.w / 16), Pt(-hw, sgn.y + sgn.w / 16), [fx, 0, fz], [0, v0, 1, v1], col(0xffffff));
  }
  for (const [k, b] of chunks) { const m = b.mesh(mats[k.split(',')[2]]); m.castShadow = m.receiveShadow = true; scene.add(m); }
  const signMat = t => new THREE.MeshStandardMaterial({ map: t, roughness: 0.8, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: 0.15 });
  W.signMats = [signMat(genericAtlas), signMat(keyAtlas)];
  if (!signGeneric.empty) scene.add(signGeneric.mesh(W.signMats[0]));
  if (!signKeyed.empty) scene.add(signKeyed.mesh(W.signMats[1]));

  // ---- trees and lamps (instanced per chunk) ----
  const TC = 500, tchunks = new Map(), lchunks = new Map();
  for (const t of M.trees) { const k = `${Math.floor(t[0] / TC)},${Math.floor(t[1] / TC)}`; (tchunks.get(k) || tchunks.set(k, []).get(k)).push(t); }
  for (const l of M.lamps) { const k = `${Math.floor(l[0] / TC)},${Math.floor(l[1] / TC)}`; (lchunks.get(k) || lchunks.set(k, []).get(k)).push(l); }
  const trunkG = mergeGeometries([new THREE.CylinderGeometry(0.13, 0.27, 3.6, 7).translate(0, 1.8, 0), new THREE.CylinderGeometry(0.05, 0.11, 2.2, 5).rotateZ(0.7).translate(-0.7, 4.0, 0), new THREE.CylinderGeometry(0.05, 0.11, 2.0, 5).rotateZ(-0.6).rotateY(1.2).translate(0.5, 4.1, 0.4)]);
  // foliage: a cluster of textured leaf cards with rounded normals, so trees shade softly and have ragged edges
  const leafTex = canvasTex(256, 256, (g) => {
    const Rl = rng(71);
    for (let k = 0; k < 520; k++) {
      const a = Rl() * 6.283, rr = Math.sqrt(Rl()) * 116, x = 128 + Math.cos(a) * rr, y = 128 + Math.sin(a) * rr * 0.92, v = 0.55 + Rl() * 0.45;
      g.fillStyle = `rgb(${Math.round(150 * v)},${Math.round(215 * v)},${Math.round(110 * v)})`;
      g.save(); g.translate(x, y); g.rotate(Rl() * 6.283); g.beginPath(); g.ellipse(0, 0, 9 + Rl() * 6, 4 + Rl() * 3, 0, 0, 6.283); g.fill(); g.restore();
    }
  }, false);
  const cards = [], Rc = rng(19);
  for (let k = 0; k < 13; k++) {
    const a = Rc() * 6.283, el = (Rc() - 0.35) * 1.2, rr = 0.5 + Rc() * 1.25, cx = Math.cos(a) * Math.cos(el) * rr, cy = 4.5 + Math.sin(el) * rr * 0.9, cz = Math.sin(a) * Math.cos(el) * rr;
    const g = new THREE.PlaneGeometry(2.7 + Rc() * 1.1, 2.5 + Rc() * 0.9); g.rotateX((Rc() - 0.5) * 1.3); g.rotateY(Rc() * 6.283); g.translate(cx, cy, cz); cards.push(g);
  }
  const leafG = mergeGeometries(cards);
  { const p = leafG.attributes.position, nrm = leafG.attributes.normal, c = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i) - 4.1, z = p.getZ(i), l = Math.hypot(x, y, z) || 1; nrm.setXYZ(i, x / l, y / l * 0.8 + 0.25, z / l); const v = 0.62 + clamp(y / 2.6, -0.5, 1) * 0.42; c[i * 3] = v; c[i * 3 + 1] = v; c[i * 3 + 2] = v; } leafG.setAttribute('color', new THREE.BufferAttribute(c, 3)); }
  const trunkM = new THREE.MeshStandardMaterial({ color: 0x4a3a2c, roughness: 1 }), leafM = new THREE.MeshStandardMaterial({ color: 0xffffff, map: leafTex, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 1, vertexColors: true, envMapIntensity: 0.3 }), leafDepth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: leafTex, alphaTest: 0.45 });
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v3 = new THREE.Vector3(), sc = new THREE.Vector3(), yAxis = new THREE.Vector3(0, 1, 0);
  const Rt = rng(41), leafCols = [0x8fb86a, 0x9cc474, 0x86ad62, 0xa8c878, 0x8ab87a, 0xb4c470];
  for (const [, list] of tchunks) {
    const tr = new THREE.InstancedMesh(trunkG, trunkM, list.length), lf = new THREE.InstancedMesh(leafG, leafM, list.length);
    list.forEach((t, i) => {
      q.setFromAxisAngle(yAxis, Rt() * 6.28); v3.set(t[0], 0, t[1]); sc.setScalar(t[2]); m4.compose(v3, q, sc);
      tr.setMatrixAt(i, m4); lf.setMatrixAt(i, m4); lf.setColorAt(i, col(leafCols[Math.floor(Rt() * leafCols.length)]).multiplyScalar(0.8 + Rt() * 0.3));
    });
    tr.castShadow = lf.castShadow = true; lf.receiveShadow = true; lf.customDepthMaterial = leafDepth; tr.computeBoundingSphere(); lf.computeBoundingSphere();
    scene.add(tr, lf);
  }
  const poleG = new THREE.CylinderGeometry(0.07, 0.1, 6, 5).translate(0, 3, 0);
  const armG = new THREE.BoxGeometry(0.08, 0.08, 1.6).translate(0, 6, 0.8), headG = new THREE.BoxGeometry(0.3, 0.12, 0.6).translate(0, 5.95, 1.5);
  const poleM = new THREE.MeshStandardMaterial({ color: 0x2c3033, roughness: 0.6, metalness: 0.5 });
  W.lampHeadM = new THREE.MeshStandardMaterial({ color: 0x555555, emissive: 0xffd28a, emissiveIntensity: 0 });
  const poolG = new THREE.CircleGeometry(7, 14).rotateX(-Math.PI / 2);
  W.poolM = new THREE.MeshBasicMaterial({ color: 0xffc070, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -24, map: canvasTex(64, 64, (g) => { const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); }, false) });
  for (const [, list] of lchunks) {
    const po = new THREE.InstancedMesh(poleG, poleM, list.length), ar = new THREE.InstancedMesh(armG, poleM, list.length), hd = new THREE.InstancedMesh(headG, W.lampHeadM, list.length), pl = new THREE.InstancedMesh(poolG, W.poolM, list.length);
    list.forEach((l, i) => {
      q.setFromAxisAngle(yAxis, l[2]); v3.set(l[0], 0, l[1]); sc.setScalar(1); m4.compose(v3, q, sc);
      po.setMatrixAt(i, m4); ar.setMatrixAt(i, m4); hd.setMatrixAt(i, m4);
      v3.set(l[0] + Math.sin(l[2]) * 1.5, 0, l[1] + Math.cos(l[2]) * 1.5); m4.compose(v3, q, sc); pl.setMatrixAt(i, m4);
    });
    for (const m of [po, ar, hd, pl]) { m.computeBoundingSphere(); scene.add(m); }
    pl.renderOrder = 2; W.lampPools.push(pl); pl.visible = false;
  }

  // ---- fire hydrants (The Hill paints its hydrants green, white and red) and street-name signs ----
  {
    const hyG = mergeGeometries([new THREE.CylinderGeometry(0.13, 0.16, 0.24, 10).translate(0, 0.12, 0), new THREE.CylinderGeometry(0.11, 0.11, 0.26, 10).translate(0, 0.37, 0), new THREE.CylinderGeometry(0.03, 0.13, 0.2, 10).translate(0, 0.6, 0), new THREE.CylinderGeometry(0.05, 0.05, 0.36, 8).rotateZ(Math.PI / 2).translate(0, 0.4, 0)]);
    { const p = hyG.attributes.position, c = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) { const y = p.getY(i), k = y < 0.245 ? [0.02, 0.33, 0.1] : y < 0.5 ? [0.85, 0.85, 0.82] : [0.6, 0.03, 0.03]; c.set(k, i * 3); } hyG.setAttribute('color', new THREE.BufferAttribute(c, 3)); }
    const spots = [], names = new Map(), blades = new Builder();
    for (const nd of M.nodes) {
      const rs = nd.all.filter(l => l.e.cls >= 2 && l.e.cls <= 5); if (rs.length < 3) continue;
      let w = 0; for (const l of rs) w = Math.max(w, l.e.w);
      const e0 = rs[0].e, d = w / 2 + 1.5, cx = nd.x + (e0.fx - e0.fz) * d * 0.72, cz = nd.z + (e0.fz + e0.fx) * d * 0.72;
      spots.push([nd.x - (e0.fx - e0.fz) * d * 0.72, nd.z - (e0.fz + e0.fx) * d * 0.72]);
      const seen = []; let k = 0;
      blades.box(cx, 0, cz, 0.06, 3.1, 0.06, col(0x3a3d40));
      for (const l of rs) {
        const nm = l.e.name; if (!nm || seen.includes(nm) || k >= 2) continue; seen.push(nm);
        if (!names.has(nm)) { if (names.size >= 512) continue; names.set(nm, names.size); }
        const id = names.get(nm), u0 = (id % 8) / 8, v0 = 1 - (Math.floor(id / 8) + 1) / 64, y = 2.72 + k * 0.27, fx = l.e.fx, fz = l.e.fz, hw = 0.62;
        for (const sd of [1, -1]) blades.quad([cx - fx * hw * sd, y, cz - fz * hw * sd], [cx + fx * hw * sd, y, cz + fz * hw * sd], [cx + fx * hw * sd, y + 0.24, cz + fz * hw * sd], [cx - fx * hw * sd, y + 0.24, cz - fz * hw * sd], [fz * sd, 0, -fx * sd], [u0 + 0.002, v0, u0 + 0.123, v0 + 1 / 64], col(0xffffff));
        k++;
      }
    }
    const short = n => n.replace(/^South /, 'S ').replace(/^North /, 'N ').replace(/ Avenue$/, ' Ave').replace(/ Street$/, ' St').replace(/ Boulevard$/, ' Blvd').replace(/ Drive$/, ' Dr').replace(/ Place$/, ' Pl').replace(/ Court$/, ' Ct').replace(/ Road$/, ' Rd');
    const atlas = canvasTex(2048, 2048, (g) => { g.fillStyle = '#0f5a34'; g.fillRect(0, 0, 2048, 2048); g.textAlign = 'center'; g.textBaseline = 'middle'; for (const [nm, id] of names) { const x = (id % 8) * 256, y = Math.floor(id / 8) * 32; g.strokeStyle = '#e8efe8'; g.lineWidth = 2; g.strokeRect(x + 3, y + 2, 250, 28); g.fillStyle = '#f4f8f4'; let fs = 21; g.font = `700 ${fs}px Arial, sans-serif`; const t = short(nm); while (g.measureText(t).width > 236) { fs--; g.font = `700 ${fs}px Arial, sans-serif`; } g.fillText(t, x + 128, y + 17); } }, false);
    const sm = blades.mesh(new THREE.MeshStandardMaterial({ map: atlas, vertexColors: true, roughness: 0.6, emissiveMap: atlas, emissive: 0xffffff, emissiveIntensity: 0.25, side: THREE.DoubleSide })); sm.castShadow = true; scene.add(sm);
    const hy = new THREE.InstancedMesh(hyG, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.2 }), spots.length);
    spots.forEach((sp, i) => { m4.makeTranslation(sp[0], 0, sp[1]); hy.setMatrixAt(i, m4); }); hy.castShadow = true; hy.computeBoundingSphere(); scene.add(hy);
  }

  // ---- utility poles and wires down the alleys ----
  {
    const pts = [], wire = [];
    for (const e of M.edges) {
      if (e.cls !== CLS.alley || e.len < 30) continue;
      const n = Math.max(1, Math.round(e.len / 42)); let prev = null;
      for (let k = 0; k <= n; k++) { const t = (k + 0.5) / (n + 1), x = e.x0 + (e.x1 - e.x0) * t - e.fz * 2.6, z = e.z0 + (e.z1 - e.z0) * t + e.fx * 2.6; pts.push([x, z, Math.atan2(e.fx, e.fz)]); if (prev) for (const o of [-0.8, 0.8]) wire.push(prev[0] - e.fz * o, 8.5, prev[1] + e.fx * o, (prev[0] + x) / 2 - e.fz * o, 7.9, (prev[1] + z) / 2 + e.fx * o, (prev[0] + x) / 2 - e.fz * o, 7.9, (prev[1] + z) / 2 + e.fx * o, x - e.fz * o, 8.5, z + e.fx * o); prev = [x, z]; }
    }
    const pg = mergeGeometries([new THREE.CylinderGeometry(0.1, 0.14, 9, 6).translate(0, 4.5, 0), new THREE.BoxGeometry(2, 0.12, 0.12).translate(0, 8.5, 0), new THREE.BoxGeometry(1.4, 0.1, 0.1).translate(0, 7.7, 0)]);
    const pm = new THREE.InstancedMesh(pg, new THREE.MeshStandardMaterial({ color: 0x4a3c30, roughness: 1 }), pts.length);
    pts.forEach((q0, i) => { q.setFromAxisAngle(yAxis, q0[2]); v3.set(q0[0], 0, q0[1]); sc.setScalar(1); m4.compose(v3, q, sc); pm.setMatrixAt(i, m4); }); pm.castShadow = true; pm.computeBoundingSphere(); scene.add(pm);
    const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute(wire, 3)); scene.add(new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: 0x1a1a1a })));
  }

  // ---- far backdrop: downtown skyline and the Arch, off to the east ----
  const back = new THREE.Group(), backM = new THREE.MeshBasicMaterial({ color: 0x8794a3, fog: false });
  W.backM = backM;
  const Rb = rng(1764);
  for (let k = 0; k < 34; k++) { const h = 80 + Rb() * Rb() * 420, w = 50 + Rb() * 60; const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), backM); m.position.set(7600 + Rb() * 500, h / 2, -2600 + k * 105 + Rb() * 40); back.add(m); }
  const archPts = []; for (let t = -1; t <= 1.001; t += 0.05) archPts.push(new THREE.Vector3(8400, 630 * (1 - (Math.cosh(t * 3) - 1) / (Math.cosh(3) - 1)), -600 + t * 315));
  back.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(archPts), 40, 16, 6), new THREE.MeshBasicMaterial({ color: 0xc8d2dc, fog: false })));
  W.archM = back.children[back.children.length - 1].material;
  scene.add(back);

  // ---- sky, sun ----
  W.skyM = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color() }, hor: { value: new THREE.Color() }, sunDir: { value: new THREE.Vector3(0, 1, 0) }, sunCol: { value: new THREE.Color() }, stars: { value: 0 }, time: { value: 0 } },
    vertexShader: 'varying vec3 d; void main(){ d = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `varying vec3 d; uniform vec3 top, hor, sunDir, sunCol; uniform float stars, time;
      float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
      float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h2(i), h2(i+vec2(1,0)), f.x), mix(h2(i+vec2(0,1)), h2(i+vec2(1,1)), f.x), f.y); }
      float fbm(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * vn(p); p = p * 2.03 + 17.0; a *= 0.5; } return s; }
      float hash(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,37.719))) * 43758.5453); }
      void main(){ vec3 n = normalize(d); float h = clamp(n.y, 0.0, 1.0);
        vec3 c = mix(hor, top, pow(h, 0.55));
        float s = max(dot(n, sunDir), 0.0);
        c += sunCol * (pow(s, 900.0) * 6.0 + (pow(s, 18.0) * 0.35 + pow(s, 4.0) * 0.12) * (1.0 - stars * 0.8));
        vec3 g = floor(n * 220.0); float st = step(0.9965, hash(g)) * stars * smoothstep(0.02, 0.3, n.y);
        c += vec3(st);
        if (n.y > 0.01) { vec2 uv = n.xz / (n.y + 0.12) * 1.3 + vec2(time * 0.006, time * 0.002); float cl = smoothstep(0.5, 0.82, fbm(uv)); float lit = 0.55 + 0.45 * fbm(uv * 2.0 + 5.0); vec3 cc = mix(hor, vec3(1.0), 0.55) * lit * (1.0 - stars * 0.82) + sunCol * 0.12 * (1.0 - stars); c = mix(c, cc, cl * smoothstep(0.01, 0.22, n.y) * 0.9); }
        if (n.y < 0.0) c = mix(hor, hor * 0.6, clamp(-n.y * 4.0, 0.0, 1.0));
        gl_FragColor = vec4(c, 1.0); }`,
  });
  W.sky = new THREE.Mesh(new THREE.SphereGeometry(9000, 24, 16), W.skyM); W.sky.renderOrder = -100; W.sky.frustumCulled = false; scene.add(W.sky);
  W.hemi = new THREE.HemisphereLight(0xbcd4ff, 0x4a4438, 1); scene.add(W.hemi);
  W.sun = new THREE.DirectionalLight(0xffffff, 3); W.sun.castShadow = true;
  const sh = W.sun.shadow; sh.mapSize.set(2048, 2048); sh.camera.near = 10; sh.camera.far = 700; sh.bias = -0.0004; sh.normalBias = 0.35;
  scene.add(W.sun, W.sun.target);
  scene.fog = new THREE.Fog(0x9fb4c8, 200, 2200);
  setShadowQuality(G.settings.shadows);
}

export function setShadowQuality(on) {
  const s = W.sun.shadow.camera, r = 95;
  s.left = -r; s.right = r; s.top = r; s.bottom = -r; s.updateProjectionMatrix();
  W.sun.castShadow = on; G.renderer.shadowMap.enabled = on;
}

// keyframes: hour, sky top, horizon, sun colour, sun intensity, ambient intensity, fog distance
const KEYS = [
  [0, 0x050814, 0x131c2e, 0x8fa8ff, 0.5, 0.42, 1400], [4.8, 0x070b1a, 0x161f30, 0x8fa8ff, 0.5, 0.42, 1400],
  [6.2, 0x35507e, 0xe89a62, 0xffa25e, 1.6, 0.55, 1500], [8, 0x3f7fd0, 0xb9d3ea, 0xfff0d8, 3.0, 0.95, 2200],
  [13, 0x2f74d6, 0xb4d0ee, 0xffffff, 3.4, 1.05, 2400], [17.2, 0x3a70c0, 0xd9c7a8, 0xffd9a0, 3.0, 0.9, 2200],
  [19.2, 0x2a3f72, 0xf08a4a, 0xff7a3a, 1.5, 0.5, 1600], [20.6, 0x0a1024, 0x2a2a44, 0x8fa8ff, 0.5, 0.45, 1400], [24, 0x050814, 0x131c2e, 0x8fa8ff, 0.5, 0.42, 1400],
];
const cA = new THREE.Color(), cB = new THREE.Color(), sunDir = new THREE.Vector3();
export function updateSky(dt, focus) {
  if (!G.freezeClock) W.time = (W.time + dt / 75) % 24; // one game hour = 75 s
  const t = W.time; let i = 0; while (KEYS[i + 1][0] <= t) i++;
  const a = KEYS[i], b = KEYS[i + 1], f = (t - a[0]) / (b[0] - a[0]);
  const mixc = (k, out) => out.copy(cA.setHex(a[k])).lerp(cB.setHex(b[k]), f);
  const u = W.skyM.uniforms;
  mixc(1, u.top.value); mixc(2, u.hor.value); mixc(3, u.sunCol.value);
  const day = t > 5.6 && t < 20.2;
  // sun (or moon) arc: rises in the east (+x), sets in the west
  const ang = day ? (t - 5.6) / 14.6 * Math.PI : ((t + 24 - 20.2) % 24) / 9.4 * Math.PI;
  sunDir.set(Math.cos(ang), Math.max(0.12, Math.sin(ang) * 0.92), 0.38).normalize();
  u.sunDir.value.copy(sunDir);
  W.nightF = clamp(t < 12 ? (6.6 - t) / 1.2 : (t - 19) / 1.4, 0, 1);
  u.stars.value = W.nightF; u.time.value = G.time;
  W.sun.color.copy(u.sunCol.value); W.sun.intensity = lerp(a[4], b[4], f);
  W.hemi.intensity = lerp(a[5], b[5], f) * 1.5; G.scene.environmentIntensity = lerp(0.75, 0.12, W.nightF); W.hemi.color.copy(u.top.value).lerp(cA.setHex(0xffffff), 0.45); W.hemi.groundColor.copy(u.hor.value).multiplyScalar(0.45);
  G.scene.fog.color.copy(u.hor.value); G.scene.fog.far = lerp(a[6], b[6], f); G.scene.fog.near = G.scene.fog.far * 0.12;
  W.backM.color.copy(u.hor.value).multiplyScalar(0.72); W.archM.color.copy(u.hor.value).lerp(cA.setHex(0xffffff), 0.35 * (1 - W.nightF));
  W.sky.position.copy(focus);
  W.sun.target.position.copy(focus); W.sun.position.copy(focus).addScaledVector(sunDir, 300);
  const n = W.nightF;
  W.mats.brick.emissiveIntensity = W.mats.brick2.emissiveIntensity = n * 0.9; W.mats.glass.emissiveIntensity = n * 1.1; W.mats.shop.emissiveIntensity = n * 0.5;
  W.lampHeadM.emissiveIntensity = n * 3; W.poolM.opacity = n * 0.5;
  for (const s of W.signMats) s.emissiveIntensity = 0.1 + n * 0.7;
  const show = n > 0.02; if (W.lampPools.length && W.lampPools[0].visible !== show) for (const p of W.lampPools) p.visible = show;
  G.renderer.toneMappingExposure = lerp(1.0, 1.25, n);
}
export function setTime(h) { W.time = ((h % 24) + 24) % 24; }
