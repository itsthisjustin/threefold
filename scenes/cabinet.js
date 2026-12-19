// The cabinet demonstration (canonical cabinet fixture):
// a room with a chest of three drawers. The player's belonging, a pocket
// watch, is in the middle drawer; the others are empty. The drawers, the
// carcass and the watch are functional contracts with substitutable visuals.
//
//   bin/threefold tour scenes/cabinet.js --tour all
//   bin/threefold compare scenes/cabinet.js --behavior      # graybox vs final
//
// Brief: fantasy: search a room for a lost belonging. Decision:
// which drawer. Signal: the drawer opens and shows its contents. Recovery:
// close it and search another. Proof: the tours below.
//
// Layout (meters, north = -Z): room x [-2, 2], z [-2, 2]; the cabinet stands
// against the north wall, front facing the player (+Z).
import * as THREE from 'three';
import { builder, functional } from 'threefold/authoring';

// Materials: plain Three.js, one instance each so meshes that share one batch together.
const MAT = {
  ceramic: new THREE.MeshStandardMaterial({ color: 0xe6e3db, roughness: 0.25, metalness: 0 }),
  metalBrass: new THREE.MeshStandardMaterial({ color: 0xb59447, roughness: 0.3, metalness: 0.9 }),
  paintCream: new THREE.MeshStandardMaterial({ color: 0xe0d9c2, roughness: 0.6, metalness: 0 }),
  woodLaminate: new THREE.MeshStandardMaterial({ color: 0xb89e80, roughness: 0.45, metalness: 0 }),
  woodPine: new THREE.MeshStandardMaterial({ color: 0xc2996b, roughness: 0.75, metalness: 0 }),
  woodWalnut: new THREE.MeshStandardMaterial({ color: 0x543824, roughness: 0.7, metalness: 0 }),
};

export const id = 'cabinet_test';
export const description = 'A chest of drawers with one belonging: wrong drawer, right drawer, collect, reload.';
export const params = {
  belonging: { type: 'integer', default: 2, min: 1, max: 3, description: 'Which drawer holds the watch (1 = bottom).' },
};
export const player = { spawn: { position: [0, 0.01, 1.2], yaw: 0 }, fov: 70 };
export const views = {
  cabinet: { eye: [0.9, 1.5, 0.2], target: [0, 0.5, -1.7], fov: 50 },
};

const DEPTH = 0.46;
const CAB_Z = -2 + 0.06 + DEPTH / 2 + 0.01;

export default function cabinetTest({ belonging = 2 } = {}) {
  const b = builder();
  const wall = MAT.paintCream, floor = MAT.woodLaminate;
  b.zone('room', () => {
    b.floor(floor, [-2, -2, 2, 2], 0, 0.1);
    b.wall(wall, [-2, -2], [2, -2], 2.6, 0.12);
    b.wall(wall, [2, -2], [2, 2], 2.6, 0.12);
    b.wall(wall, [2, 2], [-2, 2], 2.6, 0.12);
    b.wall(wall, [-2, 2], [-2, -2], 2.6, 0.12);
  });

  const cab = functional.cabinet({ id: 'cabinet', width: 0.9, height: 0.95, depth: DEPTH, drawers: 3, drawerIds: ['drawer_1', 'drawer_2', 'drawer_3'] });
  cab.setVisual(carcassVisual);
  for (const d of cab.drawers) d.setVisual(drawerVisual);
  cab.root.position.set(0, 0, CAB_Z);
  b.add(cab.root);

  const watch = functional.item({ id: 'watch', item: 'pocket_watch', size: [0.06, 0.016, 0.07] });
  watch.setVisual(pocketWatch);
  cab.drawers[belonging - 1].put(watch.root, [0.12, 0.02]);

  b.add(new THREE.HemisphereLight(0xdfe8f5, 0x6f6a62, 1.3));
  const sun = new THREE.DirectionalLight(0xfff2e0, 2.0);
  sun.position.set(2, 6, 4);
  b.add(sun);
  return b.root;
}

// --- final art (visual space: origin bottom centre, front +Z) ---

export function carcassVisual(c) {
  const b = builder();
  const M = MAT.woodWalnut;
  const { width: W, height: H, depth: D, top: T, wall: S, plinth: P } = c;
  b.box(M, [0, H - T / 2, 0.005], W + 0.02, T, D + 0.01, { bevel: 0.005 });
  for (const s of [-1, 1]) b.box(M, [s * (W / 2 - S / 2), (H - T) / 2, 0], S, H - T, D, { bevel: 0.002 });
  b.box(M, [0, (H - T) / 2, -D / 2 + S / 2], W - 2 * S, H - T, S);
  b.box(M, [0, P / 2, -0.01], W - 2 * S, P, D - 0.02, { bevel: 0.002 });
  for (const s of c.slots.slice(1)) b.box(M, [0, s.y, 0.0], W - 2 * S, 0.012, D - S);
  return b.root;
}

export function drawerVisual(c) {
  const b = builder();
  const M = MAT.woodWalnut, inner = MAT.woodPine, brass = MAT.metalBrass;
  const { width: W, height: H, depth: D, front: F } = c;
  b.box(M, [0, H / 2, D / 2 - F / 2], W, H, F, { bevel: 0.004 });
  b.box(inner, [0, 0.005, -F / 2], W - 0.02, 0.01, D - F);
  for (const s of [-1, 1]) b.box(inner, [s * (W / 2 - 0.016), H * 0.4, -F / 2], 0.012, H * 0.8, D - F);
  b.box(inner, [0, H * 0.4, -D / 2 + 0.006], W - 0.02, H * 0.8, 0.012);
  b.rod(brass, [-0.08, H / 2, D / 2 + 0.03], [0.08, H / 2, D / 2 + 0.03], 0.007);
  for (const s of [-1, 1]) b.rod(brass, [s * 0.075, H / 2, D / 2], [s * 0.075, H / 2, D / 2 + 0.03], 0.005);
  return b.root;
}

export function pocketWatch(c) {
  const b = builder();
  const [w, h] = c.size;
  const brass = MAT.metalBrass, face = MAT.ceramic;
  b.rod(brass, [0, 0, 0.005], [0, h, 0.005], w / 2, { segments: 32 });                  // case
  b.rod(face, [0, h, 0.005], [0, h + 0.002, 0.005], w / 2 - 0.004, { segments: 32 });   // dial
  b.loop(brass, [0, h / 2, -w / 2 + 0.002], 0.006, 0.0015);                               // bow
  return b.root;
}

// --- tours: ordinary controls; each tour starts in a fresh game ---

const approach = [{ walk: [0, -0.75] }];

export const tours = {
  // The intended search: the wrong drawer first, then the right one; collect once.
  intended: [
    ...approach,
    { look: { object: 'drawer_1' } },
    { input: { press: 'e' } },                           // wrong drawer
    { settle: true },
    { assert: { objects: { drawer_1: { open: true } }, counts: { collected: 0 } } },
    { screenshot: 'wrong_drawer' },
    { input: { press: 'e' } },                           // close it again (recovery)
    { settle: true },
    { look: { object: 'drawer_2' } },
    { input: { press: 'e' } },                           // right drawer
    { settle: true },
    { screenshot: 'right_drawer' },
    { look: { object: 'watch' } },
    { input: { press: 'e' } },                           // take the watch
    { wait: 0.2 },
    { assert: { inventory: { pocket_watch: 1 }, objects: { watch: { collected: true } }, counts: { collected: 1 } } },
    { look: { object: 'drawer_2' } },
    { input: { press: 'e' } },
    { settle: true },
    { assert: { objects: { drawer_1: { open: false }, drawer_2: { open: false } }, inventory: { pocket_watch: 1 } } },
  ],
  // Collection happens exactly once: pressing again where the watch was hits the drawer.
  collect_once: [
    ...approach,
    { look: { object: 'drawer_2' } }, { use: true }, { settle: true },
    { look: { object: 'watch' } },
    { use: true, expect: { result: 'collected', item: 'pocket_watch' } },
    { use: true, expect: { object: 'drawer_2', result: 'closing' } },
    { settle: true },
    { assert: { inventory: { pocket_watch: 1 }, counts: { collected: 1 } } },
  ],
  // Failure: the watch cannot be taken through the closed drawer, from out of
  // reach, or before its drawer is opened.
  closed_drawer: [
    ...approach,
    { look: { object: 'watch' } },                       // aim straight at it, through the drawer front
    { use: true },
    { input: { press: 'e' } },
    { wait: 0.3 },
    { assert: { inventory: {}, objects: { watch: { collected: false } }, counts: { collected: 0 } } },
    { walk: [0, 1.5] },                                  // out of reach
    { look: { object: 'drawer_2' } },
    { use: true, expect: { result: 'nothing' } },
  ],
  // Walk past: the drawers stay shut and nothing is collected.
  walk_past: [
    { walk: [-1.4, -0.6] },
    { walk: [1.4, -0.6] },
    { assert: { objects: { drawer_1: { open: false, t: 0 }, drawer_2: { open: false, t: 0 }, drawer_3: { open: false, t: 0 } }, no_events: [{}] } },
  ],
  // Blocked opening: standing against the cabinet, the drawer stops before
  // touching the player; stepping back lets it open.
  blocked: [
    { walk: [0.1, -1.12] },                              // right up against the drawer fronts
    { look: { object: 'drawer_2' } },
    { use: true, expect: { object: 'drawer_2', result: 'opening' } },
    { wait: 0.6 },
    { assert: { events: [{ type: 'opening', object: 'drawer_2' }, { type: 'blocked', object: 'drawer_2' }], counts: { opened: 0 } } },
    { walk: [0.1, -0.6] },                               // step back
    { settle: true },
    { assert: { objects: { drawer_2: { open: true, t: 1 } }, counts: { opened: 1 } } },
  ],
  // Leave and come back: the saved state survives a reload.
  persistence: [
    ...approach,
    { look: { object: 'drawer_2' } }, { use: true }, { settle: true },
    { look: { object: 'watch' } }, { use: true, expect: { result: 'collected' } },
    { look: { object: 'drawer_3' } }, { use: true }, { settle: true },   // leave the top drawer open
    { reload: true },
    { assert: { inventory: { pocket_watch: 1 }, objects: { watch: { collected: true }, drawer_2: { open: true }, drawer_3: { open: true }, drawer_1: { open: false } } } },
    { screenshot: 'after_reload' },
    ...approach,
    { look: { object: 'drawer_2' } },
    { use: true, expect: { object: 'drawer_2', result: 'closing' } },   // the watch is gone: the ray reaches the drawer
    { settle: true },
    { assert: { inventory: { pocket_watch: 1 } } },
  ],
  // Reset restores everything (and clears the save); the search works again.
  reset: [
    ...approach,
    { look: { object: 'drawer_2' } }, { use: true }, { settle: true },
    { look: { object: 'watch' } }, { use: true },
    { reset: true },
    { assert: { inventory: {}, objects: { watch: { collected: false }, drawer_2: { open: false, t: 0 } }, no_events: [{}] } },
    { reload: true },                                    // the reset also cleared the save
    { assert: { inventory: {}, objects: { watch: { collected: false }, drawer_2: { open: false } } } },
    ...approach,
    { look: { object: 'drawer_2' } }, { use: true }, { settle: true },
    { look: { object: 'watch' } }, { use: true, expect: { result: 'collected' } },
  ],
};
