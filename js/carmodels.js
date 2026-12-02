// Car visuals: loads the car models once, then hands out tinted clones with spinning wheels, lights and sirens.
import * as THREE from 'three';
import { GLTFLoader } from '../lib/jsm/loaders/GLTFLoader.js';
import { G, clamp } from './util.js';

// model file, paint material names (null = find the main body material, false = leave the paint alone)
const MODEL = {
  sedan: ['sedan_midsize_80s', ['Bodycolor']], sedan2: ['sedan_generic_1983', ['body']], hatch: ['hothatch_89', ['body']], wagon: ['wagon_woodpanel_80s', ['saloon_body']],
  van: ['van_panel', ['Body']], truck: ['box_truck_light', ['bodycolor']], taxi: ['taxi_checker', false], police: ['police_cruiser_80s', false],
  sport: ['german_coupe_m3', ['Material.017']], rally: ['rally_groupb_hatch', ['body']], super: ['wedge_testa', 'retint:tr512'], gullwing: ['gullwing_81', ['DSV2581_BODYCOLOUR']],
  luxury: ['luxury_sedan_88', ['Bodycolor']], muscle: ['muscle_71', ['body']],
};
const proto = {}, paintCache = new Map();
const NOT_PAINT = /glass|window|wheel|tire|tyre|interior|light|chrome|rubber|black|grill|plastic|rim|lamp|mirror|plate/i;

export async function loadCars(onProgress) {
  const loader = new GLTFLoader(), keys = Object.keys(MODEL); let done = 0;
  await Promise.all(keys.map(async k => {
    const [file, paint] = MODEL[k];
    const g = await loader.loadAsync(`assets/cars/${file}.glb`); const root = g.scene;
    root.updateWorldMatrix(true, true);
    const box = new THREE.Box3().setFromObject(root), size = box.getSize(new THREE.Vector3());
    // find wheels by name and give each a pivot at its centre
    const wheels = [], seen = new Set();
    root.traverse(o => { if (/wheel/i.test(o.name) && !/steering/i.test(o.name)) { let top = o; while (top.parent && /wheel/i.test(top.parent.name) && top.parent !== root) top = top.parent; seen.add(top); } });
    for (const w of seen) {
      const wb = new THREE.Box3().setFromObject(w), c = wb.getCenter(new THREE.Vector3()), s = wb.getSize(new THREE.Vector3());
      if (s.y > 1.3 || s.y < 0.3 || s.z > s.y * 1.3) continue; // not a single wheel
      const pivot = new THREE.Group(); pivot.name = 'pivot'; root.add(pivot); pivot.position.copy(root.worldToLocal(c.clone())); pivot.updateWorldMatrix(true, false); pivot.attach(w);
      pivot.userData.wheel = { front: c.z > 0, r: s.y / 2 };
    }
    // paint
    const counts = new Map();
    root.traverse(o => { if (!o.isMesh) return; o.castShadow = true; const m = o.material; counts.set(m, (counts.get(m) || 0) + (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count)); m.envMapIntensity = 1; });
    let paintMats = [];
    const retint = typeof paint === 'string' && paint.startsWith('retint:') ? paint.slice(7) : null;
    if (paint === 'tint') paintMats = [...counts.keys()];
    else if (retint) { paintMats = [...counts.keys()].filter(m => m.name === retint); for (const m of paintMats) m.userData.retint = true; }
    else if (Array.isArray(paint)) paintMats = [...counts.keys()].filter(m => paint.includes(m.name));
    else if (paint === null) { let best = null, bc = 0; for (const [m, c] of counts) if (!NOT_PAINT.test(m.name) && c > bc && !m.transparent) { bc = c; best = m; } if (best) paintMats = [best]; }
    for (const m of paintMats) { m.userData.paint = true; if (paint !== 'tint' && !retint) { m.metalness = 0.55; m.roughness = 0.32; } }
    for (const m of counts.keys()) if (/glass|window/i.test(m.name)) { m.roughness = 0.08; m.metalness = 0.9; if (!m.map) m.color.set(0x11161c); }
    proto[k] = { root, length: size.z, width: Math.min(size.x, 2.3), height: size.y, tint: paint === 'tint' };
    onProgress(++done / keys.length);
  }));
}
// Repaint a baked red body texture: red paint takes the new colour, and the small yellow nose emblem is painted out.
function retintTexture(tex, color) {
  const img = tex.image, c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
  const id = g.getImageData(0, 0, c.width, c.height), d = id.data, t = new THREE.Color(color).convertLinearToSRGB();
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], gg = d[i + 1], b = d[i + 2];
    const yellow = r > 150 && gg > 120 && b < gg * 0.6, red = r > gg * 1.7 && r > b * 1.7 && r > 40;
    if (yellow || red) { const l = (yellow ? (r + gg) / 2 * 0.85 : r) / 205; d[i] = Math.min(255, t.r * 255 * l); d[i + 1] = Math.min(255, t.g * 255 * l); d[i + 2] = Math.min(255, t.b * 255 * l); }
  }
  g.putImageData(id, 0, 0);
  const out = new THREE.CanvasTexture(c); out.flipY = false; out.colorSpace = THREE.SRGBColorSpace; out.wrapS = tex.wrapS; out.wrapT = tex.wrapT; out.anisotropy = 8;
  return out;
}
const glowTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.3, 'rgba(255,255,255,0.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
const glowMat = c => new THREE.SpriteMaterial({ map: glowTex, color: c, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
const wreckMat = new THREE.MeshStandardMaterial({ color: 0x141312, roughness: 1 });

export function carVisual(def, color) {
  const P = proto[def.body]; if (!P) throw new Error('no car model for body ' + def.body);
  const group = P.root.clone(true);
  // per-colour paint materials, shared between cars of the same colour
  group.traverse(o => {
    if (!o.isMesh || !o.material.userData.paint) return;
    const key = o.material.uuid + ':' + color; let m = paintCache.get(key);
    if (!m) { m = o.material.clone(); m.userData = { paint: true }; if (o.material.userData.retint) m.map = retintTexture(o.material.map, color); else { m.color.set(color); if (P.tint) m.color.lerp(new THREE.Color(0xffffff), 0.35); } paintCache.set(key, m); }
    o.material = m;
  });
  const wheels = []; group.traverse(o => { if (o.userData.wheel) wheels.push(o); });
  const L = P.length, W = P.width, H = P.height;
  const sprite = (c, x, y, z, s) => { const sp = new THREE.Sprite(glowMat(c)); sp.position.set(x, y, z); sp.scale.setScalar(s); group.add(sp); return sp; };
  const hy = Math.min(0.75, H * 0.45);
  const head = [sprite(0xfff1d0, W * 0.32, hy, L / 2 - 0.05, 1), sprite(0xfff1d0, -W * 0.32, hy, L / 2 - 0.05, 1)];
  const tail = [sprite(0xff2010, W * 0.33, hy + 0.1, -L / 2 + 0.02, 0.7), sprite(0xff2010, -W * 0.33, hy + 0.1, -L / 2 + 0.02, 0.7)];
  const bar = def.body === 'police' ? [sprite(0xff2020, 0.35, H + 0.05, 0, 1.6), sprite(0x2040ff, -0.35, H + 0.05, 0, 1.6)] : null;
  let wb = L * 0.58; const fz = wheels.filter(w => w.userData.wheel.front).map(w => w.position.z), rz = wheels.filter(w => !w.userData.wheel.front).map(w => w.position.z);
  if (fz.length && rz.length) wb = clamp(fz[0] - rz[0], 2, 6);
  let wrecked = false;
  return {
    group, length: L, width: W, wheelbase: wb,
    update(car, dt) {
      for (const w of wheels) { w.rotation.set(car.spin * (0.33 / w.userData.wheel.r), w.userData.wheel.front ? -car.steer : 0, 0, 'YXZ'); }
      const n = G.world ? G.world.nightF : 0, on = !wrecked && (car.driver || n > 0.3 && car.ai);
      const hi = on ? 0.35 + n * 0.9 : 0; for (const s of head) { s.material.opacity = hi; s.visible = hi > 0.01; }
      const ti = wrecked ? 0 : car.braking ? 1 : on ? 0.25 + n * 0.3 : 0; for (const s of tail) { s.material.opacity = ti; s.visible = ti > 0.01; }
      if (bar) { const t = G.time * 6; bar[0].visible = car.siren && Math.sin(t) > 0; bar[1].visible = car.siren && Math.sin(t) <= 0; }
    },
    setWreck() { wrecked = true; group.traverse(o => { if (o.isMesh) o.material = wreckMat; }); },
    dispose() { for (const sp of [...head, ...tail, ...(bar || [])]) sp.material.dispose(); },
  };
}
