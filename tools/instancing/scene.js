import * as THREE from 'three';
import field, { lighting } from '../../scenes/instance_field.js';
export { lighting };

export default function benchmark() {
  const count = Number(process.env.TF_INSTANCE_COUNT || 1000);
  const mode = process.env.TF_INSTANCE_MODE || 'compare';
  const shape = process.env.TF_INSTANCE_SHAPE || (mode === 'compare' ? 'hex' : 'box');
  if (!Number.isInteger(count) || count < 1 || count > 10000 || !['box', 'hex'].includes(shape) ||
      !['auto', 'dynamic', 'expanded', 'compare', 'moving'].includes(mode)) throw Error('Invalid instance benchmark settings');
  const meshes = process.env.TF_INSTANCE_MESHES === '1';
  const { root, views } = field({ count, shape, meshes, mode: mode === 'compare' || mode === 'moving' ? 'dynamic' : mode });
  if (mode === 'compare') {
    views.field.fov = 42; // Leave room for the readout on 4:3 tablets.
    const model = root.children[0];
    model.userData.threefold.motion = 'independent';
    const expanded = model.clone();
    expanded.userData.threefold = { id: 'expanded', motion: 'independent', instances: 'expanded' };
    root.add(expanded);
  }
  const controller = new THREE.Group();
  controller.userData.threefold = { id: 'benchmark', script: './scripts/measure.ts', props: { count, mode, shape } };
  root.add(controller);
  return { root, views };
}
