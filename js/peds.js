// People: pedestrians, gangsters, cops and the player share this class. Movement, combat, AI and getting run over.
import * as THREE from 'three';
import { G, clamp, rand, pick, angDiff, angLerp, dist, damp } from './util.js';
import { M, CLS, collideCircle, rayCast, lineOfSight, nearestEdge } from './map.js';
import { Body } from './chars.js';
import { blood, sparks, flash, tracer, dust, fire, explosion } from './fx.js';

export const WEAPONS = {
  fist: { name: 'Fists', melee: true, dmg: 14, cd: 0.45, range: 1.6 },
  bat: { name: 'Louisville Bat', melee: true, dmg: 36, cd: 0.62, range: 2.0, price: 60 },
  pistol: { name: '.38 Revolver', dmg: 27, cd: 0.36, mag: 6, spread: 0.018, range: 70, price: 350, ammoPrice: 40, ammoPack: 36, snd: 'pistol' },
  smg: { name: 'Machine Pistol', dmg: 13, cd: 0.085, mag: 30, spread: 0.05, range: 50, auto: true, price: 1200, ammoPrice: 90, ammoPack: 90, snd: 'smg' },
  shotgun: { name: 'Pump Shotgun', dmg: 12, pellets: 7, cd: 0.85, mag: 6, spread: 0.085, range: 30, price: 1500, ammoPrice: 80, ammoPack: 18, snd: 'shotgun' },
  rifle: { name: 'Assault Rifle', dmg: 30, cd: 0.115, mag: 30, spread: 0.024, range: 110, auto: true, price: 3500, ammoPrice: 150, ammoPack: 90, snd: 'rifle' },
  molotov: { name: 'Molotov', thrown: true, cd: 1.1, price: 100, ammoPack: 3 },
};
export const WEAPON_ORDER = ['fist', 'bat', 'pistol', 'smg', 'shotgun', 'rifle', 'molotov'];
// who attacks whom
const HOSTILE = { irish: ['player', 'moretti'], kc: ['player', 'moretti'], traitor: ['player', 'moretti'], moretti: ['irish', 'kc', 'traitor'], cop: [], civ: [], player: [] };

G.peds = []; G.fires = [];
const res = {}, v = new THREE.Vector3();
const gunMat = new THREE.MeshStandardMaterial({ color: 0x1b1c1f, roughness: 0.4, metalness: 0.7 }), woodMat = new THREE.MeshStandardMaterial({ color: 0x8a6a42, roughness: 0.7 });
const steelMat = new THREE.MeshStandardMaterial({ color: 0x8c9096, roughness: 0.3, metalness: 0.85 });
// Period hardware: a snub revolver, a boxy machine pistol, a wood-stocked pump gun and a wood-furniture assault rifle. Built pointing along +z.
function weaponMesh(w) {
  const g = new THREE.Group();
  const box = (sx, sy, sz, x, y, z, m = gunMat, rx = 0) => { const b = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), m); b.position.set(x, y, z); b.rotation.x = rx; b.castShadow = true; g.add(b); return b; };
  const tube = (r, len, x, y, z, m = gunMat) => { const b = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 10), m); b.rotation.x = Math.PI / 2; b.position.set(x, y, z); b.castShadow = true; g.add(b); return b; };
  if (w === 'pistol') { tube(0.011, 0.085, 0, 0.045, 0.13, steelMat); box(0.02, 0.012, 0.085, 0, 0.06, 0.13, steelMat); tube(0.023, 0.042, 0, 0.04, 0.06, steelMat); box(0.026, 0.05, 0.07, 0, 0.035, 0.03, steelMat); box(0.03, 0.095, 0.042, 0, -0.03, -0.005, woodMat, 0.28); }
  else if (w === 'smg') { box(0.042, 0.062, 0.24, 0, 0.035, 0.07); tube(0.012, 0.07, 0, 0.04, 0.22); box(0.034, 0.2, 0.04, 0, -0.085, 0.03); box(0.03, 0.11, 0.034, 0, -0.04, 0.03); box(0.012, 0.012, 0.16, 0, 0.07, -0.1); }
  else if (w === 'shotgun') { tube(0.014, 0.52, 0, 0.045, 0.4); tube(0.015, 0.36, 0, 0.015, 0.33); box(0.04, 0.045, 0.16, 0, 0.012, 0.36, woodMat); box(0.045, 0.07, 0.2, 0, 0.03, 0.06); box(0.042, 0.085, 0.3, 0, -0.005, -0.18, woodMat, -0.12); }
  else if (w === 'rifle') { tube(0.011, 0.36, 0, 0.045, 0.5); box(0.04, 0.045, 0.22, 0, 0.035, 0.33, woodMat); box(0.044, 0.07, 0.3, 0, 0.035, 0.07); box(0.032, 0.2, 0.06, 0, -0.085, 0.14, gunMat, 0.35); box(0.03, 0.1, 0.035, 0, -0.045, -0.02, woodMat, 0.3); box(0.04, 0.075, 0.26, 0, 0.01, -0.22, woodMat, -0.1); tube(0.008, 0.2, 0, 0.065, 0.42); }
  else if (w === 'bat') { const b = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.02, 0.86, 10), woodMat); b.rotation.x = Math.PI / 2; b.position.set(0, 0.02, 0.33); b.castShadow = true; g.add(b); }
  else if (w === 'molotov') { const b = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.038, 0.2, 10), new THREE.MeshStandardMaterial({ color: 0x3a6a3a, roughness: 0.15, metalness: 0.3 })); b.position.set(0, 0.08, 0.03); g.add(b); const rag = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.06, 0.02), new THREE.MeshStandardMaterial({ color: 0xd8d0c0 })); rag.position.set(0, 0.2, 0.03); g.add(rag); }
  else return null;
  // hand bone space of the Rocketbox rig: tuned so the barrel points along the forearm
  const holder = new THREE.Group(); holder.add(g); g.rotation.set(0, -Math.PI / 2, -Math.PI / 2); g.position.set(0.09, -0.03, 0.02); g.scale.setScalar(1);
  return holder;
}

export class Ped {
  constructor(model, x, z, h = 0, o = {}) {
    this.body = new Body(model); this.x = x; this.z = z; this.y = 0; this.h = h; this.vx = 0; this.vz = 0; this.vy = 0;
    this.faction = o.faction || 'civ'; this.hp = o.hp ?? (this.faction === 'civ' ? 60 : 100); this.maxHp = this.hp; this.armor = 0;
    this.weapon = 'fist'; this.dead = false; this.inCar = null; this.r = 0.34; this.isPlayer = false;
    this.ai = { mode: o.mode || 'stand', anim: o.anim || 'idle', t: 0, think: rand(0, 0.5), target: null, cd: rand(0.3, 1), burst: 0, alert: !o.passive, accuracy: o.accuracy ?? 1, strafe: 0, strafeT: 0, blockT: 0, side: 0 };
    this.name = o.name || ''; this.mission = !!o.mission; this.invuln = !!o.invuln; this.cash = o.cash ?? (this.faction === 'civ' ? Math.floor(rand(5, 60)) : Math.floor(rand(60, 240)));
    this.aiming = false; this.shootT = 0; this.punchT = 0; this.punchHit = false; this.koT = 0; this.getupT = 0; this.stun = 0; this.age = 0; this.speed = 0;
    this.moveX = 0; this.moveZ = 0; this.moveSpeed = 0; this.faceTo = null; this.jumpT = 0; this.onDeath = null; this.talk = 0;
    this.setWeapon(o.weapon || 'fist');
    this.body.place(x, 0, z, 0); this.body.wear(o.look); // dressed in the bind pose, before any animation runs
    G.peds.push(this); this.body.place(x, 0, z, h); this.body.pose(this.ai.anim);
  }
  remove() { if (this.removed) return; this.removed = true; this.body.dispose(); const i = G.peds.indexOf(this); if (i >= 0) G.peds.splice(i, 1); }
  setWeapon(w) { if (!WEAPONS[w]) throw new Error('unknown weapon ' + w); this.weapon = w; this.body.hold(weaponMesh(w)); }
  get ragdolled() { return !!this.body.rag; }
  chest(out) { if (this.body.rag) { this.body.ragCenter(out); out.y += 0.2; } else { out.x = this.x; out.y = this.y + 1.25; out.z = this.z; } return out; }

  // ---------- damage ----------
  hurt(n, by, dirx = 0, dirz = 0, force = 0) {
    if (this.dead || this.invuln) return;
    if (this.armor > 0) { const a = Math.min(this.armor, n * 0.7); this.armor -= a; n -= a; }
    this.hp -= n;
    if (by && by !== this) { this.lastHitBy = by; this.alertTo(by); }
    if (this.isPlayer) { G.hurtFlash = 0.35; G.audio?.hurt(); }
    if (this.hp <= 0) this.die(by, dirx, dirz, force);
    else if (!this.ragdolled) {
      if (force > 5) this.knock(dirx * force, 1.5 + force * 0.1, dirz * force);
      else if (this.stun <= 0 && !this.isPlayer) { this.stun = 0.35; this.body.once('hit'); }
    }
  }
  die(by, dirx = 0, dirz = 0, force = 3) {
    if (this.dead) return;
    this.dead = true; this.hp = 0; this.deadT = 0;
    if (this.inCar) this.leaveCar(true);
    this.body.hold(null);
    this.body.ragdoll(this.vx + dirx * (force + 1.5), 1.2 + force * 0.12, this.vz + dirz * (force + 1.5));
    if (!this.isPlayer && this.cash > 0) G.spawnPickup?.('cash', this.x + rand(-0.5, 0.5), this.z + rand(-0.5, 0.5), this.cash);
    if (!this.isPlayer && WEAPONS[this.weapon].mag && Math.random() < 0.8) G.spawnPickup?.('ammo', this.x + rand(-0.6, 0.6), this.z + rand(-0.6, 0.6), this.weapon);
    G.onPedKilled?.(this, by);
    this.onDeath?.(this, by);
  }
  knock(ix, iy, iz) { // knocked down but alive
    if (this.inCar) return;
    this.body.ragdoll(ix, iy, iz); this.koT = 0;
  }
  alertTo(by) {
    const a = this.ai; a.alert = true;
    if (this.isPlayer || this.dead) return;
    if (this.faction === 'civ') { if (a.mode !== 'flee' && a.mode !== 'stand') { a.mode = 'flee'; a.threat = by; a.t = rand(7, 12); } else if (a.mode === 'stand' && !this.mission) { a.mode = 'flee'; a.threat = by; a.t = 10; } }
    else if (by && (by.isPlayer || by.faction !== this.faction)) { if (this.faction !== 'cop' || !by.isPlayer) a.target = by; if (a.mode === 'stand' || a.mode === 'wander' || a.mode === 'guard') a.mode = 'combat'; if (this.faction === 'cop' && by.isPlayer) G.addWanted?.(2, 'attacked an officer'); }
  }

  // ---------- cars ----------
  enterCar(car) { this.inCar = car; this.body.root.visible = false; this.vx = this.vz = 0; if (this.ragdolled) { this.body.recover(); } }
  leaveCar(dead = false) {
    const car = this.inCar; if (!car) return; this.inCar = null; this.body.root.visible = true;
    // step out on the driver's side if it is clear, else the other side
    const fx = Math.sin(car.h), fz = Math.cos(car.h);
    for (const s of [1, -1, 1.6, -1.6]) {
      const x = car.x + fz * s * (car.W / 2 + 0.75), z = car.z - fx * s * (car.W / 2 + 0.75);
      if (!collideCircle(x, z, this.r, res) || s === -1.6) { this.x = x; this.z = z; break; }
    }
    this.h = car.h; this.y = 0; this.vx = car.vx; this.vz = car.vz;
    this.body.place(this.x, 0, this.z, this.h);
    if (!dead && car.speed > 7) this.knock(car.vx, 2, car.vz);
  }

  // ---------- combat ----------
  fire(tx, ty, tz) {
    const W = WEAPONS[this.weapon];
    if (this.shootT > 0 || W.melee || W.thrown) return false;
    this.shootT = W.cd; this.body.once('shoot', { speed: 1.4 });
    const ox = this.x + Math.sin(this.h) * 0.5, oy = this.y + 1.42, oz = this.z + Math.cos(this.h) * 0.5;
    flash(ox, oy, oz); G.audio?.gun(W.snd, this.x, this.z);
    const n = W.pellets || 1, acc = this.isPlayer ? 1 : 1.6 / this.ai.accuracy;
    for (let i = 0; i < n; i++) {
      let dx = tx - ox, dy = ty - oy, dz = tz - oz; const d = Math.hypot(dx, dy, dz) || 1; dx /= d; dy /= d; dz /= d;
      const s = W.spread * acc; dx += rand(-s, s); dy += rand(-s, s) * 0.6; dz += rand(-s, s); const d2 = Math.hypot(dx, dy, dz); dx /= d2; dy /= d2; dz /= d2;
      hitscan(this, ox, oy, oz, dx, dy, dz, W.range, W.dmg);
    }
    G.onGunfire?.(this);
    return true;
  }
  punch() {
    if (this.punchT > 0 || this.stun > 0) return;
    const W = WEAPONS[this.weapon]; this.punchT = W.cd; this.punchHit = false; this.punchN = (this.punchN || 0) + 1;
    this.body.once(this.weapon === 'bat' ? 'hook' : this.punchN % 2 ? 'jab' : 'cross', { speed: 1.5 });
    G.audio?.swing(this.x, this.z);
  }
  landPunch() {
    const W = WEAPONS[this.weapon]; this.punchHit = true;
    const fx = Math.sin(this.h), fz = Math.cos(this.h);
    for (const p of G.peds) {
      if (p === this || p.dead || p.inCar) continue;
      const dx = p.x - this.x, dz = p.z - this.z, d = Math.hypot(dx, dz); if (d > W.range || (dx * fx + dz * fz) / (d || 1) < 0.35) continue;
      const big = this.weapon === 'bat' || p.hp - W.dmg <= 25;
      p.hurt(this.isPlayer ? W.dmg : W.dmg * 0.6, this, fx, fz, big ? 7 : 0);
      G.audio?.punch(p.x, p.z); if (this.isPlayer) G.onPlayerAttack?.(p, 'melee');
      return;
    }
    for (const c of G.cars) { // dent a car with a bat
      if (dist(c.x, c.z, this.x + fx, this.z + fz) < c.L / 2 + 0.4) { c.damage(this.weapon === 'bat' ? 6 : 1.5, this.isPlayer ? 'player' : null); sparks(this.x + fx, 1, this.z + fz, 3); G.audio?.punch(c.x, c.z); if (this.isPlayer) G.onPlayerAttack?.(c, 'car'); return; }
    }
  }
  throwMolotov(tx, tz) {
    if (this.shootT > 0) return false; this.shootT = WEAPONS.molotov.cd; this.body.once('throw', { speed: 1.5 });
    const d = clamp(dist(this.x, this.z, tx, tz), 4, 28), a = Math.atan2(tx - this.x, tz - this.z), t = 0.9;
    G.projectiles.push({ x: this.x, y: 1.6, z: this.z, vx: Math.sin(a) * d / t, vz: Math.cos(a) * d / t, vy: 0.5 * 20 * t - 1.6 / t, by: this });
    return true;
  }

  // ---------- per-frame ----------
  update(dt) {
    this.age += dt; if (this.shootT > 0) this.shootT -= dt; if (this.stun > 0) this.stun -= dt;
    const b = this.body;
    if (this.inCar) { if (this.inCar.removed || this.inCar.dead && !this.isPlayer) { const c = this.inCar; this.leaveCar(true); if (c.dead && !this.invuln) this.die(null); return; } this.x = this.inCar.x; this.z = this.inCar.z; this.vx = this.inCar.vx; this.vz = this.inCar.vz; return; }
    if (b.rag) {
      b.update(dt); b.ragCenter(v); this.x = v.x; this.z = v.z;
      if (this.dead) { this.deadT += dt; return; }
      this.koT += dt;
      if ((b.rag.still > 0.5 && this.koT > 1.4) || this.koT > 5) { const p = b.recover(); collideCircle(p.x, p.z, this.r, res); this.x = res.x; this.z = res.z; this.vx = this.vz = 0; this.getupT = b.once('getup', { full: true, speed: 1.5 }); b.pose('idle'); b.place(this.x, 0, this.z, this.h); }
      return;
    }
    if (this.getupT > 0) { this.getupT -= dt; b.place(this.x, 0, this.z, this.h); b.update(dt); return; }
    if (!this.isPlayer) this.think(dt);
    // melee swing lands part-way through
    if (this.punchT > 0) { this.punchT -= dt; if (!this.punchHit && this.punchT < WEAPONS[this.weapon].cd * 0.55) this.landPunch(); }
    // movement
    const sp = this.stun > 0 ? 0 : this.moveSpeed, k = 1 - Math.exp(-10 * dt);
    this.vx += (this.moveX * sp - this.vx) * k; this.vz += (this.moveZ * sp - this.vz) * k;
    let nx = this.x + this.vx * dt, nz = this.z + this.vz * dt;
    this.blocked = collideCircle(nx, nz, this.r, res); nx = res.x; nz = res.z;
    for (const c of G.cars) { // slide around (or get hit by) cars
      if (Math.abs(c.x - nx) > 4 || Math.abs(c.z - nz) > 4) continue;
      for (let i = 0; i < 3; i++) {
        c.circle(i, res); const dx = nx - res.x, dz = nz - res.z, rr = c.r + this.r, d2 = dx * dx + dz * dz; if (d2 >= rr * rr || this.y > 1.4) continue;
        const d = Math.sqrt(d2) || 0.01;
        const rvx = c.vx - this.vx, rvz = c.vz - this.vz, closing = -(rvx * -dx / d + rvz * -dz / d) * -1, cs = Math.hypot(rvx, rvz);
        if (c.speed > 3.2 && (c.vx * dx + c.vz * dz) > 0 && !this.invulnCar) { this.runOver(c, cs); return; }
        nx = res.x + dx / d * rr; nz = res.z + dz / d * rr; this.blocked = true;
      }
    }
    this.x = nx; this.z = nz; this.speed = Math.hypot(this.vx, this.vz);
    if (this.jumpT > 0 || this.y > 0) { this.vy -= 20 * dt; this.y += this.vy * dt; if (this.y <= 0) { this.y = 0; this.vy = 0; this.jumpT = 0; } }
    // facing
    const want = this.faceTo != null ? this.faceTo : (this.speed > 0.4 ? Math.atan2(this.vx, this.vz) : this.h);
    this.h = angLerp(this.h, want, 1 - Math.exp(-(this.aiming ? 18 : 10) * dt));
    // animation
    const gun = !WEAPONS[this.weapon].melee && !WEAPONS[this.weapon].thrown;
    const upper = this.aiming && gun ? 'aim' : null;
    if (this.y > 0.05) b.pose('jump', upper);
    else if (this.speed < 0.35) b.pose(this.stance || (this.isPlayer ? 'idle' : this.ai.anim || 'idle'), upper);
    else if (this.speed < 2.6) b.pose(this.limp ? 'limp' : 'walk', upper, clamp(this.speed / 1.45, 0.6, 1.7));
    else b.pose(this.speed > 5.6 ? 'sprint' : 'run', upper, clamp(this.speed / (this.speed > 5.6 ? 6.2 : 4.2), 0.7, 1.4));
    b.talking = damp(b.talking, this.talk > 0 ? 1 : 0, 12, dt);
    b.place(this.x, this.y, this.z, this.h); b.update(dt);
  }
  runOver(car, speed) {
    const dmg = Math.max(0, speed - 4) * 5.5;
    const by = car.driver === 'player' ? G.player : null;
    blood(this.x, 1, this.z, 6); G.audio?.punch(this.x, this.z);
    const ix = car.vx * 1.05, iz = car.vz * 1.05, iy = 2.5 + speed * 0.18;
    if (by) G.onPlayerAttack?.(this, 'car');
    if (this.hp - dmg <= 0 && !this.invuln) { this.hp = 0; this.dead = false; this.vx = car.vx; this.vz = car.vz; this.die(by, 0, 0, 0); this.body.ragdoll(ix * 0.6, iy, iz * 0.6); }
    else { if (!this.invuln) this.hp -= dmg; if (this.isPlayer) { G.hurtFlash = 0.35; } this.knock(ix, iy, iz); if (by && !this.isPlayer) this.alertTo(by); }
  }

  // ---------- AI ----------
  think(dt) {
    const a = this.ai; a.think -= dt; a.cd -= dt;
    this.faceTo = null; this.aiming = false;
    if (a.mode === 'stand') { this.moveSpeed = 0; if (a.face != null) this.faceTo = a.face; return; }
    if (a.mode === 'goto') { // walk/run to a point, then stand
      const d = dist(this.x, this.z, a.gx, a.gz);
      if (d < 0.6) { a.mode = 'stand'; this.moveSpeed = 0; a.onArrive?.(); return; }
      this.walkToward(a.gx, a.gz, a.run ? 4.6 : 1.5, dt); return;
    }
    if (a.mode === 'wander') { this.wander(dt); return; }
    if (a.mode === 'flee') {
      a.t -= dt; const th = a.threat; if (a.t <= 0 || !th) { a.mode = 'wander'; a.nav = null; return; }
      const d = dist(this.x, this.z, th.x, th.z); if (d > 70) { a.t = 0; return; }
      let ang = Math.atan2(this.x - th.x, this.z - th.z) + (a.side || 0);
      if (this.blocked) { a.blockT += dt; if (a.blockT > 0.3) { a.side = pick([1.3, -1.3]); a.blockT = 0; } } else if (Math.random() < dt * 0.5) a.side = 0;
      this.moveX = Math.sin(ang); this.moveZ = Math.cos(ang); this.moveSpeed = 5.2; return;
    }
    if (a.mode === 'follow') { // stay near a leader, fight if there are enemies
      if (a.think <= 0) { a.think = 0.4; a.target = this.findEnemy(45); }
      if (a.target && !a.target.dead) { this.fight(a.target, dt); return; }
      const L = a.leader, d = dist(this.x, this.z, L.x, L.z);
      if (d > 3.2) this.walkToward(L.x, L.z, d > 7 ? 5.5 : 2.2, dt); else this.moveSpeed = 0;
      return;
    }
    if (a.mode === 'guard' || a.mode === 'combat') {
      if (a.think <= 0) { a.think = 0.4; const t = this.findEnemy(a.mode === 'guard' && !a.alert ? (a.sight || 22) : 70); if (t) { a.target = t; a.alert = true; a.mode = 'combat'; } else if (a.target && (a.target.dead || dist(this.x, this.z, a.target.x, a.target.z) > 90)) a.target = null; }
      if (a.target && !a.target.dead) this.fight(a.target, dt);
      else { this.moveSpeed = 0; if (a.face != null) this.faceTo = a.face; }
      return;
    }
    if (a.mode === 'cower') { this.moveSpeed = 0; this.stance = 'crouch'; return; }
  }
  findEnemy(range) {
    let best = null, bd = range * range;
    const foes = HOSTILE[this.faction];
    const consider = p => { if (p === this || p.dead) return; const d = (p.x - this.x) ** 2 + (p.z - this.z) ** 2; if (d < bd) { bd = d; best = p; } };
    if (this.faction === 'cop') { if (G.wanted >= 1 && !G.player.dead) consider(G.player); return best; }
    for (const p of G.peds) if (p.isPlayer ? foes.includes('player') : foes.includes(p.faction)) consider(p);
    return best;
  }
  walkToward(tx, tz, speed, dt) {
    const a = this.ai; let ang = Math.atan2(tx - this.x, tz - this.z);
    if (this.blocked) { a.blockT += dt; if (a.blockT > 0.25 && !a.side) { a.side = pick([1.35, -1.35]); a.sideT = rand(0.7, 1.5); } } else a.blockT = 0;
    if (a.side) { a.sideT -= dt; if (a.sideT <= 0) a.side = 0; ang += a.side; }
    this.moveX = Math.sin(ang); this.moveZ = Math.cos(ang); this.moveSpeed = speed;
  }
  fight(t, dt) {
    const a = this.ai, W = WEAPONS[this.weapon];
    const tx = t.x, tz = t.z, d = dist(this.x, this.z, tx, tz);
    const arrest = this.faction === 'cop' && G.wanted === 1;
    if (W.melee || arrest) {
      if (d > (arrest ? 1.5 : W.range * 0.8)) { this.walkToward(tx, tz, 5.4, dt); }
      else { this.moveSpeed = 0; this.faceTo = Math.atan2(tx - this.x, tz - this.z); if (arrest) G.arrestProgress?.(dt); else if (a.cd <= 0) { a.cd = rand(0.7, 1.2); this.punch(); } }
      return;
    }
    const sees = d < W.range && (a.los = (a.think > 0.35 ? a.los : lineOfSight(this.x, 1.4, this.z, tx, 1.2, tz)));
    const ideal = this.weapon === 'shotgun' ? 9 : 16;
    if (!sees || d > ideal + 8) { this.walkToward(tx, tz, 4.8, dt); if (sees) { this.aiming = true; this.faceTo = Math.atan2(tx - this.x, tz - this.z); } }
    else { // hold, strafe a little, shoot in bursts
      a.strafeT -= dt; if (a.strafeT <= 0) { a.strafeT = rand(0.8, 2); a.strafe = pick([0, 0, 1, -1]); }
      const ang = Math.atan2(tx - this.x, tz - this.z) + Math.PI / 2 * a.strafe + (d < ideal - 6 ? Math.PI : 0);
      this.moveX = Math.sin(ang); this.moveZ = Math.cos(ang); this.moveSpeed = a.strafe || d < ideal - 6 ? 1.6 : 0;
    }
    if (sees) {
      this.aiming = true; this.faceTo = Math.atan2(tx - this.x, tz - this.z);
      if (a.cd <= 0 && Math.abs(angDiff(this.h, this.faceTo)) < 0.35) {
        const tc = t.inCar; this.fire(tx + (t.vx || 0) * 0.1 + rand(-0.3, 0.3), (tc ? 0.9 : 1.15) + rand(-0.3, 0.3), tz + (t.vz || 0) * 0.1 + rand(-0.3, 0.3));
        if (W.auto) { a.burst++; a.cd = a.burst >= 5 ? (a.burst = 0, rand(0.7, 1.3)) : W.cd; } else a.cd = W.cd + rand(0.35, 0.9);
      }
    }
  }
  wander(dt) {
    const a = this.ai;
    if (!a.nav) { // join the nearest sidewalk
      const ne = nearestEdge(this.x, this.z, 150, e => e.cls >= 2 && e.cls <= 5); if (!ne) { a.mode = 'stand'; return; }
      const e = ne.e, fwd = Math.random() < 0.5; a.nav = { from: fwd ? e.a : e.b, to: fwd ? e.b : e.a, side: ((this.x - ne.x) * -e.fz + (this.z - ne.z) * e.fx) * (fwd ? 1 : -1) > 0 ? -1 : 1 };
      a.walk = rand(1.25, 1.7);
    }
    const n = a.nav, A = M.nodes[n.from], B = M.nodes[n.to]; const l = A.all.find(q => q.to === n.to);
    if (!l) { a.nav = null; return; }
    const e = l.e, len = e.len, fx = (B.x - A.x) / len, fz = (B.z - A.z) / len, off = (e.w / 2 + 1.6) * n.side;
    // right side of travel is (-fz, fx); side=1 walks on the right
    const tx = B.x - fx * (e.w / 2 + 2.5) - fz * off, tz = B.z - fz * (e.w / 2 + 2.5) + fx * off;
    if (dist(this.x, this.z, tx, tz) < 1.2 || ((this.x - A.x) * fx + (this.z - A.z) * fz) > len - e.w / 2 - 2) {
      const opts = B.all.filter(q => q.to !== n.from && q.e.cls >= 2 && q.e.cls <= 5);
      if (!opts.length) { n.to = n.from; n.from = B.id; n.side = -n.side; return; }
      const nx = pick(opts); n.from = B.id; n.to = nx.to; return;
    }
    this.walkToward(tx, tz, a.walk, dt);
  }
}

// One bullet. Finds the nearest thing along the ray: wall, person or car.
const hp = { x: 0, y: 0, z: 0 };
export function hitscan(shooter, ox, oy, oz, dx, dy, dz, range, dmg, ignoreCar = null) {
  let best = rayCast(ox, oy, oz, dx, dy, dz, range), hit = null, kind = 'wall', head = false;
  for (const p of G.peds) {
    if (p === shooter || p.dead && !p.ragdolled || p.removed) continue;
    if (p.inCar) continue;
    if (shooter && !shooter.isPlayer && !p.isPlayer && p.faction === shooter.faction) continue;
    p.chest(hp);
    for (const [yo, rad, isHead] of p.ragdolled ? [[0, 0.4, false]] : [[0.38, 0.2, true], [0, 0.36, false], [-0.65, 0.3, false]]) {
      const cx = hp.x - ox, cy = hp.y + yo - oy, cz = hp.z - oz, t = cx * dx + cy * dy + cz * dz; if (t < 0 || t > best) continue;
      const px = cx - dx * t, py = cy - dy * t, pz = cz - dz * t; if (px * px + py * py + pz * pz > rad * rad) continue;
      best = t; hit = p; kind = 'ped'; head = isHead;
    }
  }
  for (const c of G.cars) {
    if (c === ignoreCar || (shooter && shooter.inCar === c)) continue;
    for (let i = 0; i < 3; i++) {
      c.circle(i, hp); const cx = hp.x - ox, cz = hp.z - oz, d2 = dx * dx + dz * dz; if (d2 < 1e-6) continue;
      const t = (cx * dx + cz * dz) / d2; if (t < 0 || t > best) continue;
      const px = cx - dx * t, pz = cz - dz * t; if (px * px + pz * pz > c.r * c.r) continue;
      const tt = Math.max(0, t - c.r * 0.8), y = oy + dy * tt; if (y > 1.55 || y < 0) continue;
      best = tt; hit = c; kind = 'car';
    }
  }
  const ex = ox + dx * best, ey = oy + dy * best, ez = oz + dz * best;
  tracer(ox, oy, oz, ex, ey, ez);
  if (kind === 'ped') {
    if (!hit.dead) { blood(ex, ey, ez, 7); hit.hurt(dmg * (head ? 2.6 : 1) * (hit.isPlayer ? 0.55 : 1), shooter, dx, dz, 2.5); if (shooter?.isPlayer) G.onPlayerAttack?.(hit, 'gun'); }
    else hit.body.ragdoll(dx * 3, 1, dz * 3);
  } else if (kind === 'car') {
    sparks(ex, ey, ez, 4); hit.damage(dmg * 0.33, shooter?.isPlayer ? 'player' : shooter);
    if (shooter?.isPlayer) G.onPlayerAttack?.(hit, 'gun');
    const pl = G.player; // people inside can be hit
    if (pl.inCar === hit && shooter !== pl && Math.random() < 0.3) pl.hurt(dmg * 0.4, shooter);
    if (hit.occupants.length && hit.driver === 'ai' && shooter?.isPlayer && Math.random() < 0.16) hit.occupantHit?.();
  } else if (best < range) { dust(ex, ey, ez); }
}

// Fire patches (molotovs) and thrown bottles.
G.projectiles = [];
export function updateCombat(dt) {
  for (const p of G.projectiles) {
    p.vy -= 20 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
    if (p.y <= 0.1 || collideCircle(p.x, p.z, 0.15, res)) { p.done = true; G.fires.push({ x: p.x, z: p.z, t: 7, r: 3.2, by: p.by }); G.audio?.glass(p.x, p.z); explosion(p.x, 0.2, p.z, 0.45); G.onExplosion?.(p.x, p.z, 3.2, null, p.by, true); }
    else if (Math.random() < dt * 40) fire(p.x, p.y, p.z, 0.3);
  }
  G.projectiles = G.projectiles.filter(p => !p.done);
  for (const f of G.fires) {
    f.t -= dt; for (let i = 0; i < 3; i++) if (Math.random() < dt * 30) fire(f.x + rand(-f.r, f.r) * 0.7, 0.2, f.z + rand(-f.r, f.r) * 0.7, 0.9);
    f.tick = (f.tick || 0) - dt; if (f.tick > 0) continue; f.tick = 0.3;
    for (const p of G.peds) if (!p.dead && !p.inCar && dist(p.x, p.z, f.x, f.z) < f.r) p.hurt(p.isPlayer ? 5 : 16, f.by);
    for (const c of G.cars) if (dist(c.x, c.z, f.x, f.z) < f.r + 1.5) c.damage(7, f.by?.isPlayer ? 'player' : null);
  }
  G.fires = G.fires.filter(f => f.t > 0);
}
// Explosions hurt people and cars nearby.
G.onExplosion = (x, z, r, src, by = null, fireOnly = false) => {
  if (fireOnly) return;
  for (const p of G.peds) { const d = dist(p.x, p.z, x, z); if (d < r && !p.inCar) { const k = 1 - d / r; p.hurt(120 * k, by, (p.x - x) / (d || 1), (p.z - z) / (d || 1), 10 * k + 3); } }
  for (const c of G.cars) { if (c === src) continue; const d = dist(c.x, c.z, x, z); if (d < r + 2) { c.damage(90 * (1 - d / (r + 2)), by?.isPlayer ? 'player' : null); c.vx += (c.x - x) / (d || 1) * 4; c.vz += (c.z - z) / (d || 1) * 4; } }
  if (G.player.inCar && src !== G.player.inCar && dist(G.player.x, G.player.z, x, z) < r) G.player.hurt(30, by);
  G.shake = Math.max(G.shake || 0, clamp(1.2 - dist(G.camera.position.x, G.camera.position.z, x, z) / 40, 0, 1));
};

// keep people from standing inside each other
export function separatePeds() {
  const P = G.peds;
  for (let i = 0; i < P.length; i++) { const a = P[i]; if (a.inCar || a.ragdolled) continue;
    for (let j = i + 1; j < P.length; j++) { const b = P[j]; if (b.inCar || b.ragdolled) continue;
      const dx = b.x - a.x, dz = b.z - a.z; if (Math.abs(dx) > 0.7 || Math.abs(dz) > 0.7) continue; const d = Math.hypot(dx, dz) || 0.01; if (d >= 0.66) continue;
      const k = (0.66 - d) / 2 / d, ka = a.ai.mode === 'stand' && !a.isPlayer ? 0 : 1, kb = b.ai.mode === 'stand' && !b.isPlayer ? 0 : 1;
      a.x -= dx * k * ka; a.z -= dz * k * ka; b.x += dx * k * kb; b.z += dz * k * kb; } }
}
