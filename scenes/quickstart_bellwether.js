// Adapted from Bellwether's depot, station and terminal. Everything here
// is generated locally, including the CRT face, city plan and work cloth.
import * as THREE from 'three';
import { interior, finishes } from './bellwether/interior.js';
import { builder } from 'threefold/authoring';
import { furnish } from './bellwether/station.js';
import { consoleFace } from './bellwether/terminal.js';

export const stage = false;
export const ao = {
  volumes: [{ position: [-3, 1.35, 11], size: [2.3, 2.9, 6] }],
  radius: 0.32, samples: 24, strength: 0.64,
};
export const views = {
  desk: { eye: [-2.29, 1.58, 10.6], target: [-3.45, 1.17, 10.34], fov: 54 },
  workshop: { eye: [-0.3, 1.62, 9.2], target: [-3.4, 1.85, 11.75], fov: 72 },
  bench: { eye: [-1.58, 1.72, 11.3], target: [-3.46, 1.22, 11.52], fov: 60 },
};
export const player = {
  spawn: { position: [-2.12, 0.01, 10.41], yaw: 85, pitch: -20 },
  fov: 68,
  flashlight: {
    mount: 'chest', shadow: true, bounce: 0.34, softRadius: 1.24,
    range: 14, intensity: 19, angle: 34, penumbra: 0.68, color: [1, 0.945, 0.85],
  },
};

export default function depot() {
  const b = builder();
  const materials = finishes();
  function mat(color) {
    if (!materials.has(color)) {
      const options = { color, roughness: 0.78 };
      if (color === 0xffd882) Object.assign(options, { emissive: color, emissiveIntensity: 2 });
      materials.set(color, new THREE.MeshStandardMaterial(options));
    }
    return materials.get(color);
  }
  const box = (c, x, y, z, w, h, d, bevel = 0) => b.box(mat(c), [x, y, z], w, h, d, { bevel });
  const rod = (c, a, end, radius, opts) => b.rod(mat(c), a, end, radius, opts);
  interior(b, mat);
  furnish({ b, box, mat, detail: { rod } });
  b.solid([1.1, 0.89, 4.24], [-3.4, 0.445, 11.61]);
  b.solid([0.82, 2.1, 1.46], [-3.5, 1.05, 8.76]);
  b.solid([0.51, 0.84, 0.52], [-2.6, 0.42, 10.93]);
  b.moving('terminal', [-3.42, 1.16, 10.3], { script: './scripts/terminal.ts' }, () => {
    const computer = b.at([-0.09, -0.27, 0], 78, () => {
      consoleFace(b, box, rod);
      box(0xa9a690, 0, 0.012, 0.459, 1.06, 0.088, 0.45, 0.032);
      for (let i = 0; i < 13; i++)
        for (let j = 0; j < 5; j++)
          box(
            i % 5 ? 0xcdbb94 : 0x555750,
            (i - 6) * 0.074,
            0.072,
            0.326 + j * 0.067,
            0.066,
            0.037,
            0.061,
            0.008,
          );
    });
    computer.scale.setScalar(0.58);
  });
  b.light([-3.48, 1.29, 11.84], 0xffba72, 0.83, 2.23);
  b.light([-3.41, 1.35, 9.83], 0xffcb78, 0.81, 1.62);
  b.light([-3.26, 1.17, 10.34], 0x65ffbe, 0.009, 0.64, { id: 'phosphor', dynamic: true });
  b.add(new THREE.HemisphereLight(0xc5d3ff, 0xa87d65, 0.34));
  return b.root;
}
export const tours = {
  terminal: [
    { input: { hold: 'e', seconds: 0.24 } },
    { assert: { objects: { terminal: { on: false } }, lights: { phosphor: { intensity: 0 } } } },
    { screenshot: 'standby' },
    { input: { hold: 'e', seconds: 0.24 } },
    { assert: { objects: { terminal: { on: true } } } },
    { screenshot: 'online' },
    { walk: [-1.8, 11.78] },
    { look: { object: 'terminal' } },
    { screenshot: 'field_desk' },
    { flashlight: true },
    { screenshot: 'chest_light' },
    { flashlight: false },
  ],
};
