// The inspection drone (assets/machines/drone.js) in a dim hangar: the
// articulation fixture.
//
// Tours hold the clips at exact times on both targets and assert the world
// positions of the joints and of two markers (the lens tip: where the gimbal
// points; a blade tip: the rotor's angle) against Three.js's own
// AnimationMixer; they play deploy and retract at gameplay speed, check the
// clip events in order, reverse a clip, and reset. The searchlight is inside
// the gimbal's pitch joint, so its pool on the floor moves with the camera:
// `compare --tour poses` checks that against Three.js.
//
//   bin/threefold tour scenes/drone.js --tour all
//   bin/threefold compare scenes/drone.js --tour poses --max-changed 0.02
import * as THREE from 'three';
import { meta } from 'threefold/authoring';
import drone from '../assets/machines/drone.js';

export const id = 'drone_test';
export const description = 'Inspection drone rig: idle, sweep, deploy and retract clips, gimbal-mounted searchlight.';
export const views = {
  hangar: { eye: [1.7, 1.25, 2.3], target: [0, 0.45, 0.3], fov: 50 },
  close: { eye: [0.55, 0.72, 0.75], target: [0, 0.5, 0.05], fov: 40 },
  floor: { eye: [0.01, 3.2, 1.2], target: [0, 0, 0.9], fov: 55 },
};
export const autoplay = ['idle', 'sweep'];

export default function droneScene() {
  const root = drone({ height: 0.55, light: 22 });
  // markers: tiny independent objects whose world positions show orientation
  const marker = (parent, id, pos) => { const g = new THREE.Group(); g.name = id; g.position.fromArray(pos); meta(g, { id, motion: 'independent' }); root.getObjectByName(parent).add(g); };
  marker('gimbal_pitch', 'lens_tip', [0, 0, 0.034]);
  marker('rotor_fl', 'blade_tip', [0.105, 0.003, 0]);
  marker('arm_br', 'arm_tip', [0, 0, 0.15]);

  const concrete = new THREE.MeshStandardMaterial({ color: 0x7d7a74, roughness: 0.92 });
  const floor = new THREE.Mesh(new THREE.BoxGeometry(6, 0.04, 6), concrete); floor.position.y = -0.02;
  const wall = new THREE.Mesh(new THREE.BoxGeometry(6, 2.4, 0.08), concrete); wall.position.set(0, 1.2, -1.6);
  // dim fill, so the searchlight's pool reads on the floor
  const sun = new THREE.DirectionalLight(0xdfe6ff, 0.35); sun.position.set(-2, 5, 3);
  root.add(floor, wall, sun, new THREE.HemisphereLight(0xb8c4d8, 0x3a3630, 0.35));
  return root;
}

// --- the reference: what Three.js says the world positions are at time t ---
const r4 = (v) => Math.round(v * 1e4) / 1e4;
const OBJECTS = { drone_body: 'body', drone_gimbal_pitch: 'gimbal_pitch', drone_rotor_fl: 'rotor_fl', drone_arm_br: 'arm_br', lens_tip: 'lens_tip', blade_tip: 'blade_tip', arm_tip: 'arm_tip' };
function poseAt(times) {
  const root = droneScene();
  // as the runtime applies them: in clip order, a later clip's tracks win;
  // the end of a clip is just before its duration (a looping action wraps t = duration to 0)
  for (const clip of root.animations) {
    if (times[clip.name] === undefined) continue;
    const mixer = new THREE.AnimationMixer(root);
    mixer.clipAction(clip).play();
    mixer.setTime(Math.min(times[clip.name], clip.duration - 1e-7));
  }
  root.updateMatrixWorld(true);
  const out = {};
  for (const [id, name] of Object.entries(OBJECTS)) out[id] = { position: root.getObjectByName(name).getWorldPosition(new THREE.Vector3()).toArray().map(r4) };
  return out;
}
// holding a clip pauses it; the loops are held at 0 under every other pose, so nothing drifts
const BASE = { idle: 0, sweep: 0 };
const hold = (times) => Object.entries(times).map(([clip, time]) => ({ animation: { clip, time } }));
const T1 = { idle: 0.37, sweep: 0.9 };
const T2 = { idle: 1.61, sweep: 2.85 };
const STOWED = { ...BASE, deploy: 0 };
const HALF = { ...BASE, deploy: 0.55 };
const DEPLOYED = { ...BASE, deploy: 1.2 };
const RETRACTED = { ...BASE, retract: 1.0 };

export const tours = {
  // exact times: idle + sweep, then deploy stowed and halfway (both targets; compare --tour poses)
  poses: [
    ...hold(T1),
    { assert: { objects: poseAt(T1) } },
    { view: 'close' }, { screenshot: 't1_close' },
    { view: 'floor' }, { screenshot: 't1_floor' },
    ...hold(T2),
    { assert: { objects: poseAt(T2) } },
    { view: 'floor' }, { screenshot: 't2_floor' },
    ...hold(STOWED),
    { assert: { objects: poseAt(STOWED) } },
    { view: 'hangar' }, { screenshot: 'stowed' },
    ...hold(HALF),
    { assert: { objects: poseAt(HALF) } },
    { screenshot: 'half_deployed' },
  ],
  // deploy at gameplay speed: its events in order, once each, then the deployed pose
  deploy: [
    ...hold(BASE),
    { animation: { clip: 'deploy', loop: false } },
    { wait: 1.5 },
    { assert: {
      animations: { deploy: { playing: false } },
      events: [{ type: 'animation_event', clip: 'deploy', event: 'arms_locked' }, { type: 'animation_event', clip: 'deploy', event: 'gimbal_ready' }, { type: 'animation_finished', clip: 'deploy' }],
      counts: { animation_event: 2, animation_finished: 1 },
      objects: poseAt(DEPLOYED),
    } },
  ],
  // retract stows the arms; deploy played backwards (speed -1) runs from its end to its start,
  // crossing its events in reverse order, and ends stowed as well
  retract: [
    ...hold(BASE),
    { animation: { clip: 'retract', loop: false } },
    { wait: 1.3 },
    { assert: { events: [{ type: 'animation_event', clip: 'retract', event: 'stowed' }, { type: 'animation_finished', clip: 'retract' }], objects: poseAt(RETRACTED) } },
    { animation: { clip: 'deploy', loop: false, speed: -1 } },
    { wait: 1.5 },
    { assert: {
      animations: { deploy: { playing: false } },
      events: [{ type: 'animation_event', clip: 'deploy', event: 'gimbal_ready' }, { type: 'animation_event', clip: 'deploy', event: 'arms_locked' }, { type: 'animation_finished', clip: 'deploy', reversed: true }],
      objects: poseAt(STOWED),
    } },
  ],
  // the loops keep playing; reset puts everything back at rest and autoplays again
  reset: [
    { wait: 0.8 },
    { assert: { animations: { idle: { playing: true, loop: true }, sweep: { playing: true, loop: true } } } },
    ...hold({ deploy: 0.3 }),
    { reset: true },
    { assert: { animations: { idle: { playing: true }, sweep: { playing: true } } } },
    ...hold(BASE),
    { assert: { objects: poseAt(BASE) } },
  ],
};
