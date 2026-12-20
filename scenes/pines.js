// Every tree uses ordinary meshes. Compare with --set merged=true.
// bin/threefold inspect scenes/pines.js --json
import * as THREE from 'three';
import { rng } from 'threefold/authoring';

export const id = 'pines';
export const params = {
  merged: { type: 'boolean', default: false, description: 'Force the trees into static mesh batches.' },
  seed: { type: 'integer', default: 21, description: 'Tree placement.' },
};
export const views = {
  ridge: { eye: [11, 12, 18], target: [0, .7, 0], fov: 44 },
  trail: { eye: [1.6, 1.6, 4.1], target: [.4, 1, -2], fov: 52 },
};

export default function pines({ merged = false, seed = 21 } = {}) {
  const random = rng(seed);
  const root = new THREE.Group();
  const forest = new THREE.Group();
  forest.name = 'forest';
  if (merged) forest.userData.threefold = { autoInstance: false };
  root.add(forest);
  const paint = color => new THREE.MeshStandardMaterial({ color, roughness: .88 });
  const bark = paint(0x663f32), leaves = paint(0x1e6656);
  const trunk = new THREE.CylinderGeometry(.073, .095, .8, 8);
  const crown = new THREE.ConeGeometry(.56, 1.15, 10);
  const place = (parent, geometry, material, x, y, z) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  };
  for (let row = -9; row <= 9; row++) {
    for (let col = -9; col <= 9; col++) {
      const x = col + random.range(-.31, .31), z = row + random.range(-.31, .31);
      if (Math.hypot(x, z) > 9.4 || Math.hypot(x, z + 1) < 2.65 ||
          (z > 0 && Math.abs(x - 1.6 * Math.sin(.58 * z)) < 1.45)) continue;
      const tree = new THREE.Group();
      tree.position.set(x, 0, z);
      tree.rotation.y = random.range(-Math.PI, Math.PI);
      tree.scale.setScalar(random.range(.55, 1.22));
      forest.add(tree);
      place(tree, trunk, bark, 0, .4, 0);
      for (let i = 0; i < 3; i++)
        place(tree, crown, leaves, 0, .98 + .39 * i, 0).scale.setScalar(1 - .14 * i);
    }
  }
  place(root, new THREE.CylinderGeometry(10, 9.6, .65, 72), paint(0xa1bd91), 0, -.325, 0);
  const cabin = new THREE.Group();
  cabin.position.z = -1;
  cabin.rotation.y = .36;
  root.add(cabin);
  const wood = paint(0xffb665), trim = paint(0x743431), glass = paint(0x244052);
  const box = (m, x, y, z, w, h, d) => place(cabin, new THREE.BoxGeometry(w, h, d), m, x, y, z);
  box(wood, 0, .61, 0, 2.1, 1.22, 1.55);
  box(trim, 0, .48, .79, .44, .96, .05);
  const gable = new THREE.Shape();
  gable.moveTo(-1.05, 0);
  gable.lineTo(1.05, 0);
  gable.lineTo(0, .65);
  gable.closePath();
  place(cabin, new THREE.ExtrudeGeometry(gable, { depth: 1.55, bevelEnabled: false }), wood, 0, 1.22, -.775);
  for (const sign of [-1, 1]) {
    box(trim, .56 * sign, 1.53, 0, 1.44, .13, 1.97).rotation.z = -.54 * sign;
    box(glass, .65 * sign, .71, .791, .44, .45, .04);
  }
  box(trim, .67, 1.72, -.46, .27, .97, .27);
  const sun = new THREE.DirectionalLight(0xffe4c8, 3.2);
  sun.position.set(-5, 7, 4);
  root.add(sun, new THREE.AmbientLight(0xd4ecff, 1.27));
  return root;
}
