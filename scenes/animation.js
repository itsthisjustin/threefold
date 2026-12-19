// The animation-translation fixture: ordinary
// Three.js AnimationClips, translated to native playback.
//
//   bin/threefold tour scenes/animation.js --tour all            # HTML5 build
//   bin/threefold tour scenes/animation.js --target browser      # Three.js itself
//   bin/threefold compare scenes/animation.js --views windmill
//
// - windmill: the head turns ('turn', quaternion track, linear) and the rotor
//   inside it spins ('spin'): an animated object inside an animated parent,
//   with a static frame between them (the nacelle)
// - buoy: bobs on a cubic (smooth) position track ('bob')
// - beacon: pulses on a discrete scale track ('pulse')
// The tours hold the clips at exact times and assert world positions that
// Three.js's own AnimationMixer computes for the same times (poseAt below):
// the native game is checked against Three.js, not against itself.
import * as THREE from 'three';
import { builder } from 'threefold/authoring';

// Materials: plain Three.js, one instance each so meshes that share one batch together.
const MAT = {
  concrete: new THREE.MeshStandardMaterial({ color: 0x8c8c87, roughness: 0.9, metalness: 0 }),
  metalSteel: new THREE.MeshStandardMaterial({ color: 0x9ea1a6, roughness: 0.35, metalness: 0.9 }),
  paintWhite: new THREE.MeshStandardMaterial({ color: 0xe6e6e0, roughness: 0.6, metalness: 0 }),
};

export const id = 'animation_test';
export const description = 'Three.js AnimationClips (quaternion, cubic position, discrete scale; nested) played natively.';
export const autoplay = ['turn', 'spin', 'bob', 'pulse'];
export const views = {
  windmill: { eye: [3.2, 2.6, 4.2], target: [0, 1.9, 0], fov: 45 },
  all: { eye: [5.5, 3.5, 6.5], target: [0.8, 1, 0], fov: 50 },
};

const deg = (d) => THREE.MathUtils.degToRad(d);
const q = (axis, d) => new THREE.Quaternion().setFromAxisAngle(axis, deg(d)).toArray();
const Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);

function clips() {
  const turn = new THREE.AnimationClip('turn', 8, [
    new THREE.QuaternionKeyframeTrack('head.quaternion', [0, 2, 4, 6, 8], [...q(Y, 0), ...q(Y, 40), ...q(Y, 0), ...q(Y, -40), ...q(Y, 0)]),
  ]);
  const spin = new THREE.AnimationClip('spin', 2, [
    new THREE.QuaternionKeyframeTrack('rotor.quaternion', [0, 0.5, 1, 1.5, 2], [...q(Z, 0), ...q(Z, -90), ...q(Z, -180), ...q(Z, -270), ...q(Z, -360)]),
  ]);
  const bob = new THREE.AnimationClip('bob', 3, [
    new THREE.VectorKeyframeTrack('buoy.position', [0, 1, 2, 3], [2.4, 0.0, 0.6, 2.4, 0.18, 0.6, 2.4, -0.05, 0.6, 2.4, 0.0, 0.6], THREE.InterpolateSmooth),
  ]);
  const pulse = new THREE.AnimationClip('pulse', 1.2, [
    new THREE.VectorKeyframeTrack('beacon.scale', [0, 0.4, 0.8], [1, 1, 1, 1.4, 1.4, 1.4, 0.8, 0.8, 0.8], THREE.InterpolateDiscrete),
  ]);
  // non-cyclic, played once by the tours: it must end where it ends, not where it began
  const raise = new THREE.AnimationClip('raise', 1.5, [
    new THREE.VectorKeyframeTrack('flag.position', [0, 1.5], [-1.6, 0.4, 1.2, -1.6, 1.5, 1.2]),
  ]);
  // A short stroke, then a latch whose position changes on its final key.
  const stroke = new THREE.AnimationClip('stroke', .015, [
    new THREE.VectorKeyframeTrack('flag.position', [0, .015], [-1.6, .4, 1.2, -1.6, .95, 1.2]),
  ]);
  const latch = new THREE.AnimationClip('latch', .125, [
    new THREE.VectorKeyframeTrack('flag.position', [0, .125], [-1.6, .95, 1.2, -1.6, 1.5, 1.2], THREE.InterpolateDiscrete),
  ]);
  const cue = new THREE.AnimationClip('cue', .08, []);
  cue.userData = {threefold:{events:[{name:'locked',time:.08}]}};
  return [turn, spin, bob, pulse, raise, stroke, latch, cue];
}

export default function animationTest() {
  const b = builder();
  const ground = MAT.concrete;
  const white = MAT.paintWhite;
  const steel = MAT.metalSteel;
  const red = new THREE.MeshStandardMaterial({ name: 'buoy_red', color: 0xc2352b, roughness: 0.5 });
  const lamp = new THREE.MeshStandardMaterial({ name: 'beacon_amber', color: 0xffb340, roughness: 0.4, emissive: 0x3a2400 });

  b.floor(ground, [-3, -3, 4, 3], 0, 0.1);
  // windmill: static tower; the head turns; the rotor spins inside it
  b.rod(white, [0, 0, 0], [0, 1.8, 0], 0.12, { r2: 0.07, segments: 24 });
  const head = new THREE.Group(); head.name = 'head'; head.position.set(0, 1.9, 0);
  head.userData.threefold = { id: 'head' };
  b.add(head);
  const nacelle = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 0.5), white);
  nacelle.name = 'nacelle'; head.add(nacelle);
  const rotor = new THREE.Group(); rotor.name = 'rotor'; rotor.position.set(0, 0, 0.3);
  rotor.userData.threefold = { id: 'rotor' };
  head.add(rotor);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.1, 16), steel);
  hub.rotation.x = Math.PI / 2; rotor.add(hub);
  for (let i = 0; i < 3; i++) {
    const arm = new THREE.Group(); arm.rotation.z = deg(i * 120); rotor.add(arm);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.9, 0.02), white);
    blade.position.set(0, 0.5, 0); arm.add(blade);
  }
  // a marker at the tip of the first blade: its world position shows both rotations
  const tip = new THREE.Group(); tip.name = 'tip'; tip.position.set(0, 0.95, 0);
  tip.userData.threefold = { id: 'tip', motion: 'independent' };
  rotor.add(tip);
  tip.add(new THREE.Mesh(new THREE.SphereGeometry(0.03, 12, 8), red));

  const buoy = new THREE.Group(); buoy.name = 'buoy'; buoy.position.set(2.4, 0, 0.6);
  buoy.userData.threefold = { id: 'buoy' };
  buoy.add(Object.assign(new THREE.Mesh(new THREE.SphereGeometry(0.25, 24, 16), red), { name: 'buoy_ball' }));
  buoy.children[0].position.y = 0.25;
  b.add(buoy);

  const beacon = new THREE.Group(); beacon.name = 'beacon'; beacon.position.set(2.4, 0.6, -1.2);
  beacon.userData.threefold = { id: 'beacon' };
  beacon.add(new THREE.Mesh(new THREE.SphereGeometry(0.15, 20, 14), lamp));
  b.add(beacon);
  b.rod(steel, [2.4, 0, -1.2], [2.4, 0.45, -1.2], 0.03);

  // a flag on a pole, raised once ('raise')
  b.rod(steel, [-1.6, 0, 1.15], [-1.6, 1.8, 1.15], 0.025);
  const flag = new THREE.Group(); flag.name = 'flag'; flag.position.set(-1.6, 0.4, 1.2);
  flag.userData.threefold = { id: 'flag' };
  const cloth = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.3, 0.01), red); cloth.position.set(0.27, 0, 0);
  flag.add(cloth);
  b.add(flag);

  b.add(new THREE.HemisphereLight(0xdfe8f5, 0x6f6a62, 1.1));
  const sun = new THREE.DirectionalLight(0xfff2e0, 2.2);
  sun.position.set(-3, 8, 4);
  b.add(sun);
  b.root.animations = clips();
  return b.root;
}

// --- the reference: what Three.js says the world positions are at time t ---
// As Three.js plays it: one mixer per clip, advanced to its time. (A paused
// action whose .time is set directly skips the looping end conditions of
// smooth tracks and gives a different curve near the end; that is not what
// a player sees.)
const r4 = (v) => Math.round(v * 1e4) / 1e4;
function poseAt(times, ids) {
  const root = animationTest();
  for (const clip of root.animations) {
    const mixer = new THREE.AnimationMixer(root);
    mixer.clipAction(clip).play();
    mixer.setTime(times[clip.name] ?? 0);
  }
  root.updateMatrixWorld(true);
  const out = {};
  for (const id of ids) out[id] = { position: root.getObjectByName(id).getWorldPosition(new THREE.Vector3()).toArray().map(r4) };
  return out;
}

const OBJECTS = ['head', 'rotor', 'tip', 'buoy', 'beacon'];
function seekAll(times) {
  return ['turn', 'spin', 'bob', 'pulse'].map((clip) => ({ animation: { clip, time: times[clip] } }));
}
const T1 = { turn: 1.3, spin: 0.37, bob: 1.55, pulse: 0.5 };
const T2 = { turn: 5.1, spin: 1.81, bob: 2.7, pulse: 1.0 };

export const tours = {
  // exact times on every clip: positions match Three.js within 1 mm
  seek: [
    ...seekAll(T1),
    { assert: { objects: poseAt(T1, OBJECTS) } },
    { view: 'windmill' },
    { screenshot: 't1' },
    ...seekAll(T2),
    { assert: { objects: poseAt(T2, OBJECTS) } },
    { screenshot: 't2' },
  ],
  // autoplay loops: the clips advance and keep playing
  play: [
    { wait: 1.0 },
    { assert: { animations: { turn: { playing: true, loop: true }, spin: { playing: true, loop: true } } } },
    { animation: { clip: 'spin', stop: true } },
    { assert: { animations: { spin: { playing: false } } } },
  ],
  // a clip played once ends with animation_finished, held at its last pose
  once: [
    { assert: { objects: { flag: { position: [-1.6, 0.4, 1.2] } } } },
    { animation: { clip: 'raise', loop: false } },
    { wait: 2.2 },
    { assert: { animations: { raise: { playing: false } }, events: [{ type: 'animation_finished', clip: 'raise' }], objects: { flag: { position: [-1.6, 1.5, 1.2] } }, counts: { animation_finished: 1 } } },
  ],
  timing: [
    { animation: { clip:'stroke', loop:false } }, { wait:.13 },
    { assert: { objects:{ flag:{ position:[-1.6,.95,1.2] } }, animations:{ stroke:{playing:false} } } },
    { animation: { clip:'latch', loop:false } }, { wait:.23 },
    { assert: { objects:{ flag:{ position:[-1.6,1.5,1.2] } }, animations:{ latch:{playing:false} } } },
    { animation: { clip:'cue', loop:false } }, { wait:.18 },
    { assert: { events:[
      {type:'animation_finished',clip:'stroke'}, {type:'animation_finished',clip:'latch'},
      {type:'animation_event',clip:'cue',event:'locked'}, {type:'animation_finished',clip:'cue'},
    ], counts:{ animation_finished:3, animation_event:1 } } },
  ],
  // reset: rest pose, autoplay again
  reset: [
    ...seekAll(T1),
    { reset: true },
    { assert: { animations: { turn: { playing: true }, spin: { playing: true } } } },
  ],
};
