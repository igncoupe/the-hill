// Characters: realistic skinned models (Microsoft Rocketbox, MIT), layered animation, and verlet ragdolls that drive the skeleton.
import * as THREE from 'three';
import { GLTFLoader } from '../lib/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from '../lib/jsm/utils/SkeletonUtils.js';
import { G, clamp, rand, angLerp } from './util.js';
import { collideCircle } from './map.js';

export const MODEL_FILES = ['Business_Male_01', 'Business_Male_02', 'Business_Male_03', 'Business_Male_04', 'Business_Male_05', 'Business_Male_07',
  'Male_Adult_03', 'Male_Adult_04', 'Male_Adult_07', 'Male_Adult_08', 'Male_Adult_12', 'Male_Adult_13', 'Male_Adult_20',
  'Police_Male_03', 'Police_Male_07', 'Security_Male_01', 'Security_Female_01', 'Female_Adult_04', 'Female_Adult_01', 'Female_Party_01', 'Business_Female_02'];
const ANIM_FILES = ['rocketbox_anims_male', 'rocketbox_anims_female', 'rocketbox_anims_combat'];
const models = {}, clips = {};
const UPPER = /Spine1|Spine2|Neck|Head|Clavicle|UpperArm|Forearm|Hand|Finger/;

export async function loadCharacters(onProgress) {
  const loader = new GLTFLoader(); let done = 0; const total = MODEL_FILES.length + ANIM_FILES.length;
  const tick = () => onProgress(++done / total);
  await Promise.all([
    ...MODEL_FILES.map(async n => {
      const g = await loader.loadAsync(`assets/chars/${n}.glb`);
      g.scene.traverse(o => {
        if (!o.isMesh) return; o.castShadow = true; o.frustumCulled = false;
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of mats) { m.roughness = 0.82; m.metalness = 0; m.envMapIntensity = 0.5; if (m.alphaTest > 0 || m.transparent) { m.transparent = false; m.alphaTest = 0.35; m.alphaToCoverage = true; m.side = THREE.DoubleSide; } }
      });
      models[n] = g.scene; tick();
    }),
    ...ANIM_FILES.map(async n => {
      const g = await loader.loadAsync(`assets/anims/${n}.glb`);
      for (const c of g.animations) {
        c.tracks = c.tracks.filter(t => !/\.scale$/.test(t.name) && (!/\.position$/.test(t.name) || /^Bip01\.position$/.test(t.name)));
        // keep the root's bob but not its travel: movement comes from game code
        for (const t of c.tracks) if (t.name === 'Bip01.position') { const v = t.values, x0 = v[0], z0 = v[2]; for (let i = 0; i < v.length; i += 3) { v[i] = x0; v[i + 2] = z0; } }
        clips[c.name] = c;
        clips[c.name + ':up'] = new THREE.AnimationClip(c.name + ':up', c.duration, c.tracks.filter(t => UPPER.test(t.name)));
        clips[c.name + ':low'] = new THREE.AnimationClip(c.name + ':low', c.duration, c.tracks.filter(t => !UPPER.test(t.name)));
      }
      tick();
    }),
  ]);
}
export const hasClip = n => !!clips[n];

// Friendly animation names -> clips
const A = {
  idle: 'm_idle_neutral_01', idle2: 'm_idle_breathe_01', look: 'm_idle_look_around_01', angry: 'm_idle_angry_01', nervous: 'm_idle_nervous_01',
  walk: 'm_walk_neutral_01', walkCool: 'm_walk_cool_01', stroll: 'm_walk_stroll_01', run: 'm_run_neutral_01', sprint: 'm_run_fast_01', limp: 'm_walk_bruised',
  talk: 'm_gestic_talk_neutral_01', talkAngry: 'm_gestic_talk_angry_01', talkCool: 'm_gestic_talk_cool', talkExcited: 'm_gestic_talk_excited_01',
  listen: 'm_gestic_listen_neutral_01', nod: 'm_gestic_listen_accept_01', deny: 'm_gestic_listen_deny_01', shrug: 'm_gestic_shrug_01', laugh: 'm_gestic_laugh_loud', think: 'm_gestic_thoughtful_01',
  sit: 'm_sit_chair_idle_neutral_01', sitTable: 'm_sit_table_idle_neutral_01', phone: 'm_cell_phone_talk_01', crouch: 'm_crouch_idle', drink: 'm_drink_drinking', wave: 'm_wave_01', knock: 'm_knock_door',
  aim: 'Pistol_Aim_Neutral', gunIdle: 'Pistol_Idle_Loop', shoot: 'Pistol_Shoot', reload: 'Pistol_Reload', jab: 'Punch_Jab', cross: 'Punch_Cross', hook: 'Melee_Hook',
  hit: 'Hit_Chest', hitHead: 'Hit_Head', getup: 'LayToIdle', jump: 'Jump_Loop', drive: 'Driving_Loop', arms: 'Idle_FoldArms_Loop', throw: 'OverhandThrow', fwalk: 'f_walk_neutral_01', fidle: 'f_idle_neutral_01', frun: 'f_run_neutral_01',
};

// Ragdoll skeleton: verlet points at these bones, sticks between them.
const RB = ['Bip01_Pelvis', 'Bip01_Spine2', 'Bip01_Head', 'Bip01_L_UpperArm', 'Bip01_L_Forearm', 'Bip01_L_Hand', 'Bip01_R_UpperArm', 'Bip01_R_Forearm', 'Bip01_R_Hand',
  'Bip01_L_Thigh', 'Bip01_L_Calf', 'Bip01_L_Foot', 'Bip01_R_Thigh', 'Bip01_R_Calf', 'Bip01_R_Foot'];
const [PEL, CHE, HEA, LSH, LEL, LHA, RSH, REL, RHA, LHI, LKN, LFT, RHI, RKN, RFT] = RB.map((_, i) => i);
const STICKS = [[PEL, CHE], [CHE, HEA], [LSH, RSH], [LSH, CHE], [RSH, CHE], [LSH, PEL], [RSH, PEL], [LHI, RHI], [LHI, PEL], [RHI, PEL], [LHI, CHE], [RHI, CHE], [HEA, LSH], [HEA, RSH], [LSH, RHI], [RSH, LHI],
  [LSH, LEL], [LEL, LHA], [RSH, REL], [REL, RHA], [LHI, LKN], [LKN, LFT], [RHI, RKN], [RKN, RFT]];
const DRIVEN = [[HEA, CHE, HEA, 'Bip01_Head'], [LSH, LSH, LEL, 'Bip01_L_UpperArm'], [LEL, LEL, LHA, 'Bip01_L_Forearm'], [RSH, RSH, REL, 'Bip01_R_UpperArm'], [REL, REL, RHA, 'Bip01_R_Forearm'],
  [LHI, LHI, LKN, 'Bip01_L_Thigh'], [LKN, LKN, LFT, 'Bip01_L_Calf'], [RHI, RHI, RKN, 'Bip01_R_Thigh'], [RKN, RKN, RFT, 'Bip01_R_Calf']];
const lensMat = new THREE.MeshStandardMaterial({ color: 0x050506, roughness: 0.08, metalness: 0.7 });
const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), m1 = new THREE.Matrix4(), m2 = new THREE.Matrix4();
const res = {};

export class Body {
  constructor(model) {
    if (!models[model]) throw new Error('unknown character model ' + model);
    this.model = model; this.female = /Female/.test(model);
    this.root = cloneSkinned(models[model]);
    this.mixer = new THREE.AnimationMixer(this.root);
    this.bones = {}; this.rest = [];
    this.root.traverse(o => { if (o.isBone) { this.bones[o.name] = o; this.rest.push([o, o.position.clone(), o.quaternion.clone()]); } });
    this.jaw = this.bones.Bip01_MJaw; this.jawRest = this.jaw ? this.jaw.quaternion.clone() : null;
    this.hand = this.bones.Bip01_R_Hand;
    this.actions = new Map(); this.want = new Map(); this.oneShot = null; this.oneShotT = 0;
    this.rag = null; this.talking = 0; this.prop = null;
    G.scene.add(this.root);
  }
  dispose() {
    G.scene.remove(this.root); this.mixer.stopAllAction(); this.mixer.uncacheRoot(this.root);
    // free what belongs to this one person: the skeleton's bone texture, and the hat, glasses and weapon geometry
    this.root.traverse(o => { if (o.isSkinnedMesh) o.skeleton.dispose(); else if (o.isMesh) { o.geometry.dispose(); if (o.material.userData.own) o.material.dispose(); } });
  }
  place(x, y, z, h) { this.root.position.set(x, y, z); this.root.rotation.set(0, h, 0); }
  // base = full-body loop; upper (optional) overrides the torso and arms.
  pose(base, upper = null, speed = 1) {
    this.want.clear();
    const fem = this.female && { walk: 'fwalk', idle: 'fidle', run: 'frun' }[base];
    const b = A[fem || base] || base;
    if (upper) { this.want.set(b + ':low', speed); this.want.set((A[upper] || upper) + ':up', 1); }
    else this.want.set(b, speed);
  }
  // play a clip once over the upper body (or whole body), e.g. a punch or a shot
  once(name, { full = false, speed = 1 } = {}) {
    const key = (A[name] || name) + (full ? '' : ':up'); const clip = clips[key]; if (!clip) throw new Error('no clip ' + key);
    if (this.oneShot) this.oneShot.stop();
    const a = this.mixer.clipAction(clip); a.reset(); a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; a.timeScale = speed; a.setEffectiveWeight(30); a.play();
    this.oneShot = a; this.oneShotT = clip.duration / speed; this.oneShotFull = full;
    return this.oneShotT;
  }
  update(dt) {
    if (this.rag) { this.stepRagdoll(dt); return; }
    if (this.oneShot) { this.oneShotT -= dt; if (this.oneShotT <= 0.12) { this.oneShot.fadeOut(0.12); this.oneShot = null; } }
    for (const [key, speed] of this.want) {
      let a = this.actions.get(key);
      if (!a) { const clip = clips[key]; if (!clip) throw new Error('no clip ' + key); a = this.mixer.clipAction(clip); a.setEffectiveWeight(0); a.play(); a.w = 0; this.actions.set(key, a); }
      a.timeScale = speed;
    }
    for (const [key, a] of this.actions) {
      const target = this.want.has(key) ? 1 : 0;
      a.w += clamp(target - a.w, -dt * 7, dt * 7); a.setEffectiveWeight(Math.max(a.w, 0.0001));
      if (a.w <= 0 && target === 0) { a.stop(); this.actions.delete(key); }
    }
    this.mixer.update(dt);
    if (this.jaw) { // lip flap while a voice line plays
      if (this.talking > 0) { this.jaw.quaternion.copy(this.jawRest); this.jaw.rotateZ(-(0.5 + 0.5 * Math.sin(G.time * 19 + Math.sin(G.time * 7) * 2)) * 0.16 * this.talking); }
    }
  }
  bonePos(name, out) { return this.bones[name].getWorldPosition(out); }

  // ---------- ragdoll ----------
  ragdoll(ivx, ivy, ivz) {
    if (this.rag) { for (const p of this.rag.pts) { p.px -= ivx * 0.016; p.py -= ivy * 0.016; p.pz -= ivz * 0.016; } this.rag.still = 0; return; }
    this.root.updateWorldMatrix(true, true);
    const pts = RB.map(n => { const p = this.bones[n].getWorldPosition(new THREE.Vector3()); const j = 0.3; return { x: p.x, y: p.y, z: p.z, px: p.x - (ivx + rand(-j, j) * Math.abs(ivx + ivz + 1)) * 0.016, py: p.y - ivy * 0.016, pz: p.z - (ivz + rand(-j, j) * Math.abs(ivx + ivz + 1)) * 0.016 }; });
    const sticks = STICKS.map(([a, b]) => [a, b, Math.hypot(pts[a].x - pts[b].x, pts[a].y - pts[b].y, pts[a].z - pts[b].z)]);
    const rest = DRIVEN.map(([, a, b, name]) => ({ d: new THREE.Vector3(pts[b].x - pts[a].x, pts[b].y - pts[a].y, pts[b].z - pts[a].z).normalize(), q: this.bones[name].getWorldQuaternion(new THREE.Quaternion()) }));
    const pel = this.bones.Bip01_Pelvis;
    this.rag = { pts, sticks, rest, still: 0, t: 0, pelQ: pel.getWorldQuaternion(new THREE.Quaternion()), pelB: this.torsoBasis(pts, new THREE.Matrix4()).clone().invert() };
    this.mixer.stopAllAction(); this.actions.clear(); this.oneShot = null;
  }
  torsoBasis(pts, out) {
    v1.set(pts[CHE].x - pts[PEL].x, pts[CHE].y - pts[PEL].y, pts[CHE].z - pts[PEL].z).normalize();
    v2.set(pts[RHI].x - pts[LHI].x, pts[RHI].y - pts[LHI].y, pts[RHI].z - pts[LHI].z);
    v3.crossVectors(v2, v1).normalize(); v2.crossVectors(v1, v3).normalize();
    return out.makeBasis(v2, v1, v3);
  }
  stepRagdoll(dt) {
    const R = this.rag, pts = R.pts; R.t += dt;
    const steps = 2, h = Math.min(dt, 0.033) / steps; let move = 0;
    for (let s = 0; s < steps; s++) {
      for (const p of pts) {
        let vx = (p.x - p.px) * 0.992, vy = (p.y - p.py) * 0.992 - 22 * h * h, vz = (p.z - p.pz) * 0.992;
        p.px = p.x; p.py = p.y; p.pz = p.z; p.x += vx; p.y += vy; p.z += vz;
        if (p.y < 0.09) { p.y = 0.09; p.px = p.x - vx * 0.55; p.pz = p.z - vz * 0.55; p.py = p.y + vy * 0.2; }
        move += Math.abs(vx) + Math.abs(vy) + Math.abs(vz);
      }
      for (let it = 0; it < 5; it++) for (const [a, b, len] of R.sticks) {
        const A2 = pts[a], B2 = pts[b]; const dx = B2.x - A2.x, dy = B2.y - A2.y, dz = B2.z - A2.z, d = Math.hypot(dx, dy, dz) || 0.0001, k = (d - len) / d * 0.5;
        A2.x += dx * k; A2.y += dy * k; A2.z += dz * k; B2.x -= dx * k; B2.y -= dy * k; B2.z -= dz * k;
      }
      for (const i of [PEL, CHE, HEA]) { const p = pts[i]; if (collideCircle(p.x, p.z, 0.22, res)) { p.x = res.x; p.z = res.z; } }
    }
    R.still = move < 0.02 * steps ? R.still + dt : 0;
    // drive the skeleton from the points
    const pel = this.bones.Bip01_Pelvis, par = pel.parent;
    par.updateWorldMatrix(true, false);
    this.torsoBasis(pts, m1); m2.multiplyMatrices(m1, R.pelB); q1.setFromRotationMatrix(m2).multiply(R.pelQ);
    par.getWorldQuaternion(q2).invert(); pel.quaternion.copy(q2).multiply(q1);
    v1.set(pts[PEL].x, pts[PEL].y, pts[PEL].z); par.worldToLocal(v1); pel.position.copy(v1);
    pel.updateWorldMatrix(false, true);
    DRIVEN.forEach(([, a, b, name], i) => {
      const bone = this.bones[name]; v1.set(pts[b].x - pts[a].x, pts[b].y - pts[a].y, pts[b].z - pts[a].z).normalize();
      q1.setFromUnitVectors(R.rest[i].d, v1).multiply(R.rest[i].q);
      bone.parent.updateWorldMatrix(true, false); bone.parent.getWorldQuaternion(q2).invert(); bone.quaternion.copy(q2).multiply(q1);
    });
  }
  ragCenter(out) { const p = this.rag.pts[PEL]; out.x = p.x; out.y = p.y; out.z = p.z; return out; }
  // leave ragdoll: stand the character up at the pelvis position
  recover() {
    const p = this.rag.pts[PEL], x = p.x, z = p.z; this.rag = null;
    for (const [o, p0, q0] of this.rest) { o.position.copy(p0); o.quaternion.copy(q0); }
    return { x, z };
  }
  // Mob wardrobe: a fedora or flat cap on the head bone, and sunglasses over the eyes.
  wear(look) {
    if (!look) return;
    const head = this.bones.Bip01_Head; this.root.updateWorldMatrix(true, true);
    const hp = head.getWorldPosition(new THREE.Vector3()), rp = this.root.position, eye = this.bones.Bip01_LEye && this.bones.Bip01_LEye.getWorldPosition(new THREE.Vector3());
    const top = eye ? eye.y + 0.122 : hp.y + 0.2; // crown of the head, measured from the eyes
    const felt = c => { const m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.95, envMapIntensity: 0.2 }); m.userData.own = true; return m; };
    const put = (obj, x, y, z) => { obj.position.set(rp.x + x, y, rp.z + z); obj.rotation.y = this.root.rotation.y; G.scene.add(obj); obj.updateWorldMatrix(true, true); head.attach(obj); obj.traverse(o => { if (o.isMesh) o.castShadow = true; }); };
    const fwd = eye ? (eye.z - rp.z - 0.085) / 0.45 : hp.z - rp.z; // centre of the skull, behind the eyes
    if (look.hat === 'fedora') {
      const g = new THREE.Group(), m = felt(look.hatColor ?? 0x2a2a2e);
      const crown = new THREE.Mesh(new THREE.LatheGeometry([[0, 0.118], [0.07, 0.122], [0.092, 0.1], [0.101, 0.0]].map(p => new THREE.Vector2(p[0], p[1])), 20), m);
      const brim = new THREE.Mesh(new THREE.LatheGeometry([[0.098, 0.004], [0.172, 0.014], [0.176, 0.024], [0.172, 0.03], [0.098, 0.012]].map(p => new THREE.Vector2(p[0], p[1])), 24), m);
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.1025, 0.1035, 0.026, 20, 1, true), felt(look.bandColor ?? 0x0c0c0e)); band.position.y = 0.024;
      g.add(crown, brim, band); g.scale.set(0.98, 1.04, 1.15); g.rotation.x = -0.08;
      const holder = new THREE.Group(); holder.add(g); put(holder, 0, top - 0.088, fwd * 0.45);
    } else if (look.hat === 'cap') {
      const g = new THREE.Group(), m = felt(look.hatColor ?? 0x4a4a44);
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.108, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), m); dome.scale.set(1, 0.5, 1.2); dome.position.z = 0.012;
      const peak = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.012, 14, 1, false, -Math.PI / 2, Math.PI), m); peak.position.set(0, 0.006, 0.085); peak.scale.z = 0.75;
      g.add(dome, peak); g.scale.setScalar(1.08); g.rotation.x = 0.1; put(g, 0, top - 0.064, fwd * 0.45);
    }
    const le = this.bones.Bip01_LEye, re = this.bones.Bip01_REye;
    if (look.glasses && le && re) {
      const a = le.getWorldPosition(new THREE.Vector3()), b = re.getWorldPosition(new THREE.Vector3()), g = new THREE.Group();
      const lens = lensMat;
      for (const e of [a, b]) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.054, 0.032, 0.008), lens); l.position.set(e.x - rp.x, e.y, e.z - rp.z + 0.022); g.add(l); }
      const bar = new THREE.Mesh(new THREE.BoxGeometry(Math.abs(a.x - b.x) + 0.05, 0.006, 0.006), lens); bar.position.set((a.x + b.x) / 2 - rp.x, a.y + 0.012, a.z - rp.z + 0.022); g.add(bar);
      for (const sd of [-1, 1]) { const arm = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.006, 0.1), lens); arm.position.set((a.x + b.x) / 2 - rp.x + sd * (Math.abs(a.x - b.x) / 2 + 0.03), a.y + 0.01, a.z - rp.z - 0.03); g.add(arm); }
      const yaw = this.root.rotation.y; this.root.rotation.y = 0; this.root.updateWorldMatrix(true, true); // built facing +z, so measure with the body unrotated
      put(g, 0, 0, 0); this.root.rotation.y = yaw;
    }
  }
  // attach a weapon mesh (or null) to the right hand
  hold(mesh) { if (this.prop) { this.hand.remove(this.prop); this.prop.traverse(o => { if (o.isMesh) o.geometry.dispose(); }); } this.prop = mesh; if (mesh) this.hand.add(mesh); }
}
