// Four-legged table with aprons. One collision box (its bounds).
//
//   threefold render furniture.table --set width=1.6 --views all

import * as THREE from 'three';
import { builder } from 'threefold/authoring';

export const id = 'furniture.table';
export const description = 'Four-legged table with aprons and a beveled top.';
export const params = {
  width: { type: 'number', default: 1.2, min: 0.4, max: 3.0, description: 'Top width (m).' },
  depth: { type: 'number', default: 0.65, min: 0.3, max: 1.5, description: 'Top depth (m).' },
  height: { type: 'number', default: 0.76, min: 0.3, max: 1.2, description: 'Height to the top surface (m).' },
  top: { type: 'number', default: 0.04, min: 0.015, max: 0.1, description: 'Top thickness (m).' },
  leg: { type: 'number', default: 0.05, min: 0.02, max: 0.12, description: 'Leg width (m).' },
  color: { type: 'string', default: '#543824', description: 'Wood colour (sRGB hex).' },
  id: { type: 'string', default: 'table', description: 'Object id.' },
};

export default function table({ width = 1.2, depth = 0.65, height = 0.76, top = 0.04, leg = 0.05, color = '#543824', id: oid = 'table' } = {}) {
  const b = builder();
  b.root.name = 'table';
  const M = new THREE.MeshStandardMaterial({ color, roughness: 0.7, metalness: 0 });
  const lh = height - top;
  b.group('table', { id: oid, collision: { type: 'bounds' } }, () => {
    b.box(M, [0, height - top / 2, 0], width, top, depth, { bevel: Math.min(0.006, top / 4), name: 'top' });
    const lx = width / 2 - 0.06 - leg / 2, lz = depth / 2 - 0.06 - leg / 2;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(M, [sx * lx, lh / 2, sz * lz], leg, lh, leg, { bevel: 0.004, name: 'leg' });
    const ah = Math.min(0.08, lh * 0.15);
    for (const s of [-1, 1]) {
      b.box(M, [0, lh - ah / 2, s * (lz + leg / 2 - 0.01)], 2 * lx - leg, ah, 0.02, { name: 'apron' });
      b.box(M, [s * (lx + leg / 2 - 0.01), lh - ah / 2, 0], 0.02, ah, 2 * lz - leg, { name: 'apron' });
    }
  });
  b.root.userData.top = height; // put things on it at this height
  return b.root;
}
