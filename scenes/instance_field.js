// A repeatable workload for both the expanded and shared Model paths.
import * as THREE from 'three';

export const id = 'instance_field';
export const stage = false;
export const params = {
  count: { type: 'integer', min: 1, max: 10000, default: 1000, description: 'Number of visible columns.' },
  mode: { type: 'string', values: ['auto', 'expanded', 'dynamic'], default: 'auto', description: 'InstancedMesh representation.' },
  shape: { type: 'string', values: ['box', 'hex'], default: 'box', description: 'A simple box or a beveled hexagonal column.' },
  meshes: { type: 'boolean', default: false, description: 'Use ordinary meshes with one shared material to test automatic detection.' },
};
export const lighting = { background: [0.058, 0.087, 0.16] };

export default function field({ count = 1000, mode = 'auto', shape = 'box', meshes = false } = {}) {
  const root = new THREE.Group();
  const hex = shape === 'hex';
  const geo = hex ? new THREE.LatheGeometry([[0.52, 0], [0.52, 0.94], [0.46, 1], [0, 1]]
    .map(([x, y]) => new THREE.Vector2(x, y)), 6) : new THREE.BoxGeometry(0.9, 1, 0.9).translate(0, 0.5, 0);
  if (meshes && mode === 'dynamic') throw Error('Dynamic sets require an InstancedMesh.');
  const material = new THREE.MeshStandardMaterial({ roughness: 0.56, metalness: 0.08, color: meshes ? 0x41ceb5 : 0xffffff });
  const mesh = meshes ? new THREE.Group() : new THREE.InstancedMesh(geo, material, count);
  mesh.userData.threefold = meshes ? { id: 'columns', ...(mode === 'expanded' && { autoInstance: false }) } : { id: 'columns', instances: mode };
  const cols = Math.min(count, Math.ceil(Math.sqrt(count * 1.55))), rows = Math.ceil(count / cols);
  const palette = [0x23458c, 0x007eaa, 0x41ceb5, 0xffe398, 0xff8f54, 0xf14158].map(c => new THREE.Color(c));
  const matrix = new THREE.Matrix4(), color = new THREE.Color();
  const peak = Math.max(1.2, rows / 6);
  for (let i = 0; i < count; i++) {
    const row = Math.floor(i / cols);
    const x = i % cols - (cols - 1) / 2 + (hex && row % 2 ? 0.5 : 0);
    const z = (row - (rows - 1) / 2) * (hex ? 0.866 : 1);
    const u = x / rows, v = z / rows;
    const wave = 0.5 + 0.34 * Math.cos(15 * Math.hypot(u + 0.11, v) - 2) + 0.16 * Math.sin(9 * u + 7 * v);
    const h = 0.22 + peak * wave;
    if (meshes) {
      const column = new THREE.Mesh(geo, material);
      column.position.set(x, 0, z);
      column.scale.y = h;
      mesh.add(column);
      continue;
    }
    mesh.setMatrixAt(i, matrix.makeScale(1, h, 1).setPosition(x, 0, z));
    const band = wave * (palette.length - 1), a = Math.min(palette.length - 2, Math.floor(band));
    mesh.setColorAt(i, color.copy(palette[a]).lerp(palette[a + 1], band - a));
  }
  const sun = new THREE.DirectionalLight(0xfff2df, 2.9);
  sun.position.set(-4, 6, 2);
  root.add(mesh, sun, new THREE.AmbientLight(0xddeaff, 1.05));
  const span = Math.max(2, rows, cols / 1.55);
  const views = {
    field: { eye: [0.24 * span, 1.67 * span, 1.26 * span], target: [0, peak * 0.35, 0], fov: 37 },
    detail: { eye: [0, 1.5 * peak + 1, 3.5], target: [0, 0.45 * peak, 0], fov: 48 },
  };
  return { root, views };
}
