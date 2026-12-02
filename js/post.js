// Post-processing: ambient occlusion, bloom, tone mapping, then a film-style grade (contrast, saturation, vignette, grain).
import * as THREE from 'three';
import { EffectComposer } from '../lib/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from '../lib/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from '../lib/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from '../lib/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from '../lib/jsm/postprocessing/OutputPass.js';
import { GTAOPass } from '../lib/jsm/postprocessing/GTAOPass.js';
import { G } from './util.js';

const GradeShader = {
  uniforms: { tDiffuse: { value: null }, time: { value: 0 }, night: { value: 0 }, vignette: { value: 0.32 }, grain: { value: 0.035 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float time, night, vignette, grain; varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)) + time) * 43758.5453); }
    void main(){
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      float l = dot(c, vec3(0.299, 0.587, 0.114));
      c = mix(vec3(l), c, 1.12 - night * 0.12);                      // saturation
      c = (c - 0.5) * 1.09 + 0.5;                                    // contrast
      c += vec3(0.018, 0.006, -0.02) * smoothstep(0.35, 1.0, l);     // warm highlights
      c += vec3(-0.012, 0.0, 0.02) * (1.0 - smoothstep(0.0, 0.4, l)); // cool shadows
      vec2 q = vUv - 0.5; c *= 1.0 - vignette * smoothstep(0.25, 0.85, dot(q, q) * 2.2);
      c += (hash(vUv * vec2(1920.0, 1080.0)) - 0.5) * grain;
      gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
    }`,
};
let composer = null, gtao = null, bloom = null, grade = null, level = -1;

export function setupPost(quality) {
  const r = G.renderer, size = r.getDrawingBufferSize(new THREE.Vector2());
  if (composer) { composer.dispose(); composer = null; gtao = bloom = grade = null; }
  level = quality;
  if (quality === 0) return; // Low: straight to screen
  const target = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: quality === 2 ? 4 : 2 });
  composer = new EffectComposer(r, target); composer.setPixelRatio(1); composer.setSize(size.x, size.y);
  composer.addPass(new RenderPass(G.scene, G.camera));
  if (quality === 2) {
    gtao = new GTAOPass(G.scene, G.camera, size.x, size.y);
    gtao.updateGtaoMaterial({ radius: 1.1, distanceExponent: 1.4, thickness: 1.2, scale: 1.15, samples: 12, screenSpaceRadius: false });
    gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 });
    gtao.blendIntensity = 0.9;
    composer.addPass(gtao);
  }
  bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.22, 0.7, 0.92); composer.addPass(bloom);
  composer.addPass(new OutputPass());
  grade = new ShaderPass(GradeShader); composer.addPass(grade);
}
export function resizePost() { if (!composer) return; const s = G.renderer.getDrawingBufferSize(new THREE.Vector2()); composer.setSize(s.x, s.y); }
const hidden = [];
export function renderFrame() {
  if (!composer) { G.renderer.render(G.scene, G.camera); return; }
  const n = G.world ? G.world.nightF : 0;
  grade.uniforms.time.value = G.time % 100; grade.uniforms.night.value = n;
  grade.uniforms.vignette.value = G.mode === 'cutscene' ? 0.5 : 0.32;
  bloom.strength = 0.2 + n * 0.5; bloom.threshold = 0.92 - n * 0.35;
  composer.render();
}
