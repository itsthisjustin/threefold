// Morph targets: Three.js morphAttributes and
// morphTargetInfluences, blended in the vertex shader as Three.js does.
//   - blob: a sphere with two targets, `squash` (absolute positions, Three.js's
//     default) at a fixed 0.3, and `bulge` (relative deltas, with normal deltas)
//     driven by the clip `breathe`
//   - arm: a skinned cylinder with a `swell` target, morphed then skinned
//     (the clip `flex` bends it and swells it at once)
//   - a button whose script calls setMorph on the blob
//
//   bin/threefold compare scenes/morph.js --tour poses --max-changed 0.005
//   bin/threefold tour scenes/morph.js --tour script
import * as THREE from 'three';

export const id = 'morph_test';
export const views = { close: { eye: [0.2, 1.0, 2.4], target: [0.1, 0.6, 0], fov: 45 } };
export const player = { spawn: { position: [-0.6, 0.01, 0.7], yaw: 0 } };

function blob() {
  const g = new THREE.SphereGeometry(0.3, 48, 32);
  const P = g.attributes.position, N = g.attributes.normal;
  const squash = new Float32Array(P.count * 3), bulge = new Float32Array(P.count * 3), bulgeN = new Float32Array(P.count * 3);
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
    squash.set([x * 1.25, y * 0.6, z * 1.25], i * 3);                    // absolute positions
    const k = 0.12 * Math.max(0, Math.sin(Math.atan2(z, x) * 3)) * (1 - Math.abs(y) / 0.3);
    bulge.set([N.getX(i) * k, N.getY(i) * k, N.getZ(i) * k], i * 3);     // relative deltas
  }
  g.morphAttributes.position = [new THREE.Float32BufferAttribute(squash, 3), new THREE.Float32BufferAttribute(bulge, 3)];
  // normal deltas: what the bulge does to the normals, from the morphed shape itself
  const morphed = g.clone(); const MP = morphed.attributes.position;
  for (let i = 0; i < MP.count; i++) MP.setXYZ(i, P.getX(i) + bulge[i * 3], P.getY(i) + bulge[i * 3 + 1], P.getZ(i) + bulge[i * 3 + 2]);
  morphed.morphAttributes = {}; morphed.computeVertexNormals();
  const NM = morphed.attributes.normal;
  for (let i = 0; i < P.count; i++) bulgeN.set([NM.getX(i) - N.getX(i), NM.getY(i) - N.getY(i), NM.getZ(i) - N.getZ(i)], i * 3);
  // three.js wants either no morph normals or one per target: squash's are absolute (= base normals: no change)
  g.morphAttributes.normal = [new THREE.Float32BufferAttribute(N.array.slice(), 3), new THREE.Float32BufferAttribute(bulgeN, 3)];
  g.morphTargetsRelative = false;
  // relative deltas for bulge: store it as absolute too, since morphTargetsRelative is per geometry
  for (let i = 0; i < P.count; i++) {
    g.morphAttributes.position[1].setXYZ(i, P.getX(i) + bulge[i * 3], P.getY(i) + bulge[i * 3 + 1], P.getZ(i) + bulge[i * 3 + 2]);
    g.morphAttributes.normal[1].setXYZ(i, NM.getX(i), NM.getY(i), NM.getZ(i));
  }
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xd06a4a, roughness: 0.45 }));
  m.name = 'blob'; m.position.set(-0.45, 0.45, 0);
  m.userData.threefold = { id: 'blob' };
  m.morphTargetDictionary = { squash: 0, bulge: 1 };
  m.morphTargetInfluences = [0.3, 0];
  return m;
}

function arm() {
  const h = 0.9, g = new THREE.CylinderGeometry(0.07, 0.07, h, 16, 18, false);
  g.translate(0, h / 2, 0);
  const P = g.attributes.position, idx = [], wts = [], swell = new Float32Array(P.count * 3);
  for (let i = 0; i < P.count; i++) {
    const y = P.getY(i), t = Math.min(1, Math.max(0, y / h));
    idx.push(0, 1, 0, 0); wts.push(1 - t, t, 0, 0);
    const r = Math.hypot(P.getX(i), P.getZ(i)) || 1, k = 0.06 * Math.sin(Math.PI * t);
    swell.set([P.getX(i) / r * k, 0, P.getZ(i) / r * k], i * 3);
  }
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(idx, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(wts, 4));
  g.morphAttributes.position = [new THREE.Float32BufferAttribute(swell, 3)];
  g.morphTargetsRelative = true;
  const b0 = new THREE.Bone(); b0.name = 'arm_root';
  const b1 = new THREE.Bone(); b1.name = 'arm_tip'; b1.position.y = h; b0.add(b1);
  const mesh = new THREE.SkinnedMesh(g, new THREE.MeshStandardMaterial({ color: 0x5a8ac0, roughness: 0.5 }));
  mesh.name = 'arm'; mesh.userData.threefold = { id: 'arm' };
  mesh.morphTargetDictionary = { swell: 0 }; mesh.morphTargetInfluences = [0];
  const holder = new THREE.Group(); holder.name = 'arm_holder'; holder.position.set(0.55, 0.02, 0);
  holder.add(b0, mesh);
  mesh.bind(new THREE.Skeleton([b0, b1]));
  return holder;
}

export default function morphScene() {
  const root = new THREE.Group();
  const floor = new THREE.Mesh(new THREE.BoxGeometry(3, 0.02, 2), new THREE.MeshStandardMaterial({ color: 0x8a8a86, roughness: 0.9 }));
  floor.position.y = -0.01; floor.userData.threefold = { collision: { type: 'bounds' } }; root.add(floor);
  const sun = new THREE.DirectionalLight(0xffffff, 2.2); sun.position.set(1.5, 3, 2.5); root.add(sun);
  root.add(new THREE.HemisphereLight(0xdde6f0, 0x555048, 1.0));
  root.add(blob(), arm());
  const button = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.06), new THREE.MeshStandardMaterial({ color: 0x40a060 }));
  button.name = 'button'; button.position.set(-0.6, 1.0, -0.4);
  button.userData.threefold = { id: 'button', script: './scripts/morpher.ts', props: { mesh: 'blob', target: 'bulge', weight: 1 } };
  root.add(button);
  const breathe = new THREE.AnimationClip('breathe', 2, [new THREE.NumberKeyframeTrack('blob.morphTargetInfluences[bulge]', [0, 1, 2], [0, 1, 0])]);
  const flex = new THREE.AnimationClip('flex', 2, [
    new THREE.QuaternionKeyframeTrack('arm_tip.quaternion', [0, 1, 2], [0, 0, 0, 1, ...new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), 0.9).toArray(), 0, 0, 0, 1]),
    new THREE.NumberKeyframeTrack('arm.morphTargetInfluences[swell]', [0, 1, 2], [0, 1, 0]),
  ]);
  root.animations = [breathe, flex];
  return root;
}

export const tours = {
  poses: [
    { view: 'close' }, { assert: { morphs: { blob: [0.3, 0], arm: [0] } } },
    { screenshot: 'rest' },
    { animation: { clip: 'breathe', time: 1 } }, { animation: { clip: 'flex', time: 1 } }, { assert: { morphs: { blob: [0.3, 1], arm: [1] } } },
    { screenshot: 'full' },
    { animation: { clip: 'breathe', time: 0.5 } }, { animation: { clip: 'flex', time: 0.5 } }, { assert: { morphs: { blob: [0.3, 0.5], arm: [0.5] } } },
    { screenshot: 'half' },
  ],
  script: [
    { look: { object: 'button' } },
    { use: true, expect: { object: 'button', result: 'morphed' } },
    { assert: { morphs: { blob: [0.3, 1] }, events: [{ type: 'morphed' }] } },
    { look: { object: 'button' } },
    { use: true, expect: { result: 'restored' } },
    { assert: { morphs: { blob: [0.3, 0] } } },
    { reset: true },
    { assert: { morphs: { blob: [0.3, 0] } } },
  ],
};
