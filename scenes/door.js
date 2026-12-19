// The door demonstration: two rooms joined by a hallway,
// with one hinged door between room A and the hallway. Graybox visuals; the
// behaviour is the point. Every tour below runs in the native Defold game and
// drives the player through real keyboard input or through physics walks.
//
//   bin/threefold tour scenes/door.js --tour all
//
// Layout (meters, +Y up, north = -Z):
//   room A   x [-2, 2]   z [0, 4]     the player starts here, facing north
//   door     in room A's north wall (z = 0), hinged at x = -0.6, swings north
//   hallway  x [-0.8, 0.8] z [-3, 0]
//   room B   x [-2, 2]   z [-7, -3]
import { builder, functional } from 'threefold/authoring';
import * as THREE from 'three';

// Materials: plain Three.js, one instance each so meshes that share one batch together.
const MAT = {
  concrete: new THREE.MeshStandardMaterial({ color: 0x8c8c87, roughness: 0.9, metalness: 0 }),
  metalBrass: new THREE.MeshStandardMaterial({ color: 0xb59447, roughness: 0.3, metalness: 0.9 }),
  paintCream: new THREE.MeshStandardMaterial({ color: 0xe0d9c2, roughness: 0.6, metalness: 0 }),
  paintWhite: new THREE.MeshStandardMaterial({ color: 0xe6e6e0, roughness: 0.6, metalness: 0 }),
  woodAgedOak: new THREE.MeshStandardMaterial({ color: 0x6b4a2e, roughness: 0.82, metalness: 0 }),
  woodOak: new THREE.MeshStandardMaterial({ color: 0x8c6642, roughness: 0.78, metalness: 0 }),
};

export const id = 'door_test';
export const description = 'Two rooms, a hallway and one hinged door: the smallest functional door test.';

export const params = {
  width: { type: 'number', default: 1.2, min: 0.6, max: 1.6, description: 'Door leaf width (m).' },
  height: { type: 'number', default: 2.1, min: 1.8, max: 2.4, description: 'Door leaf height (m).' },
  thickness: { type: 'number', default: 0.04, min: 0.02, max: 0.08, description: 'Door leaf thickness (m).' },
  angle: { type: 'number', default: 90, min: 60, max: 120, description: 'Opening angle (degrees, swings north into the hallway).' },
  duration: { type: 'number', default: 0.8, min: 0.1, max: 3, description: 'Seconds to open or close.' },
};

export const player = { spawn: { position: [0, 0.01, 2.6], yaw: 0 }, fov: 70 };

export const views = {
  overview: { eye: [3.4, 6.5, 4.6], target: [0, 0, -1.5], fov: 55 },
  door: { eye: [1.1, 1.6, 2.4], target: [0, 1.0, 0], fov: 60 },
};

const WALL_H = 2.6, WALL_T = 0.12;

export default function doorTest({ width = 1.2, height = 2.1, thickness = 0.04, angle = 90, duration = 0.8 } = {}) {
  const b = builder();
  const wallMat = MAT.paintCream;
  const floorMat = MAT.concrete;
  const doorMat = MAT.woodOak;
  const trimMat = MAT.paintWhite;
  const gap = 0.02; // clearance around the leaf in the frame

  b.zone('room_a', () => {
    b.floor(floorMat, [-2, 0, 2, 4], 0, 0.1);
    b.wall(wallMat, [-2, 4], [2, 4], WALL_H, WALL_T);
    b.wall(wallMat, [2, 4], [2, 0], WALL_H, WALL_T);
    b.wall(wallMat, [-2, 0], [-2, 4], WALL_H, WALL_T);
    // north wall with the door opening centred on x = 0
    b.wall(wallMat, [-2, 0], [2, 0], WALL_H, WALL_T, { openings: [{ at: 2, width: width + 2 * gap, bottom: 0, height: height + gap }] });
  });
  b.zone('hallway', () => {
    b.floor(floorMat, [-0.8, -3, 0.8, 0], 0, 0.1);
    b.wall(wallMat, [-0.8, 0], [-0.8, -3], WALL_H, WALL_T);
    b.wall(wallMat, [0.8, -3], [0.8, 0], WALL_H, WALL_T);
  });
  b.zone('room_b', () => {
    b.floor(floorMat, [-2, -7, 2, -3], 0, 0.1);
    b.wall(wallMat, [2, -7], [-2, -7], WALL_H, WALL_T);
    b.wall(wallMat, [-2, -7], [-2, -3], WALL_H, WALL_T);
    b.wall(wallMat, [2, -3], [2, -7], WALL_H, WALL_T);
    b.wall(wallMat, [-2, -3], [2, -3], WALL_H, WALL_T, { openings: [{ at: 2, width: 1.6, bottom: 0, height: 2.2 }] });
  });

  // The door is a functional contract: it owns the hinge, the collider (the
  // leaf's box, sharing the hinge transform), the interaction box, the latch
  // event and the reset state. The visual is substitutable: --visual graybox
  // shows a plain slab, the default shows panelDoor() below.
  const door = functional.door({ id: 'door', width, height, thickness, hinge: 'left', swingDegrees: angle, duration, clearance: gap / 2, latchSound: 'door_latch' });
  door.setVisual(panelDoor);
  b.add(door.root);

  b.add(new THREE.HemisphereLight(0xdfe8f5, 0x6f6a62, 1.2));
  const sun = new THREE.DirectionalLight(0xfff2e0, 2.2);
  sun.position.set(-3, 8, 4);
  b.add(sun);
  return b.root;
}

// The final art: a frame-and-panel door with lever handles and three hinges.
// Visual space (from the contract): origin at the bottom centre of the leaf,
// front +Z. It carries no collision or interaction: the contract owns those.
export function panelDoor(c) {
  const b = builder();
  const W = c.width, H = c.height, T = c.thickness;
  const wood = MAT.woodAgedOak, panel = MAT.woodOak, brass = MAT.metalBrass;
  const stile = 0.12, rails = [[0, 0.22], [0.92, 0.18], [H - 0.12, 0.12]];
  for (const s of [-1, 1]) b.box(wood, [s * (W / 2 - stile / 2), H / 2, 0], stile, H, T, { bevel: 0.004 });
  for (const [y, h] of rails) b.box(wood, [0, y + h / 2, 0], W - 2 * stile, h, T, { bevel: 0.003 });
  // recessed panels between the rails
  const gaps = [[0.22, 0.92], [1.10, H - 0.12]];
  for (const [y0, y1] of gaps) b.box(panel, [0, (y0 + y1) / 2, 0], W - 2 * stile, y1 - y0, T * 0.45, { bevel: 0.006 });
  // lever handles on both faces at the latch edge
  const latchX = (c.hinge === 'left' ? 1 : -1) * (W / 2 - 0.1);
  const y = 1.0 - c.clearance;
  for (const s of [1, -1]) {
    b.rod(brass, [latchX, y, s * T / 2], [latchX, y, s * (T / 2 + 0.012)], 0.028);
    b.rod(brass, [latchX, y, s * (T / 2 + 0.012)], [latchX, y, s * (T / 2 + 0.05)], 0.009);
    b.rod(brass, [latchX, y, s * (T / 2 + 0.05)], [latchX - Math.sign(latchX) * 0.13, y, s * (T / 2 + 0.05)], 0.009);
  }
  const hingeX = -Math.sign(latchX) * (W / 2 + 0.004);
  for (const hy of [0.25, 1.05, H - 0.25]) b.rod(brass, [hingeX, hy - 0.05, 0], [hingeX, hy + 0.05, 0], 0.008);
  return b.root;
}

// --- Tours: intended, alternative, failure, recovery and reset runs. ---
// Movement uses real keys (input) or physics walks (walk); the player is
// teleported only in labelled setup steps. Each tour starts in a fresh game.
// Run at fixed update rates too: --fps 30, --fps 60.

const closedDoorBlocks = [
  { walk: [0, -1.5], timeout: 6, expect: { reached: false, blocked: true } },
  { assert: { player: { z_min: 0.2 }, objects: { door: { open: false } } } },
];

export const tours = {
  // The intended path: walk up, press E, go through, close it behind you.
  intended: [
    { walk: [0, 1.4] },
    { look: { object: 'door' } },
    { screenshot: 'closed' },
    { input: { press: 'e' } },
    { assert: { events: [{ type: 'opening', object: 'door' }] } },
    { settle: true },
    { assert: { objects: { door: { open: true, t: 1 } }, events: [{ type: 'opening', object: 'door' }, { type: 'opened', object: 'door' }] } },
    { screenshot: 'open' },
    { look: { yaw: 0, pitch: 0 } },
    { input: { hold: 'w', seconds: 2.6 } },            // real keyboard input through the doorway
    { assert: { player: { z_max: -0.4 } } },
    { walk: [0, -4.5] },                                 // into room B
    { assert: { player: { z_max: -3.5 } } },
    { walk: [0, -1.7] },                                 // back to the hallway, clear of the swing (1.2 m)
    { look: { object: 'door' } },
    { use: true, expect: { object: 'door', result: 'closing' } },
    { settle: true },
    { assert: { objects: { door: { open: false, t: 0 } }, events: [{ type: 'closing', object: 'door' }, { type: 'closed', object: 'door' }, { type: 'latched', object: 'door' }], counts: { latched: 1, blocked: 0 } } },
    { look: { yaw: 180, pitch: -5 } },                  // face the closed doorway
    { screenshot: 'closed_from_hallway' },
    { walk: [0, 1.5], timeout: 8, expect: { reached: false, blocked: true } }, // closed door blocks the way back
    { assert: { player: { z_max: -0.1 } } },
  ],
  // Real input only (keys and mouse look): used to record a session
  // (threefold record scenes/door.js --drive input_only) and replay it.
  input_only: [
    { input: { hold: 'w', seconds: 0.8 } },              // up to the door
    { input: { press: 'e' } },                           // open it (crosshair on the leaf)
    { wait: 1.2 },
    { input: { hold: 'w', seconds: 2.0 } },              // through, into the hallway
    { input: { mouse: [-160, 0], steps: 16 } },          // look left
    { input: { hold: ['w', 'd'], seconds: 0.6 } },
    { input: { mouse: [160, 0], steps: 16 } },           // and back
    { input: { hold: 'w', seconds: 1.5 } },              // into room B
    { wait: 0.3 },
    { assert: { objects: { door: { open: true } }, player: { z_max: -2.5 } } },
  ],
  // Failures: the closed door blocks; "use" out of reach or looking away does nothing.
  failure: [
    ...closedDoorBlocks,
    { player: { position: [0, 0.01, 3.4], yaw: 0 } },   // setup: 3.4 m from the door, beyond reach (2 m)
    { look: { object: 'door' } },
    { use: true, expect: { result: 'nothing' } },
    { walk: [0, 1.4] },
    { look: { yaw: 180, pitch: 0 } },                    // facing away
    { input: { press: 'e' } },
    { wait: 0.3 },
    { assert: { objects: { door: { open: false, t: 0 } }, no_events: [{ object: 'door' }] } },
  ],
  // Recovery: blocked by the closed door, the player opens it and gets through.
  recovery: [
    ...closedDoorBlocks,
    { look: { object: 'door' } },
    { use: true, expect: { object: 'door', result: 'opening' } },
    { settle: true },
    { walk: [0, -4.5], expect: { reached: true } },
    { assert: { player: { z_max: -3.5 } } },
  ],
  // Alternative: the player walks past the closed door with ordinary keys.
  walk_past: [
    { walk: [0, 1.0] },
    { look: { yaw: 90, pitch: 0 } },                     // face west
    { input: { hold: 'w', seconds: 1.4 } },
    { look: { yaw: -90, pitch: 0 } },                    // face east, walk past the door
    { input: { hold: 'w', seconds: 2.4 } },
    { assert: { player: { x_min: 1.0, z_min: 0.2 }, objects: { door: { open: false, t: 0 } }, no_events: [{ object: 'door' }] } },
  ],
  // Reverse passage and blocked swing: from the hallway side the door swings
  // towards the player. Standing in its path stops it before contact (no
  // false latch); backing away lets it finish; then open it from the hallway
  // and walk back into room A.
  reverse: [
    { walk: [0, 1.4] },
    { look: { object: 'door' } },
    { use: true }, { settle: true },
    { walk: [0, -4.5] },                                 // room B
    { walk: [0.3, -0.9] },                               // stand inside the swing
    { look: { object: 'door' } },
    { use: true, expect: { object: 'door', result: 'closing' } },
    { wait: 1.2 },
    { assert: { events: [{ type: 'closing' }, { type: 'blocked', object: 'door' }], counts: { latched: 0, closed: 0 } } },
    { walk: [0.3, -2.2] },                               // back away
    { settle: true },
    { assert: { objects: { door: { open: false, t: 0 } }, counts: { latched: 1, closed: 1 } } },
    { walk: [0, -1.55] },
    { look: { object: 'door' } },
    { use: true, expect: { object: 'door', result: 'opening' } },  // pull it open from the hallway
    { settle: true },
    { walk: [0, 2.0], expect: { reached: true } },       // reverse passage into room A
    { walk: [0, 0.9] },
    { look: { object: 'door' } },
    { use: true, expect: { result: 'closing' } },
    { settle: true },
    { assert: { player: { z_min: 0.5 }, objects: { door: { open: false, t: 0 } }, counts: { latched: 2 } } },
  ],
  // Held and repeated input: holding E opens once (key repeat is ignored);
  // pressing again while it moves reverses it.
  repeated_input: [
    { walk: [0, 1.4] },
    { look: { object: 'door' } },
    { input: { hold: 'e', seconds: 1.5 } },
    { settle: true },
    { assert: { objects: { door: { open: true, t: 1 } }, counts: { 'opening:door': 1, 'closing:door': 0 } } },
    { look: { at: [-0.57, 1.2, -0.3] } },                // the open leaf, near the hinge (moves least)
    { input: { press: 'e' } },                           // start closing ...
    { wait: 0.15 },
    { input: { press: 'e' } },                           // ... and reverse mid-swing
    { settle: true },
    { assert: { objects: { door: { open: true, t: 1 } }, counts: { 'closing:door': 1, 'opening:door': 2, latched: 0 } } },
  ],
  // The open leaf is solid too: its collision swings with it.
  swept: [
    { walk: [0, 1.4] },
    { look: { object: 'door' } },
    { use: true }, { settle: true },
    { walk: [-0.1, -0.6], timeout: 6 },                  // through the doorway, west of centre
    // the open leaf's east face is at x = -0.58: it stops the player (radius
    // 0.24) at x ~ -0.34, well before the hallway wall would (x = -0.50)
    { walk: [-0.75, -0.6], timeout: 6, expect: { reached: false, blocked: true } },
    { assert: { player: { x_min: -0.45 } } },
  ],
  // Reset is silent and complete; the successful action then works again.
  reset: [
    { walk: [0, 1.4] },
    { look: { object: 'door' } },
    { use: true }, { settle: true },
    { walk: [0, -1.5] },
    { reset: true },
    { wait: 0.5 },
    { assert: { objects: { door: { open: false, t: 0 } }, player: { near: [0, 0.01, 2.6], within: 0.2 }, counts: { latched: 0, closed: 0 }, no_events: [{}] } },
    ...closedDoorBlocks,
    { look: { object: 'door' } },
    { use: true, expect: { result: 'opening' } },        // repeat the success after reset
    { settle: true },
    { walk: [0, -1.5], expect: { reached: true } },
  ],
};
