// Sound: synthesized effects and engine, positional volume, voice-over playback, and a small generated score.
import { G, clamp, dist, rand } from './util.js';

let ctx = null, master, sfx, music, voiceGain, noiseBuf;
let eng = null, sirenO = null, sirenG = null, skidG = null, hornO = null, hornG = null;
const A = G.audio = {};

export function initAudio() {
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  master = ctx.createGain(); master.connect(ctx.destination);
  const comp = ctx.createDynamicsCompressor(); comp.connect(master);
  sfx = ctx.createGain(); sfx.connect(comp); music = ctx.createGain(); music.connect(comp); voiceGain = ctx.createGain(); voiceGain.connect(comp);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  // engine: two detuned saws through a low-pass
  const g = ctx.createGain(); g.gain.value = 0; const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 400; f.connect(g); g.connect(sfx);
  const o1 = ctx.createOscillator(), o2 = ctx.createOscillator(); o1.type = 'sawtooth'; o2.type = 'square'; o1.connect(f); const g2 = ctx.createGain(); g2.gain.value = 0.4; o2.connect(g2); g2.connect(f); o1.start(); o2.start();
  eng = { o1, o2, f, g };
  // tyre squeal
  const ns = ctx.createBufferSource(); ns.buffer = noiseBuf; ns.loop = true; const bf = ctx.createBiquadFilter(); bf.type = 'bandpass'; bf.frequency.value = 1700; bf.Q.value = 6; skidG = ctx.createGain(); skidG.gain.value = 0; ns.connect(bf); bf.connect(skidG); skidG.connect(sfx); ns.start();
  sirenO = ctx.createOscillator(); sirenO.type = 'sawtooth'; sirenG = ctx.createGain(); sirenG.gain.value = 0; const sf = ctx.createBiquadFilter(); sf.type = 'bandpass'; sf.frequency.value = 1100; sf.Q.value = 1.2; sirenO.connect(sf); sf.connect(sirenG); sirenG.connect(sfx); sirenO.start();
  hornO = ctx.createOscillator(); hornO.type = 'square'; hornO.frequency.value = 370; const h2 = ctx.createOscillator(); h2.type = 'square'; h2.frequency.value = 466; hornG = ctx.createGain(); hornG.gain.value = 0; const hf = ctx.createBiquadFilter(); hf.type = 'lowpass'; hf.frequency.value = 1800; hornO.connect(hf); h2.connect(hf); hf.connect(hornG); hornG.connect(sfx); hornO.start(); h2.start();
  applyVolumes();
}
export function applyVolumes() { if (!ctx) return; const s = G.settings; master.gain.value = s.volume; sfx.gain.value = s.sfx; music.gain.value = s.music * 0.5; voiceGain.gain.value = s.voice; }
export const resumeAudio = () => ctx && ctx.state !== 'running' && ctx.resume();
const vol = (x, z, range = 90) => { if (x === undefined) return 1; const c = G.camera.position; return clamp(1 - dist(x, z, c.x, c.z) / range, 0, 1) ** 2; };
function noise(dur, freq, q, gain, type = 'bandpass', sweep = 0) {
  if (gain < 0.004) return; const t = ctx.currentTime, s = ctx.createBufferSource(); s.buffer = noiseBuf; s.playbackRate.value = rand(0.8, 1.2);
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q; if (sweep) f.frequency.exponentialRampToValueAtTime(Math.max(40, freq * sweep), t + dur);
  const g = ctx.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  s.connect(f); f.connect(g); g.connect(sfx); s.start(t, rand(0, 1), dur + 0.05);
}
function tone(freq, dur, gain, type = 'sine', slide = 1, dest = sfx, when = 0) {
  if (gain < 0.004) return; const t = ctx.currentTime + when, o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t); if (slide !== 1) o.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
  const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain, t + 0.008); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + 0.05);
}
A.gun = (kind, x, z) => {
  if (!ctx) return; const v = vol(x, z, 160);
  if (kind === 'shotgun') { noise(0.35, 900, 0.5, 0.9 * v, 'lowpass', 0.2); tone(110, 0.25, 0.6 * v, 'sine', 0.4); }
  else if (kind === 'rifle') { noise(0.2, 1800, 0.6, 0.7 * v, 'lowpass', 0.25); tone(160, 0.14, 0.5 * v, 'sine', 0.4); }
  else if (kind === 'smg') { noise(0.11, 2400, 0.7, 0.5 * v, 'lowpass', 0.3); tone(210, 0.08, 0.3 * v, 'square', 0.5); }
  else { noise(0.16, 2000, 0.6, 0.6 * v, 'lowpass', 0.25); tone(180, 0.12, 0.45 * v, 'sine', 0.4); }
};
A.punch = (x, z) => { if (!ctx) return; const v = vol(x, z, 40); noise(0.09, 300, 0.8, 0.7 * v, 'lowpass'); tone(90, 0.1, 0.5 * v, 'sine', 0.5); };
A.swing = (x, z) => { if (ctx) noise(0.14, 900, 2, 0.12 * vol(x, z, 30), 'bandpass', 2.5); };
A.crash = (v) => { if (!ctx) return; noise(0.3, 500, 0.5, 0.8 * v, 'lowpass', 0.3); noise(0.2, 3000, 1, 0.3 * v, 'highpass'); tone(70, 0.2, 0.6 * v, 'sine', 0.5); };
A.explosion = (x, z) => { if (!ctx) return; const v = vol(x, z, 400); noise(1.6, 300, 0.3, 1.2 * v, 'lowpass', 0.1); tone(60, 0.9, 1.0 * v, 'sine', 0.3); noise(0.3, 2500, 0.5, 0.4 * v, 'highpass'); };
A.glass = (x, z) => { if (!ctx) return; const v = vol(x, z, 60); noise(0.25, 5000, 2, 0.5 * v, 'highpass'); };
A.door = () => { if (!ctx) return; noise(0.07, 250, 1, 0.5, 'lowpass'); tone(120, 0.06, 0.3, 'sine', 0.6); };
A.hurt = () => { if (ctx) tone(140, 0.12, 0.25, 'sawtooth', 0.6); };
A.pickup = () => { if (!ctx) return; tone(880, 0.09, 0.2, 'triangle'); tone(1320, 0.14, 0.2, 'triangle', 1, sfx, 0.07); };
A.cash = () => { if (!ctx) return; tone(1568, 0.07, 0.18, 'square'); tone(2093, 0.12, 0.18, 'square', 1, sfx, 0.06); };
A.ui = (hi = false) => { if (ctx) tone(hi ? 660 : 440, 0.05, 0.12, 'triangle'); };
A.wantedUp = () => { if (!ctx) return; tone(520, 0.12, 0.2, 'square'); tone(390, 0.2, 0.2, 'square', 1, sfx, 0.12); };
A.passed = () => { if (!ctx) return; [392, 494, 587, 784].forEach((f, i) => { tone(f, 0.5, 0.25, 'triangle', 1, music, i * 0.13); tone(f / 2, 0.6, 0.2, 'sawtooth', 1, music, i * 0.13); }); };
A.failed = () => { if (!ctx) return; [330, 294, 247, 196].forEach((f, i) => tone(f, 0.6, 0.22, 'sawtooth', 1, music, i * 0.2)); };
A.rank = () => { if (!ctx) return; [262, 330, 392, 523, 659, 784].forEach((f, i) => tone(f, 0.9, 0.22, 'triangle', 1, music, i * 0.11)); };
A.bell = () => { if (!ctx) return; for (const k of [1, 2.76, 5.4, 8.9]) tone(220 * k, 2.4 / k + 0.6, 0.22 / k, 'sine'); };

// continuous sounds driven each frame
export function updateAudio(dt) {
  if (!ctx) return;
  const t = ctx.currentTime, p = G.player, car = p && p.car, play = G.mode === 'play';
  if (car && play && !car.dead) {
    const gears = 5, sp = Math.abs(car.vf) / car.def.top, gear = Math.min(gears - 1, Math.floor(sp * gears)), within = sp * gears - gear;
    const rpm = 0.25 + (gear === 0 ? sp * gears * 0.75 : 0.35 + within * 0.5) + car.ctl.throttle * 0.08;
    const base = car.def.body === 'super' ? 95 : car.def.body === 'truck' ? 42 : car.def.accel > 8 ? 78 : 62;
    eng.o1.frequency.setTargetAtTime(base * (0.6 + rpm * 1.9), t, 0.05); eng.o2.frequency.setTargetAtTime(base * 0.5 * (0.6 + rpm * 1.9), t, 0.05);
    eng.f.frequency.setTargetAtTime(350 + rpm * 1500 + car.ctl.throttle * 700, t, 0.06); eng.g.gain.setTargetAtTime(0.1 + car.ctl.throttle * 0.1, t, 0.08);
    skidG.gain.setTargetAtTime(clamp((car.skid - 2.2) / 8, 0, 0.3) * (car.speed > 4 ? 1 : 0), t, 0.05);
    hornG.gain.setTargetAtTime(car.horn ? 0.12 : 0, t, 0.01);
  } else { eng.g.gain.setTargetAtTime(0, t, 0.1); skidG.gain.setTargetAtTime(0, t, 0.05); hornG.gain.setTargetAtTime(0, t, 0.02); }
  // nearest siren
  let sv = 0; if (play) for (const c of G.cars) if (c.siren && !c.dead) sv = Math.max(sv, vol(c.x, c.z, 260));
  sirenG.gain.setTargetAtTime(sv * 0.16, t, 0.1); sirenO.frequency.setTargetAtTime(650 + 420 * (0.5 + 0.5 * Math.sin(t * 4.6)), t, 0.02);
  if (musicOn) scheduleMusic();
}

// ---------- voice-over ----------
let current = null;
// Plays audio/vo/<id>.mp3. Resolves with how long the line took once it finishes (or is stopped).
export function playVoice(id, text) {
  stopVoice();
  return new Promise(resolve => {
    const a = new Audio(`audio/vo/${id}.mp3`); a.volume = clamp(G.settings.voice * G.settings.volume, 0, 1);
    const est = 1.2 + text.length * 0.062; let done = false;
    const finish = () => { if (done) return; done = true; clearTimeout(timer); if (current === entry) current = null; resolve(); };
    let timer = setTimeout(finish, (est + 6) * 1000);
    const entry = { a, finish }; current = entry;
    a.addEventListener('ended', finish);
    a.addEventListener('error', () => { console.error('missing voice line', id); clearTimeout(timer); timer = setTimeout(finish, est * 1000); });
    a.play().catch(() => { clearTimeout(timer); timer = setTimeout(finish, est * 1000); });
  });
}
export function stopVoice() { if (current) { current.a.pause(); current.finish(); } }
export function pauseVoice(p) { if (current) { if (p) current.a.pause(); else current.a.play().catch(() => {}); } }

// ---------- score: a slow mandolin-and-strings figure in A minor, generated note by note ----------
let musicOn = false, nextT = 0, step = 0, mood = 'theme';
const SCALE = [220, 246.94, 261.63, 293.66, 329.63, 349.23, 415.3, 440];
const PROG = { theme: [[0, 2, 4], [3, 5, 7], [4, 6, 1], [0, 2, 4], [5, 0, 2], [3, 5, 7], [4, 6, 1], [0, 2, 4]], tense: [[0, 2, 4], [0, 2, 4], [5, 0, 2], [4, 6, 1]] };
const MEL = [4, 3, 2, 4, 7, 5, 4, 2, 3, 2, 1, 3, 6, 4, 2, 0, 2, 4, 5, 7, 5, 4, 2, 4, 3, 1, 6, 4, 2, 1, 0, 0];
function pluck(freq, when, gain) { // tremolo mandolin
  const t = ctx.currentTime + when;
  for (let k = 0; k < 4; k++) { const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = freq * 2 * (k % 2 ? 1.003 : 1); const g = ctx.createGain(); const tt = t + k * 0.085; g.gain.setValueAtTime(0.0001, tt); g.gain.linearRampToValueAtTime(gain, tt + 0.006); g.gain.exponentialRampToValueAtTime(0.001, tt + 0.22); o.connect(g); g.connect(music); o.start(tt); o.stop(tt + 0.3); }
}
function pad(freq, when, dur, gain) { const t = ctx.currentTime + when, o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = freq; const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 600; const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain, t + dur * 0.3); g.gain.linearRampToValueAtTime(0.0001, t + dur); o.connect(f); f.connect(g); g.connect(music); o.start(t); o.stop(t + dur + 0.1); }
function scheduleMusic() {
  const beat = mood === 'tense' ? 0.36 : 0.44;
  while (nextT < ctx.currentTime + 0.4) {
    const when = Math.max(0, nextT - ctx.currentTime), prog = PROG[mood], bar = Math.floor(step / 6) % prog.length, ch = prog[bar], b = step % 6;
    if (b === 0) { for (const n of ch) pad(SCALE[n] / 2, when, beat * 6.2, 0.05); pad(SCALE[ch[0]] / 4, when, beat * 6, 0.09); }
    if (mood === 'theme') { if (b === 0 || b === 3 || b === 4) pluck(SCALE[MEL[(Math.floor(step / 6) * 3 + (b === 0 ? 0 : b - 2)) % MEL.length]], when, 0.09); }
    else if (b % 2 === 0) tone(SCALE[ch[0]] / 2, 0.2, 0.12, 'sawtooth', 1, music, when);
    nextT += beat; step++;
  }
}
export function setMusic(m) { if (!ctx) return; if (!m) { musicOn = false; return; } if (!musicOn || mood !== m) { mood = m; musicOn = true; nextT = ctx.currentTime + 0.1; step = 0; } }
