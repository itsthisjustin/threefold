// The glTF-input fixture: files loaded with
// Three.js's own GLTFLoader, in the compiler (Node) and the browser preview.
//
//   bin/threefold compare scenes/gltf.js            # textures, hierarchy, materials
//   bin/threefold tour scenes/gltf.js --tour all    # the file's animation clips, natively
//
// models/crate.glb: binary glTF, embedded PNG, a lid on a hinge node, clips
//   'open' (rotation, LINEAR) and 'wobble' (translation, STEP)
// models/sign.gltf: JSON glTF, external .bin and JPEG, a rotated root node
// Both are written by models/make_gltf.mjs.
import * as THREE from 'three';
import { builder, loadGLTF } from 'threefold/authoring';

// Materials: plain Three.js, one instance each so meshes that share one batch together.
const MAT = {
  concrete: new THREE.MeshStandardMaterial({ color: 0x8c8c87, roughness: 0.9, metalness: 0 }),
};

export const id = 'gltf_test';
export const description = 'glTF/GLB input: embedded PNG, external JPEG and buffers, node hierarchy, animation clips.';
export const views = {
  crate: { eye: [0.9, 1.0, 1.4], target: [0, 0.3, 0], fov: 40 },
  sign: { eye: [1.6, 1.4, 2.4], target: [1.3, 1.0, 0], fov: 40 },
  both: { eye: [1.8, 1.6, 3.2], target: [0.6, 0.6, 0], fov: 45 },
};

async function load() {
  const crate = await loadGLTF(new URL('./models/crate.glb', import.meta.url));
  const sign = await loadGLTF(new URL('./models/sign.gltf', import.meta.url));
  return { crate, sign };
}

export default async function gltfTest() {
  const { crate, sign } = await load();
  const b = builder();
  b.floor(MAT.concrete, [-2, -2, 3, 2], 0, 0.1);
  // ids for the parts the tours check (any Three.js object can carry metadata)
  crate.scene.getObjectByName('crate_hinge').userData.threefold = { id: 'crate_hinge' };
  crate.scene.getObjectByName('crate_body').userData.threefold = { id: 'crate_body' };
  // the lid moves with the hinge's rotation: its world position shows the angle
  crate.scene.getObjectByName('crate_lid').userData.threefold = { id: 'crate_lid', motion: 'independent' };
  b.add(crate.scene);
  sign.scene.position.set(1.3, 0, -0.2);
  b.add(sign.scene);
  b.add(new THREE.HemisphereLight(0xdfe8f5, 0x6f6a62, 1.0));
  const sun = new THREE.DirectionalLight(0xfff2e0, 2.2);
  sun.position.set(2, 6, 4);
  b.add(sun);
  b.root.animations = [...crate.animations];
  return b.root;
}

// --- the reference: Three.js's own pose for the glTF clips at time t ---
const r4 = (v) => Math.round(v * 1e4) / 1e4;
async function poseAt(times) {
  const root = await gltfTest();
  for (const clip of root.animations) {
    if (times[clip.name] === undefined) continue;
    const mixer = new THREE.AnimationMixer(root);
    mixer.clipAction(clip).play();
    mixer.setTime(times[clip.name]);
  }
  root.updateMatrixWorld(true);
  const out = {};
  for (const id of ['crate_hinge', 'crate_body', 'crate_lid']) out[id] = { position: root.getObjectByName(id).getWorldPosition(new THREE.Vector3()).toArray().map(r4) };
  return { objects: out };
}

const OPEN = await poseAt({ open: 1 - 1e-9, wobble: 0.3 });

export const tours = {
  // the hinge is the clip's target; the body steps (STEP interpolation)
  clips: [
    { animation: { clip: 'open', time: 1 } },
    { animation: { clip: 'wobble', time: 0.3 } },
    { assert: { objects: OPEN.objects } },
    { view: 'crate' },
    { screenshot: 'open' },
    { animation: { clip: 'open', time: 0 } },
    { assert: { objects: { crate_lid: { position: [0, 0.42, 0] } } } },
    { screenshot: 'closed' },
  ],
};
