// Chest of drawers: a carcass (top, sides, back, plinth, runners) and drawers
// that slide out. Each drawer is its own motion group (interaction: slider,
// container), so it opens in the game and carries whatever is put in it.
//
//   threefold render furniture.cabinet --set drawers=4 --views all
//
// To put something in a drawer, add it to the drawer object at the drawer's
// floor height (cabinet.userData.drawers[i].floor):
//   const cab = cabinet({ drawers: 3 });
//   const d = cab.userData.drawers[1];
//   item.position.set(0, d.floor, 0); d.object.add(item);

import * as THREE from 'three';
import { builder } from 'threefold/authoring';

export const id = 'furniture.cabinet';
export const description = 'Chest of drawers with sliding drawers (interactive containers).';
export const params = {
  width: { type: 'number', default: 0.9, min: 0.3, max: 2.0, description: 'Outside width (m).' },
  height: { type: 'number', default: 0.95, min: 0.3, max: 2.0, description: 'Outside height (m).' },
  depth: { type: 'number', default: 0.46, min: 0.25, max: 0.8, description: 'Outside depth (m).' },
  drawers: { type: 'integer', default: 3, min: 1, max: 8, description: 'Number of drawers, stacked.' },
  color: { type: 'string', default: '#8c6642', description: 'Colour of the carcass and drawers (sRGB hex).' },
  handle: { type: 'string', default: '#b59447', description: 'Colour of the brass handles (sRGB hex).' },
  interactive: { type: 'boolean', default: true, description: 'Drawers slide open in the game (else they are static).' },
  prefix: { type: 'string', default: '', description: 'Prefix for drawer ids (drawer ids must be unique in a scene).' },
};

export default function cabinet({ width = 0.9, height = 0.95, depth = 0.46, drawers = 3, color = '#8c6642',
  handle = '#b59447', interactive = true, prefix = '' } = {}) {
  const b = builder();
  b.root.name = 'cabinet';
  const M = new THREE.MeshStandardMaterial({ color, roughness: 0.78, metalness: 0 });
  const H = new THREE.MeshStandardMaterial({ color: handle, roughness: 0.3, metalness: 0.9 });
  const cw = width, ch = height, cd = depth, t = 0.02;
  const info = [];
  b.group('cabinet', { id: `${prefix}cabinet`, persistent: interactive, collision: { type: 'bounds' } }, () => {
    b.box(M, [0, ch - t / 2, 0], cw + 0.03, t, cd + 0.02, { bevel: 0.004, name: 'top' });
    for (const s of [-1, 1]) b.box(M, [s * (cw / 2 - t / 2), (ch - t) / 2, 0], t, ch - t, cd, { name: 'side' });
    b.box(M, [0, (ch - t) / 2, -cd / 2 + t / 2], cw - 2 * t, ch - t, t, { name: 'back' });
    b.box(M, [0, 0.04, 0.0], cw - 2 * t, 0.08, cd - 0.02, { name: 'plinth' });
    const slot = (ch - 0.1 - t) / drawers;
    for (let i = 0; i < drawers; i++) {
      const y = 0.08 + slot * i;
      b.box(M, [0, y + 0.005, 0], cw - 2 * t, 0.01, cd - t, { name: 'runner' });
      const did = `${prefix}drawer_${i + 1}`;
      const fh = slot - 0.008, bh = fh - 0.04, bw = cw - 2 * t - 0.012, bd = cd - 0.05;
      const data = interactive ? {
        persistent: true,
        interaction: { type: 'slider', axis: [0, 0, 1], distance: Math.min(0.34, cd * 0.75), duration: 0.35, prompt: 'Open drawer' },
        container: { capacity: 8 },
      } : { motion: 'static' };
      // a drawer is an open box; its origin is its closed position
      const drawer = b.moving(did, [0, y + slot / 2, 0.012], data, () => {
        b.box(M, [0, 0, cd / 2 - t / 2], cw - 2 * t - 0.004, fh, t, { bevel: 0.003, name: 'front' });
        b.box(M, [0, -fh / 2 + 0.02, 0], bw, 0.01, bd, { name: 'bottom' });
        for (const s of [-1, 1]) b.box(M, [s * (bw / 2 - 0.006), -fh / 2 + 0.02 + bh / 2, 0], 0.012, bh, bd, { name: 'drawer_side' });
        b.box(M, [0, -fh / 2 + 0.02 + bh / 2, -bd / 2 + 0.006], bw, bh, 0.012, { name: 'drawer_back' });
        b.rod(H, [-0.08, 0, cd / 2 + 0.03], [0.08, 0, cd / 2 + 0.03], 0.007, { name: 'handle' });
        for (const s of [-1, 1]) b.rod(H, [s * 0.075, 0, cd / 2], [s * 0.075, 0, cd / 2 + 0.03], 0.005, { name: 'handle_post' });
      });
      info.push({ id: did, object: drawer, floor: -fh / 2 + 0.025, width: bw - 0.024, depth: bd - 0.024 });
    }
  });
  b.root.userData.drawers = info;
  return b.root;
}
