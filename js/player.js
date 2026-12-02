// The player: on-foot and driving controls, third-person camera, weapons, getting in and out of cars.
import * as THREE from 'three';
import { G, clamp, lerp, rand, pick, angDiff, angLerp, dist, damp } from './util.js';
import { rayCast, collideCircle } from './map.js';
import { Ped, WEAPONS, WEAPON_ORDER } from './peds.js';
import { rumble } from './input.js';

const cam = { yaw: 0, pitch: 0.18, dist: 4.2, freeT: 0, fov: 62, x: 0, y: 2, z: 0 };
G.cam = cam;
const res = {}, tmp = new THREE.Vector3();
const CIV_MODELS = ['Male_Adult_04', 'Male_Adult_08', 'Male_Adult_12', 'Male_Adult_20', 'Female_Adult_01', 'Female_Adult_04', 'Female_Party_01', 'Business_Female_02', 'Business_Male_02', 'Business_Male_05', 'Business_Male_07'];

export function createPlayer(x, z, h) {
  const p = G.player = new Ped('Male_Adult_07', x, z, h, { faction: 'player', hp: 100 });
  p.isPlayer = true; p.ai.mode = 'player'; p.car = null;
  p.owned = { fist: true }; p.ammo = {}; p.money = 0;
  cam.yaw = h;
  return p;
}
export function giveWeapon(w, ammo = 0) {
  const p = G.player; p.owned[w] = true; if (ammo) p.ammo[w] = (p.ammo[w] || 0) + ammo;
  if (WEAPON_ORDER.indexOf(w) > WEAPON_ORDER.indexOf(p.weapon)) p.setWeapon(w);
}
function cycleWeapon(dir) {
  const p = G.player; let i = WEAPON_ORDER.indexOf(p.weapon);
  for (let k = 0; k < WEAPON_ORDER.length; k++) {
    i = (i + dir + WEAPON_ORDER.length) % WEAPON_ORDER.length; const w = WEAPON_ORDER[i];
    if (p.owned[w] && (WEAPONS[w].melee || (p.ammo[w] || 0) > 0)) { p.setWeapon(w); G.ui.weaponFlash(); return; }
  }
}
function nearestCar(p, maxD) {
  let best = null, bd = maxD;
  for (const c of G.cars) { if (c.dead) continue; const d = dist(p.x, p.z, c.x, c.z) - c.L / 2; if (d < bd) { bd = d; best = c; } }
  return best;
}
export function enterCar(car) {
  const p = G.player;
  if (car.driver === 'ai') { // throw the driver out
    car.driver = null; const ai = car.ai; car.ai = null;
    if (car.onJacked) car.onJacked(car);
    else {
      const fx = Math.sin(car.h), fz = Math.cos(car.h);
      const d = new Ped(car.driverModel || pick(CIV_MODELS), car.x - fz * (car.W / 2 + 0.9), car.z + fx * (car.W / 2 + 0.9), car.h, { faction: car.type === 'cruiser' ? 'cop' : 'civ', mode: 'wander', weapon: car.type === 'cruiser' ? 'pistol' : 'fist' });
      d.knock(-fz * 2.5, 1.5, fx * 2.5); d.ai.mode = car.type === 'cruiser' ? 'combat' : 'flee'; d.ai.threat = p; d.ai.t = 12; d.ambient = true;
    }
    G.onCrime?.('carjack', car);
  }
  p.enterCar(car); p.car = car; car.driver = 'player'; car.ctl.handbrake = false;
  G.ui.toast(car.def.name, 'vehicle'); G.audio?.door();
  cam.freeT = 0;
  G.onEnterCar?.(car);
}
export function exitCar() {
  const p = G.player, car = p.car; if (!car) return;
  car.driver = null; car.ctl.throttle = 0; car.ctl.steer = 0; car.ctl.brake = 0; car.ctl.handbrake = true; car.siren = false;
  p.leaveCar(); p.car = null; G.audio?.door();
  cam.yaw = car.h;
}

export function updatePlayer(dt) {
  const p = G.player, I = G.input;
  if (p.dead) return;
  if (I.nextWeapon) cycleWeapon(1); if (I.prevWeapon) cycleWeapon(-1);
  const W = WEAPONS[p.weapon];
  if (!W.melee && (p.ammo[p.weapon] || 0) <= 0) cycleWeapon(-1);
  // camera look
  cam.yaw -= I.lookX; cam.pitch = clamp(cam.pitch + I.lookY, -0.5, 1.1);
  if (I.lookX || I.lookY) cam.freeT = 2.2;
  if (p.car) { driveInput(p, I, dt); return; }
  if (p.ragdolled || p.getupT > 0) { p.moveSpeed = 0; return; }
  // movement relative to the camera
  const fx = Math.sin(cam.yaw), fz = Math.cos(cam.yaw), rx = -fz, rz = fx;
  let mx = fx * I.moveY + rx * I.moveX, mz = fz * I.moveY + rz * I.moveX; const mag = Math.hypot(mx, mz);
  const gun = !W.melee && !W.thrown;
  p.aiming = (I.aim || (I.fire && gun)) && (gun || W.thrown);
  if (mag > 0.05) { mx /= mag; mz /= mag; p.moveX = mx; p.moveZ = mz; p.moveSpeed = Math.min(1, mag) * (p.aiming ? 2.0 : I.sprint ? 6.8 : 4.3); }
  else p.moveSpeed = 0;
  p.faceTo = p.aiming ? cam.yaw : null;
  if (I.jump && p.y <= 0 && p.jumpT <= 0) { p.vy = 5.6; p.y = 0.01; p.jumpT = 1; }
  // aim assist for controllers: snap to a target when aim is first pulled
  if (I.aim && !p.wasAim && I.usingPad && gun) {
    let best = null, bs = 0.5;
    for (const q of G.peds) { if (q === p || q.dead || q.faction === 'civ' || q.faction === 'moretti' || (q.faction === 'cop' && G.wanted < 1)) continue; const d = dist(p.x, p.z, q.x, q.z); if (d > 45) continue; const a = Math.abs(angDiff(cam.yaw, Math.atan2(q.x - p.x, q.z - p.z))); if (a < bs) { bs = a; best = q; } }
    if (best) { cam.yaw = Math.atan2(best.x - cam.x, best.z - cam.z); cam.pitch = 0.12; }
  }
  p.wasAim = I.aim;
  // attack
  if (W.melee) { if (I.firePressed) { if (!p.aiming) { const t = nearestFoe(p, 2.6); if (t) p.h = Math.atan2(t.x - p.x, t.z - p.z); else p.h = cam.yaw; } p.punch(); } }
  else if (W.thrown) { if (I.firePressed && (p.ammo.molotov || 0) > 0) { const d = 9 + (1.1 - cam.pitch) * 9; if (p.throwMolotov(p.x + fx * d, p.z + fz * d)) { p.ammo.molotov--; G.onGunfire?.(p); } } }
  else if ((W.auto ? I.fire : I.firePressed) && p.shootT <= 0 && Math.abs(angDiff(p.h, cam.yaw)) < 0.5) {
    const t = aimPoint(120);
    if (p.fire(t.x, t.y, t.z)) { p.ammo[p.weapon]--; rumble(0.4, 80); G.shake = Math.max(G.shake || 0, 0.06); }
  }
  // cars
  if (I.enter) { const c = nearestCar(p, 3.2); if (c) { if (c.locked) G.ui.toast('This car is locked.', 'info'); else enterCar(c); } }
}
function nearestFoe(p, r) { let best = null, bd = r; for (const q of G.peds) { if (q === p || q.dead || q.inCar) continue; const d = dist(p.x, p.z, q.x, q.z); if (d < bd && Math.abs(angDiff(cam.yaw, Math.atan2(q.x - p.x, q.z - p.z))) < 1.3) { bd = d; best = q; } } return best; }
// World point under the crosshair.
function aimPoint(range) {
  const c = G.camera; c.getWorldDirection(tmp);
  const t = rayCast(c.position.x, c.position.y, c.position.z, tmp.x, tmp.y, tmp.z, range);
  return { x: c.position.x + tmp.x * t, y: c.position.y + tmp.y * t, z: c.position.z + tmp.z * t };
}
function driveInput(p, I, dt) {
  const car = p.car, c = car.ctl;
  c.throttle = I.throttle; c.brake = I.brake; c.steer = I.steer; c.handbrake = I.handbrake;
  car.horn = I.horn;
  if (I.enter) { if (car.speed > 14) { exitCar(); p.knock(car.vx, 2, car.vz); } else exitCar(); return; }
  // drive-by with one-handed guns
  const W = WEAPONS[p.weapon];
  if ((p.weapon === 'pistol' || p.weapon === 'smg') && I.fireAlt && p.shootT <= 0 && (p.ammo[p.weapon] || 0) > 0) {
    const t = aimPoint(90); p.y = 0; p.h = cam.yaw;
    p.x = car.x; p.z = car.z; if (p.fire(t.x, Math.max(0.4, t.y), t.z)) p.ammo[p.weapon]--;
  }
  if (car.dead && car.burn < 12.5) { exitCar(); }
}

const camPos = new THREE.Vector3(), look = new THREE.Vector3();
export function updateCamera(dt) {
  const p = G.player, c = G.camera, I = G.input;
  if (G.mode === 'cutscene') return;
  let tx, ty, tz, d, side = 0, fov = 62;
  cam.freeT -= dt;
  if (p.car) {
    const car = p.car;
    if (cam.freeT <= 0 && car.speed > 1) cam.yaw = angLerp(cam.yaw, car.h + (car.vf < -1 ? Math.PI : 0), 1 - Math.exp(-3.2 * dt));
    if (cam.freeT <= 0) cam.pitch = damp(cam.pitch, 0.2, 2, dt);
    tx = car.x; ty = 1.25; tz = car.z; d = 5.6 + car.L * 0.35 + car.speed * 0.035; fov = 62 + clamp(car.speed * 0.28, 0, 16);
    if (I.lookBack) { tmpYaw = cam.yaw + Math.PI; } else tmpYaw = cam.yaw;
  } else {
    p.chest(look); tx = look.x; ty = look.y + 0.42; tz = look.z; tmpYaw = cam.yaw;
    if (p.aiming && !p.ragdolled) { d = 2.1; side = 0.55; fov = 50; } else d = 4.2;
  }
  cam.dist = damp(cam.dist, d, 8, dt); cam.fov = damp(cam.fov, fov, 6, dt);
  const cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch), dx = Math.sin(tmpYaw) * cp, dz = Math.cos(tmpYaw) * cp;
  // shoulder offset to the right of the view
  const ox = tx - Math.cos(tmpYaw) * side, oz = tz + Math.sin(tmpYaw) * side;
  let dd = cam.dist;
  const hit = rayCast(ox, ty, oz, -dx, sp, -dz, dd + 0.4);
  if (hit < dd + 0.4) dd = Math.max(0.6, hit - 0.4);
  camPos.set(ox - dx * dd, Math.max(0.35, ty + sp * dd), oz - dz * dd);
  const sh = G.shake || 0; if (sh > 0) { camPos.x += rand(-1, 1) * sh * 0.25; camPos.y += rand(-1, 1) * sh * 0.25; G.shake = Math.max(0, sh - dt * 2.2); }
  c.position.copy(camPos); cam.x = camPos.x; cam.y = camPos.y; cam.z = camPos.z;
  c.lookAt(ox + dx * 30, ty - sp * 30 + (p.aiming ? 0 : 0.2), oz + dz * 30);
  if (Math.abs(c.fov - cam.fov) > 0.05) { c.fov = cam.fov; c.updateProjectionMatrix(); }
}
let tmpYaw = 0;
