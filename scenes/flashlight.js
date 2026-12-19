// The first-person flashlight (assets/equipment/flashlight.js) held as a
// viewmodel in a dark storeroom: the viewmodel fixture.
//
// The held flashlight is a group marked `viewmodel` whose frame is camera
// space (what Three.js expresses as an object parented to the camera): every
// frame it is placed at the player's eye, drawn after the world with the depth
// cleared and its own field of view and near plane. Its beam is the asset's
// SpotLight at the emitter, so the light comes from the flashlight's lens,
// moves with the raise/lower/inspect clips, and F switches it
// (player.flashlight.light).
//
// Views with `viewmodel: true` show it from an inspection camera on both
// targets (`compare`): `held` in the room, `wall` with the camera 12 cm from a
// wall, where the flashlight would be inside the wall without its own depth.
// Tours check that the model and its beam sit where Three.js puts a child of
// the camera, the clips and their events, the switch, and the player walking
// with it.
//
//   bin/threefold compare scenes/flashlight.js --views held,wall,room --max-changed 0.005
//   bin/threefold tour scenes/flashlight.js --tour all
import * as THREE from 'three';
import { builder, meta } from 'threefold/authoring';
import flashlight from '../assets/equipment/flashlight.js';

// Materials: plain Three.js, one instance each so meshes that share one batch together.
const MAT = {
  concrete: new THREE.MeshStandardMaterial({ color: 0x8c8c87, roughness: 0.9, metalness: 0 }),
  plasterWhite: new THREE.MeshStandardMaterial({ color: 0xdedbd4, roughness: 0.85, metalness: 0 }),
  woodPine: new THREE.MeshStandardMaterial({ color: 0xc2996b, roughness: 0.75, metalness: 0 }),
};

export const id = 'flashlight_test';
export const description = 'First-person flashlight viewmodel: camera-relative, own projection and depth, beam from the emitter, clips.';

// where the hand holds it, in camera space (-Z forward, +Y up, +X right)
export const HOLD = { position: [0.13, -0.15, -0.3], rotation: [0.03, Math.PI + 0.035, 0], fov: 55, near: 0.01 };

export const views = {
  held: { eye: [0.4, 1.55, 1.6], target: [-0.3, 1.0, -1.4], fov: 70, viewmodel: true },
  wall: { eye: [1.3, 1.5, -1.82], target: [1.3, 1.45, -3], fov: 70, viewmodel: true },
  room: { eye: [2.2, 2.1, 2.3], target: [0, 0.6, -0.6], fov: 60 },
};
export const player = {
  spawn: { position: [0.4, 0.01, 1.6], yaw: 0 },
  fov: 70,
  flashlight: { light: 'flashlight_beam', on: true },
};

export default function storeroom() {
  const b = builder();
  const plaster = MAT.plasterWhite;
  const concrete = MAT.concrete;
  const wood = MAT.woodPine;
  b.floor(concrete, [-2.5, -2.5, 2.5, 2.5], 0, 0.1);
  b.wall(plaster, [-2.5, -2.5], [2.5, -2.5], 2.6, 0.12);
  b.wall(plaster, [-2.5, -2.5], [-2.5, 2.5], 2.6, 0.12);
  b.wall(plaster, [2.5, -2.5], [2.5, 2.5], 2.6, 0.12);
  // shelving and crates for the beam to fall on
  b.box(wood, [-1.2, 0.9, -2.1], 1.6, 0.04, 0.5, { bevel: 0.004, solid: true });
  for (const x of [-1.95, -0.45]) b.box(wood, [x, 0.6, -2.1], 0.05, 1.2, 0.5, { bevel: 0.004, solid: true });
  b.box(wood, [-1.2, 0.3, -2.1], 1.6, 0.04, 0.5, { bevel: 0.004, solid: true });
  b.box(wood, [0.9, 0.25, -1.6], 0.6, 0.5, 0.5, { bevel: 0.008, solid: true, name: 'crate' });
  b.box(wood, [1.4, 0.2, -0.9], 0.45, 0.4, 0.45, { rotation: [0, 25, 0], bevel: 0.008, solid: true, name: 'crate' });
  // almost dark: a little sky through a high window, nothing else
  b.add(new THREE.HemisphereLight(0x8090a8, 0x201c18, 0.22));
  const moon = new THREE.DirectionalLight(0x9aaccc, 0.25); moon.position.set(-3, 6, 4); b.add(moon);

  // the held flashlight: a viewmodel group in camera space
  const held = new THREE.Group();
  held.name = 'held';
  meta(held, { id: 'held', viewmodel: { fov: HOLD.fov, near: HOLD.near } });
  const torch = flashlight({ light: 30, angle: 20, id: 'flashlight' });
  torch.position.fromArray(HOLD.position);
  torch.position.y -= 0.023;   // the asset's origin is under its axis
  torch.rotation.set(...HOLD.rotation);
  held.add(torch);
  // the clips are the flashlight's (raise, lower, inspect, click)
  b.root.animations = torch.animations;
  b.root.add(held);
  return b.root;
}

// --- the reference: where Three.js puts a child of a camera ---
const r4 = (v) => Math.round(v * 1e4) / 1e4;
function heldAt(eye, target, clips = {}) {
  const root = storeroom();
  const cam = new THREE.PerspectiveCamera();
  cam.position.fromArray(eye); cam.lookAt(new THREE.Vector3(...target)); cam.updateMatrixWorld(true);
  const held = root.getObjectByName('held');
  cam.matrixWorld.decompose(held.position, held.quaternion, held.scale);
  for (const clip of root.animations) {
    if (clips[clip.name] === undefined) continue;
    const mixer = new THREE.AnimationMixer(root);
    mixer.clipAction(clip).play();
    mixer.setTime(Math.min(clips[clip.name], clip.duration - 1e-7));
  }
  root.updateMatrixWorld(true);
  const at = (o) => o.getWorldPosition(new THREE.Vector3()).toArray().map(r4);
  const beam = root.getObjectByName('flashlight_beam');
  const dir = beam.target.getWorldPosition(new THREE.Vector3()).sub(beam.getWorldPosition(new THREE.Vector3())).normalize().toArray().map(r4);
  return { objects: { held: { position: at(held) }, flashlight_grip: { position: at(root.getObjectByName('grip')) } }, beam: { position: at(beam), direction: dir } };
}
const CAM = { eye: [0.4, 1.55, 1.6], target: [-0.3, 1.0, -1.4] };
const camera = { camera: { ...CAM, fov: 70, viewmodel: true } };
const REST = heldAt(CAM.eye, CAM.target);
const LOWERED = heldAt(CAM.eye, CAM.target, { lower: 0.4 });
const INSPECT = heldAt(CAM.eye, CAM.target, { inspect: 1.2 });

export const tours = {
  // held at an inspection camera: the model and its beam are where Three.js puts a child of the camera
  held: [
    camera,
    { wait: 0.1 },
    { assert: { objects: REST.objects, lights: { flashlight_beam: { intensity: 30, position: REST.beam.position, direction: REST.beam.direction } } } },
    { screenshot: 'held' },
    { animation: { clip: 'inspect', time: 1.2 } },
    { wait: 0.1 },
    { assert: { objects: INSPECT.objects, lights: { flashlight_beam: { position: INSPECT.beam.position, direction: INSPECT.beam.direction } } } },
    { screenshot: 'inspect' },
  ],
  // the clips at gameplay speed: lower, raise, click; their events in order
  clips: [
    camera,
    { animation: { clip: 'lower', loop: false } },
    { wait: 0.6 },
    { assert: { objects: LOWERED.objects, lights: { flashlight_beam: { position: LOWERED.beam.position } } } },
    { animation: { clip: 'raise', loop: false } },
    { wait: 0.7 },
    { animation: { clip: 'click', loop: false } },
    { wait: 0.4 },
    { assert: {
      objects: REST.objects,
      events: [{ type: 'animation_event', clip: 'lower', event: 'lowered' }, { type: 'animation_event', clip: 'raise', event: 'ready' }, { type: 'animation_event', clip: 'click', event: 'click' }],
      counts: { animation_event: 3, animation_finished: 3 },
    } },
  ],
  // F (the flashlight) switches the beam in the model; reset restores it
  switch: [
    camera,
    { assert: { lights: { flashlight_beam: { intensity: 30 } } } },
    { flashlight: false },
    { wait: 0.1 },
    { assert: { lights: { flashlight_beam: { intensity: 0 } } } },
    { screenshot: 'off' },
    { reset: true },
    camera,
    { wait: 0.1 },
    { assert: { lights: { flashlight_beam: { intensity: 30 } } } },
  ],
  // the player carries it: walk, look; it stays at the eye, the beam ahead
  carried: [
    { walk: [0.4, -0.2] },
    { look: { yaw: 25, pitch: -10 } },
    { wait: 0.1 },
    { assert: { player: { x_min: 0.2, x_max: 0.6, z_min: -0.4, z_max: 0.0 } } },
    { screenshot: 'carried' },
  ],
};
