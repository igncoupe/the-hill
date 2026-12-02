// Vehicles: definitions, driving physics, collisions, damage, and AI drivers (traffic, pursuit, flee, go-to).
import * as THREE from 'three';
import { G, clamp, lerp, rand, pick, angDiff, dist, damp } from './util.js';
import { M, CLS, collideCircle, lanePoint, nearestNode, findPath, nearestEdge } from './map.js';
import { smoke, fire, sparks, explosion, dust } from './fx.js';
import { carVisual } from './carmodels.js';

// accel m/s^2, top m/s, grip in g, mass relative
export const CARS = {
  sentinel: { name: 'Dearborn Sentinel', body: 'sedan', accel: 5.0, top: 40, grip: 0.92, mass: 1.15, hp: 110, value: 900, colors: [0xcfc4ae, 0x6a7f96, 0x7a2a22, 0xd8d8d8, 0x2a2a2c, 0x54634a, 0x8a6a3a] },
  aria: { name: 'Dearborn Aria', body: 'sedan2', accel: 5.2, top: 41, grip: 0.96, mass: 1.0, hp: 100, value: 1000, colors: [0x8a8f96, 0x2a3a52, 0x6a1f1f, 0xd8d8d8, 0x1c1c1e, 0x54634a] },
  civet: { name: 'Kasai Civet', body: 'hatch', accel: 5.6, top: 41, grip: 1.05, mass: 0.85, hp: 85, value: 800, colors: [0xb23a2a, 0x2f6fb0, 0xe0e0e0, 0x3a3a3a, 0xd9b53a, 0x3f8a5a] },
  pico: { name: 'Kasai Civet', body: 'hatch', accel: 5.6, top: 41, grip: 1.05, mass: 0.85, hp: 85, value: 800, colors: [0xd8d8d8, 0x7a1f1f, 0x2a3a52, 0x3a3a3a, 0x9a9a9a] },
  monarch: { name: 'Monarch Estate', body: 'wagon', accel: 4.6, top: 38, grip: 0.86, mass: 1.35, hp: 130, value: 1500, colors: [0x2f5a3a, 0xe8e0c8, 0x6a2a22, 0x2a3a52, 0x8a6a3a] },
  cargo: { name: 'Stallworth Cargo', body: 'van', accel: 4.0, top: 34, grip: 0.8, mass: 1.6, hp: 140, value: 1000, colors: [0xe8e8e8, 0x2a2a2c, 0x6a4a2a, 0x2a3a52] },
  mule: { name: 'Mule Box Truck', body: 'truck', accel: 3.2, top: 30, grip: 0.75, mass: 2.8, hp: 240, value: 1800, colors: [0xe8e8e8, 0x1a2a8a, 0x8a1a1a, 0x2a6a3a] },
  cab: { name: 'Gateway Cab', body: 'taxi', accel: 4.8, top: 38, grip: 0.9, mass: 1.2, hp: 110, value: 800, colors: [0xe0b020] },
  cruiser: { name: 'Metro Police Cruiser', body: 'police', accel: 7.4, top: 50, grip: 1.08, mass: 1.3, hp: 150, value: 0, colors: [0x101114] },
  bavaro: { name: 'Bavaro 325', body: 'sport', accel: 8.2, top: 56, grip: 1.2, mass: 1.0, hp: 110, value: 4500, colors: [0x1a2a5a, 0x15161a, 0xe8e8e8, 0x8a8f96, 0x8a1220, 0x6a3a22] },
  ingol: { name: 'Ingol Quattra', body: 'rally', accel: 8.8, top: 57, grip: 1.3, mass: 0.95, hp: 110, value: 5200, colors: [0xe8e8e8, 0x15161a, 0x7a1a1a, 0xd9b53a, 0x8a8f96] },
  toro: { name: 'Toro Furia', body: 'super', accel: 12, top: 78, grip: 1.4, mass: 1.0, hp: 90, value: 18000, colors: [0xc8102e, 0xe0b010, 0xe8e8e8, 0x15161a] },
  demonio: { name: 'Argento DMX', body: 'gullwing', accel: 9.5, top: 62, grip: 1.25, mass: 1.05, hp: 100, value: 12000, colors: [0xa8acb0] },
  regale: { name: 'Regale Imperiale', body: 'luxury', accel: 6.2, top: 48, grip: 0.98, mass: 1.5, hp: 180, value: 9000, colors: [0x15161a, 0x1a1a2a, 0x3a0f14, 0xd8d0c0] },
  stallion: { name: 'Brawn Stallion', body: 'muscle', accel: 9.4, top: 60, grip: 1.05, mass: 1.25, hp: 120, value: 4000, colors: [0x15161a, 0xb23a2a, 0xd9b53a, 0x2a3a6a, 0xe8e8e8] },
};
export const TRAFFIC_MIX = ['sentinel', 'sentinel', 'sentinel', 'aria', 'aria', 'aria', 'civet', 'civet', 'monarch', 'monarch', 'cargo', 'cab', 'mule', 'bavaro', 'ingol', 'stallion', 'stallion', 'regale', 'toro', 'demonio'];

const res = {};
G.cars = [];

export class Car {
  constructor(type, x, z, h, color) {
    const def = this.def = CARS[type]; if (!def) throw new Error('unknown car ' + type);
    this.type = type; this.x = x; this.z = z; this.y = 0; this.h = h; this.vx = 0; this.vz = 0; this.w = 0;
    this.steer = 0; this.hp = def.hp; this.dead = false; this.fireT = 0; this.driver = null; this.ai = null; this.occupants = [];
    this.color = color ?? pick(def.colors);
    this.vis = carVisual(def, this.color); this.mesh = this.vis.group; G.scene.add(this.mesh);
    this.L = this.vis.length; this.W = this.vis.width; this.wb = this.vis.wheelbase; this.r = this.W / 2 + 0.08;
    this.roll = 0; this.pitch = 0; this.spin = 0; this.skid = 0; this.speed = 0; this.vf = 0; this.braking = false; this.siren = false; this.horn = false;
    this.ctl = { throttle: 0, brake: 0, steer: 0, handbrake: false };
    this.invuln = false; this.locked = false; this.mission = false; this.lastHitBy = null; this.stuckT = 0; this.revT = 0; this.age = 0;
    G.cars.push(this); this.sync(0);
  }
  remove() { if (this.removed) return; G.scene.remove(this.mesh); this.vis.dispose(); const i = G.cars.indexOf(this); if (i >= 0) G.cars.splice(i, 1); this.removed = true; if (G.player && G.player.car === this) G.player.car = null; }
  get fx() { return Math.sin(this.h); } get fz() { return Math.cos(this.h); }
  // circle centres along the body used for collision
  circle(i, out) { const o = (i - 1) * (this.L / 2 - this.r); out.x = this.x + this.fx * o; out.z = this.z + this.fz * o; return out; }

  update(dt) {
    this.age += dt;
    const c = this.ctl, def = this.def;
    if (this.dead) { c.throttle = 0; c.brake = 0.3; c.steer = 0; c.handbrake = false; }
    const fx = this.fx, fz = this.fz, rx = -fz, rz = fx;
    let vf = this.vx * fx + this.vz * fz, vl = this.vx * rx + this.vz * rz;
    const power = this.hp < 30 ? 0.6 : 1;
    // steering: less lock at speed
    const maxSteer = 0.62 / (1 + Math.abs(vf) / 13);
    this.steer = damp(this.steer, c.steer * maxSteer, 9, dt);
    // engine / brakes
    let acc = 0;
    if (c.throttle > 0) acc += def.accel * power * c.throttle * (vf < 0 ? 1.6 : clamp(1.15 - (vf / def.top) ** 2, 0, 1.15));
    if (c.brake > 0) { if (vf > 1.2) acc -= 15 * c.brake; else acc -= def.accel * 0.75 * c.brake * clamp(1 + vf / (def.top * 0.28), 0, 1); }
    this.braking = c.brake > 0.1 && vf > 1;
    vf += acc * dt;
    vf -= vf * (0.12 + Math.abs(vf) * 0.0016) * dt; // rolling + aero drag
    if (c.throttle === 0 && c.brake === 0 && Math.abs(vf) < 0.4) vf = 0;
    if (c.handbrake) vf -= Math.sign(vf) * Math.min(Math.abs(vf), 9 * dt);
    // lateral grip: tyres can only cancel so much sideways speed per second
    const gripFull = def.grip * 13, grip = gripFull * (c.handbrake ? 0.32 : 1);
    const cancel = Math.min(Math.abs(vl), grip * dt);
    this.skid = Math.abs(vl) - cancel; vl -= Math.sign(vl) * cancel;
    // yaw from front-wheel steering (right steer = heading decreases)
    const wLim = gripFull * 1.12 / Math.max(Math.abs(vf), 3) * (c.handbrake ? 1.6 : 1); // tyres limit how hard the car can turn
    const wTarget = clamp(-vf * Math.tan(this.steer) / this.wb * (c.handbrake ? 1.35 : 1), -wLim, wLim);
    this.w = damp(this.w, wTarget, 12, dt);
    this.h += this.w * dt;
    const nfx = Math.sin(this.h), nfz = Math.cos(this.h);
    // lateral velocity is kept in world space so the car slides when grip runs out
    this.vx = nfx * vf + rx * vl; this.vz = nfz * vf + rz * vl;
    this.vf = vf; this.speed = Math.hypot(this.vx, this.vz);
    // integrate with sub-steps against the static world
    const steps = Math.max(1, Math.ceil(this.speed * dt / 0.7)), sdt = dt / steps;
    for (let s = 0; s < steps; s++) {
      this.x += this.vx * sdt; this.z += this.vz * sdt;
      for (let i = 0; i < 3; i++) {
        const o = (i - 1) * (this.L / 2 - this.r), cx = this.x + nfx * o, cz = this.z + nfz * o;
        if (!collideCircle(cx, cz, this.r, res)) continue;
        this.x += res.x - cx; this.z += res.z - cz;
        const vn = this.vx * res.nx + this.vz * res.nz;
        if (vn < 0) {
          this.vx -= res.nx * vn * 1.25; this.vz -= res.nz * vn * 1.25; // bounce a little
          const tx = -res.nz, tz = res.nx, vt = this.vx * tx + this.vz * tz; this.vx -= tx * vt * 0.12; this.vz -= tz * vt * 0.12; // scrape
          this.w += (o * (nfx * res.nz - nfz * res.nx)) * vn * 0.05;
          this.impact(-vn, cx, cz, null);
        }
      }
    }
    this.pitch = damp(this.pitch, clamp(-acc * 0.006, -0.05, 0.05), 6, dt);
    this.roll = damp(this.roll, clamp(this.w * vf * 0.004, -0.07, 0.07), 6, dt);
    this.spin += vf / 0.33 * dt;
    // damage states
    if (this.floorHp) this.hp = Math.max(this.hp, this.floorHp);
    if (!this.dead && this.hp <= 0) this.explode();
    if (this.hp < 45 && !this.dead && Math.random() < dt * 14) smoke(this.x + nfx * this.L * 0.35, 1.1, this.z + nfz * this.L * 0.35, this.hp < 22 ? 0.12 : 0.55, 0.5);
    if (this.hp < 16 && !this.dead) { this.fireT += dt; if (Math.random() < dt * 20) fire(this.x + nfx * this.L * 0.35, 1, this.z + nfz * this.L * 0.35); if (this.fireT > 5) this.explode(); }
    if (this.dead && this.burn > 0) { this.burn -= dt; if (Math.random() < dt * 16) fire(this.x + rand(-1, 1), 0.8, this.z + rand(-1, 1), 1.1); if (Math.random() < dt * 8) smoke(this.x, 1.6, this.z, 0.1, 1.2); }
    if (this.skid > 3 && this.speed > 5 && Math.random() < dt * 25) dust(this.x - nfx * this.L * 0.3, 0.15, this.z - nfz * this.L * 0.3);
    this.sync(dt);
  }
  impact(v, x, z, other) {
    if (v < 3.5) return;
    if (!this.invuln) this.hp -= (v - 3.5) * (other ? 1.3 : 1.7) / this.def.mass;
    sparks(x, 0.6, z, Math.min(10, Math.floor(v / 2)));
    if (this === G.player?.car) { G.audio?.crash(clamp(v / 20, 0.2, 1)); G.shake = Math.max(G.shake || 0, clamp(v / 25, 0.1, 0.8)); }
    else if (dist(x, z, G.camera.position.x, G.camera.position.z) < 60) G.audio?.crash(clamp(v / 40, 0.1, 0.5));
  }
  damage(n, by = null) { if (this.invuln || this.dead) return; this.hp -= n; if (by) this.lastHitBy = by; }
  explode() {
    if (this.dead) return;
    this.dead = true; this.hp = 0; this.burn = 14; explosion(this.x, 0.6, this.z, 1.2); G.audio?.explosion(this.x, this.z);
    this.vis.setWreck();
    G.onExplosion?.(this.x, this.z, 8, this);
    this.siren = false;
  }
  sync(dt) {
    const m = this.mesh; m.position.set(this.x, this.y, this.z); m.rotation.set(this.pitch, this.h, this.roll, 'YXZ');
    this.vis.update(this, dt);
  }
}

// ---------- collisions between cars ----------
const ca = {}, cb = {};
export function collideCars() {
  const cars = G.cars;
  for (let i = 0; i < cars.length; i++) for (let j = i + 1; j < cars.length; j++) {
    const a = cars[i], b = cars[j];
    const reach = (a.L + b.L) / 2 + 0.5;
    if (Math.abs(a.x - b.x) > reach || Math.abs(a.z - b.z) > reach) continue;
    for (let p = 0; p < 3; p++) for (let q = 0; q < 3; q++) {
      a.circle(p, ca); b.circle(q, cb);
      const dx = cb.x - ca.x, dz = cb.z - ca.z, rr = a.r + b.r, d2 = dx * dx + dz * dz;
      if (d2 >= rr * rr || d2 < 1e-6) continue;
      const d = Math.sqrt(d2), nx = dx / d, nz = dz / d, pen = rr - d;
      const ma = a.def.mass * (a.dead ? 2 : 1), mb = b.def.mass * (b.dead ? 2 : 1), tot = ma + mb;
      a.x -= nx * pen * mb / tot; a.z -= nz * pen * mb / tot; b.x += nx * pen * ma / tot; b.z += nz * pen * ma / tot;
      const rv = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
      if (rv < 0) {
        const jimp = -(1.25) * rv / (1 / ma + 1 / mb);
        a.vx -= jimp / ma * nx; a.vz -= jimp / ma * nz; b.vx += jimp / mb * nx; b.vz += jimp / mb * nz;
        const oa = (p - 1) * (a.L / 2 - a.r), ob = (q - 1) * (b.L / 2 - b.r);
        a.w += oa * (a.fx * nz - a.fz * nx) * rv * 0.04 * mb / tot; b.w -= ob * (b.fx * nz - b.fz * nx) * rv * 0.04 * ma / tot;
        a.impact(-rv * mb / tot * 1.4, ca.x + nx * a.r, ca.z + nz * a.r, b); b.impact(-rv * ma / tot * 1.4, ca.x + nx * a.r, ca.z + nz * a.r, a);
        if (a.driver === 'player') b.lastHitBy = 'player'; if (b.driver === 'player') a.lastHitBy = 'player';
        if (a.ai) a.ai.bumped = 1.5; if (b.ai) b.ai.bumped = 1.5;
      }
    }
  }
}

// ---------- AI drivers ----------
// ai = { mode: 'traffic'|'goto'|'chase'|'flee'|'stop', from, to, next, path, target, speed, onArrive }
export function aiTraffic(car, from, to) { car.ai = { mode: 'traffic', from, to, next: null, speedMul: rand(0.75, 0.95) }; car.driver = 'ai'; }
export function aiGoto(car, x, z, opts = {}) {
  const a = nearestNode(car.x, car.z), b = nearestNode(x, z);
  car.ai = { mode: 'goto', path: findPath(a.id, b.id) || [a.id], pi: 0, dest: { x, z }, speedMul: opts.speed ?? 1, arrived: false, reckless: !!opts.reckless };
  car.driver = 'ai';
}
export function aiChase(car, target, opts = {}) { car.ai = { mode: 'chase', target, path: null, pi: 0, repath: 0, speedMul: opts.speed ?? 1.15, ram: opts.ram ?? true, reckless: true, keep: opts.keep ?? 0 }; car.driver = 'ai'; }
export function aiFlee(car, opts = {}) { car.ai = { mode: 'flee', path: null, pi: 0, speedMul: opts.speed ?? 1.2, reckless: true }; car.driver = 'ai'; }
export function aiStop(car) { car.ai = { mode: 'stop' }; }

const lp = {};
function steerTo(car, tx, tz, speed, dt, reckless) {
  const c = car.ctl, hd = Math.atan2(tx - car.x, tz - car.z), diff = angDiff(car.h, hd);
  const ai = car.ai;
  if (ai.revT > 0) { ai.revT -= dt; c.throttle = 0; c.brake = 1; c.steer = clamp(diff * 2, -1, 1); c.handbrake = false; return; }
  c.steer = clamp(-diff * 2.4, -1, 1);
  let want = speed * clamp(1.15 - Math.abs(diff) * 0.9, 0.3, 1);
  // obstacle ahead?
  const look = 4 + car.speed * (reckless ? 0.5 : 1.1);
  let block = false;
  if (!reckless || car.speed < 12) {
    for (const o of G.cars) {
      if (o === car) continue; const dx = o.x - car.x, dz = o.z - car.z; if (Math.abs(dx) > look + 6 || Math.abs(dz) > look + 6) continue;
      const f = dx * car.fx + dz * car.fz, l = Math.abs(dx * -car.fz + dz * car.fx);
      if (f > 0 && f < look + o.L / 2 + car.L / 2 && l < (car.W + o.W) / 2 + 0.2 && (reckless ? o.speed < 2 && f < car.L : true)) { block = true; break; }
    }
    if (!block && !reckless) for (const p of G.peds) {
      if (p.inCar || p.dead) continue; const dx = p.x - car.x, dz = p.z - car.z; if (Math.abs(dx) > look + 3 || Math.abs(dz) > look + 3) continue;
      const f = dx * car.fx + dz * car.fz, l = Math.abs(dx * -car.fz + dz * car.fx);
      if (f > 0 && f < look + car.L / 2 && l < car.W / 2 + 0.7) { block = true; break; }
    }
  }
  // patience runs out: pull around whatever is stopped in the lane
  if (block && !reckless) { ai.waitT = (ai.waitT || 0) + dt; if (ai.waitT > 4) { ai.passT = 5; ai.waitT = 0; } } else ai.waitT = 0;
  if (ai.passT > 0) { ai.passT -= dt; block = false; c.steer = clamp(c.steer - 0.35, -1, 1); want = Math.min(want, 5); }
  if (block && !reckless) want = 0;
  const vf = car.vf;
  if (vf < want - 0.5) { c.throttle = clamp((want - vf) / 4, 0.25, 1); c.brake = 0; }
  else if (vf > want + 1.5) { c.throttle = 0; c.brake = clamp((vf - want) / 6, 0.2, 1); }
  else { c.throttle = 0.15; c.brake = 0; }
  c.handbrake = reckless && Math.abs(diff) > 1.0 && vf > 12;
  // stuck: reverse out
  if (want > 1 && car.speed < 0.8 && !block) { ai.stuck = (ai.stuck || 0) + dt; if (ai.stuck > 1.2) { ai.revT = 1.4; ai.stuck = 0; } } else ai.stuck = 0;
}
function pickNext(from, to) {
  const N = M.nodes[to], opts = N.nb.filter(l => l.to !== from);
  if (!opts.length) return N.nb.length ? N.nb[0].to : from;
  const cur = M.nodes[from].all.find(l => l.to === to)?.e;
  let tot = 0; const ws = opts.map(l => { const w = (l.e.cls === CLS.alley ? 0.03 : l.e.cls === CLS.motorway || l.e.cls === CLS.link ? 0.5 : 1) * (cur && l.e.name === cur.name ? 3 : 1); tot += w; return w; });
  let r = Math.random() * tot; for (let i = 0; i < opts.length; i++) { r -= ws[i]; if (r <= 0) return opts[i].to; }
  return opts[0].to;
}
function followEdge(car, from, to, next, speedMul, dt, reckless) {
  lanePoint(from, to, 0, lp);
  const e = lp.e, len = lp.len, sgn = e.a === from ? 1 : -1, fx = e.fx * sgn, fz = e.fz * sgn;
  const A = M.nodes[from];
  const s = (car.x - A.x) * fx + (car.z - A.z) * fz;
  const look = clamp(6 + car.speed * 0.9, 7, 30);
  let tx, tz, speed = e.speed * speedMul;
  const remain = len - s;
  if (s + look <= len || next == null) { lanePoint(from, to, Math.min(len, s + look), lp); tx = lp.x; tz = lp.z; }
  else { lanePoint(to, next, Math.min(look - remain + e.w * 0.3, 20), lp); tx = lp.x; tz = lp.z; }
  if (next != null && remain < 10 + car.speed * 1.4) { // slow for the turn
    const B = M.nodes[to], C = M.nodes[next], d2 = Math.hypot(C.x - B.x, C.z - B.z) || 1;
    const turn = Math.abs(angDiff(Math.atan2(fx, fz), Math.atan2((C.x - B.x) / d2, (C.z - B.z) / d2)));
    if (turn > 0.5) speed = Math.min(speed, reckless ? 11 : 5.5); else if (turn > 0.2) speed = Math.min(speed, reckless ? 20 : 9);
  }
  steerTo(car, tx, tz, speed, dt, reckless);
  return remain;
}
export function driveAI(car, dt) {
  const ai = car.ai, c = car.ctl;
  if (!ai || car.dead) return;
  if (ai.bumped > 0) ai.bumped -= dt;
  if (ai.mode === 'stop') { c.throttle = 0; c.steer = 0; c.brake = car.speed > 0.3 ? 1 : 0; c.handbrake = true; return; }
  if (ai.mode === 'traffic') {
    if (ai.next == null) ai.next = pickNext(ai.from, ai.to);
    const remain = followEdge(car, ai.from, ai.to, ai.next, ai.speedMul, dt, false);
    if (remain < 2.5) { ai.from = ai.to; ai.to = ai.next; ai.next = null; }
    return;
  }
  if (ai.mode === 'chase') {
    const t = ai.target, tx = t.x, tz = t.z, d = dist(car.x, car.z, tx, tz);
    ai.repath -= dt;
    if (d < 45 + (ai.keep || 0)) {
      ai.path = null;
      if (ai.keep && d < ai.keep) { steerTo(car, tx, tz, Math.max(0, (t.speed || 0) - 1), dt, true); return; }
      steerTo(car, tx + (t.vx || 0) * 0.5, tz + (t.vz || 0) * 0.5, car.def.top * (ai.ram ? 1 : 0.8), dt, true); return;
    }
    if (!ai.path || ai.repath <= 0) { const a = nearestNode(car.x, car.z), b = nearestNode(tx, tz); ai.path = findPath(a.id, b.id) || [a.id]; ai.pi = 0; ai.repath = 2.5; if (ai.path.length > 1 && dist(car.x, car.z, M.nodes[ai.path[0]].x, M.nodes[ai.path[0]].z) < 14) ai.pi = 0; }
    followPath(car, ai, dt, car.def.top * 0.95);
    return;
  }
  if (ai.mode === 'flee') {
    if (!ai.path || ai.pi >= ai.path.length - 1) {
      const a = nearestNode(car.x, car.z); let best = null;
      for (let k = 0; k < 6; k++) { const n = M.nodes[Math.floor(Math.random() * M.nodes.length)]; if (!n.nb.length || n.nb.every(l => l.e.cls === CLS.alley)) continue; const p = findPath(a.id, n.id); if (p && p.length > 12 && (!best || p.length > best.length)) best = p; }
      ai.path = best || [a.id, pickNext(a.id, a.id)]; ai.pi = 0;
    }
    followPath(car, ai, dt, car.def.top * ai.speedMul * 0.8);
    return;
  }
  if (ai.mode === 'goto') {
    if (ai.arrived) { c.throttle = 0; c.steer = 0; c.brake = car.speed > 0.3 ? 1 : 0; return; }
    const dd = dist(car.x, car.z, ai.dest.x, ai.dest.z);
    if (ai.pi >= ai.path.length - 1 || dd < 30) {
      if (dd < 5) { ai.arrived = true; return; }
      steerTo(car, ai.dest.x, ai.dest.z, Math.min(12, 3 + dd * 0.5), dt, ai.reckless); return;
    }
    followPath(car, ai, dt, null);
  }
}
function followPath(car, ai, dt, speedCap) {
  const p = ai.path;
  if (p.length < 2) { const n = M.nodes[p[0]]; steerTo(car, n.x, n.z, 8, dt, true); return; }
  const from = p[ai.pi], to = p[ai.pi + 1], next = p[ai.pi + 2] ?? null;
  const remain = followEdge(car, from, to, next, ai.speedMul * (ai.reckless ? 1.5 : 1), dt, ai.reckless);
  if (speedCap && car.vf > speedCap) { car.ctl.throttle = 0; }
  if (remain < (ai.reckless ? 6 : 2.5) && ai.pi < p.length - 2) ai.pi++;
  else if (remain < 2.5) ai.pi++;
}

// A spot in a driving lane near a point, for spawning.
export function laneSpotNear(x, z, minD, maxD, filter = null) {
  for (let k = 0; k < 14; k++) {
    const a = Math.random() * 6.283, d = rand(minD, maxD);
    const ne = nearestEdge(x + Math.sin(a) * d, z + Math.cos(a) * d, 90, e => e.cls !== CLS.alley && (!filter || filter(e)));
    if (!ne) continue;
    const e = ne.e; const fwd = e.oneway || Math.random() < 0.5; const from = fwd ? e.a : e.b, to = fwd ? e.b : e.a;
    const s = clamp(fwd ? ne.t : e.len - ne.t, 3, e.len - 3);
    lanePoint(from, to, s, lp);
    const dd = dist(lp.x, lp.z, x, z); if (dd < minD || dd > maxD + 60) continue;
    return { x: lp.x, z: lp.z, h: lp.h, from, to, e };
  }
  return null;
}
