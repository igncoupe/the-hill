// HUD, minimap, full map, menus (mouse, keyboard and controller), banners, subtitles and fades.
import { G, clamp, money, dist } from './util.js';
import { M, BOUNDS, route, streetAt, districtAt } from './map.js';
import { WEAPONS } from './peds.js';

const $ = id => document.getElementById(id);
const ui = G.ui = {};
const S = 0.4; // map canvas pixels per metre
let mapCanvas, mini, mctx, routePts = null, routeT = 0, lastDistrict = '', helpT = 0, promptT = 0;

export function initUI() {
  mini = $('minimap'); mctx = mini.getContext('2d');
  // pre-render the whole map once
  mapCanvas = document.createElement('canvas'); mapCanvas.width = Math.ceil((BOUNDS.x1 - BOUNDS.x0) * S); mapCanvas.height = Math.ceil((BOUNDS.z1 - BOUNDS.z0) * S);
  const g = mapCanvas.getContext('2d'); g.fillStyle = '#2b302b'; g.fillRect(0, 0, mapCanvas.width, mapCanvas.height);
  const X = x => (x - BOUNDS.x0) * S, Z = z => (z - BOUNDS.z0) * S;
  const fill = { park: '#3d5a34', pitch: '#4a6d3c', cemetery: '#48583c', water: '#2f5a78', parking: '#3a3d3c', rail: '#3b3732' };
  for (const a of M.areas) { if (!fill[a.kind]) continue; g.fillStyle = fill[a.kind]; g.beginPath(); a.poly.forEach((p, i) => i ? g.lineTo(X(p[0]), Z(p[1])) : g.moveTo(X(p[0]), Z(p[1]))); g.closePath(); g.fill(); }
  g.fillStyle = '#4a4640'; for (const b of M.buildings) { if (b.h < 9 && !b.key) continue; g.beginPath(); b.poly.forEach((p, i) => i ? g.lineTo(X(p[0]), Z(p[1])) : g.moveTo(X(p[0]), Z(p[1]))); g.closePath(); g.fill(); }
  g.lineCap = 'round';
  for (const pass of [6, 5, 4, 3, 2, 1, 0]) for (const e of M.edges) {
    if (e.cls !== pass) continue;
    g.strokeStyle = ['#d9a441', '#b08a44', '#f0ead8', '#dcd6c6', '#c4c0b4', '#a9a69c', '#6e6c66'][e.cls]; g.lineWidth = Math.max(1.3, e.w * S * (e.cls <= 1 ? 1 : 0.85));
    g.beginPath(); g.moveTo(X(e.x0), Z(e.z0)); g.lineTo(X(e.x1), Z(e.z1)); g.stroke();
  }
  ui.mapCanvas = mapCanvas;
}

// ---------- simple HUD setters ----------
ui.objective = t => { const e = $('objective'); if (!t) e.classList.add('hidden'); else { if (e.innerHTML !== t) { e.innerHTML = t; e.style.animation = 'none'; void e.offsetWidth; e.style.animation = 'tin2 .35s'; } e.classList.remove('hidden'); } };
ui.help = t => { const e = $('help'); e.innerHTML = t; e.classList.remove('hidden'); helpT = 9; };
ui.prompt = t => { const e = $('prompt'); if (!t) { e.classList.add('hidden'); return; } e.innerHTML = t; e.classList.remove('hidden'); promptT = 0.25; };
ui.toast = (t, kind = 'info') => { const d = document.createElement('div'); d.className = 'toast ' + kind; d.textContent = t; $('toasts').appendChild(d); setTimeout(() => d.remove(), kind === 'vehicle' ? 3200 : 4200); while ($('toasts').children.length > 4) $('toasts').firstChild.remove(); };
ui.subtitle = (name, text, color) => { const e = $('subtitle'); if (!name) { e.classList.add('hidden'); return; } $('subname').textContent = name; $('subname').style.color = color || '#fff'; $('subtext').textContent = text; e.classList.remove('hidden'); };
ui.timer = (label, t) => { const e = $('timer'); if (label == null) { e.classList.add('hidden'); return; } e.classList.remove('hidden'); $('tlabel').textContent = label; const s = Math.ceil(t); $('ttime').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; $('ttime').style.color = t < 20 ? '#e5484d' : ''; };
ui.meter = (label, f) => { const e = $('meter'); if (label == null) { e.classList.add('hidden'); return; } e.classList.remove('hidden'); $('mlabel').textContent = label; $('mfill').style.width = (f * 100) + '%'; };
ui.setWanted = n => { $('stars').innerHTML = '<b>' + '★'.repeat(n) + '</b>' + '★'.repeat(5 - n); $('stars').style.visibility = n > 0 ? 'visible' : 'hidden'; };
ui.weaponFlash = () => { const e = $('weapon'); e.classList.add('flash'); setTimeout(() => e.classList.remove('flash'), 250); };
ui.letterbox = on => { document.body.classList.toggle('cine', on); $('hud').classList.toggle('hidden', on); const s = $('skip'); s.classList.toggle('hidden', !on); s.textContent = `${G.input.usingPad ? 'A' : 'ENTER'} — SKIP`; };
ui.fade = (toBlack, ms = 400) => new Promise(r => { const f = $('fade'); f.style.transitionDuration = ms + 'ms'; f.style.opacity = toBlack ? 1 : 0; setTimeout(r, ms + 30); });
ui.bigText = t => { const e = $('bigtext'); e.textContent = t; e.classList.remove('hidden'); e.style.animation = 'none'; void e.offsetWidth; e.style.animation = ''; clearTimeout(ui._bt); ui._bt = setTimeout(() => e.classList.add('hidden'), 850); };
ui.titleCard = (h, p) => { const e = $('titlecard'); e.querySelector('h2').textContent = h; e.querySelector('p').textContent = p || ''; e.classList.remove('hidden'); e.style.animation = 'none'; void e.offsetWidth; e.style.animation = ''; clearTimeout(ui._tc); ui._tc = setTimeout(() => e.classList.add('hidden'), 4600); };
ui.banner = (h, p, kind) => new Promise(r => { const e = $('banner'); e.className = kind; e.querySelector('h1').textContent = h; e.querySelector('p').textContent = p || ''; setTimeout(() => { e.classList.add('hidden'); r(); }, kind === 'rank' ? 4200 : 3400); });
ui.showHud = on => $('hud').classList.toggle('hidden', !on);

// ---------- menus ----------
let menu = null;
// items: [{ label, sub, action, off, left, right }]. Resolves when the menu closes.
ui.menu = (title, sub, items, o = {}) => new Promise(resolve => {
  const root = $('menu'); root.className = (o.small ? 'small ' : '') + (o.center ? 'center' : '');
  $('menutitle').textContent = title; $('menusub').textContent = sub || ''; $('menufoot').textContent = o.foot || '';
  const box = $('menuitems'); box.innerHTML = '';
  menu = { items, sel: Math.max(0, items.findIndex(i => !i.off)), resolve, back: o.back, els: [], prevMode: G.mode, title };
  items.forEach((it, i) => {
    const d = document.createElement('div'); d.className = 'mi' + (it.off ? ' off' : ''); d.innerHTML = `<span></span><small></small>`;
    d.addEventListener('mouseenter', () => { if (!it.off) { menu.sel = i; paintMenu(); } });
    d.addEventListener('click', e => { if (it.off) return; menu.sel = i; const half = e.offsetX < d.clientWidth / 2; if (it.left && it.right) (half ? it.left : it.right)(); else activate(); paintMenu(); });
    box.appendChild(d); menu.els.push(d);
  });
  paintMenu(); if (document.pointerLockElement) document.exitPointerLock();
});
function paintMenu() { menu.items.forEach((it, i) => { const d = menu.els[i]; d.classList.toggle('sel', i === menu.sel); d.firstChild.textContent = typeof it.label === 'function' ? it.label() : it.label; d.lastChild.textContent = typeof it.sub === 'function' ? it.sub() : (it.sub || ''); }); }
function activate() { const it = menu.items[menu.sel]; if (!it || it.off) return; G.audio.ui(true); if (it.action) { const m = menu; const keep = it.action(); if (keep !== true && menu === m) closeMenu(menu.sel); } }
function closeMenu(v) { const m = menu; menu = null; $('menu').classList.add('hidden'); m.resolve(v); }
ui.closeMenu = () => { if (menu) closeMenu(-1); };
ui.menuOpen = () => !!menu;
ui.choice = (title, options) => ui.menu(title, '', options.map(l => ({ label: l, action: () => {} })), { small: true, center: true });
export function updateMenu() {
  if (!menu) return false;
  $('menu').classList.remove('hidden');
  const I = G.input, n = menu.items.length;
  const move = d => { for (let k = 0; k < n; k++) { menu.sel = (menu.sel + d + n) % n; if (!menu.items[menu.sel].off) break; } G.audio.ui(); paintMenu(); };
  if (I.menuDown) move(1); if (I.menuUp) move(-1);
  const it = menu.items[menu.sel];
  if (I.menuLeft && it.left) { it.left(); G.audio.ui(); paintMenu(); } if (I.menuRight && it.right) { it.right(); G.audio.ui(); paintMenu(); }
  if (I.menuAccept) activate(); else if (I.menuBack && menu && menu.back !== false) closeMenu(-1);
  return true;
}

// ---------- per-frame HUD ----------
const heading = () => (G.mode === 'cutscene' ? 0 : G.cam.yaw);
export function updateHud(dt) {
  const p = G.player; if (!p) return;
  if (helpT > 0) { helpT -= dt; if (helpT <= 0) $('help').classList.add('hidden'); }
  if (promptT > 0) { promptT -= dt; if (promptT <= 0) $('prompt').classList.add('hidden'); }
  $('hp').style.width = clamp(p.hp, 0, 100) + '%'; $('hp').style.background = p.hp < 30 ? '#e5484d' : '#58b85c'; $('armor').style.width = clamp(p.armor, 0, 100) + '%';
  $('money').textContent = money(p.money);
  const W = WEAPONS[p.weapon]; $('wname').textContent = W.name; $('ammo').textContent = W.melee ? '' : (p.ammo[p.weapon] || 0);
  $('crosshair').classList.toggle('hidden', !(p.aiming || (p.car && (p.weapon === 'pistol' || p.weapon === 'smg') && !G.input.usingPad && false)));
  const car = p.car; $('carinfo').classList.toggle('hidden', !car); if (car) $('speed').textContent = Math.round(Math.abs(car.vf) * 2.237);
  $('stars').classList.toggle('flash', G.wanted > 0 && G.evading());
  if (G.hurtFlash > 0) { G.hurtFlash -= dt; } $('hurt').style.opacity = clamp((G.hurtFlash || 0) * 2 + (p.hp < 25 ? 0.25 : 0), 0, 0.8);
  // street + district
  ui._pl = (ui._pl || 0) - dt; if (ui._pl <= 0) { ui._pl = 0.5; const d = districtAt(p.x, p.z); $('street').textContent = streetAt(p.x, p.z); $('district').textContent = d; if (d !== lastDistrict && lastDistrict && G.mode === 'play') ui.toast(d, 'vehicle'); lastDistrict = d; }
  // GPS route to the first routed blip
  routeT -= dt; if (routeT <= 0) { routeT = 0.8; const b = G.blips.find(q => q.route); routePts = null; if (b) { const t = b.target; if (dist(p.x, p.z, t.x, t.z) > 25) routePts = route(p.x, p.z, t.x, t.z); } }
  drawMinimap(p);
}
function drawMinimap(p) {
  const g = mctx, w = mini.width, h = mini.height, zoom = p.car ? 1.15 + clamp(1 - p.car.speed / 60, 0, 1) * 0.5 : 1.9, yaw = heading();
  g.save(); g.fillStyle = '#2b302b'; g.fillRect(0, 0, w, h);
  g.translate(w / 2, h * 0.58); g.rotate(yaw - Math.PI); g.scale(zoom, zoom);
  const px = (p.x - BOUNDS.x0) * S, pz = (p.z - BOUNDS.z0) * S;
  g.imageSmoothingEnabled = true; g.drawImage(mapCanvas, -px, -pz);
  if (routePts) { g.strokeStyle = '#b06cff'; g.lineWidth = 4 / zoom + 1.5; g.lineJoin = 'round'; g.lineCap = 'round'; g.beginPath(); routePts.forEach((q, i) => { const x = (q[0] - p.x) * S, z = (q[1] - p.z) * S; i ? g.lineTo(x, z) : g.moveTo(x, z); }); g.stroke(); }
  g.restore();
  // blips, clamped to the rim
  const R = w / 2 - 12, cx = w / 2, cy = h * 0.58, c = Math.cos(yaw - Math.PI), s = Math.sin(yaw - Math.PI);
  const put = (x, z, color, icon, big) => {
    let dx = (x - p.x) * S * zoom, dz = (z - p.z) * S * zoom; let sx = dx * c - dz * s, sy = dx * s + dz * c;
    const d = Math.hypot(sx, sy + (cy - h / 2)); if (d > R) { const k = R / d; sx *= k; sy = (sy + cy - h / 2) * k - (cy - h / 2); }
    g.fillStyle = '#000'; g.beginPath(); g.arc(cx + sx, cy + sy, big ? 8.5 : 6, 0, 7); g.fill(); g.fillStyle = color; g.beginPath(); g.arc(cx + sx, cy + sy, big ? 7 : 4.5, 0, 7); g.fill();
    if (icon) { g.fillStyle = '#000'; g.font = '700 10px system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(icon, cx + sx, cy + sy + 0.5); }
  };
  for (const b of G.blips) { const t = b.target; if (b.hidden || t.removed || t.dead && !t.def) continue; put(t.x, t.z, b.color, b.icon, b.big); }
  for (const c2 of G.cars) if (c2.police && !c2.dead) put(c2.x, c2.z, Math.sin(G.time * 10) > 0 ? '#ff4040' : '#4060ff', '', false);
  // player arrow
  const ph = p.car ? p.car.h : p.h; g.save(); g.translate(cx, cy); g.rotate(-(ph - yaw)); g.fillStyle = '#fff'; g.strokeStyle = '#000'; g.lineWidth = 2; g.beginPath(); g.moveTo(0, -9); g.lineTo(6.5, 7); g.lineTo(0, 3.5); g.lineTo(-6.5, 7); g.closePath(); g.stroke(); g.fill(); g.restore();
}
// full-screen map
ui.showMap = on => {
  $('bigmap').classList.toggle('hidden', !on); if (!on) return;
  const c = $('bigmapc'), k = Math.min(innerWidth / mapCanvas.width, innerHeight / mapCanvas.height); c.width = mapCanvas.width * k; c.height = mapCanvas.height * k;
  const g = c.getContext('2d'); g.drawImage(mapCanvas, 0, 0, c.width, c.height);
  const X = x => (x - BOUNDS.x0) * S * k, Z = z => (z - BOUNDS.z0) * S * k, p = G.player;
  g.font = `italic 700 ${Math.max(11, 15 * k)}px Georgia`; g.textAlign = 'center'; g.fillStyle = 'rgba(255,255,255,.55)';
  for (const [n, x, z] of [['THE HILL', -150, 150], ['DOGTOWN', -1300, -1500], ['FOREST PARK', 300, -2000], ['THE GROVE', 1500, -1000], ['SHAW', 1750, 250], ['TOWER GROVE PARK', 1400, 1120], ['CLIFTON HEIGHTS', -1700, 300], ['SOUTHWEST GARDEN', 300, 1150], ['BOTANICAL GARDEN', 1330, 420]]) g.fillText(n, X(x), Z(z));
  if (routePts) { g.strokeStyle = '#b06cff'; g.lineWidth = 3; g.beginPath(); routePts.forEach((q, i) => i ? g.lineTo(X(q[0]), Z(q[1])) : g.moveTo(X(q[0]), Z(q[1]))); g.stroke(); }
  const legend = [];
  for (const b of G.blips) { const t = b.target; if (b.hidden) continue; g.fillStyle = '#000'; g.beginPath(); g.arc(X(t.x), Z(t.z), 9, 0, 7); g.fill(); g.fillStyle = b.color; g.beginPath(); g.arc(X(t.x), Z(t.z), 7, 0, 7); g.fill(); if (b.icon) { g.fillStyle = '#000'; g.font = '700 10px system-ui'; g.textBaseline = 'middle'; g.fillText(b.icon, X(t.x), Z(t.z) + 0.5); } if (b.label && !legend.some(l => l[1] === b.label)) legend.push([b.color, b.label]); }
  g.fillStyle = '#fff'; g.strokeStyle = '#000'; g.lineWidth = 2; g.save(); g.translate(X(p.x), Z(p.z)); g.rotate(Math.PI - (p.car ? p.car.h : p.h)); g.beginPath(); g.moveTo(0, -11); g.lineTo(8, 8); g.lineTo(0, 4); g.lineTo(-8, 8); g.closePath(); g.stroke(); g.fill(); g.restore();
  $('maplegend').innerHTML = legend.map(l => `<div><i style="background:${l[0]}"></i>${l[1]}</div>`).join('') + `<div style="opacity:.6;margin-top:6px">${G.input.usingPad ? 'B / Back' : 'M / Esc'} to close · Map data © OpenStreetMap contributors</div>`;
};
