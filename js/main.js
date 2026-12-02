// THE HILL — boot, loading, menus, saving, side activities and the main loop.
import * as THREE from 'three';
import { RGBELoader } from '../lib/jsm/loaders/RGBELoader.js';
import { G, clamp, rand, pick, dist, money, lerp } from './util.js';
import { initInput, pollInput } from './input.js';

G.settings = Object.assign({ volume: 0.9, music: 0.7, sfx: 0.8, voice: 1, sens: 1, shadows: true, quality: 2, invertY: false }, JSON.parse(localStorage.getItem('thehill.settings') || '{}'));
G.stats = {}; G.time = 0; G.mode = 'loading';
const saveSettings = () => localStorage.setItem('thehill.settings', JSON.stringify(G.settings));

const { M, at, road, BOUNDS, raceLoop } = await import('./map.js');
const World = await import('./world.js');
const { initFx, updateFx } = await import('./fx.js');
const Chars = await import('./chars.js');
const CarModels = await import('./carmodels.js');
const Cars = await import('./cars.js');
const Peds = await import('./peds.js');
const Player = await import('./player.js');
const Traffic = await import('./traffic.js');
const Audio_ = await import('./audio.js');
const UI = await import('./ui.js');
const Post = await import('./post.js');
const Missions = await import('./missions.js');
const { MISSIONS, CAST, allLines } = await import('./story.js');
const ui = G.ui;
const $ = id => document.getElementById(id);

// ---------- renderer ----------
const canvas = $('game');
const renderer = G.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = G.scene = new THREE.Scene();
const camera = G.camera = new THREE.PerspectiveCamera(62, 1, 0.3, 12000);
function resize() { const q = G.settings.quality; renderer.setPixelRatio(Math.min(devicePixelRatio, [1, 1.5, 2][q]) * (q === 0 ? 0.7 : 1)); renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); if (G.scene) { if (G.postQ !== q) { Post.setupPost(q); G.postQ = q; } else Post.resizePost(); } }
addEventListener('resize', resize); resize();
initInput(canvas);
const lockPointer = () => { const r = canvas.requestPointerLock?.(); if (r && r.catch) r.catch(() => {}); };

// ---------- loading ----------
const QUOTES = ['"Same bricks, same saints, same sins."', '"A family is not the men with the guns. It is the bread, the weddings, the funerals."', '"Numbers don\'t lie. People do."', '"He smiles like a butcher counts ribs."', '"The bread only rises if you give it time."', 'The Hill, St. Louis. Forty blocks of brick bungalows, bocce courts and red-white-and-green fire hydrants.'];
let qi = 0; const quoteEl = $('loadquote'); quoteEl.textContent = QUOTES[0];
const quoteTimer = setInterval(() => { quoteEl.style.opacity = 0; setTimeout(() => { quoteEl.textContent = QUOTES[++qi % QUOTES.length]; quoteEl.style.opacity = 1; }, 800); }, 5200);
const prog = { chars: 0, cars: 0, world: 0 };
const setProg = () => { $('loadbar').firstChild.style.width = ((prog.chars * 0.6 + prog.cars * 0.25 + prog.world * 0.15) * 100) + '%'; };
async function boot() {
  const tex = World.loadTextures().then(() => { prog.world = 0.5; setProg(); });
  const env = new RGBELoader().loadAsync('assets/hdri/kloofendal_48d_partly_cloudy_puresky_1k.hdr').then(t => { const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromEquirectangular(t).texture; t.dispose(); pm.dispose(); });
  await Promise.all([tex, env, Chars.loadCharacters(f => { prog.chars = f; setProg(); }), CarModels.loadCars(f => { prog.cars = f; setProg(); })]);
  World.buildWorld(scene); initFx(scene); UI.initUI(); buildMarkers();
  G.headlight = new THREE.SpotLight(0xfff1d8, 0, 70, 0.55, 0.7, 1.2); scene.add(G.headlight, G.headlight.target);
  prog.world = 1; setProg();
  G.save = loadSave();
  const sp = G.save.pos || at('safehouse', 3, 0);
  Player.createPlayer(sp.x, sp.z, sp.h || 0); applySave();
  World.setTime(G.save.time ?? 18.3);
  G.mode = 'title';
  requestAnimationFrame(frame);
  clearInterval(quoteTimer);
  const st = $('loadstatus'); st.textContent = 'Press any key or button to begin'; st.classList.add('ready');
  await new Promise(r => { const go = () => { removeEventListener('keydown', go); removeEventListener('mousedown', go); clearInterval(iv); r(); }; addEventListener('keydown', go); addEventListener('mousedown', go); const iv = setInterval(() => { for (const p of navigator.getGamepads()) if (p && p.buttons.some(b => b.pressed)) go(); }, 100); });
  Audio_.initAudio(); Audio_.setMusic('theme');
  await new Promise(r => setTimeout(r, 350)); // don't let the same key press pick a menu item
  $('loading').style.opacity = 0; setTimeout(() => $('loading').remove(), 1300);
  titleMenu();
}

// ---------- save ----------
const NEW_SAVE = () => ({ mission: 0, rank: 'Associate', money: 150, owned: { fist: true }, ammo: {}, weapon: 'fist', armor: 0, unlocks: {}, tokens: [], rackets: {}, chopList: null, time: 18.3, pos: null, stats: {}, played: 0 });
function loadSave() { try { const s = JSON.parse(localStorage.getItem('thehill.save')); if (s && typeof s.mission === 'number') return Object.assign(NEW_SAVE(), s); } catch (e) { console.error(e); } return NEW_SAVE(); }
function applySave() { const p = G.player, s = G.save; p.money = s.money; p.owned = { ...s.owned }; p.ammo = { ...s.ammo }; p.armor = s.armor || 0; p.setWeapon(p.owned[s.weapon] ? s.weapon : 'fist'); G.stats = s.stats || {}; }
G.saveGame = (withPos = false) => {
  const p = G.player, s = G.save; s.money = p.money; s.owned = p.owned; s.ammo = p.ammo; s.weapon = p.weapon; s.armor = p.armor; s.time = G.world.time; s.stats = G.stats;
  if (withPos) s.pos = { x: p.x, z: p.z, h: p.h };
  localStorage.setItem('thehill.save', JSON.stringify(s));
};
G.unlock = k => { if (!G.save.unlocks[k]) { G.save.unlocks[k] = true; refreshActivities(); } };
const hasSave = () => !!localStorage.getItem('thehill.save');

// ---------- menus ----------
async function titleMenu() {
  G.mode = 'title'; ui.showHud(false); Audio_.setMusic('theme');
  for (;;) {
    const cont = hasSave() && G.save.mission > 0;
    const v = await ui.menu('THE HILL', 'St. Louis, 1983', [
      { label: 'Continue', sub: cont ? `${G.save.rank} · ${Math.min(G.save.mission, MISSIONS.length)}/${MISSIONS.length} missions` : '', off: !cont, action: () => {} },
      { label: 'New Game', action: () => {} },
      { label: 'Settings', action: () => {} }, { label: 'Controls', action: () => {} }, { label: 'Credits', action: () => {} },
    ], { back: false, foot: 'All characters, families and businesses in the story are fictional.\nStreets, parks and landmarks are real. Map data © OpenStreetMap contributors.' });
    if (G.mode !== 'title') return;
    if (v === 0) { startPlay(false); return; }
    if (v === 1) { if (cont) { const c = await ui.choice('Start over? Your saved progress will be erased.', ['Start a new game', 'Cancel']); if (c !== 0) continue; } startPlay(true); return; }
    if (v === 2) await settingsMenu(); if (v === 3) await controlsMenu(); if (v === 4) await creditsMenu();
  }
}
async function startPlay(fresh) {
  await ui.fade(true, 500);
  if (fresh) { localStorage.removeItem('thehill.save'); G.save = NEW_SAVE(); applySave(); const d = at('depot', 3, 0); const p = G.player; p.x = d.x; p.z = d.z; G.stats = {}; }
  Audio_.setMusic(null); G.mode = 'play'; ui.showHud(true); ui.setWanted(0);
  refreshActivities(); Missions.refreshStarter();
  lockPointer();
  await ui.fade(false, 600);
  if (fresh) Missions.startMission(MISSIONS[0]);
  else ui.help('Follow the lettered blip on your map to the next job. Press <b>M</b> or <b>Back</b> for the full map.');
}
function settingsMenu() {
  const s = G.settings, pct = k => () => Math.round(s[k] * 100) + '%';
  const slider = (label, k, step = 0.1, min = 0, max = 1) => ({ label, sub: pct(k), left: () => { s[k] = clamp(+(s[k] - step).toFixed(2), min, max); Audio_.applyVolumes(); saveSettings(); }, right: () => { s[k] = clamp(+(s[k] + step).toFixed(2), min, max); Audio_.applyVolumes(); saveSettings(); }, action: () => true });
  const Q = ['Low', 'Medium', 'High'];
  return ui.menu('Settings', 'Left / right to change', [
    slider('Master volume', 'volume'), slider('Music', 'music'), slider('Voices', 'voice'), slider('Sound effects', 'sfx'), slider('Look sensitivity', 'sens', 0.1, 0.3, 2.5),
    { label: 'Graphics quality', sub: () => Q[s.quality], left: () => { s.quality = (s.quality + 2) % 3; resize(); saveSettings(); }, right: () => { s.quality = (s.quality + 1) % 3; resize(); saveSettings(); }, action: () => { s.quality = (s.quality + 1) % 3; resize(); saveSettings(); return true; } },
    { label: 'Shadows', sub: () => s.shadows ? 'On' : 'Off', action: () => { s.shadows = !s.shadows; World.setShadowQuality(s.shadows); saveSettings(); return true; } },
    { label: 'Invert look Y', sub: () => s.invertY ? 'On' : 'Off', action: () => { s.invertY = !s.invertY; saveSettings(); return true; } },
    { label: 'Back', action: () => {} },
  ], { small: true });
}
const controlsMenu = () => ui.menu('Controls', '', [{ label: 'Back', action: () => {} }], { small: true, foot:
  'CONTROLLER\nLeft stick  move / steer      Right stick  look\nRT  accelerate / fire         LT  brake, reverse / aim\nA  sprint / handbrake         X  jump\nY  enter or leave a car       B  punch / shoot from a car\nLB RB  change weapon          Start  pause     Back  map\n\nKEYBOARD + MOUSE\nWASD  move / drive            Mouse  look\nLeft mouse  fire / punch      Right mouse  aim\nShift  sprint    Space  jump / handbrake    F  enter or leave a car\nQ E or wheel  change weapon   H  horn    C  look behind\nM  map    Esc  pause    Enter  skip a cutscene' });
const creditsMenu = () => ui.menu('Credits', '', [{ label: 'Back', action: () => {} }], { small: true, foot:
  'THE HILL is a work of fiction. Any resemblance of its characters to real people is coincidental.\n\nMap: © OpenStreetMap contributors (ODbL).\nCharacters: Microsoft Rocketbox Avatar Library © Microsoft (MIT).\nAnimations: Microsoft Rocketbox (MIT); Quaternius Universal Animation Library (CC0).\nVehicles: CC-BY 4.0 models by ollitei, greatone0506, Adam Glachan, Zuckergelee, mk2design, ABBAS14, the Show Orange, ROY, Darkkostas25 and Rafael Rodrigues (modified); Quaternius (CC0). Full list in CREDITS.md.\nTextures and sky: Poly Haven (CC0).\nVoices: synthesized with Piper using the LibriTTS-R voice model.\nEngine: three.js (MIT).' });
async function pauseMenu() {
  if (G.mode !== 'play') return; G.mode = 'paused'; Audio_.pauseVoice(true);
  for (;;) {
    const m = Missions.currentMission(), s = G.stats, p = G.player;
    const v = await ui.menu('Paused', `${G.save.rank} of the Moretti family\n${money(p.money)} · ${Math.min(G.save.mission, MISSIONS.length)}/${MISSIONS.length} missions · ${G.save.tokens.length}/${TOKENS.length} bocce balls`, [
      { label: 'Resume', action: () => {} }, { label: 'Map', action: () => {} }, { label: 'Settings', action: () => {} }, { label: 'Controls', action: () => {} },
      { label: 'Abandon mission', off: !m, action: () => {} }, { label: 'Save and quit to title', off: !!m, action: () => {} },
    ], { small: true });
    if (v === 1) { await mapScreen(); continue; } if (v === 2) { await settingsMenu(); continue; } if (v === 3) { await controlsMenu(); continue; }
    if (v === 4) { Missions.abortMission(); }
    if (v === 5) { G.saveGame(true); await ui.fade(true, 400); G.mode = 'title'; ui.fade(false, 400); titleMenu(); return; }
    break;
  }
  resume(); Audio_.pauseVoice(false); lockPointer();
}
function mapScreen() { return new Promise(r => { ui.showMap(true); const prev = G.mode; G.mode = 'map'; G.closeMap = () => { ui.showMap(false); G.mode = prev; G.closeMap = null; r(); }; }); }

// ---------- death, arrest ----------
G.onBusted = () => { G.busted = true; };
G.respawn = async () => {
  const p = G.player, busted = G.busted; G.respawning = true;
  if (!Missions.currentMission()) await ui.banner(busted ? 'BUSTED' : 'WASTED', '', 'fail');
  await ui.fade(true, 600);
  if (p.car) Player.exitCar();
  if (p.ragdolled) p.body.recover();
  p.dead = false; p.hp = 100; p.armor = 0; p.getupT = 0; p.koT = 0; p.vx = p.vz = 0; p.setWeapon(p.weapon);
  const s = at(busted ? 'policehq' : 'hospital', 4, 0); p.x = s.x; p.z = s.z; p.h = s.h; G.cam.yaw = s.h; p.body.place(p.x, 0, p.z, p.h); p.body.pose('idle');
  const fee = Math.min(1000, Math.floor(p.money * 0.1)); p.money -= fee;
  Traffic.setWanted(0); G.busted = false; Traffic.clearAmbient(s.x, s.z, 30);
  World.setTime(G.world.time + 4);
  await ui.fade(false, 600); G.respawning = false;
  if (fee) ui.toast(`${busted ? 'Bail' : 'Hospital bill'}: -${money(fee)}`, 'info');
};
G.collectPickup = k => {
  const p = G.player;
  if (k.type === 'cash') { p.money += k.value; G.audio.cash(); ui.toast(`+${money(k.value)}`, 'cash'); }
  else if (k.type === 'ammo') { const W = Peds.WEAPONS[k.value]; p.owned[k.value] = true; p.ammo[k.value] = (p.ammo[k.value] || 0) + Math.ceil((W.ammoPack || 12) / 3); G.audio.pickup(); ui.toast(`${W.name} ammo`, 'info'); }
  else if (k.type === 'health') { p.hp = 100; G.audio.pickup(); }
  else if (k.type === 'armor') { p.armor = 100; G.audio.pickup(); }
  else if (k.type === 'token') { G.save.tokens.push(k.value); p.money += 250; G.audio.rank(); ui.toast(`Bocce ball ${G.save.tokens.length} of ${TOKENS.length}  +$250`, 'cash'); if (G.save.tokens.length === TOKENS.length) { p.money += 10000; ui.toast('Every bocce ball found! +$10,000', 'cash'); } G.saveGame(); }
};
G.onStoryComplete = () => { ui.toast('The Hill is yours. Keep earning.', 'info'); };

// ---------- side activities ----------
const TOKEN_AT = ['church', 'bocce', 'berra', 'imo', 'garden', 'towergrove', 'forestpark', 'sublettepark', 'cemetery', 'railyard', 'depot', 'hotel', 'pub', 'garage', 'meat', 'imports', 'mansion', 'stash1', 'stash2', 'stash3', 'jewelry', 'cigars', 'policehq', 'hospital'];
const TOKENS = TOKEN_AT.map((k, i) => { const p = at(k, 7 + (i % 3) * 3, i % 2 ? 9 : -9); return p; });
const RACKETS = ['deli', 'barber', 'laundry', 'grotto', 'bocce'];
let acts = [];
function refreshActivities() {
  for (const a of acts) { Missions.removeBlip(a.blip); Missions.removeMarker(a.mark); } acts = [];
  const u = G.save.unlocks;
  const add = (key, p, o) => { const a = { key, p, r: o.r ?? 1.6, car: o.car, foot: o.foot, enter: o.enter, used: true }; a.blip = Missions.addBlip(p, { color: o.color, icon: o.icon, label: o.label }); a.mark = Missions.addMarker(p, a.r, o.color3 ?? 0x5fb3ff); acts.push(a); };
  if (u.safehouse) add('safehouse', at('safehouse', 2, 0), { color: '#7bd67f', icon: 'H', label: 'Safehouse: save and rest', foot: true, enter: safehouse, color3: 0x7bd67f });
  if (u.guns) add('guns', at('guns', 2, 0), { color: '#cfcfcf', icon: 'A', label: 'Hill Arms & Tackle: weapons', foot: true, enter: gunShop, color3: 0xcfcfcf });
  if (u.respray) add('respray', road('respray'), { color: '#5fd3ff', icon: 'P', label: 'Paint & Body: repair, respray, lose the cops ($150)', car: true, r: 3.5, enter: respray, color3: 0x5fd3ff });
  if (u.chop) add('chop', road('chop', -8), { color: '#9ad36a', icon: '$', label: "Two-Tone's list: deliver cars for cash", car: true, r: 3.5, enter: chopShop, color3: 0x9ad36a });
  if (u.races) { add('race1', raceLoop('Tower Grove Park')[0], { color: '#ff8a3c', icon: 'R', label: 'Street race', car: true, r: 4, enter: () => sideRace('Tower Grove Park', 'Tower Grove Circuit'), color3: 0xff8a3c }); add('race2', raceLoop('Sublette Park')[0], { color: '#ff8a3c', icon: 'R', car: true, r: 4, enter: () => sideRace('Sublette Park', 'Sublette Sprint'), color3: 0xff8a3c }); add('race3', raceLoop('Berra Park')[0], { color: '#ff8a3c', icon: 'R', car: true, r: 4, enter: () => sideRace('Berra Park', 'Berra Park Dash'), color3: 0xff8a3c }); }
  if (u.guns) add('hit', at('bocce', 2, 6), { color: '#e5484d', icon: 'C', label: 'Payphone: contracts', foot: true, enter: contract, color3: 0xe5484d });
  if (u.rackets) for (const k of RACKETS) add('racket:' + k, at(k, 2, -1.5), { color: '#7bd67f', icon: '$', label: 'Your rackets: collect the envelope', foot: true, enter: () => collectRacket(k), color3: 0x7bd67f });
  for (const k of G.pickups) if (k.type === 'token') Traffic.removePickup(k);
  TOKENS.forEach((p, i) => { if (!G.save.tokens.includes(i)) G.spawnPickup('token', p.x, p.z, i); });
}
function updateActivities(dt) {
  G.save.played += dt;
  if (Missions.currentMission() || G.mode !== 'play') return;
  const p = G.player;
  for (const a of acts) {
    if (a.key.startsWith('racket:')) { const ready = (G.save.rackets[a.key] || 0) <= G.save.played; a.mark.hidden = !ready; a.blip.hidden = !ready; if (!ready) continue; }
    const d = dist(p.x, p.z, a.p.x, a.p.z);
    if (d > a.r + 2.5) { a.used = false; continue; } // step out of the ring before it can fire again
    if (a.used || p.dead || d > a.r + (p.car ? 1.5 : 0.2)) continue;
    if (a.car && (!p.car || p.car.speed > 3)) { if (!p.car) ui.prompt('Come back in a car.'); continue; }
    if (a.foot && p.car) continue;
    a.used = true; a.enter(a);
  }
}
const resume = () => { if (G.mode === 'paused') G.mode = 'play'; };
async function safehouse() {
  if (G.mode !== 'play') return; G.mode = 'paused';
  const v = await ui.menu('Safehouse', 'Elizabeth Avenue, The Hill', [{ label: 'Save game', action: () => {} }, { label: 'Sleep until morning', sub: 'restores health', action: () => {} }, { label: 'Sleep until night', sub: 'restores health', action: () => {} }, { label: 'Leave', action: () => {} }], { small: true });
  if (v === 1 || v === 2) { await ui.fade(true, 500); World.setTime(v === 1 ? 8 : 21); G.player.hp = 100; await ui.fade(false, 500); }
  if (v >= 0 && v <= 2) { G.saveGame(true); ui.toast('Game saved.', 'info'); }
  resume();
}
async function gunShop() {
  if (G.mode !== 'play') return; G.mode = 'paused'; const p = G.player, W = Peds.WEAPONS;
  for (;;) {
    const items = ['bat', 'pistol', 'smg', 'shotgun', 'rifle', 'molotov'].map(w => {
      const own = p.owned[w] && w !== 'molotov', price = own ? W[w].ammoPrice : W[w].price;
      if (w === 'bat' && own) return { label: W[w].name, sub: 'Owned', off: true };
      return { label: own ? `${W[w].name} ammo ×${W[w].ammoPack}` : W[w].name + (W[w].ammoPack && !own ? ` + ${W[w].ammoPack}` : ''), sub: money(price), off: p.money < price, action: () => { p.money -= price; Player.giveWeapon(w, W[w].ammoPack || 0); G.audio.cash(); } };
    });
    items.push({ label: 'Body armor', sub: '$400', off: p.money < 400 || p.armor >= 100, action: () => { p.money -= 400; p.armor = 100; G.audio.cash(); } }, { label: 'Leave', action: () => {} });
    const v = await ui.menu('Hill Arms & Tackle', `You have ${money(p.money)}`, items, { small: true });
    if (v < 0 || v === items.length - 1) break;
  }
  G.saveGame(); resume();
}
async function respray() {
  const p = G.player, car = p.car; if (!car) return;
  if (p.money < 150) { ui.toast('A respray costs $150.', 'info'); return; }
  if (G.wanted > 0 && [...G.cars].some(c => c.police && dist(c.x, c.z, p.x, p.z) < 60)) { ui.toast('The cops can see you. Lose them first.', 'info'); return; }
  await ui.fade(true, 400); p.money -= 150; car.hp = car.def.hp; car.fireT = 0;
  const col = pick(car.def.colors); car.mesh.traverse(o => { if (o.isMesh && o.material.userData.paint) { o.material = o.material.clone(); o.material.userData = { paint: true }; o.material.color.set(col); } });
  Traffic.setWanted(0); G.audio.cash(); await ui.fade(false, 400); ui.toast('Repaired and resprayed. -$150', 'info');
}
function chopList() { if (!G.save.chopList) G.save.chopList = ['bavaro', 'ingol', 'monarch']; return G.save.chopList; }
async function chopShop() {
  const p = G.player, car = p.car; if (!car) return;
  if (car.mission) { ui.toast('Tony doesn\'t want that one.', 'info'); return; }
  const list = chopList(), on = list.includes(car.type), cond = clamp(car.hp / car.def.hp, 0.2, 1);
  const pay = Math.round(car.def.value * (on ? 1 : 0.25) * cond / 10) * 10;
  G.mode = 'paused';
  const v = await ui.menu("Two-Tone's List", `Wanted this week: ${list.map(t => Cars.CARS[t].name).join(', ')}\nThis ${car.def.name} is worth ${money(pay)}${on ? ' (on the list)' : ''}.`, [{ label: `Sell for ${money(pay)}`, off: pay <= 0, action: () => {} }, { label: 'Keep it', action: () => {} }], { small: true });
  resume();
  if (v !== 0) return;
  Player.exitCar(); car.remove(); p.money += pay; G.audio.cash(); ui.toast(`Sold. +${money(pay)}`, 'cash');
  if (on) { const pool = ['bavaro', 'ingol', 'monarch', 'toro', 'regale', 'aria', 'cab', 'mule', 'sentinel', 'stallion', 'demonio']; list[list.indexOf(car.type)] = pick(pool.filter(t => !list.includes(t))); }
  G.saveGame();
}
function collectRacket(k) { const amt = 300 + Math.floor(rand(0, 5)) * 100; G.player.money += amt; G.save.rackets['racket:' + k] = G.save.played + 420; G.audio.cash(); ui.toast(`Envelope collected. +${money(amt)}`, 'cash'); }
function sideRace(area, title) {
  const def = { id: 'race', side: true, title, giver: 'tony', start: 'chop', reward: 2000, lines: {}, cs: {}, async run(m) {
    const p = G.player, car = p.car, cps = raceLoop(area), far = (a, b) => dist(a.x, a.z, b.x, b.z);
    if (p.money < 500) { ui.toast('The buy-in is $500.', 'info'); throw Object.assign(new Error('You could not cover the $500 buy-in.'), { abort: true }); }
    p.money -= 500; m.failIf(() => car.dead || p.car !== car, 'You left the race.');
    const rivals = [0, 1].map(i => { const r = m.car(pick(['bavaro', 'ingol', 'toro']), { x: cps[0].x + 4 + i * 4, z: cps[0].z + 4 + i * 4, h: cps[0].h }, { hp: 400 }); r.floorHp = 200; r.locked = true; r.driver = 'ai'; r.ri = 0; return r; });
    G.traffic.cars = 0.35; m.heatMul = 0;
    for (const n of ['3', '2', '1', 'GO!']) { ui.bigText(n); G.audio.ui(n === 'GO!'); await m.wait(0.9); }
    const order = [...cps.slice(1), cps[0], ...cps.slice(1), cps[0]];
    for (const r of rivals) Cars.aiGoto(r, order[0].x, order[0].z, { speed: 1.75, reckless: true });
    m.failIf(() => { for (const r of rivals) { const t = order[r.ri]; if (t && (r.ai.arrived || far(r, t) < 22)) { r.ri++; if (order[r.ri]) Cars.aiGoto(r, order[r.ri].x, order[r.ri].z, { speed: 1.75 + r.ri * 0.01, reckless: true }); } } return rivals.some(r => r.ri >= order.length); }, 'You lost the race.');
    for (let i = 0; i < order.length; i++) { m.obj(`${title}. Checkpoint <b>${i + 1} / ${order.length}</b>`); await m.goto(order[i], { r: 14, car, color3: 0x5fb3ff }); G.audio.pickup(); }
    m.fails.length = 0; G.traffic.cars = 1;
  } };
  Missions.startMission(def).finally(() => { G.traffic.cars = 1; });
}
function contract() {
  const spots = ['pub', 'garage', 'stash1', 'stash2', 'jewelry', 'depot', 'hotel', 'cigars', 'imports', 'railyard', 'towergrove', 'forestpark'];
  const k = pick(spots.filter(s => dist(G.player.x, G.player.z, M.LOC[s].x, M.LOC[s].z) > 500)), reward = 1500 + Math.floor(rand(0, 4)) * 500;
  const def = { id: 'hit', side: true, title: 'Contract', giver: 'nicky', start: 'bocce', reward, lines: {}, cs: {}, heatMul: 0.5, async run(m) {
    const fac = pick(['kc', 'irish']), models = fac === 'kc' ? ['Business_Male_02', 'Business_Male_05', 'Male_Adult_04'] : ['Male_Adult_12', 'Male_Adult_20', 'Male_Adult_04'];
    const target = m.ped(models[0], at(k, 5, 0), { faction: fac, weapon: 'pistol', mode: 'guard', hp: 150 }); target.ai.sight = 26;
    const guards = m.squad(models, fac, [at(k, 6, 3), at(k, 7, -3)], { weapon: ['pistol', 'smg'], hp: 80, extra: { sight: 26 } });
    ui.toast(`A voice on the phone: "${M.LOC[k].name || k}. ${money(reward)} when it's done."`, 'info');
    const t = m.timer(420, 'Contract');
    await m.goto(at(k, 20, 0), { r: 30, text: 'Find the <b>target</b>.' });
    await m.kill([target], 'Kill the <b>target</b>.'); t.stop();
    await m.loseCops();
  } };
  Missions.startMission(def);
}

// ---------- 3D markers ----------
const markerPool = [];
function buildMarkers() {
  const geo = new THREE.CylinderGeometry(1, 1, 1.4, 28, 1, true);
  for (let i = 0; i < 24; i++) { const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xf2c94c, transparent: true, opacity: 0.4, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending, alphaMap: fadeTex() })); m.visible = false; m.renderOrder = 4; scene.add(m); markerPool.push(m); }
}
let _fade; function fadeTex() { if (_fade) return _fade; const c = document.createElement('canvas'); c.width = 4; c.height = 64; const g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 64); gr.addColorStop(0, '#000'); gr.addColorStop(1, '#fff'); g.fillStyle = gr; g.fillRect(0, 0, 4, 64); return _fade = new THREE.CanvasTexture(c); }
function updateMarkers() {
  let i = 0; const cp = camera.position;
  for (const mk of G.markers) { if (mk.hidden || i >= markerPool.length || dist(mk.x, mk.z, cp.x, cp.z) > 260) continue; const m = markerPool[i++]; m.visible = G.mode !== 'cutscene'; m.position.set(mk.x, 0.7, mk.z); m.scale.set(mk.r, 1 + Math.sin(G.time * 3) * 0.08, mk.r); m.material.color.setHex(mk.color); }
  for (; i < markerPool.length; i++) markerPool[i].visible = false;
}

// ---------- main loop ----------
let last = performance.now(), titleAng = 0;
const focus = new THREE.Vector3();
function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.05, (now - last) / 1000); last = now;
  pollInput(); if (G.settings.invertY) G.input.lookY = -G.input.lookY;
  const I = G.input, inMenu = UI.updateMenu();
  if (G.mode === 'map') { if (I.map || I.menuBack || I.pause) G.closeMap(); }
  else if (G.mode === 'play' && !inMenu) { if (I.pause) pauseMenu(); else if (I.map) mapScreen(); }
  const reps = G.testSpeed || 1; if (G.testSpeed) dt = 1 / 30;
  for (let r = 0; r < reps; r++) step(dt);
  if (!G.testSpeed || (G.frameN = (G.frameN || 0) + 1) % 30 === 0) Post.renderFrame();
}
function step(dt) {
  if (G.mode === 'title' || G.mode === 'loading') {
    titleAng += dt * 0.03; const c = M.LOC.church;
    camera.position.set(c.x + Math.sin(titleAng) * 150, 46, c.z + Math.cos(titleAng) * 150); camera.lookAt(c.x, 12, c.z);
    if (camera.fov !== 50) { camera.fov = 50; camera.updateProjectionMatrix(); }
    G.time += dt; G.dt = dt; simulate(dt, false);
    focus.set(c.x, 0, c.z); World.updateSky(dt * 0.2, focus); Audio_.updateAudio(dt);
  } else if (G.mode === 'play' || G.mode === 'cutscene') {
    G.time += dt; G.dt = dt;
    simulate(dt, G.mode === 'play');
    const p = G.player; focus.set(p.x, 0, p.z); if (G.mode === 'cutscene') focus.copy(camera.position).setY(0);
    World.updateSky(dt, focus); Audio_.updateAudio(dt); UI.updateHud(dt); updateMarkers();
    { const c = p.car, hl = G.headlight; if (c && !c.dead) { const fx = Math.sin(c.h), fz = Math.cos(c.h); hl.position.set(c.x + fx * c.L * 0.4, 0.9, c.z + fz * c.L * 0.4); hl.target.position.set(c.x + fx * 30, 0, c.z + fz * 30); hl.intensity = G.world.nightF * 2600; } else hl.intensity = 0; }
    if (p.dead && !G.respawning && !Missions.currentMission() && G.mode === 'play') G.respawn();
    if (G.busted && !G.respawning && !Missions.currentMission() && G.mode === 'play') G.respawn();
  }
}
function simulate(dt, control) {
  if (control) Player.updatePlayer(dt); else if (G.player) { const p = G.player; if (!p.car) p.moveSpeed = 0; else { p.car.ctl.throttle = 0; p.car.ctl.brake = 1; } }
  for (const c of G.cars) { if (c.driver === 'ai' || c.ai) Cars.driveAI(c, dt); }
  for (const c of [...G.cars]) c.update(dt);
  Cars.collideCars();
  for (const q of [...G.peds]) q.update(dt);
  Peds.separatePeds(); Peds.updateCombat(dt);
  Traffic.updateTraffic(dt);
  if (G.mode === 'play') { Traffic.updatePolice(dt); Traffic.updatePickups(dt); Missions.updateMissions(dt); updateActivities(dt); Player.updateCamera(dt); }
  else if (G.mode === 'cutscene') { Missions.updateMissions(dt); Missions.updateCutscene(dt); }
  updateFx(dt);
}
// expose for tests and debugging
window.HILL = { G, M, at, road, Missions, MISSIONS, Traffic, Cars, Peds, Player, World, allLines, CAST, startPlay };
boot().catch(e => { console.error(e); $('loadstatus').textContent = 'Failed to load: ' + e.message; });
