// Inspection drone: the articulation reference asset.
// A rig of named rigid joints: a body, four folding arms each carrying an
// independent rotor, and a two-axis gimbal (yaw, then pitch) holding a camera
// and a searchlight. Four baked clips:
//
//   idle    (2 s, loops)    the body hovers, the rotors spin (alternate directions)
//   sweep   (4 s, loops)    the gimbal pans left and right, tilting on the way
//   deploy  (1.2 s, once)   arms unfold from stowed, the gimbal lowers; events
//                           `arms_locked`, `gimbal_ready`
//   retract (1.0 s, once)   the reverse motion with its own timing; event `stowed`
//
// The searchlight is a SpotLight inside the pitch joint: the beam follows the
// gimbal's transform (one authoritative source), natively too.
// Anchors (userData.threefold.anchors) name the lens, the emitter and the
// payload hook. Geometry merges only within a joint: the body, each arm, each
// rotor and each gimbal stage are separate batches; nothing else is.
//
//   threefold render machines.drone --views all
//   threefold compare scenes/drone.js --tour poses
//
// Origin: on the floor under the body, front +Z (the camera looks along +Z).

import * as THREE from 'three';
import { builder, meta, rig } from 'threefold/authoring';

// Materials: plain Three.js, one instance each so meshes that share one batch together.
const MAT = {
  metalBrushedSteel: new THREE.MeshStandardMaterial({ color: 0x94969c, roughness: 0.5, metalness: 0.85 }),
  plasticBlack: new THREE.MeshStandardMaterial({ color: 0x141417, roughness: 0.5, metalness: 0 }),
  plasticWhite: new THREE.MeshStandardMaterial({ color: 0xd9d9d9, roughness: 0.45, metalness: 0 }),
  rubber: new THREE.MeshStandardMaterial({ color: 0x1f1f1f, roughness: 0.9, metalness: 0 }),
};

export const id = 'machines.drone';
export const description = 'Inspection drone rig: body, four folding arms with independent rotors, yaw/pitch gimbal with camera and searchlight; idle, sweep, deploy and retract clips.';
export const params = {
  height: { type: 'number', default: 0.55, min: 0.12, max: 3, description: 'Hover height of the body above the origin (m).' },
  light: { type: 'number', default: 18, min: 0, max: 200, description: 'Searchlight intensity (candela); 0 = no light.' },
  id: { type: 'string', default: 'drone', description: 'Rig id: joint ids are <id>_<joint>.' },
};
export const views = {
  detail: { eye: [0.42, 0.78, 0.62], target: [0, 0.5, 0], fov: 40 },
  gimbal: { eye: [0.16, 0.46, 0.42], target: [0, 0.49, 0.1], fov: 35 },
};
export const autoplay = ['idle', 'sweep'];

const ARM = 0.19;            // body centre to rotor axis
const SPLAY = 45;            // deployed arm angle from the forward axis (deg)
const STOW = 40;             // stowed: front arms fold forward, back arms backward, by this much (deg)
const REVS = 3;              // rotor revolutions per idle cycle (the clip must loop seamlessly)

export default function drone({ height = 0.55, light = 18, id = 'drone' } = {}) {
  const r = rig({ id });
  const shell = MAT.plasticWhite;
  const dark = MAT.plasticBlack;
  const metal = MAT.metalBrushedSteel;
  const rubber = MAT.rubber;
  const lensMat = new THREE.MeshStandardMaterial({ name: 'drone_lens', color: 0x0b0d12, roughness: 0.08, metalness: 0.2 });
  const lampMat = new THREE.MeshStandardMaterial({ name: 'drone_lamp', color: 0xfff4d8, emissive: 0xfff0c8, emissiveIntensity: 2, roughness: 0.3 });

  // a builder per joint: its geometry is drawn in the joint's own frame
  const part = (joint, fn) => { const b = builder(); fn(b); joint.add(b.root); return b; };

  const body = r.joint('body', { position: [0, height, 0] });
  meta(body, { collision: { type: 'bounds' }, anchors: { payload: { position: [0, -0.06, 0], normal: [0, -1, 0] } } });
  part(body, (b) => {
    b.box(shell, [0, 0, 0], 0.16, 0.055, 0.2, { bevel: 0.012, name: 'hull' });
    b.box(dark, [0, 0.033, -0.01], 0.11, 0.012, 0.13, { bevel: 0.004, name: 'battery' });
    b.box(dark, [0, -0.031, 0.06], 0.05, 0.008, 0.05, { bevel: 0.003, name: 'gimbal_plate' });
    // skids: two rails on struts
    for (const s of [-1, 1]) {
      b.rod(dark, [s * 0.06, -0.028, 0.05], [s * 0.075, -0.09, 0.06], 0.004, { segments: 8, name: 'strut' });
      b.rod(dark, [s * 0.06, -0.028, -0.05], [s * 0.075, -0.09, -0.06], 0.004, { segments: 8, name: 'strut' });
      b.rod(rubber, [s * 0.075, -0.09, -0.09], [s * 0.075, -0.09, 0.09], 0.0055, { segments: 10, name: 'skid' });
    }
    // status LEDs at the back
    for (const s of [-1, 1]) b.box(lampMat, [s * 0.04, 0, -0.1], 0.012, 0.006, 0.004, { name: 'led', shadow: false });
  });
  const arms = [], rotors = [], fold = new Map(), spin = new Map();   // the clips' bookkeeping (not metadata)
  [['fl', 1, 1], ['fr', -1, 1], ['bl', 1, -1], ['br', -1, -1]].forEach(([k, sx, sz], i) => {
    const yaw = Math.atan2(sx, sz) * 180 / Math.PI;       // the arm's direction about Y (45, -45, 135, -135)
    const arm = r.joint(`arm_${k}`, { parent: body, position: [sx * 0.07, 0.008, sz * 0.08], rotation: [0, THREE.MathUtils.degToRad(yaw), 0] });
    fold.set(arm, { yaw, dir: -sx * sz });   // fold direction: towards the nose (front) or the tail (back)
    part(arm, (b) => {
      b.box(dark, [0, 0, ARM / 2 - 0.02], 0.016, 0.014, ARM - 0.02, { bevel: 0.004, name: 'arm' });
      b.rod(metal, [0, 0, 0.012], [0, -0.008, 0.012], 0.011, { segments: 16, name: 'hinge' });
      b.rod(metal, [0, -0.012, ARM - 0.04], [0, 0.018, ARM - 0.04], 0.013, { segments: 20, name: 'motor' });
    });
    const rotor = r.joint(`rotor_${k}`, { parent: arm, position: [0, 0.022, ARM - 0.04] });
    spin.set(rotor, i % 2 ? -1 : 1);
    part(rotor, (b) => {
      b.rod(metal, [0, -0.002, 0], [0, 0.008, 0], 0.006, { segments: 12, name: 'hub' });
      for (const s of [-1, 1]) b.box(dark, [s * 0.055, 0.003, 0], 0.1, 0.0025, 0.014, { rotation: [s * 8, 0, 0], name: 'blade' });
    });
    arms.push(arm); rotors.push(rotor);
  });

  // gimbal: yaw ring under the front of the body, pitch cradle in it, camera and lamp in the cradle
  const yawJ = r.joint('gimbal_yaw', { parent: body, position: [0, -0.04, 0.06] });
  part(yawJ, (b) => {
    b.rod(metal, [0, 0.005, 0], [0, -0.012, 0], 0.016, { segments: 20, name: 'yaw_ring' });
    for (const s of [-1, 1]) b.box(metal, [s * 0.026, -0.03, 0], 0.005, 0.04, 0.012, { bevel: 0.0015, name: 'fork' });
  });
  const pitchJ = r.joint('gimbal_pitch', { parent: yawJ, position: [0, -0.042, 0] });
  meta(pitchJ, { anchors: { lens: { position: [0, 0, 0.034], normal: [0, 0, 1] }, emitter: { position: [0, 0.019, 0.03], normal: [0, 0, 1] } } });
  part(pitchJ, (b) => {
    b.box(dark, [0, 0, 0], 0.044, 0.03, 0.05, { bevel: 0.006, name: 'camera' });
    b.rod(dark, [0, 0, 0.025], [0, 0, 0.032], 0.011, { segments: 20, name: 'lens_barrel' });
    b.rod(lensMat, [0, 0, 0.032], [0, 0, 0.034], 0.009, { segments: 20, name: 'lens' });
    b.box(lampMat, [0, 0.019, 0.026], 0.024, 0.008, 0.006, { name: 'lamp', shadow: false });
    for (const s of [-1, 1]) b.rod(metal, [s * 0.022, 0, 0], [s * 0.026, 0, 0], 0.005, { segments: 10, name: 'trunnion' });
  });
  if (light > 0) {
    const beam = new THREE.SpotLight(0xfff2dc, light, 6, THREE.MathUtils.degToRad(18), 0.35);
    beam.name = `${id}_searchlight`;
    beam.position.set(0, 0.019, 0.03);
    beam.target.position.set(0, 0.019, 1);
    pitchJ.add(beam, beam.target);
  }

  // --- clips (the authored pose above is the rest pose: deployed, level) ---
  const tau = Math.PI * 2;
  const setArm = (arm, f) => { const a = fold.get(arm); arm.rotation.y = THREE.MathUtils.degToRad(a.yaw + a.dir * f * STOW); };
  const ease = (u) => u * u * (3 - 2 * u);

  r.bake('idle', 2, (t) => {
    body.position.y = height + 0.015 * Math.sin(tau * t / 2);
    body.rotation.z = 0.02 * Math.sin(tau * t / 2 + 1);
    rotors.forEach((rt) => { rt.rotation.y = spin.get(rt) * tau * REVS * t / 2; });
  });
  r.bake('sweep', 4, (t) => {
    yawJ.rotation.y = THREE.MathUtils.degToRad(60) * Math.sin(tau * t / 4);
    pitchJ.rotation.x = THREE.MathUtils.degToRad(12) + THREE.MathUtils.degToRad(10) * Math.sin(tau * t / 2);
  });
  r.bake('deploy', 1.2, (t) => {
    const u = t / 1.2;
    const a = ease(Math.min(1, u / 0.8));                 // arms: 0 .. 0.96 s
    arms.forEach((arm) => setArm(arm, 1 - a));
    pitchJ.rotation.x = THREE.MathUtils.degToRad(-80) * (1 - ease(Math.max(0, (u - 0.5) / 0.5)));   // gimbal: 0.6 .. 1.2 s
  }, { loop: false, events: [{ time: 0.96, name: 'arms_locked' }, { time: 1.2, name: 'gimbal_ready' }] });
  r.bake('retract', 1.0, (t) => {
    const u = t / 1.0;
    pitchJ.rotation.x = THREE.MathUtils.degToRad(-80) * ease(Math.min(1, u / 0.4));                 // gimbal first: 0 .. 0.4 s
    arms.forEach((arm) => setArm(arm, ease(Math.max(0, (u - 0.3) / 0.7))));                       // then arms: 0.3 .. 1.0 s
  }, { loop: false, events: [{ time: 1.0, name: 'stowed' }] });

  return r.root;
}
