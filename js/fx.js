// Particles (smoke, fire, sparks, blood), bullet tracers and explosions. Two point clouds and one line buffer.
import * as THREE from 'three';
import { G, rand } from './util.js';

const MAX = 700;
function cloud(additive) {
  const g = new THREE.BufferGeometry();
  const pos = new Float32Array(MAX * 3), col = new Float32Array(MAX * 4), size = new Float32Array(MAX);
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('acol', new THREE.BufferAttribute(col, 4)); g.setAttribute('size', new THREE.BufferAttribute(size, 1));
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms: { scale: { value: 600 } },
    vertexShader: 'attribute vec4 acol; attribute float size; varying vec4 c; uniform float scale; void main(){ c = acol; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = size * scale / -mv.z; gl_Position = projectionMatrix * mv; }',
    fragmentShader: 'varying vec4 c; void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; float a = smoothstep(1.0, 0.2, d) * c.a; if (a < 0.01) discard; gl_FragColor = vec4(c.rgb, a); }',
  });
  const pts = new THREE.Points(g, m); pts.frustumCulled = false; pts.renderOrder = 5;
  return { pts, pos, col, size, parts: [], g };
}
const F = G.fx = { normal: null, add: null, tracers: [], lights: [] };
let lineGeo, linePos, lineCol;

export function initFx(scene) {
  F.normal = cloud(false); F.add = cloud(true);
  scene.add(F.normal.pts, F.add.pts);
  lineGeo = new THREE.BufferGeometry(); linePos = new Float32Array(64 * 6); lineCol = new Float32Array(64 * 6);
  lineGeo.setAttribute('position', new THREE.BufferAttribute(linePos, 3)); lineGeo.setAttribute('color', new THREE.BufferAttribute(lineCol, 3));
  const lines = new THREE.LineSegments(lineGeo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  lines.frustumCulled = false; scene.add(lines);
  for (let i = 0; i < 3; i++) { const l = new THREE.PointLight(0xffaa55, 0, 30, 1.5); scene.add(l); F.lights.push({ l, t: 0 }); }
}
function emit(sys, x, y, z, vx, vy, vz, life, size, grow, r, g, b, a, grav = 0) {
  if (sys.parts.length >= MAX) sys.parts.shift();
  sys.parts.push({ x, y, z, vx, vy, vz, life, max: life, size, grow, r, g, b, a, grav });
}
export const smoke = (x, y, z, dark = 0.5, size = 0.6) => emit(F.normal, x, y, z, rand(-0.3, 0.3), rand(0.8, 1.6), rand(-0.3, 0.3), rand(1, 2), size, 1.2, dark, dark, dark, 0.5);
export const dust = (x, y, z) => emit(F.normal, x, y, z, rand(-1, 1), rand(0.3, 1), rand(-1, 1), rand(0.5, 1), 0.5, 1.5, 0.62, 0.58, 0.5, 0.35);
export const fire = (x, y, z, size = 0.8) => emit(F.add, x + rand(-0.3, 0.3), y, z + rand(-0.3, 0.3), rand(-0.3, 0.3), rand(1.5, 3), rand(-0.3, 0.3), rand(0.3, 0.7), size, -0.6, 1, rand(0.35, 0.6), 0.1, 0.9);
export function sparks(x, y, z, n = 6) { for (let i = 0; i < n; i++) emit(F.add, x, y, z, rand(-4, 4), rand(1, 5), rand(-4, 4), rand(0.15, 0.4), 0.12, 0, 1, 0.8, 0.4, 1, -12); }
export function blood(x, y, z, n = 8) { for (let i = 0; i < n; i++) emit(F.normal, x, y, z, rand(-2, 2), rand(0.5, 3), rand(-2, 2), rand(0.3, 0.6), 0.14, 0, 0.5, 0.02, 0.02, 0.9, -10); }
export function flash(x, y, z) { emit(F.add, x, y, z, 0, 0, 0, 0.05, 0.9, 0, 1, 0.85, 0.5, 1); light(x, y, z, 6, 0.06); }
function light(x, y, z, intensity, t) { const s = F.lights.reduce((a, b) => a.t < b.t ? a : b); s.l.position.set(x, y, z); s.l.intensity = intensity; s.t = t; s.max = t; s.i = intensity; }
export function tracer(x0, y0, z0, x1, y1, z1) { F.tracers.push({ x0, y0, z0, x1, y1, z1, t: 0.07 }); if (F.tracers.length > 60) F.tracers.shift(); }
export function explosion(x, y, z, r = 1) {
  for (let i = 0; i < 26; i++) emit(F.add, x + rand(-1, 1) * r, y + rand(0, 1.5), z + rand(-1, 1) * r, rand(-5, 5) * r, rand(1, 8) * r, rand(-5, 5) * r, rand(0.4, 0.9), 2.4 * r, 1.5, 1, rand(0.4, 0.7), 0.12, 1);
  for (let i = 0; i < 16; i++) emit(F.normal, x + rand(-1, 1), y + rand(0.5, 2), z + rand(-1, 1), rand(-2, 2), rand(2, 5), rand(-2, 2), rand(1.5, 3), 2 * r, 2, 0.12, 0.12, 0.12, 0.7);
  sparks(x, y + 1, z, 24); light(x, y + 2, z, 60 * r, 0.5);
}
export function updateFx(dt) {
  for (const sys of [F.normal, F.add]) {
    const P = sys.parts; let n = 0;
    for (let i = 0; i < P.length; i++) {
      const p = P[i]; p.life -= dt; if (p.life <= 0) continue;
      p.vy += p.grav * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.size = Math.max(0.02, p.size + p.grow * dt);
      if (p.y < 0.03) { p.y = 0.03; p.vy = 0; p.vx *= 0.5; p.vz *= 0.5; }
      sys.pos[n * 3] = p.x; sys.pos[n * 3 + 1] = p.y; sys.pos[n * 3 + 2] = p.z;
      sys.col[n * 4] = p.r; sys.col[n * 4 + 1] = p.g; sys.col[n * 4 + 2] = p.b; sys.col[n * 4 + 3] = p.a * Math.min(1, p.life / p.max * 2);
      sys.size[n] = p.size; P[n++] = p;
    }
    P.length = n; sys.g.setDrawRange(0, n);
    sys.g.attributes.position.needsUpdate = sys.g.attributes.acol.needsUpdate = sys.g.attributes.size.needsUpdate = true;
    sys.pts.material.uniforms.scale.value = G.renderer.domElement.height * 0.9;
  }
  let k = 0;
  for (const t of F.tracers) {
    t.t -= dt; if (t.t <= 0) continue;
    linePos.set([t.x0, t.y0, t.z0, t.x1, t.y1, t.z1], k * 6); const v = t.t / 0.07; lineCol.set([v, v * 0.9, v * 0.6, v * 0.5, v * 0.45, v * 0.3], k * 6); k++;
  }
  F.tracers = F.tracers.filter(t => t.t > 0);
  lineGeo.setDrawRange(0, k * 2); lineGeo.attributes.position.needsUpdate = lineGeo.attributes.color.needsUpdate = true;
  for (const s of F.lights) { if (s.t > 0) { s.t -= dt; s.l.intensity = s.t > 0 ? s.i * (s.t / s.max) : 0; } }
}
