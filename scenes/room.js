// The furnished room: the end-to-end fixture. A small
// furnished room off a hallway: walls with a doorway and a window, floor,
// ceiling, a table with a radio, pipes and a cable, a ceiling lamp, sunlight
// through the window, and a flashlight for the player. The gameplay parts are
// functional contracts (packages/authoring/functional.mjs): the door, the
// chest of drawers and the cassette tape in one of its drawers. They own
// collision, interaction, pivots and persistence; their art is substitutable
// (--visual graybox shows plain stand-ins, with identical behaviour).
//
//   threefold render scenes/room.js --views entrance,cabinet,door
//   threefold tour scenes/room.js --tour all                  # the paired proofs
//   threefold compare scenes/room.js --behavior               # graybox vs final art
//   threefold verify-build scenes/room.js                     # clean, offline launch
//
// The table and radio come from the asset library (assets/); the cabinet art is
// shared with scenes/cabinet.js.

import * as THREE from 'three';
import { builder, rng, functional } from 'threefold/authoring';
import { carcassVisual, drawerVisual } from './cabinet.js';
import table from '../assets/furniture/table.js';
import radio from '../assets/electronics/radio.js';

// Materials: plain Three.js, one instance each so meshes that share one batch together.
const MAT = {
  bulbGlow: new THREE.MeshStandardMaterial({ color: 0xffe6b3, emissive: 0xffd98c, roughness: 1 }),
  concrete: new THREE.MeshStandardMaterial({ color: 0x8c8c87, roughness: 0.9, metalness: 0 }),
  glass25: new THREE.MeshStandardMaterial({ color: 0xbfd1d4, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.25 }),
  metalBrass: new THREE.MeshStandardMaterial({ color: 0xb59447, roughness: 0.3, metalness: 0.9 }),
  metalBrushedSteel: new THREE.MeshStandardMaterial({ color: 0x94969c, roughness: 0.5, metalness: 0.85 }),
  metalRusty: new THREE.MeshStandardMaterial({ color: 0x73472e, roughness: 0.9, metalness: 0.3 }),
  paintCream: new THREE.MeshStandardMaterial({ color: 0xe0d9c2, roughness: 0.6, metalness: 0 }),
  paintWhite: new THREE.MeshStandardMaterial({ color: 0xe6e6e0, roughness: 0.6, metalness: 0 }),
  plasterCream: new THREE.MeshStandardMaterial({ color: 0xe0d6bd, roughness: 0.85, metalness: 0 }),
  plasterWhite: new THREE.MeshStandardMaterial({ color: 0xdedbd4, roughness: 0.85, metalness: 0 }),
  plasticBlack: new THREE.MeshStandardMaterial({ color: 0x141417, roughness: 0.5, metalness: 0 }),
  plasticWhite: new THREE.MeshStandardMaterial({ color: 0xd9d9d9, roughness: 0.45, metalness: 0 }),
  rubber: new THREE.MeshStandardMaterial({ color: 0x1f1f1f, roughness: 0.9, metalness: 0 }),
  woodLaminate: new THREE.MeshStandardMaterial({ color: 0xb89e80, roughness: 0.45, metalness: 0 }),
};

export const id = 'room';

export const params = {
  seed: { type: 'integer', default: 7, description: 'Variation seed (scuffs, item placement).' },
  drawers: { type: 'integer', default: 3, min: 2, max: 4, description: 'Drawers in the cabinet.' },
  belonging: { type: 'integer', default: 2, min: 1, max: 4, description: 'Which drawer holds the cassette (1 = bottom).' },
};

// Surfaces by role.
const M = {
  floor: MAT.woodLaminate,
  wall: MAT.plasterCream,
  ceiling: MAT.plasterWhite,
  trim: MAT.paintWhite,
  pipe: MAT.metalBrushedSteel,
  rust: MAT.metalRusty,
  brass: MAT.metalBrass,
  rubber: MAT.rubber,
  glass: MAT.glass25,
  concrete: MAT.concrete,
  bulb: MAT.bulbGlow,
};

const W = 4.0, D = 3.2, H = 2.6, T = 0.12; // room interior size, wall thickness
const DOOR = { at: 2.8, width: 0.9, height: 2.05 };       // in the front wall (+Z), from x = -2
const WINDOW = { at: 1.6, width: 1.2, bottom: 0.9, height: 1.1 }; // in the left wall (-X), from z = +1.6

export default function room({ seed = 7, drawers = 3, belonging = 2 } = {}) {
  const r = rng(seed);
  const b = builder();
  b.root.name = 'room';

  b.zone('room', { acoustics: { preset: 'small_room', reverb: 0.35, absorption: 0.4 } }, () => {
    // floor, ceiling
    b.floor(M.floor, [-W / 2, -D / 2, W / 2, D / 2], 0, 0.1, { name: 'floor' });
    b.box(M.ceiling, [0, H + 0.05, 0], W + 2 * T, 0.1, D + 2 * T, { name: 'ceiling', solid: true });

    // walls (corners overlap by the wall thickness so there are no gaps)
    const x0 = -W / 2 - T / 2, x1 = W / 2 + T / 2, z0 = -D / 2 - T / 2, z1 = D / 2 + T / 2;
    b.wall(M.wall, [x0 - T / 2, z0], [x1 + T / 2, z0], H, T, { name: 'wall_back' });
    b.wall(M.wall, [x1, z0], [x1, z1], H, T, { name: 'wall_right' });
    b.wall(M.wall, [x0 - T / 2, z1], [x1 + T / 2, z1], H, T, { name: 'wall_front', openings: [{ ...DOOR, at: DOOR.at + T }] });
    b.wall(M.wall, [x0, z1], [x0, z0], H, T, { name: 'wall_left', openings: [{ ...WINDOW, at: WINDOW.at + T / 2 }] });

    // baseboards
    for (const [pos, w, rot] of [[[0, 0.05, -D / 2 + 0.008], W, 0], [[W / 2 - 0.008, 0.05, 0], D, 90]]) {
      b.box(M.trim, pos, w, 0.1, 0.016, { rotation: [0, rot, 0], bevel: 0.003, name: 'baseboard' });
    }

    // the door: a functional contract in the front opening, its front facing
    // the hallway, swinging into the room
    const dx = -W / 2 + DOOR.at, gap = 0.02;
    const door = functional.door({ id: 'door', width: DOOR.width - 2 * gap, height: DOOR.height - gap, thickness: 0.04, hinge: 'left', swingDegrees: 95, duration: 0.8, clearance: gap / 2, latchSound: 'door_latch' });
    door.setVisual(panelDoor);
    door.root.position.set(dx, 0, D / 2 + T / 2);
    b.add(door.root);

    // threshold: the floor across the wall's thickness under the door
    b.box(M.floor, [dx, -0.05, D / 2 + T / 2], DOOR.width, 0.1, T + 0.02, { name: 'threshold', solid: true });

    // door casing
    b.at([dx, 0, D / 2 + 0.005], () => {
      for (const s of [-1, 1]) b.box(M.trim, [s * (DOOR.width / 2 + 0.035), DOOR.height / 2, 0], 0.07, DOOR.height, 0.02, { bevel: 0.004, name: 'casing' });
      b.box(M.trim, [0, DOOR.height + 0.035, 0], DOOR.width + 0.14, 0.07, 0.02, { bevel: 0.004, name: 'casing' });
    });

    // window: frame, mullion, glass, sill
    b.at([-W / 2 - T / 2, WINDOW.bottom + WINDOW.height / 2, D / 2 - WINDOW.at], 90, () => {
      const w = WINDOW.width, h = WINDOW.height, f = 0.05;
      for (const s of [-1, 1]) {
        b.box(M.trim, [s * (w / 2 - f / 2), 0, 0], f, h, T * 0.6, { bevel: 0.004, name: 'window_frame' });
        b.box(M.trim, [0, s * (h / 2 - f / 2), 0], w, f, T * 0.6, { bevel: 0.004, name: 'window_frame' });
      }
      b.box(M.trim, [0, 0, 0], 0.035, h, T * 0.5, { name: 'window_mullion' });
      b.box(M.glass, [0, 0, 0], w - 2 * f, h - 2 * f, 0.006, { name: 'window_glass', shadow: false });
      b.box(M.trim, [0, -h / 2 - 0.02, 0.06], w + 0.1, 0.03, 0.12, { bevel: 0.004, name: 'window_sill' });
    });

    // table with the radio and a cable to the wall
    b.at([0.85, 0, -0.55], 0, () => {
      const t = b.add(table({ width: 1.2, depth: 0.65, height: 0.76 }));
      const r1 = b.add(radio());
      r1.position.set(0.25, t.userData.top, -0.05);
      r1.rotation.y = -0.35;
      // cable from the back of the radio, over the table edge, to an outlet
      b.wire(M.rubber, [[0.3, 0.8, -0.13], [0.42, 0.765, -0.3], [0.5, 0.6, -0.36], [0.55, 0.3, -0.98], [0.58, 0.25, -1.04]], 0.004, { name: 'cable' });
      b.box(M.trim, [0.58, 0.25, -1.04], 0.07, 0.11, 0.012, { name: 'outlet', bevel: 0.002 });
    });

    // chest of drawers against the back wall; the cassette tape in one drawer
    const ids = Array.from({ length: drawers }, (_, i) => `drawer_${i + 1}`);
    const cab = functional.cabinet({ id: 'cabinet', width: 0.9, height: 0.95, depth: 0.46, drawers, drawerIds: ids });
    cab.setVisual(carcassVisual);
    for (const d of cab.drawers) d.setVisual(drawerVisual);
    cab.root.position.set(-0.75, 0, -D / 2 + 0.24);
    b.add(cab.root);
    const tape = functional.item({ id: 'cassette', item: 'cassette_tape', size: [0.1, 0.014, 0.064] });
    tape.setVisual(cassette);
    const slot = cab.drawers[Math.min(belonging, drawers) - 1];
    tape.root.rotation.y = r.range(-0.4, 0.4);
    slot.put(tape.root, [r.range(-0.2, 0.2), r.range(-0.08, 0.04)]);

    // pipes along the back wall and down the right wall
    const py = H - 0.18, pz = -D / 2 + 0.07;
    b.rod(M.pipe, [-W / 2, py, pz], [W / 2 - 0.08, py, pz], 0.03, { name: 'pipe' });
    b.wire(M.pipe, [[W / 2 - 0.12, py, pz], [W / 2 - 0.08, py - 0.02, pz + 0.02], [W / 2 - 0.07, py - 0.1, pz + 0.04]], 0.03, { name: 'pipe_elbow', sides: 12 });
    b.rod(M.rust, [W / 2 - 0.07, py - 0.08, pz + 0.04], [W / 2 - 0.07, 0, pz + 0.04], 0.03, { name: 'pipe_down' });
    for (const x of [-1.5, -0.3, 0.9]) b.box(M.rust, [x, py, pz], 0.02, 0.08, 0.08, { name: 'pipe_bracket' });

    // ceiling lamp: cord, socket, bulb, and its light
    b.rod(M.rubber, [0, H, 0], [0, H - 0.45, 0], 0.004, { name: 'lamp_cord' });
    b.rod(M.brass, [0, H - 0.45, 0], [0, H - 0.5, 0], 0.016, { name: 'lamp_socket' });
    b.oval(M.bulb, [0, H - 0.54, 0], 0.06, 0.08, 0.06, { name: 'bulb', shadow: false });
    b.light([0, H - 0.6, 0], 0xffd6a0, 6, 9, { id: 'ceiling_lamp', group: 'room_lights', name: 'ceiling_lamp' });
  });

  // outside the door: an open hallway along the front wall, closed by low
  // walls (visible, with collision) so the player can't wander off
  b.zone('hallway', () => {
    const z0 = D / 2 + T, z1 = z0 + 1.8, x0 = -W / 2 - T, x1 = W / 2 + T + 0.8;
    b.floor(M.concrete, [x0, z0, x1, z1], 0, 0.1, { name: 'hallway_floor' });
    b.wall(M.trim, [x0, z1], [x1, z1], 1.0, 0.1, { name: 'hallway_wall' });
    b.wall(M.trim, [x0, z0], [x0, z1], 1.0, 0.1, { name: 'hallway_wall' });
    b.wall(M.trim, [x1, z1], [x1, z0], 1.0, 0.1, { name: 'hallway_wall' });
    b.wall(M.trim, [W / 2 + T, z0], [x1, z0], 1.0, 0.1, { name: 'hallway_wall' });
  });

  // daylight from the left (through the window) and a little sky ambient
  const sun = new THREE.DirectionalLight(0xfff0dd, 3.2);
  sun.position.set(-6, 4.2, 1.2);
  sun.castShadow = true;
  b.root.add(sun);
  b.root.add(new THREE.AmbientLight(0x9fb3c8, 0.55));
  return b.root;
}

// --- art (visual space: origin bottom centre, front +Z) ---

/** Four-panel painted door with a brass lever on both sides. */
export function panelDoor(c) {
  const b = builder();
  const paint = MAT.paintCream, brass = MAT.metalBrass;
  const { width: w, height: h, thickness: t } = c;
  const rail = 0.11, mid = 0.95;
  b.box(paint, [0, h / 2, 0], w, h, t * 0.6, { bevel: 0.002 });                          // core
  for (const s of [-1, 1]) {
    for (const x of [-w / 2 + rail / 2, w / 2 - rail / 2]) b.box(paint, [x, h / 2, s * t * 0.2], rail, h, t * 0.6, { bevel: 0.004 });
    for (const y of [rail / 2, mid, h - rail / 2]) b.box(paint, [0, y, s * t * 0.2], w - 2 * rail, rail, t * 0.6, { bevel: 0.004 });
    b.box(paint, [0, (mid + h) / 2, s * t * 0.2], 0.08, h - mid - rail, t * 0.6, { bevel: 0.004 });
    b.box(paint, [0, (mid + rail) / 2, s * t * 0.2], 0.08, mid - rail, t * 0.6, { bevel: 0.004 });
  }
  const hx = w / 2 - 0.07;   // handle on the side away from the hinge (contract: handle at +x)
  for (const s of [-1, 1]) {
    b.box(brass, [hx, 1.0, s * (t / 2 + 0.004)], 0.04, 0.16, 0.008, { bevel: 0.002 });
    b.rod(brass, [hx, 1.03, s * (t / 2 + 0.008)], [hx, 1.03, s * (t / 2 + 0.05)], 0.008);
    b.rod(brass, [hx, 1.03, s * (t / 2 + 0.05)], [hx - 0.11, 1.03, s * (t / 2 + 0.05)], 0.008);
  }
  return b.root;
}

/** A compact cassette: black shell, paper label, two hub holes. */
export function cassette(c) {
  const b = builder();
  const [w, h, d] = c.size;
  b.box(MAT.plasticBlack, [0, h / 2, 0], w, h, d, { bevel: 0.002 });
  b.box(MAT.paintCream, [0, h + 0.0005, -0.004], w * 0.7, 0.001, d * 0.55);
  for (const s of [-1, 1]) b.rod(MAT.plasticWhite, [s * 0.022, h, -0.004], [s * 0.022, h + 0.0012, -0.004], 0.006, { segments: 12 });
  return b.root;
}

export const player = {
  spawn: { position: [0.8, 0.01, 2.55], yaw: 0 },
  fov: 70,
  flashlight: { intensity: 25, angle: 24, penumbra: 0.4, range: 10, color: [1, 0.95, 0.85] },
};

export const lighting = {
  background: [0.62, 0.72, 0.82],
};

export const views = {
  entrance: { eye: [0.8, 1.62, 1.45], target: [-0.6, 0.9, -1.2], fov: 70 },
  cabinet: { eye: [-0.55, 1.35, -0.1], target: [-0.75, 0.5, -1.4], fov: 60 },
  window: { eye: [1.6, 1.5, -1.2], target: [-2.0, 1.2, 0.9], fov: 65 },
  table: { eye: [0.4, 1.25, 0.3], target: [1.05, 0.8, -0.7], fov: 55 },
  overview: { eye: [1.85, 2.4, 1.5], target: [-0.6, 0.4, -0.9], fov: 75 },
  outside: { eye: [0.8, 1.6, 4.6], target: [0.8, 1.2, 0], fov: 60 },
  door: { eye: [1.6, 1.6, 3.2], target: [0.8, 1.0, 1.66], fov: 60 },
  // adversarial views: where seams, gaps and floating objects show
  adv_floor: { eye: [-1.4, 0.12, 0.6], target: [-0.75, 0.3, -1.36], fov: 70 },
  adv_hinge: { eye: [0.25, 1.2, 1.25], target: [0.37, 1.0, 1.66], fov: 70 },
  adv_corner: { eye: [1.9, 2.5, -1.5], target: [-2.0, 0.0, 1.6], fov: 90 },
  adv_drawer: { eye: [-0.75, 1.25, -0.6], target: [-0.75, 0.4, -1.36], fov: 50 },
};

// --- tours: ordinary controls; each starts in a fresh game on the hallway ---

const IN_ROOM = [0.9, 0.3];         // inside, clear of the door's swing
const AT_CABINET = [-0.75, -0.4];   // in front of the chest of drawers, clear of an open drawer
const enter = [
  { look: { object: 'door' } },
  { use: true, expect: { object: 'door', result: 'opening' } },
  { settle: true },
  { walk: IN_ROOM },
];

export const tours = {
  // the whole fixture: past the door, the closed passage, in, the wrong drawer,
  // the right drawer, collect once, and back out
  intended: [
    { screenshot: 'hallway' },
    { walk: [1.9, 2.5] }, { walk: [-0.4, 2.5] },                    // walk past the door
    { assert: { objects: { door: { open: false } }, no_events: [{ type: 'opening' }] } },
    { walk: [0.8, 2.4] },
    { walk: [0.8, 0.6], expect: { reached: false } },               // the closed door blocks
    { assert: { player: { z_min: 1.7 } } },
    ...enter,
    { assert: { player: { z_max: 1.2 } } },
    { walk: AT_CABINET },
    { look: { object: 'drawer_1' } },                               // the wrong drawer
    { use: true, expect: { object: 'drawer_1', result: 'opening' } },
    { settle: true },
    { screenshot: 'wrong_drawer' },
    { assert: { inventory: {}, objects: { drawer_1: { open: true }, cassette: { collected: false } } } },
    { use: true, expect: { object: 'drawer_1', result: 'closing' } },
    { settle: true },
    { look: { object: 'drawer_2' } },                               // the right one
    { use: true, expect: { object: 'drawer_2', result: 'opening' } },
    { settle: true },
    { look: { object: 'cassette' } },
    { screenshot: 'found' },
    { use: true, expect: { object: 'cassette', result: 'collected' } },
    { use: true },                                                  // nothing left to take
    { assert: { inventory: { cassette_tape: 1 }, counts: { 'collected:cassette': 1 } } },
    { walk: IN_ROOM }, { walk: [0.8, 2.4] },                        // and back out
    { assert: { player: { z_min: 1.9 }, inventory: { cassette_tape: 1 } } },
    { assert: { events: [{ type: 'opening', object: 'door' }, { type: 'opened', object: 'drawer_1' }, { type: 'closed', object: 'drawer_1' }, { type: 'opened', object: 'drawer_2' }, { type: 'collected', object: 'cassette' }] } },
    { screenshot: 'back_in_hallway' },
  ],
  // failures: nothing through the closed door, nothing from a closed drawer,
  // use out of reach does nothing
  failure: [
    { walk: [0.8, 0.6], expect: { reached: false } },
    { assert: { player: { z_min: 1.7 }, objects: { door: { open: false } } } },
    { player: { position: [-0.75, 0.01, -0.4], yaw: 0 } },          // setup: inside, the door still shut
    { look: { object: 'cassette' } },                               // aim at the tape through the shut drawers:
    { use: true, expect: { result: 'opening' } },                   // the drawer in the way takes the press, not the tape
    { assert: { inventory: {}, objects: { cassette: { collected: false } }, no_events: [{ type: 'collected' }] } },
    { player: { position: [1.6, 0.01, 0.6], yaw: 0 } },
    { look: { object: 'drawer_1' } },
    { use: true },                                                  // 2.5 m away: out of reach
    { assert: { objects: { drawer_1: { open: false } }, no_events: [{ type: 'opening', object: 'drawer_1' }] } },
  ],
  // recovery: close the door on yourself, reopen it; reverse a drawer mid-slide
  recovery: [
    ...enter,
    { look: { object: 'door' } },
    { use: true, expect: { object: 'door', result: 'closing' } },
    { settle: true },
    { walk: [0.8, 2.4], expect: { reached: false } },                // shut in, standing against the door
    { look: { object: 'door' } },
    { use: true, expect: { object: 'door', result: 'opening' } },
    { settle: { }, expect: { blocked: ['door'] } },                 // it can't swing into the player...
    { assert: { counts: { 'blocked:door': 1 }, objects: { door: { open: true } } } },
    { walk: [0.9, 0.5] },                                           // ...so step back
    { settle: true },
    { walk: [0.8, 2.4] },
    { assert: { player: { z_min: 1.9 }, counts: { 'latched:door': 1 } } },
  ],
  // reset restores everything; the same path works again
  reset: [
    ...enter,
    { walk: AT_CABINET },
    { look: { object: 'drawer_2' } }, { use: true }, { settle: true },
    { look: { object: 'cassette' } }, { use: true, expect: { result: 'collected' } },
    { reset: true },
    { assert: { inventory: {}, objects: { door: { open: false }, drawer_2: { open: false }, cassette: { collected: false } }, player: { near: [0.8, 0.01, 2.55], within: 0.1 } } },
    ...enter,
    { walk: AT_CABINET },
    { look: { object: 'drawer_2' } }, { use: true }, { settle: true },
    { look: { object: 'cassette' } }, { use: true, expect: { result: 'collected' } },
    { assert: { inventory: { cassette_tape: 1 } } },
  ],
  // the drawer and the tape persist across a reload; the door does not
  persistence: [
    ...enter,
    { walk: AT_CABINET },
    { look: { object: 'drawer_2' } }, { use: true }, { settle: true },
    { look: { object: 'cassette' } }, { use: true, expect: { result: 'collected' } },
    { reload: true },
    { assert: { inventory: { cassette_tape: 1 }, objects: { drawer_2: { open: true }, cassette: { collected: true }, door: { open: false } } } },
  ],
  // real input only (keys, mouse look): records with threefold record --drive input_only
  input_only: [
    { input: { press: 'e' } },                                      // the crosshair starts on the door
    { wait: 1.2 },
    { input: { hold: 'w', seconds: 1.9 } },                         // in
    { input: { mouse: [-110, 0], steps: 12 } },                     // look left, towards the cabinet
    { input: { hold: 'w', seconds: 1.0 } },
    { input: { mouse: [110, 0], steps: 12 } },
    { input: { hold: 's', seconds: 1.0 } },
    { wait: 0.3 },
    { assert: { objects: { door: { open: true } }, player: { z_max: 1.5 } } },
  ],
  // the flashlight against the same view with it off (setup: start inside)
  flashlight: [
    { player: { position: [0.2, 0.01, 0.6], yaw: 0 } },
    { look: { at: [0.85, 0.78, -0.55] } },
    { screenshot: 'flashlight_off' },
    { flashlight: true },
    { screenshot: 'flashlight_on' },
  ],
};
