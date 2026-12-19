// threefold/authoring functional: functional contracts with substitutable visuals.
//
// A functional object exists independently of what it looks like. Its contract
// owns the stable id, dimensions, origin, pivot, collision, interaction box,
// anchors, events and persistence; its visual owns geometry and materials only.
// Swapping the visual (graybox <-> final) must not change behaviour, so the
// contract builds the collider and the interaction box from its own
// dimensions, never from the visual, and strips any behaviour metadata a
// visual carries (with a warning).
//
//   const door = functional.door({ id: 'service_door', width: 1.2, height: 2.1, thickness: 0.04, hinge: 'left', swingDegrees: 90 });
//   door.setVisual('graybox');                 // the default
//   door.setVisual(weatheredDoor);             // an Object3D, or (contract) => Object3D
//   scene.add(door.root);
//
// Visual space: a visual is authored with its origin at the bottom centre of
// the part (door leaf, drawer box, cabinet carcass), front facing +Z, in
// meters. The contract places it.
//
// The visual representation actually used is chosen globally, so the same
// source can be tested both ways: setVisualMode('graybox' | 'final') (the CLI's
// --visual flag). In 'graybox' mode setVisual(object) is recorded but the
// graybox is shown; in 'final' mode an object without a final visual falls
// back to the graybox and says so.

import * as THREE from 'three';
import { meta } from './index.mjs';

let MODE = 'final';
export function setVisualMode(mode = 'final') {
  if (!['graybox', 'final'].includes(mode)) throw new Error(`visual mode must be graybox or final, not '${mode}'`);
  MODE = mode;
}
export function visualMode() { return MODE; }

const FIT_TOLERANCE = 0.03; // meters a visual may differ from the contract's envelope

const BEHAVIOUR = ['collision', 'interaction', 'collectible', 'container', 'inspectable', 'lock', 'persistent', 'motion', 'id', 'contract'];

const v3 = (a) => new THREE.Vector3(...a);

/** Bounds of an object in the space of `frame` (both already in one tree or standalone). */
function localBounds(obj) {
  obj.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(obj.matrixWorld).invert();
  const box = new THREE.Box3();
  obj.traverse((o) => {
    if (!o.isMesh || !o.visible) return;
    o.geometry.computeBoundingBox();
    const b = o.geometry.boundingBox.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
    box.union(b);
  });
  return box;
}

/** Remove behaviour metadata from a visual; returns warnings. */
function sanitize(visual, id) {
  const warnings = [];
  visual.traverse((o) => {
    const m = o.userData?.threefold;
    if (!m) return;
    for (const k of BEHAVIOUR) {
      if (m[k] !== undefined) {
        warnings.push(`${id}: the visual's '${o.name || o.type}' sets ${k}; the functional contract owns ${k}, so it is ignored`);
        delete m[k];
      }
    }
  });
  return warnings;
}

/** Compare a visual's bounds with the contract's envelope { min, max } (visual space). */
function checkFit(id, box, env, { ignoreZ = false } = {}) {
  const out = [];
  if (box.isEmpty()) return [`${id}: the visual has no visible geometry`];
  const axes = ignoreZ ? ['x', 'y'] : ['x', 'y', 'z'];
  for (const a of axes) {
    const size = box.max[a] - box.min[a], want = env.max[a] - env.min[a];
    if (Math.abs(size - want) > FIT_TOLERANCE) out.push(`${id}: visual is ${size.toFixed(3)} m along ${a}; the contract is ${want.toFixed(3)} m (tolerance ${FIT_TOLERANCE} m)`);
    else if (Math.abs(box.min[a] - env.min[a]) > FIT_TOLERANCE) out.push(`${id}: visual is offset ${(box.min[a] - env.min[a]).toFixed(3)} m along ${a} from the contract (check its origin: bottom centre, front +Z)`);
  }
  return out;
}

/**
 * The shared part of every contract: a visual slot with graybox and final
 * representations.
 */
function visualSlot({ id, container, graybox, envelope, fitOptions, contract, onWarnings }) {
  let final = null, current = null;
  const slot = {
    get final() { return final; },
    /** 'graybox', an Object3D, or (contract) => Object3D. */
    set(v) {
      if (v === 'graybox' || v == null) final = null;
      else final = v;
      return slot.refresh();
    },
    refresh() {
      if (current) container.remove(current);
      const warnings = [];
      let obj, kind;
      if (MODE === 'final' && final) {
        obj = typeof final === 'function' ? final(contract) : final;
        if (!obj?.isObject3D) throw new Error(`${id}: setVisual needs 'graybox', an Object3D or a function returning one`);
        if (obj.parent) obj = obj.clone();
        kind = 'final';
        warnings.push(...sanitize(obj, id));
        warnings.push(...checkFit(id, localBounds(obj), envelope, fitOptions));
      } else {
        obj = graybox();
        kind = 'graybox';
        if (MODE === 'final' && !final) warnings.push(`${id}: no final visual; showing the graybox`);
      }
      obj.name = obj.name || `${id}_${kind}`;
      meta(obj, { visual: kind });
      container.add(obj);
      current = obj;
      onWarnings(warnings);
      return slot;
    },
    get kind() { return current?.userData.threefold.visual; },
  };
  return slot;
}

function warnInto(obj) {
  return (warnings) => {
    const c = obj.userData.threefold.contract;
    c.warnings = [...(c.warnings || []).filter((w) => !w.startsWith('visual:')), ...warnings.map((w) => `visual: ${w}`)];
    if (!c.warnings.length) delete c.warnings;
  };
}

// graybox stand-ins: plain materials, shared so the stand-ins batch together
const GRAYBOX = { light: new THREE.MeshStandardMaterial({ color: 0xe6e6e0, roughness: 0.6 }),
  dark: new THREE.MeshStandardMaterial({ color: 0x141417, roughness: 0.5 }),
  item: new THREE.MeshStandardMaterial({ color: 0x5973a0, roughness: 0.6 }) };
const GRAY = () => GRAYBOX.light;
const GRAY_DARK = () => GRAYBOX.dark;

// ---------------------------------------------------------------------------
// Door

/**
 * A hinged door in a wall opening. The returned root's origin is the centre of
 * the opening at floor level, the door's front faces +Z, and the leaf swings
 * away from the front (swing: 'away') or towards it ('toward').
 */
export function door({
  id, width = 1.2, height = 2.1, thickness = 0.04, hinge = 'left', swingDegrees = 90, swing = 'away',
  duration = 0.8, clearance = 0.01, latch = true, latchSound, persistent = false, prompt = 'Open door',
} = {}) {
  if (!id || !/^[A-Za-z0-9_]+$/.test(id)) throw new Error(`functional.door: id must be letters, digits and _ (got '${id}')`);
  if (!['left', 'right'].includes(hinge)) throw new Error(`functional.door ${id}: hinge must be left or right`);
  const side = hinge === 'left' ? 1 : -1;           // leaf extends +x from a left hinge
  const away = swing === 'away' ? 1 : -1;
  const angle = side * away * swingDegrees;          // +angle about Y swings +x towards -z
  const leafCenter = [side * width / 2, clearance + height / 2, 0];
  const handleX = side * (width - 0.1);

  const root = new THREE.Group();
  root.name = `${id}_frame`;
  const contract = {
    type: 'door', id, width, height, thickness, hinge, swing, swingDegrees, duration, clearance,
    pivot: [-side * width / 2, 0, 0],
    anchors: {
      hinge: { position: [-side * width / 2, 0, 0] },
      handle_front: { position: [-side * width / 2 + handleX, 1.0, thickness / 2 + 0.03] },
      handle_back: { position: [-side * width / 2 + handleX, 1.0, -thickness / 2 - 0.03] },
    },
    visualSpace: 'origin at the bottom centre of the leaf, front +Z',
  };
  meta(root, { contract });

  // the moving part: origin on the hinge line, at floor level
  const leaf = new THREE.Group();
  leaf.name = id;
  leaf.position.set(-side * width / 2, 0, 0);
  meta(leaf, {
    id, motion: 'independent', persistent,
    interaction: {
      type: 'hinge', axis: [0, 1, 0], angle, pivot: [0, 0, 0], duration, prompt, latch,
      ...(latchSound ? { latch_sound: latchSound } : {}),
      // the raycast target: the leaf plus handle depth, from the contract
      target: { type: 'box', size: [width, height, thickness + 0.12], position: leafCenter },
    },
  });
  root.add(leaf);
  // the collider: the leaf's box, a child of the moving part (shares its transform)
  const collider = new THREE.Object3D();
  collider.name = `${id}_collider`;
  collider.position.set(...leafCenter);
  meta(collider, { collision: { type: 'box', size: [width, height, thickness] } });
  leaf.add(collider);
  // the visual container: visual space = bottom centre of the leaf
  const container = new THREE.Group();
  container.name = `${id}_visual`;
  container.position.set(side * width / 2, clearance, 0);
  leaf.add(container);

  const graybox = () => {
    const g = new THREE.Group();
    const L = new THREE.Mesh(new THREE.BoxGeometry(width, height, thickness), GRAY());
    L.position.y = height / 2;
    g.add(L);
    const hx = handleX - side * width / 2;           // handle in visual space
    for (const s of [1, -1]) {
      const h = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.025, 0.025), GRAY_DARK());
      h.position.set(hx, 1.0 - clearance, s * (thickness / 2 + 0.03));
      g.add(h);
    }
    return g;
  };
  const envelope = { min: v3([-width / 2, 0, -thickness / 2]), max: v3([width / 2, height, thickness / 2]) };
  const slot = visualSlot({ id, container, graybox, envelope, fitOptions: { ignoreZ: true }, contract, onWarnings: warnInto(root) });
  slot.refresh();
  return {
    id, root, leaf, contract,
    setVisual(v) { slot.set(v); return this; },
    get visual() { return slot.kind; },
  };
}

// ---------------------------------------------------------------------------
// Drawer and cabinet

/**
 * A drawer: an open box that slides along +Z. Its root origin is the centre
 * of the drawer's bottom at the closed position. Things put in it with
 * drawer.put(obj, [x, z]) sit on its floor and move with it.
 */
export function drawer({
  id, width = 0.8, height = 0.2, depth = 0.4, travel, duration = 0.35, capacity = 8, persistent = true,
  front = 0.02, prompt = 'Open drawer',
} = {}) {
  if (!id || !/^[A-Za-z0-9_]+$/.test(id)) throw new Error(`functional.drawer: id must be letters, digits and _ (got '${id}')`);
  travel = travel ?? Math.min(0.34, depth * 0.75);
  const root = new THREE.Group();
  root.name = id;
  const floorY = 0.012;
  const contract = {
    type: 'drawer', id, width, height, depth, travel, duration, front,
    anchors: { interior: { position: [0, floorY, 0], size: [width - 0.04, height - floorY, depth - 0.04] }, handle: { position: [0, height / 2, depth / 2 + 0.03] } },
    visualSpace: 'origin at the bottom centre of the drawer box, front +Z',
  };
  meta(root, {
    id, motion: 'independent', persistent, contract,
    interaction: {
      type: 'slider', axis: [0, 0, 1], distance: travel, duration, prompt,
      // the whole drawer plus its handle: aiming into an open drawer hits the
      // drawer (or what is in it), not the one below. While closed, the
      // carcass's collider hides all but the front.
      target: { type: 'box', size: [width, height, depth + 0.06], position: [0, height / 2, 0.03] },
    },
    container: { capacity, anchor: 'interior' },
  });
  // collider: the front panel only, so a drawer that is open blocks the player
  // like a real one and the contents stay reachable
  const collider = new THREE.Object3D();
  collider.name = `${id}_collider`;
  collider.position.set(0, height / 2, depth / 2 - front / 2);
  meta(collider, { collision: { type: 'box', size: [width, height, front] } });
  root.add(collider);
  const container = new THREE.Group();
  container.name = `${id}_visual`;
  root.add(container);
  const contents = new THREE.Group();
  contents.name = `${id}_contents`;
  contents.position.set(0, floorY, 0);
  root.add(contents);

  const graybox = () => {
    const g = new THREE.Group();
    const M = GRAY();
    const part = (w, h, d, x, y, z, mat = M) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); g.add(m); };
    part(width, height, front, 0, height / 2, depth / 2 - front / 2);                     // front
    part(width - 0.02, 0.01, depth - front, 0, 0.005, -front / 2);                           // bottom
    for (const s of [-1, 1]) part(0.01, height * 0.8, depth - front, s * (width / 2 - 0.015), height * 0.4, -front / 2);
    part(width - 0.02, height * 0.8, 0.01, 0, height * 0.4, -depth / 2 + 0.005);             // back
    part(0.16, 0.02, 0.02, 0, height / 2, depth / 2 + 0.03, GRAY_DARK());                   // handle
    return g;
  };
  const envelope = { min: v3([-width / 2, 0, -depth / 2]), max: v3([width / 2, height, depth / 2]) };
  const slot = visualSlot({ id, container, graybox, envelope, fitOptions: { ignoreZ: true }, contract, onWarnings: warnInto(root) });
  slot.refresh();
  return {
    id, root, contract,
    setVisual(v) { slot.set(v); return this; },
    get visual() { return slot.kind; },
    /** Put an object on the drawer floor at [x, z] (drawer space). It moves with the drawer. */
    put(obj, [x, z] = [0, 0]) {
      const half = [width / 2 - 0.03, depth / 2 - 0.03];
      if (Math.abs(x) > half[0] || Math.abs(z) > half[1]) throw new Error(`${id}.put: [${x}, ${z}] is outside the drawer interior (±${half[0].toFixed(2)}, ±${half[1].toFixed(2)})`);
      obj.position.x += x; obj.position.z += z;
      contents.add(obj);
      return obj;
    },
  };
}

/**
 * A chest of drawers: a static carcass with stacked drawers. The root origin is
 * the centre of the footprint on the floor, front +Z. cabinet.drawers[i] are
 * drawer contracts (setVisual, put). cabinet.setVisual(v) sets the carcass
 * visual; v may be (contract) => Object3D.
 */
export function cabinet({
  id, width = 0.9, height = 0.95, depth = 0.46, drawers = 3, plinth = 0.08, top = 0.02, wall = 0.02,
  persistent = true, drawerIds,
} = {}) {
  if (!id || !/^[A-Za-z0-9_]+$/.test(id)) throw new Error(`functional.cabinet: id must be letters, digits and _ (got '${id}')`);
  const root = new THREE.Group();
  root.name = id;
  const slotH = (height - plinth - top) / drawers;
  const contract = {
    type: 'cabinet', id, width, height, depth, drawers, plinth, top, wall,
    anchors: { top: { position: [0, height, 0], size: [width, 0, depth] } },
    slots: Array.from({ length: drawers }, (_, i) => ({ y: plinth + slotH * i, height: slotH })),
    visualSpace: 'origin at the centre of the footprint on the floor, front +Z (carcass only; drawers have their own visuals)',
  };
  meta(root, {
    id, persistent, contract,
    // the carcass collider comes from the contract: the box behind the drawer fronts
    collision: { type: 'box', size: [width, height, depth - 0.02], position: [0, height / 2, -0.01] },
  });
  const carcass = new THREE.Group();
  carcass.name = `${id}_visual`;
  root.add(carcass);
  const list = [];
  for (let i = 0; i < drawers; i++) {
    const did = drawerIds?.[i] || `${id}_drawer_${i + 1}`;
    const d = drawer({ id: did, width: width - 2 * wall - 0.006, height: slotH - 0.008, depth: depth - 0.03, persistent });
    d.root.position.set(0, plinth + slotH * i + 0.004, 0.012);
    root.add(d.root);
    list.push(d);
  }
  const graybox = () => {
    const g = new THREE.Group();
    const M = GRAY();
    const part = (w, h, d, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), M); m.position.set(x, y, z); g.add(m); };
    part(width, top, depth, 0, height - top / 2, 0);
    for (const s of [-1, 1]) part(wall, height - top, depth, s * (width / 2 - wall / 2), (height - top) / 2, 0);
    part(width - 2 * wall, height - top, wall, 0, (height - top) / 2, -depth / 2 + wall / 2);
    part(width - 2 * wall, plinth, depth - 0.02, 0, plinth / 2, -0.01);
    return g;
  };
  const envelope = { min: v3([-width / 2, 0, -depth / 2]), max: v3([width / 2, height, depth / 2]) };
  const slot = visualSlot({ id, container: carcass, graybox, envelope, fitOptions: {}, contract, onWarnings: warnInto(root) });
  slot.refresh();
  return {
    id, root, contract, drawers: list,
    setVisual(v) { slot.set(v); return this; },
    get visual() { return slot.kind; },
  };
}

// ---------------------------------------------------------------------------
// Collectible item

/**
 * A belonging the player can pick up. Its origin is the bottom centre; size is
 * the interaction box (what the player aims at). The visual is substitutable.
 */
export function item({ id, item: itemId, size = [0.06, 0.03, 0.06], count = 1, persistent = true, prompt = 'Take' } = {}) {
  if (!id || !/^[A-Za-z0-9_]+$/.test(id)) throw new Error(`functional.item: id must be letters, digits and _ (got '${id}')`);
  if (!itemId) throw new Error(`functional.item ${id}: item (the inventory id) is required`);
  const root = new THREE.Group();
  root.name = id;
  const contract = { type: 'item', id, item: itemId, size, visualSpace: 'origin at the bottom centre, front +Z' };
  meta(root, {
    id, persistent, contract,
    collectible: { item: itemId, count, prompt },
    interaction: { type: 'inspect', target: { type: 'box', size: size.map((v) => v + 0.02), position: [0, size[1] / 2, 0] } },
  });
  const container = new THREE.Group();
  container.name = `${id}_visual`;
  root.add(container);
  const graybox = () => { const m = new THREE.Mesh(new THREE.BoxGeometry(...size), GRAYBOX.item); m.position.y = size[1] / 2; return m; };
  const envelope = { min: v3([-size[0] / 2, 0, -size[2] / 2]), max: v3([size[0] / 2, size[1], size[2] / 2]) };
  const slot = visualSlot({ id, container, graybox, envelope, fitOptions: {}, contract, onWarnings: warnInto(root) });
  slot.refresh();
  return { id, root, contract, setVisual(v) { slot.set(v); return this; }, get visual() { return slot.kind; } };
}

export const functional = { door, drawer, cabinet, item, setVisualMode, visualMode };
