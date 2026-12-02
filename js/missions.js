// Mission engine: scripted missions written as async functions, cinematic cutscenes, blips and markers.
import * as THREE from 'three';
import { G, clamp, rand, pick, dist, lerp, angDiff, money } from './util.js';
import { M, at, road, rayCast, route, collideCircle } from './map.js';
import { Car, aiGoto, aiChase, aiFlee, aiStop } from './cars.js';
import { Ped, hitscan } from './peds.js';
import { enterCar, exitCar, giveWeapon } from './player.js';
import { clearAmbient, setWanted } from './traffic.js';
import { playVoice, stopVoice, setMusic } from './audio.js';
import { setTime } from './world.js';
import { CAST, MISSIONS, lineId } from './story.js';
import { label } from './input.js';

class Abort extends Error { constructor(reason) { super(reason); this.abort = true; } }
G.blips = []; G.markers = [];
G.hitscanFrom = (c, dx, dz, dmg) => { hitscan(null, c.x, 1.15, c.z, dx, rand(-0.04, 0.02), dz, 48, dmg, c); G.audio.gun('pistol', c.x, c.z); };
const pos = p => (typeof p === 'string' ? at(p) : p);
// what gang members wear: suits get fedoras and shades, the Dogtown boys get flat caps
const FELT = [0x26262a, 0x3a3632, 0x4a3a2c, 0x1a1a1e, 0x55504a];
function gangLook(f) { if (f === 'irish') return Math.random() < 0.7 ? { hat: 'cap', hatColor: pick([0x4a4a40, 0x3a4438, 0x5a5448, 0x2e2e30]) } : null; if (f === 'moretti' || f === 'kc' || f === 'traitor') return { hat: Math.random() < 0.6 ? 'fedora' : null, hatColor: pick(FELT), glasses: Math.random() < 0.4 }; return null; }

// ---------- blips and world markers ----------
export function addBlip(target, o = {}) { const b = { target, color: o.color || '#f2c94c', icon: o.icon || '', route: !!o.route, big: !!o.big, label: o.label || '' }; G.blips.push(b); return b; }
export function removeBlip(b) { const i = G.blips.indexOf(b); if (i >= 0) G.blips.splice(i, 1); }
export function addMarker(p, r = 2.2, color = 0xf2c94c) { const m = { x: p.x, z: p.z, r, color }; G.markers.push(m); return m; }
export function removeMarker(m) { const i = G.markers.indexOf(m); if (i >= 0) G.markers.splice(i, 1); }

// ---------- cutscenes ----------
const camA = new THREE.Vector3(), camB = new THREE.Vector3(), lookV = new THREE.Vector3();
let cs = null;
export const inCutscene = () => !!cs;
// def: { at, time?, cast: 'vin sal', lines: ['sal: text', ...], spread?, events?: {index: fn(ctx)}, keep?: bool, wide?: bool }
export async function playCutscene(id, def) {
  const p = G.player, ui = G.ui;
  await ui.fade(true, 350);
  if (p.car) exitCar();
  const prevMode = G.mode; G.mode = 'cutscene'; G.freezeClock = true;
  if (def.time !== undefined) setTime(def.time);
  const base = pos(def.at), bh = base.h, C = at({ x: base.x, z: base.z, out: bh }, def.fwd ?? 3.4, def.right ?? 0);
  clearAmbient(C.x, C.z, 55);
  const ids = def.cast.split(' '), n = ids.length, actors = {};
  ids.forEach((cid, i) => {
    // stand in an arc, facing the middle
    const r = n === 1 ? 0 : n === 2 ? 0.95 : 1.35;
    const ang = n === 1 ? bh : n === 2 ? bh + Math.PI / 2 + i * Math.PI : bh + Math.PI + (i / (n - 1) - 0.5) * 2.4;
    let x = C.x + Math.sin(ang) * r, z = C.z + Math.cos(ang) * r;
    const custom = def.pos && def.pos[cid]; if (custom) { const q = at({ x: base.x, z: base.z, out: bh }, custom[0], custom[1]); x = q.x; z = q.z; }
    const face = n === 1 ? bh + Math.PI : Math.atan2(C.x - x, C.z - z);
    let ped;
    if (cid === 'vin') { ped = p; if (p.ragdolled) p.body.recover(); p.getupT = 0; p.x = x; p.z = z; p.h = face; p.vx = p.vz = 0; p.moveSpeed = 0; p.aiming = false; p.faceTo = face; p.stance = null; p.body.root.visible = true; }
    else { const c = CAST[cid]; if (!c) throw new Error('unknown cast member ' + cid); ped = new Ped(c.model, x, z, face, { faction: 'civ', mode: 'stand', invuln: true, mission: true, look: c.look }); ped.ai.face = face; ped.csActor = true; }
    if (def.sit && def.sit.includes(cid)) { ped.stance = 'sit'; ped.ai.anim = 'sit'; }
    actors[cid] = ped;
  });
  const savedWeapon = p.weapon; p.body.hold(null);
  cs = { skip: false, actors };
  ui.letterbox(true); ui.objective(null); ui.prompt(null);
  const ctx = { actors, C, base, wait: s => waitCs(s) };
  // establishing shot: a slow crane down toward the group
  const ox = Math.sin(bh), oz = Math.cos(bh);
  camA.set(C.x + ox * 13 - oz * 5, 7.5, C.z + oz * 13 + ox * 5); camB.set(C.x + ox * 7 - oz * 2.5, 2.4, C.z + oz * 7 + ox * 2.5); lookV.set(C.x, 1.3, C.z);
  cs.shot = { a: camA.clone(), b: camB.clone(), look: lookV.clone(), t: 0, dur: 3.2, fov: 46 };
  await ui.fade(false, 500);
  if (def.title) ui.titleCard(def.title[0], def.title[1]);
  await waitCs(def.title ? 3.0 : 1.8);
  let last = null, k = 0;
  for (let i = 0; i < def.lines.length && !cs.skip; i++) {
    if (def.events && def.events[i]) await def.events[i](ctx);
    if (cs.skip) break;
    const line = def.lines[i], ci = line.indexOf(': '), who = line.slice(0, ci), text = line.slice(ci + 2);
    const sp = actors[who] || null, c = CAST[who];
    if (sp) {
      const others = Object.values(actors).filter(a => a !== sp); const li = last && last !== sp ? last : others[0] || sp;
      cs.shot = makeShot(sp, li, k++, who !== (last && last.csWho));
      for (const a of others) { if (!a.stance) a.ai.anim = 'listen'; a.talk = 0; if (a !== p && !a.dead) { a.ai.face = Math.atan2(sp.x - a.x, sp.z - a.z); } else if (a === p) p.faceTo = Math.atan2(sp.x - a.x, sp.z - a.z); }
      sp.talk = 1; if (!sp.stance) { const an = c.talk || 'talk'; sp.ai.anim = an; if (sp === p) p.stance = an; }
      sp.csWho = who; last = sp;
    }
    ui.subtitle(c.name, text, c.color);
    await Promise.race([playVoice(lineId(id, i), text), new Promise(r => { cs.onSkip = r; })]);
    if (sp) { sp.talk = 0; if (sp === p) p.stance = null; }
    if (!cs.skip) await waitCs(0.25);
  }
  if (def.events && def.events.end && !cs.skip) await def.events.end(ctx);
  stopVoice(); ui.subtitle(null);
  await ui.fade(true, 350);
  for (const cid in actors) { const a = actors[cid]; a.talk = 0; if (a !== p && !(def.keep && def.keep.includes(cid))) a.remove(); }
  p.stance = null; p.faceTo = null; p.setWeapon(savedWeapon);
  const kept = actors; cs = null;
  ui.letterbox(false); G.mode = prevMode === 'cutscene' ? 'play' : prevMode; G.freezeClock = false; G.cam.yaw = p.h;
  ui.fade(false, 500);
  return kept;
}
function waitCs(s) { return new Promise(r => { cs.waits = cs.waits || []; cs.waits.push({ t: s, r }); }); }
function makeShot(sp, li, k, changed) {
  const dx = li.x - sp.x, dz = li.z - sp.z, d = Math.hypot(dx, dz) || 1, ux = dx / d, uz = dz / d, rx = -uz, rz = ux;
  const sy = sp.stance === 'sit' ? 1.18 : 1.6, ly = li.stance === 'sit' ? 1.18 : 1.6;
  const side = k % 2 ? 1 : -1; let a, b, fov, look = new THREE.Vector3(sp.x, sy, sp.z);
  const type = sp === li ? 0 : changed ? (k % 3 === 2 ? 2 : 1) : 0;
  if (type === 1) { // over the listener's shoulder
    a = new THREE.Vector3(li.x + ux * 0.75 + rx * 0.5 * side, ly + 0.12, li.z + uz * 0.75 + rz * 0.5 * side); b = a.clone().add(new THREE.Vector3(rx * 0.2 * side, 0, rz * 0.2 * side)); fov = 36;
  } else if (type === 2) { // two-shot
    const mx = (sp.x + li.x) / 2, mz = (sp.z + li.z) / 2; a = new THREE.Vector3(mx + rx * 3.6 * side - ux * 0.5, 1.45, mz + rz * 3.6 * side - uz * 0.5); b = a.clone().add(new THREE.Vector3(ux * 0.5, 0, uz * 0.5)); look.set(mx, 1.4, mz); fov = 40;
  } else { // close-up
    const ca = 0.5 * side; const cx = ux * Math.cos(ca) - uz * Math.sin(ca), cz = uz * Math.cos(ca) + ux * Math.sin(ca);
    a = new THREE.Vector3(sp.x + cx * 1.55, sy + 0.02, sp.z + cz * 1.55); b = new THREE.Vector3(sp.x + cx * 1.3, sy + 0.02, sp.z + cz * 1.3); fov = 34;
  }
  // keep the camera out of walls
  const ld = a.distanceTo(look); const hit = rayCast(look.x, look.y, look.z, (a.x - look.x) / ld, (a.y - look.y) / ld, (a.z - look.z) / ld, ld);
  if (hit < ld - 0.05) { const kk = Math.max(0.4, hit - 0.3) / ld; a.lerpVectors(look, a, kk); b.lerpVectors(look, b, kk); }
  return { a, b, look, t: 0, dur: 6, fov };
}
export function updateCutscene(dt) {
  if (!cs) return;
  if (G.input.skip && !cs.skip) { cs.skip = true; stopVoice(); cs.onSkip?.(); }
  if (cs.waits) { for (const w of cs.waits) { w.t -= cs.skip ? 99 : dt; if (w.t <= 0) w.r(); } cs.waits = cs.waits.filter(w => w.t > 0); }
  const s = cs.shot, c = G.camera; s.t += dt;
  const k = clamp(s.t / s.dur, 0, 1), e = k * k * (3 - 2 * k);
  c.position.lerpVectors(s.a, s.b, e); c.lookAt(s.look);
  if (Math.abs(c.fov - s.fov) > 0.01) { c.fov = s.fov; c.updateProjectionMatrix(); }
}
// A scripted camera move inside a cutscene event.
export function csShot(ax, ay, az, bx, by, bz, lx, ly, lz, dur, fov = 42) { cs.shot = { a: new THREE.Vector3(ax, ay, az), b: new THREE.Vector3(bx, by, bz), look: new THREE.Vector3(lx, ly, lz), t: 0, dur, fov }; }

// ---------- missions ----------
export class Mission {
  constructor(def) { this.def = def; this.id = def.id; this.waiters = []; this.fails = []; this.ents = []; this.blips = []; this.marks = []; this.timers = []; this.done = false; this.heatMul = def.heatMul ?? 1; this.t = 0; }
  check() { if (this.done) throw new Abort(this.failReason || 'ended'); }
  until(fn) { this.check(); return new Promise((res, rej) => this.waiters.push({ fn, res, rej })); }
  wait(s) { const t0 = this.t; return this.until(() => this.t - t0 >= s); }
  failIf(fn, reason) { this.fails.push({ fn, reason }); }
  fail(reason) { if (this.done) return; this.failReason = reason; }
  obj(text) { G.ui.objective(text); }
  help(text) { G.ui.help(text); }
  // dialogue
  async say(key) { this.check(); const L = this.def.lines[key]; if (!L) throw new Error(`mission ${this.id}: no line ${key}`); const c = CAST[L[0]]; G.ui.subtitle(c.name, L[1], c.color); const sp = this.speakers && this.speakers[L[0]]; if (sp) sp.talk = 1; this.speaking = key; await playVoice(`${this.id}_${key}`, L[1]); if (sp) sp.talk = 0; if (this.speaking === key) { G.ui.subtitle(null); this.speaking = null; } }
  async talk(...keys) { for (const k of keys) { await this.say(k); this.check(); await this.wait(0.2); } }
  bind(who, ped) { (this.speakers = this.speakers || {})[who] = ped; }
  async cs(name) { this.check(); const def = this.def.cs[name]; if (!def) throw new Error(`mission ${this.id}: no cutscene ${name}`); G.ui.subtitle(null); const kept = await playCutscene(`${this.id}_${name}`, def); this.check(); for (const k in kept) if (kept[k] !== G.player && !kept[k].removed) { this.ents.push(kept[k]); kept[k].csActor = false; } return kept; }
  // world
  car(type, p, o = {}) { p = pos(p); const c = new Car(type, p.x, p.z, p.h ?? 0, o.color); c.mission = true; if (o.locked) c.locked = true; if (o.hp) c.hp = o.hp; if (o.invuln) c.invuln = true; this.ents.push(c); return c; }
  ped(who, p, o = {}) { p = pos(p); const c = CAST[who]; const q = new Ped(c ? c.model : who, p.x, p.z, p.h ?? 0, { mission: true, look: c ? c.look : gangLook(o.faction), ...o }); if (c) this.bind(who, q); this.ents.push(q); return q; }
  squad(models, faction, spots, o = {}) { return spots.map((s, i) => this.ped(models[i % models.length], s, { faction, mode: 'guard', weapon: Array.isArray(o.weapon) ? o.weapon[i % o.weapon.length] : (o.weapon || 'pistol'), passive: o.passive ?? true, hp: o.hp ?? 80, accuracy: o.accuracy ?? 0.8, ...o.extra })); }
  // a car full of gunmen that hunts the player, then bails out to fight on foot
  hitCar(type, p, models, faction, o = {}) {
    const c = this.car(type, p, { color: o.color }); c.occupants = models; c.hostile = true; aiChase(c, G.player, { speed: o.speed ?? 1.15 });
    c.crew = { models, faction, weapon: o.weapon || 'pistol', hp: o.hp ?? 80, accuracy: o.accuracy ?? 0.75, out: false, shotT: 1, list: [] };
    c.onJacked = () => this.bail(c);
    this.crewCars = this.crewCars || []; this.crewCars.push(c); return c;
  }
  bail(c) {
    if (c.crew.out) return; c.crew.out = true; c.driver = null; c.ai = { mode: 'stop' };
    const fx = Math.sin(c.h), fz = Math.cos(c.h);
    c.crew.models.forEach((m, i) => { const s = i % 2 ? -1 : 1, b = Math.floor(i / 2) * 1.4 - 0.5; const q = this.ped(m, { x: c.x - fz * s * (c.W / 2 + 0.8) - fx * b, z: c.z + fx * s * (c.W / 2 + 0.8) - fz * b, h: c.h }, { faction: c.crew.faction, mode: 'combat', weapon: Array.isArray(c.crew.weapon) ? c.crew.weapon[i % c.crew.weapon.length] : c.crew.weapon, hp: c.crew.hp, accuracy: c.crew.accuracy }); q.ai.target = G.player; c.crew.list.push(q); });
  }
  crewDead(c) { return c.crew.out ? c.crew.list.every(q => q.dead) : c.dead; }
  blip(target, o = {}) { const b = addBlip(typeof target === 'string' ? at(target) : target, o); this.blips.push(b); return b; }
  unblip(b) { if (!b) return; removeBlip(b); const i = this.blips.indexOf(b); if (i >= 0) this.blips.splice(i, 1); }
  clearBlips() { for (const b of this.blips) removeBlip(b); this.blips.length = 0; for (const m of this.marks) removeMarker(m); this.marks.length = 0; }
  // go to a place (yellow ring + GPS route)
  async goto(p, o = {}) {
    p = pos(p); const r = o.r ?? 3; const b = this.blip(p, { route: true, big: true, color: o.color }), mk = addMarker(p, r, o.color3 ?? 0xf2c94c); this.marks.push(mk);
    if (o.text) this.obj(o.text);
    const pl = G.player;
    await this.until(() => dist(pl.x, pl.z, p.x, p.z) < r + (pl.car ? 1.5 : 0) && (!o.car || pl.car === o.car) && (!o.onFoot || !pl.car) && (!o.stop || !pl.car || pl.car.speed < 4));
    this.unblip(b); removeMarker(mk);
  }
  async enter(car, text) { if (G.player.car === car) return; const b = this.blip(car, { color: '#5fb3ff', route: true }); this.obj(text || `Get in the <b>${car.def.name}</b>.`); await this.until(() => G.player.car === car); this.unblip(b); }
  async kill(list, text) { if (text) this.obj(text); const bl = list.map(q => this.blip(q, { color: '#e5484d' })); await this.until(() => { list.forEach((q, i) => { if ((q.dead || q.removed) && bl[i]) { this.unblip(bl[i]); bl[i] = null; } }); return list.every(q => q.dead || q.removed); }); }
  timer(sec, label, onZero) { const t = { t: sec, label, onZero, off: false }; this.timers.push(t); return { stop: () => { t.off = true; G.ui.timer(null); }, add: s => { t.t += s; }, get left() { return t.t; } }; }
  meter(label, fn) { this.meterFn = fn ? { label, fn } : null; if (!fn) G.ui.meter(null); }
  give(w, ammo) { giveWeapon(w, ammo); }
  time(h) { setTime(h); }
  wanted(n) { setWanted(n); }
  async loseCops(text = 'Lose the cops.') { if (G.wanted > 0) { this.obj(text); await this.until(() => G.wanted === 0); } }
  place(p, inCar = null) { p = pos(p); const pl = G.player; if (pl.car && pl.car !== inCar) exitCar(); if (inCar) { inCar.x = p.x; inCar.z = p.z; inCar.h = p.h ?? 0; inCar.vx = inCar.vz = 0; if (pl.car !== inCar) enterCar(inCar); } else { pl.x = p.x; pl.z = p.z; pl.h = p.h ?? pl.h; pl.vx = pl.vz = 0; } G.cam.yaw = p.h ?? G.cam.yaw; clearAmbient(p.x, p.z, 25); }
  follow(ped) { ped.ai.mode = 'follow'; ped.ai.leader = G.player; if (ped.faction === 'civ') ped.faction = 'moretti'; (this.followers = this.followers || []).push(ped); }
  unfollow(ped) { if (this.followers) this.followers = this.followers.filter(f => f !== ped); ped.ai.mode = 'stand'; }
  drive(car, to, o) { to = pos(to); aiGoto(car, to.x, to.z, o); }
  music(m) { setMusic(m); }

  tick(dt) {
    this.t += dt;
    const pl = G.player;
    if (pl.dead) this.fail('You were killed.'); else if (G.busted) this.fail('You were arrested.');
    for (const f of this.fails) if (!this.failReason && f.fn()) this.failReason = f.reason;
    for (const t of this.timers) { if (t.off) continue; t.t -= dt; G.ui.timer(t.label, Math.max(0, t.t)); if (t.t <= 0) { t.off = true; G.ui.timer(null); if (t.onZero) t.onZero(); else this.failReason = this.failReason || 'You ran out of time.'; } }
    if (this.meterFn) G.ui.meter(this.meterFn.label, clamp(this.meterFn.fn(), 0, 1));
    if (this.followers) for (const f of this.followers) { // companions ride along
      if (f.dead || f.removed) continue;
      if (pl.car && !f.inCar && !f.ragdolled && dist(f.x, f.z, pl.x, pl.z) < (pl.car.speed > 4 ? 60 : 9)) f.enterCar(pl.car);
      else if (f.inCar && f.inCar !== pl.car) f.leaveCar();
    }
    if (this.crewCars) for (const c of this.crewCars) { // hostile cars: shoot from the windows, bail out when stopped near the player
      if (c.dead || c.crew.out || c.removed) continue;
      const d = dist(c.x, c.z, pl.x, pl.z), slow = !pl.car || pl.car.speed < 6;
      if ((d < 20 && slow && c.speed < 8) || c.hp < c.def.hp * 0.35) { this.bail(c); continue; }
      c.crew.shotT -= dt;
      if (d < 38 && c.crew.shotT <= 0) { c.crew.shotT = rand(0.35, 0.9); const dx = pl.x - c.x + rand(-2.5, 2.5), dz = pl.z - c.z + rand(-2.5, 2.5), dd = Math.hypot(dx, dz) || 1; G.hitscanFrom(c, dx / dd, dz / dd, 11); }
    }
    if (this.failReason) { const r = this.failReason; this.end(); for (const w of this.waiters) w.rej(new Abort(r)); this.waiters.length = 0; return; }
    const ws = this.waiters; this.waiters = [];
    for (const w of ws) { let ok = false; try { ok = w.fn(); } catch (e) { w.rej(e); continue; } if (ok) w.res(); else this.waiters.push(w); }
  }
  end() {
    if (this.done) return; this.done = true;
    this.clearBlips(); G.ui.objective(null); G.ui.timer(null); G.ui.meter(null); G.ui.subtitle(null); stopVoice();
  }
  cleanup(keepNear = true) {
    const pl = G.player;
    for (const e of this.ents) {
      if (e.removed) continue;
      if (e instanceof Car) { if (e === pl.car || (keepNear && dist(e.x, e.z, pl.x, pl.z) < 120)) { e.mission = false; e.ambient = true; e.locked = false; e.invuln = false; if (e.ai && e !== pl.car) e.ai = { mode: 'stop' }; e.crew = null; } else e.remove(); }
      else if (e.dead || (keepNear && dist(e.x, e.z, pl.x, pl.z) < 80 && e.faction !== 'civ')) { e.mission = false; e.ambient = true; e.invuln = false; if (!e.dead && e.faction === 'moretti') { e.ai.mode = 'wander'; e.faction = 'civ'; } }
      else e.remove();
    }
    this.ents.length = 0;
  }
}

// ---------- story progression ----------
let current = null, starter = null;
export const currentMission = () => current;
export function nextMissionDef() { return MISSIONS[G.save.mission] || null; }
export function refreshStarter() {
  if (starter) { removeBlip(starter.blip); removeMarker(starter.mark); starter = null; }
  const def = nextMissionDef(); if (!def || current) return;
  const p = at(def.start, def.startFwd ?? 2.2, def.startRight ?? 0);
  starter = { def, p, blip: addBlip(p, { color: CAST[def.giver].color, icon: CAST[def.giver].letter, big: true, label: `${CAST[def.giver].short}: ${def.title}` }), mark: addMarker(p, 1.6, 0xf2c94c) };
}
export function updateMissions(dt) {
  if (current) { G.mission = current; current.tick(dt); return; }
  G.mission = null;
  if (!starter || G.mode !== 'play') return;
  const pl = G.player, def = starter.def;
  if (dist(pl.x, pl.z, starter.p.x, starter.p.z) < 1.9 && !pl.car && !pl.dead && !pl.ragdolled) {
    if (G.wanted > 0) { G.ui.prompt('Lose the cops before starting a job.'); return; }
    startMission(def);
  }
}
export async function startMission(def, retry = false) {
  if (current) return;
  if (starter) { removeBlip(starter.blip); removeMarker(starter.mark); starter = null; }
  const m = current = new Mission(def); G.mission = m; G.busted = false;
  const pl = G.player; pl.hp = Math.max(pl.hp, 100); m.retry = retry;
  setWanted(0); G.heat = 0;
  G.ui.prompt(null);
  let passed = false;
  try {
    if (!retry) G.ui.titleCard(def.title, `${CAST[def.giver].short}`);
    await def.run(m, { at, road });
    passed = true;
  } catch (e) {
    if (!e.abort) { console.error(e); G.ui.toast('Mission error: ' + e.message, 'error'); throw e; }
    m.failText = e.message; window.lastFail = e.message;
  }
  m.end(); setMusic(null);
  if (passed) {
    if (!def.side) G.save.mission++; pl.money += def.reward || 0; G.stats.missions = (G.stats.missions || 0) + 1;
    G.audio.passed();
    await G.ui.banner('MISSION PASSED', def.reward ? `+${money(def.reward)}` : def.title, 'pass');
    if (def.rank) { G.save.rank = def.rank; G.audio.rank(); await G.ui.banner(def.rank.toUpperCase(), 'You have risen in the Moretti family.', 'rank'); }
    def.unlock?.();
    m.cleanup(true); current = null; G.mission = null; G.saveGame(); refreshStarter();
    if (!def.side && !nextMissionDef()) G.onStoryComplete?.();
  } else {
    G.audio.failed();
    await G.ui.banner('MISSION FAILED', m.failText, 'fail');
    m.cleanup(false); current = null; G.mission = null;
    if (pl.dead || G.busted) { await G.respawn(); }
    const again = def.side ? 1 : await G.ui.choice('Mission failed', ['Retry', 'Quit to free roam']);
    if (again === 0) { await G.ui.fade(true, 300); if (pl.car) exitCar(); const s = at(def.start, 3, 0); pl.x = s.x; pl.z = s.z; pl.hp = 100; clearAmbient(s.x, s.z, 40); G.ui.fade(false, 300); startMission(def, true); }
    else refreshStarter();
  }
}
export function abortMission(reason = 'Mission abandoned.') { if (current) current.fail(reason); }
