// The living city: ambient traffic and pedestrians around the player, the police and wanted level, and pickups.
import * as THREE from 'three';
import { G, clamp, rand, pick, dist, angDiff } from './util.js';
import { M, CLS, nearestEdge, lanePoint, lineOfSight, at, road, laneOffset } from './map.js';
import { Car, CARS, TRAFFIC_MIX, aiTraffic, aiChase, aiStop, laneSpotNear } from './cars.js';
import { Ped, hitscan } from './peds.js';

const CIVS = ['Male_Adult_04', 'Male_Adult_08', 'Male_Adult_12', 'Male_Adult_20', 'Male_Adult_13', 'Male_Adult_03', 'Female_Adult_01', 'Female_Adult_04', 'Female_Party_01', 'Business_Female_02', 'Business_Male_01', 'Business_Male_02', 'Business_Male_05', 'Business_Male_07'];
const COPS = ['Police_Male_03', 'Security_Male_01', 'Security_Female_01'];
G.wanted = 0; G.heat = 0; G.pickups = []; G.traffic = { cars: 1, peds: 1, cops: true };
let evadeT = 0, arrestT = 0, spawnT = 0, copT = 0, gunHeatT = 0;
const lp = {};

function inView(x, z) {
  const c = G.camera, dx = x - c.position.x, dz = z - c.position.z, d = Math.hypot(dx, dz);
  c.getWorldDirection(tv); return d < 320 && (dx * tv.x + dz * tv.z) / (d || 1) > 0.45;
}
const tv = new THREE.Vector3();

export function clearAmbient(x, z, r) { // remove ambient cars and people near a point (before a cutscene, say)
  for (const c of [...G.cars]) if (c.ambient && c.driver !== 'player' && dist(c.x, c.z, x, z) < r) c.remove();
  for (const p of [...G.peds]) if (p.ambient && dist(p.x, p.z, x, z) < r) p.remove();
}
export function updateTraffic(dt) {
  const p = G.player, px = p.x, pz = p.z;
  spawnT -= dt;
  // despawn what has drifted away
  for (const c of [...G.cars]) {
    if (!c.ambient || c.driver === 'player') continue;
    const d = dist(c.x, c.z, px, pz);
    if (d > 330 || (d > 170 && !inView(c.x, c.z) && c.age > 4) || (c.dead && d > 90 && !inView(c.x, c.z))) c.remove();
  }
  for (const q of [...G.peds]) {
    if (!q.ambient) continue; const d = dist(q.x, q.z, px, pz);
    if (d > 190 || (d > 90 && !inView(q.x, q.z)) || (q.dead && q.deadT > 25 && !inView(q.x, q.z))) q.remove();
  }
  if (spawnT > 0) return; spawnT = 0.25;
  const night = G.world.nightF, dens = 1 - night * 0.5;
  let moving = 0, parked = 0, peds = 0;
  for (const c of G.cars) if (c.ambient) { if (c.ai) moving++; else parked++; }
  for (const q of G.peds) if (q.ambient && !q.dead) peds++;
  if (moving < 14 * dens * G.traffic.cars) {
    const s = laneSpotNear(px + p.vx * 4, pz + p.vz * 4, 150, 260);
    if (s && !inView(s.x, s.z) && !G.cars.some(c => dist(c.x, c.z, s.x, s.z) < 14)) {
      let type = pick(TRAFFIC_MIX); if ((type === 'toro' || type === 'regale' || type === 'demonio') && Math.random() < 0.6) type = 'aria';
      if (s.e.cls === CLS.motorway && type === 'mule' && Math.random() < 0.5) type = 'cargo';
      const c = new Car(type, s.x, s.z, s.h); c.ambient = true; aiTraffic(c, s.from, s.to);
      const v = s.e.speed * 0.6; c.vx = Math.sin(s.h) * v; c.vz = Math.cos(s.h) * v; c.driverModel = pick(CIVS);
    }
  }
  if (parked < 15 * G.traffic.cars) {
    const s = laneSpotNear(px, pz, 60, 230, e => e.cls === CLS.residential || e.cls === CLS.tertiary);
    if (s && !inView(s.x, s.z)) {
      const off = s.e.w / 2 - 1.0 - laneOffset(s.e), x = s.x - Math.cos(s.h) * off, z = s.z + Math.sin(s.h) * off;
      if (!G.cars.some(c => dist(c.x, c.z, x, z) < 7)) { let type = pick(TRAFFIC_MIX); if (type === 'cab' || type === 'mule') type = 'civet'; const c = new Car(type, x, z, s.h); c.ambient = true; c.ctl.handbrake = true; }
    }
  }
  if (peds < 20 * dens * G.traffic.peds) {
    const a = Math.random() * 6.283, d = rand(55, 120), ne = nearestEdge(px + Math.sin(a) * d, pz + Math.cos(a) * d, 70, e => e.cls >= 2 && e.cls <= 5);
    if (ne) {
      const side = Math.random() < 0.5 ? 1 : -1, x = ne.x - ne.e.fz * side * (ne.e.w / 2 + 1.6), z = ne.z + ne.e.fx * side * (ne.e.w / 2 + 1.6);
      if (!inView(x, z) && dist(x, z, px, pz) > 45) { const q = new Ped(pick(CIVS), x, z, rand(0, 6.28), { mode: 'wander' }); q.ambient = true; }
    }
  }
}

// ---------- police ----------
const THRESH = [0, 10, 30, 75, 150, 260];
export function addHeat(n, why) {
  if (!G.traffic.cops || G.mode !== 'play') return;
  G.heat += n * (G.mission?.heatMul ?? 1);
  let w = 0; for (let i = 1; i <= 5; i++) if (G.heat >= THRESH[i]) w = i;
  if (w > G.wanted) setWanted(w);
  evadeT = 0;
}
export function setWanted(n) {
  n = clamp(n, 0, 5);
  if (n > G.wanted) G.audio?.wantedUp();
  G.wanted = n; G.heat = Math.max(n === 0 ? 0 : THRESH[n], n === 0 ? 0 : G.heat); evadeT = 0;
  if (n === 0) { arrestT = 0; for (const c of G.cars) if (c.police) { c.siren = false; c.ai && (c.ai = { mode: 'traffic', ...trafficFrom(c) }); c.ambient = true; c.police = false; } for (const q of G.peds) if (q.faction === 'cop' && !q.mission) { q.ai.mode = 'wander'; q.ai.target = null; q.ambient = true; } }
  G.ui.setWanted(n);
}
function trafficFrom(c) { const ne = nearestEdge(c.x, c.z, 200, e => e.cls !== CLS.alley); const e = ne.e; const fwd = e.oneway || (Math.sin(c.h) * e.fx + Math.cos(c.h) * e.fz) > 0; return { from: fwd ? e.a : e.b, to: fwd ? e.b : e.a, next: null, speedMul: 0.8 }; }
G.addWanted = (n) => { if (G.traffic.cops && G.wanted < n) setWanted(n); };
G.arrestProgress = dt => { arrestT += dt * 2; };
G.evading = () => evadeT > 1.5;

function copNear(x, z, r) { for (const q of G.peds) if (q.faction === 'cop' && !q.dead && dist(q.x, q.z, x, z) < r) return true; for (const c of G.cars) if (c.type === 'cruiser' && c.driver === 'ai' && dist(c.x, c.z, x, z) < r) return true; return false; }
// crimes reported by the rest of the game
G.onPlayerAttack = (target, how) => {
  const p = G.player;
  if (target instanceof Ped) {
    if (target.faction === 'cop') addHeat(how === 'gun' ? 45 : 30, 'cop');
    else if (target.faction === 'civ') addHeat(copNear(p.x, p.z, 90) ? 14 : 7, 'assault');
    else addHeat(copNear(p.x, p.z, 70) ? 6 : 1.5, 'gang');
  } else if (target.type === 'cruiser') addHeat(18, 'cop car'); else if (how === 'gun') addHeat(2, 'vandal');
};
G.onPedKilled = (ped, by) => {
  G.stats.kills = (G.stats.kills || 0) + (by === G.player ? 1 : 0);
  if (by !== G.player) return;
  if (ped.faction === 'cop') addHeat(70, 'cop killed'); else if (ped.faction === 'civ') addHeat(22, 'murder'); else addHeat(copNear(ped.x, ped.z, 80) ? 12 : 4, 'gang kill');
};
G.onGunfire = (shooter) => {
  for (const q of G.peds) { // bystanders react
    if (q === shooter || q.dead || q.isPlayer) continue; const d = dist(q.x, q.z, shooter.x, shooter.z);
    if (d < 45 && q.faction === 'civ' && q.ai.mode !== 'flee' && !q.mission) { q.ai.mode = 'flee'; q.ai.threat = shooter; q.ai.t = rand(8, 14); }
    else if (d < 40 && q.ai.mode === 'guard' && (shooter.isPlayer || shooter.faction !== q.faction)) q.ai.alert = true;
  }
  if (shooter.isPlayer && gunHeatT <= 0) { gunHeatT = 2.5; addHeat(copNear(shooter.x, shooter.z, 110) ? 12 : 3, 'gunfire'); }
};
G.onCrime = (kind, obj) => { if (kind === 'carjack') addHeat(obj.type === 'cruiser' ? 35 : copNear(G.player.x, G.player.z, 70) ? 12 : 4, 'carjack'); };

function spawnCruiser() {
  const p = G.player, s = laneSpotNear(p.x + p.vx * 3, p.z + p.vz * 3, 110, 210);
  if (!s || inView(s.x, s.z) && dist(s.x, s.z, p.x, p.z) < 160) return;
  const c = new Car('cruiser', s.x, s.z, s.h); c.police = true; c.siren = true; c.occupants = [1, 1]; c.driverModel = pick(COPS);
  aiChase(c, p, { speed: 1.2 });
}
function copsExit(c) {
  aiStop(c); c.unloaded = true; c.driver = null; c.ai = { mode: 'stop' };
  const fx = Math.sin(c.h), fz = Math.cos(c.h);
  for (const s of [1, -1]) { const q = new Ped(pick(COPS), c.x - fz * s * (c.W / 2 + 0.8), c.z + fx * s * (c.W / 2 + 0.8), c.h, { faction: 'cop', weapon: 'pistol', mode: 'combat', accuracy: 0.8, hp: 110 }); q.ai.target = G.player; q.cruiser = c; }
}
export function updatePolice(dt) {
  const p = G.player;
  gunHeatT -= dt;
  if (G.wanted <= 0) { arrestT = 0; return; }
  if (p.dead) return;
  // units
  let cruisers = 0, nearest = 1e9;
  for (const c of G.cars) {
    if (!c.police || c.dead) continue;
    const d = dist(c.x, c.z, p.x, p.z); nearest = Math.min(nearest, d);
    if (c.unloaded) { if (d > 150) { c.remove(); } continue; }
    cruisers++;
    if (d > 420) { c.remove(); continue; }
    const pSlow = !p.car || p.car.speed < 5;
    if (d < 22 && pSlow && c.speed < 7) copsExit(c);
    else if (G.wanted >= 3 && d < 32 && d > 5) { c.shotT = (c.shotT || 0) - dt; if (c.shotT <= 0 && lineOfSight(c.x, 1.2, c.z, p.x, 1, p.z)) { c.shotT = rand(0.5, 1.1); const dx = p.x - c.x + rand(-2, 2), dz = p.z - c.z + rand(-2, 2), dd = Math.hypot(dx, dz); hitscan(null, c.x, 1.2, c.z, dx / dd, rand(-0.03, 0.02), dz / dd, 45, 12, c); G.audio?.gun('pistol', c.x, c.z); } }
  }
  for (const q of G.peds) if (q.faction === 'cop' && !q.dead) { const d = dist(q.x, q.z, p.x, p.z); nearest = Math.min(nearest, d); if (d > 160 && !q.mission) q.remove(); }
  copT -= dt;
  if (cruisers < [0, 1, 2, 3, 4, 5][G.wanted] && copT <= 0) { copT = G.wanted >= 3 ? 2.5 : 5; spawnCruiser(); }
  // arrest: a cop right on top of a stopped player at one star
  if (G.wanted === 1 && p.car && p.car.speed < 2) for (const q of G.peds) if (q.faction === 'cop' && !q.dead && dist(q.x, q.z, p.x, p.z) < 3) arrestT += dt * 2;
  arrestT = Math.max(0, arrestT - dt);
  if (arrestT > 2.2) { arrestT = 0; G.onBusted?.(); return; }
  // losing them
  if (nearest > 125) { evadeT += dt; if (evadeT > 7 + G.wanted * 5) setWanted(0); } else evadeT = 0;
}

// ---------- pickups ----------
const pickGeo = { cash: new THREE.BoxGeometry(0.3, 0.06, 0.16), ammo: new THREE.BoxGeometry(0.26, 0.16, 0.18), health: new THREE.BoxGeometry(0.3, 0.3, 0.3), armor: new THREE.BoxGeometry(0.34, 0.4, 0.14), weapon: new THREE.BoxGeometry(0.5, 0.14, 0.1), token: new THREE.SphereGeometry(0.2, 12, 8) };
const pickMat = { cash: 0x4faa55, ammo: 0xb8923a, health: 0xd03a3a, armor: 0x3a7ad0, weapon: 0xdddddd, token: 0xc8102e };
G.spawnPickup = (type, x, z, value) => {
  const m = new THREE.Mesh(pickGeo[type], new THREE.MeshStandardMaterial({ color: pickMat[type], emissive: pickMat[type], emissiveIntensity: 0.5, roughness: 0.4 }));
  m.position.set(x, 0.45, z); G.scene.add(m);
  const pk = { type, x, z, value, mesh: m, t: 0 }; G.pickups.push(pk); return pk;
};
export function updatePickups(dt) {
  const p = G.player;
  for (const k of G.pickups) {
    k.t += dt; k.mesh.rotation.y += dt * 2.5; k.mesh.position.y = 0.45 + Math.sin(k.t * 3) * 0.08;
    if (!p.car && !p.dead && dist(k.x, k.z, p.x, p.z) < 1.3) { k.done = true; G.collectPickup(k); }
    else if (k.type !== 'token' && k.type !== 'weapon' && !k.keep && k.t > 90) k.done = true;
  }
  for (const k of G.pickups) if (k.done) G.scene.remove(k.mesh);
  G.pickups = G.pickups.filter(k => !k.done);
}
export function removePickup(k) { k.done = true; }
