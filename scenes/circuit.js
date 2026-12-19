// The custom-behaviour fixture: a behaviour the standard
// library doesn't have, written entirely as the scene's own TypeScript
// scripts (scenes/scripts/). A floor lamp is lit while the player stands on
// a pressure plate AND the fuse box on the wall holds its fuse; the fuse can
// be taken out (it goes into the inventory) and put back.
//
//   bin/threefold tour scenes/circuit.js --tour all
//
// Layout (meters, +Y up, north = -Z): one dark room x [-2.5, 2.5], z [-2.5, 2.5]
// with a ceiling. Player starts at z = 1.8 facing north; the plate is in the
// middle of the floor, the lamp in the north-west corner, the fuse box on the
// east wall.
import * as THREE from 'three';
import { builder } from 'threefold/authoring';

// Materials: plain Three.js, one instance each so meshes that share one batch together.
const MAT = {
  concrete: new THREE.MeshStandardMaterial({ color: 0x8c8c87, roughness: 0.9, metalness: 0 }),
  metalBrass: new THREE.MeshStandardMaterial({ color: 0xb59447, roughness: 0.3, metalness: 0.9 }),
  metalSteel: new THREE.MeshStandardMaterial({ color: 0x9ea1a6, roughness: 0.35, metalness: 0.9 }),
  plasterWhite: new THREE.MeshStandardMaterial({ color: 0xdedbd4, roughness: 0.85, metalness: 0 }),
  rubber: new THREE.MeshStandardMaterial({ color: 0x1f1f1f, roughness: 0.9, metalness: 0 }),
};

export const id = 'circuit';
export const description = 'Pressure plate + fuse box + lamp circuit, written as scene TypeScript scripts (no standard-library behaviour).';

export const player = { spawn: { position: [0, 0.01, 1.8], yaw: 0 }, fov: 70 };

export const views = {
  overview: { eye: [2.1, 2.3, 2.3], target: [-0.4, 0.6, -0.6], fov: 70 },
  lamp: { eye: [0.2, 1.5, 0.6], target: [-1.6, 1.0, -1.6], fov: 55 },
  fuse_box: { eye: [1.2, 1.4, 0.2], target: [2.4, 1.3, -0.5], fov: 50 },
};

const W = 5, H = 2.6, T = 0.12;
const PLATE = [0.8, 0.8];
const LAMP = [-1.6, -1.6], BULB_Y = 1.42;
const BOX = [W / 2 - T / 2, 1.3, -0.5];

export default function circuit() {
  const b = builder();
  const wall = MAT.plasterWhite;
  const floorMat = MAT.concrete;
  const steel = MAT.metalSteel;
  const brass = MAT.metalBrass;
  const rubber = MAT.rubber;
  const shadeMat = new THREE.MeshStandardMaterial({ name: 'lamp_shade', color: 0xd9cfb4, roughness: 0.8, side: THREE.DoubleSide });
  const bulbMat = new THREE.MeshStandardMaterial({ name: 'lamp_bulb', color: 0xfff4d6, roughness: 0.3 });
  const boxMat = new THREE.MeshStandardMaterial({ name: 'fuse_box_paint', color: 0x5d6b5a, roughness: 0.6, metalness: 0.2 });
  const fuseMat = new THREE.MeshStandardMaterial({ name: 'fuse_ceramic', color: 0xe8e2d4, roughness: 0.5 });

  b.zone('room', () => {
    b.floor(floorMat, [-W / 2, -W / 2, W / 2, W / 2], 0, 0.1);
    b.floor(wall, [-W / 2, -W / 2, W / 2, W / 2], H + 0.1, 0.1);   // ceiling
    b.wall(wall, [-W / 2, -W / 2], [W / 2, -W / 2], H, T);
    b.wall(wall, [W / 2, -W / 2], [W / 2, W / 2], H, T);
    b.wall(wall, [W / 2, W / 2], [-W / 2, W / 2], H, T);
    b.wall(wall, [-W / 2, W / 2], [-W / 2, -W / 2], H, T);
  });

  // pressure plate: a steel plate in a rubber surround, flush with the floor
  b.box(rubber, [0, 0.004, 0], PLATE[0] + 0.08, 0.008, PLATE[1] + 0.08, { name: 'plate_surround' });
  b.moving('plate', [0, 0.008, 0], { script: './scripts/pressure_plate.ts', props: { size: PLATE, travel: 0.006 } }, () => {
    b.box(steel, [0, 0.006, 0], PLATE[0], 0.012, PLATE[1], { bevel: 0.003 });
    for (let i = -3; i <= 3; i++) b.box(steel, [i * 0.1, 0.0125, 0], 0.012, 0.002, PLATE[1] - 0.08, { shadow: false });
  });

  // floor lamp with its own point light (id: the lamp script drives it)
  b.at([LAMP[0], 0, LAMP[1]], 0, () => {
    b.rod(steel, [0, 0, 0], [0, 0.02, 0], 0.16, { segments: 32 });
    b.rod(steel, [0, 0.02, 0], [0, BULB_Y - 0.05, 0], 0.012, { segments: 12 });
    b.solid([0.3, 1.5, 0.3], [0, 0.75, 0]);
    b.moving('lamp', [0, BULB_Y, 0], { script: './scripts/lamp.ts', props: {
      light: 'lamp_light', intensity: 9, glow: 'lamp_bulb', glowColor: [1.0, 0.85, 0.6], plate: 'plate', fuseBox: 'fuse_box',
    } }, () => {
      const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.2, 0.2, 32, 1, true), shadeMat);
      shade.position.set(0, 0.02, 0);
      b.add(shade);
      b.oval(bulbMat, [0, -0.02, 0], 0.045, 0.06, 0.045);
    });
    b.light([0, BULB_Y - 0.06, 0], 0xffd9a0, 9, 6, { id: 'lamp_light' });
  });

  // fuse box on the east wall, facing west; the fuse is its own object
  b.at(BOX, -90, () => {
    b.moving('fuse_box', [0, 0, 0.06], { script: './scripts/fuse_box.ts', props: { fuse: 'fuse', item: 'fuse' }, persistent: true,
      collision: { type: 'box', size: [0.3, 0.4, 0.12] } }, () => {
      b.box(boxMat, [0, 0, 0], 0.3, 0.4, 0.12, { bevel: 0.01 });
      b.box(brass, [0, 0.03, 0.061], 0.1, 0.14, 0.004, { bevel: 0.001 });   // fuse holder plate
    });
    b.moving('fuse', [0, 0.03, 0.14], { motion: 'independent' }, () => {
      b.rod(fuseMat, [0, -0.045, 0], [0, 0.045, 0], 0.014, { segments: 16 });
      b.rod(brass, [0, -0.06, 0], [0, -0.045, 0], 0.016, { segments: 16 });
      b.rod(brass, [0, 0.045, 0], [0, 0.06, 0], 0.016, { segments: 16 });
    });
  });

  b.add(new THREE.HemisphereLight(0xb8c4d8, 0x3a3630, 0.9));
  const sun = new THREE.DirectionalLight(0xfff2e0, 0.4);
  sun.position.set(-3, 8, 4);
  b.add(sun);
  return b.root;
}

const NEAR_BOX = [1.6, -0.5];
const toBox = [{ walk: NEAR_BOX }, { look: { object: 'fuse_box' } }];
const onPlate = [{ walk: [0, 0] }, { wait: 0.3 }];
const offPlate = [{ walk: [0, 1.4] }, { wait: 0.3 }];

export const tours = {
  // stand on the plate: lit; step off: dark
  intended: [
    { assert: { objects: { lamp: { on: false }, plate: { pressed: false }, fuse_box: { fuse: true } } } },
    ...onPlate,
    { assert: { objects: { lamp: { on: true }, plate: { pressed: true } }, events: [{ type: 'pressed', object: 'plate' }, { type: 'lamp_on', object: 'lamp' }] } },
    { screenshot: 'lit' },
    ...offPlate,
    { assert: { objects: { lamp: { on: false }, plate: { pressed: false } }, events: [{ type: 'released', object: 'plate' }, { type: 'lamp_off', object: 'lamp' }], counts: { lamp_on: 1, lamp_off: 1 } } },
    { screenshot: 'dark' },
  ],
  // without the fuse the plate does nothing
  failure: [
    ...toBox,
    { use: true, expect: { object: 'fuse_box', result: 'fuse_removed' } },
    { assert: { inventory: { fuse: 1 }, objects: { fuse_box: { fuse: false } } } },
    ...onPlate,
    { assert: { objects: { plate: { pressed: true }, lamp: { on: false } }, no_events: [{ type: 'lamp_on' }] } },
    { screenshot: 'no_fuse' },
  ],
  // put the fuse back: the circuit works again
  recovery: [
    ...toBox,
    { use: true, expect: { result: 'fuse_removed' } },
    ...onPlate,
    { assert: { objects: { lamp: { on: false } } } },
    ...toBox,
    { use: true, expect: { result: 'fuse_inserted' } },
    { assert: { inventory: { fuse: 0 }, objects: { fuse_box: { fuse: true } } } },
    ...onPlate,
    { assert: { objects: { lamp: { on: true } }, counts: { fuse_removed: 1, fuse_inserted: 1, lamp_on: 1 } } },
  ],
  // reset puts the fuse back, empties the inventory and turns the lamp off
  reset: [
    ...toBox,
    { use: true, expect: { result: 'fuse_removed' } },
    { reset: true },
    { assert: { inventory: { fuse: 0 }, objects: { fuse_box: { fuse: true }, lamp: { on: false }, plate: { pressed: false } } } },
    ...onPlate,
    { assert: { objects: { lamp: { on: true } } } },
  ],
  // the fuse stays out across a reload, and stays in the inventory
  persistence: [
    ...toBox,
    { use: true, expect: { result: 'fuse_removed' } },
    { reload: true },
    { assert: { inventory: { fuse: 1 }, objects: { fuse_box: { fuse: false } } } },
    ...onPlate,
    { assert: { objects: { lamp: { on: false } } } },
    ...toBox,
    { use: true, expect: { result: 'fuse_inserted' } },
    ...onPlate,
    { assert: { objects: { lamp: { on: true } } } },
  ],
  // real keys only: walk forward onto the plate
  input_only: [
    { input: { hold: 'w', seconds: 1.1 } },
    { wait: 0.3 },
    { assert: { objects: { lamp: { on: true }, plate: { pressed: true } } } },
    { input: { hold: 's', seconds: 1.1 } },
    { wait: 0.3 },
    { assert: { objects: { lamp: { on: false } }, counts: { lamp_on: 1, lamp_off: 1 } } },
  ],
};
