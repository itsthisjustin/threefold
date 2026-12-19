import * as THREE from 'three';
import { builder } from 'threefold/authoring';
import { buildingPlan, floorHeight, effectTypes } from './interior-plan.mjs';
import { interiorArt } from './interior-art.mjs';
export { params, buildingPlan, roomPlan, floorHeight } from './interior-plan.mjs';
export { interiorFinishes } from './interior-finishes.mjs';

export const id = 'interior';
export const stage = false;

function fill(b, art, room) {
  for (const a of room.furniture) {
    const group = b.at([a.x, 0, a.z], a.yaw, () => art.furniture(a, room.seed));
    group.name = a.id;
  }
}

/** Add furniture and its collision without replacing an existing room shell. */
export function furnishings(room, finish = 'heritage', options) {
  const b = builder();
  fill(b, interiorArt(b, finish, options), room);
  return b.root;
}

/** Place a single belonging on an authored tabletop. Its origin rests on the surface. */
export function personalEffect(type, finish = 'heritage', options) {
  if (!effectTypes.has(type)) throw new RangeError('Unknown personal effect');
  const b = builder();
  interiorArt(b, finish, options).effect(type);
  b.root.name = type;
  return b.root;
}

function shell(b, art, p, level) {
  const { box, mat, frame, teal, wood, dark, gold, glow } = art;
  const { width, depth, back, hallWidth, rows, cols } = p;
  const X = width / 2,
    Z = depth / 2,
    full = p.walls === 'full',
    high = floorHeight - 0.14;
  const low = full ? high : 0.54;
  // Each wall is emitted once. The casing and skirting stop at the jambs.
  function wall(x, z, yaw, len, height, door = false, opening) {
    b.at([x, 0, z], yaw, () => {
      const finish = height === high ? mat(0xe4cfae, 'wallpaper') : mat(teal, 'enamel');
      const half = door ? 0.59 : 0;
      const piece = (u, w) => {
        box(finish, u, height / 2, 0, w, height, 0.12);
        b.solid([w, height, 0.12], [u, height / 2, 0]);
        for (const side of [-1, 1]) {
          box(dark, u, 0.074, side * 0.072, w, 0.148, 0.024);
          if (height === high) {
            box(mat(teal, 'enamel'), u, 0.511, side * 0.066, w, 0.722, 0.012);
            box(wood, u, 0.894, side * 0.078, w, 0.06, 0.038);
            for (let j = 0.16; j < w; j += 0.45)
              box(dark, u - w / 2 + j, 0.51, side * 0.079, 0.028, 0.714, 0.014);
          }
        }
        box(dark, u, height - 0.028, 0, w, 0.056, 0.154);
      };
      if (door) {
        const w = len / 2 - half;
        for (const sign of [-1, 1]) {
          piece(sign * (half + w / 2), w);
          box(wood, sign * half, Math.min(height, 2.2) / 2, 0, 0.08, Math.min(height, 2.2), 0.165);
        }
        if (height > 2.2) {
          box(finish, 0, (2.2 + height) / 2, 0, 2 * half, height - 2.2, 0.12);
          b.solid([2 * half, height - 2.2, 0.12], [0, (2.2 + height) / 2, 0]);
          box(dark, 0, 2.2, 0, 1.33, 0.094, 0.18);
        }
      } else piece(0, len);
      if (opening && !door && height === high) {
        const { u, span, picture } = opening;
        const casing = b.at([u, 0, 0], () => art.window(span, p.time));
        casing.name = 'Window and curtains';
        if (picture !== undefined) b.at([picture, 1.37, 0.081], () => frame(0.63, 0.79));
      }
    });
  }
  for (const room of level.rooms) {
    const { x, z, width: w, depth: d, row, col, kind, windows } = room;
    const left = x - w / 2,
      rear = z - d / 2;
    // Door positions remain identical between the cutaway and full versions.
    wall(x, rear, 0, w - 0.12, row === 0 ? high : low, rows === 1 && kind === 'hallway', windows.back);
    if (row === rows - 1) wall(x, Z, 180, w - 0.12, low, rows === 1, windows.front);
    wall(left, z, 90, d, col === 0 ? high : low, col === 1, windows.left);
    wall(x + w / 2, z, -90, d, low, rows > 1 && col === 0, windows.right);
    const group = b.at([x, 0, z], () => {
      b.floor(mat(dark), [-w / 2, -d / 2, w / 2, d / 2], 0, 0.14);
      b.panel(art.flooring(room), [0, 0.002, 0], w - 0.07, d - 0.07, { rotation: [-90, 0, 0] });
      fill(b, art, room);
      b.light([0, 2.52, 0], 0xffc282, p.time === 'evening' ? 4.7 : 3.1, 5.8);
      if (full) {
        art.post(dark, 0, 2.64, 0, 0.016, 0.34);
        art.post(glow, 0, 2.59, 0, 0.21, 0.12, 0.09);
      }
    });
    group.name = room.id + '_' + kind;
  }
  if (rows > 1) {
    const x = level.hallX,
      h = hallWidth / 2;
    b.floor(mat(dark), [x - h, back, x + h, Z], 0, 0.14);
    b.panel(art.floor, [x, 0.001, 0], hallWidth - 0.08, depth, { rotation: [-90, 0, 0] });
    for (let j = 0; j < rows; j++) {
      const z = back + ((j + 0.5) * depth) / rows;
      b.panel(art.carpet, [x, 0.004, z], 1.04, depth / rows - 0.06, { rotation: [-90, 0, 0] });
      b.light([x, 2.32, z], 0xffb865, 2, 3.5);
    }
    if (!level.floor) wall(x, Z, 180, hallWidth - 0.12, low, true);
    else wall(x, Z, 180, hallWidth - 0.12, low);
    if (p.floors === 1) wall(x, back, 0, hallWidth - 0.12, high);
    if (cols === 1) wall(X, 0, -90, depth, low);
    if (full) {
      for (const room of level.rooms) {
        const side = room.col === 0 ? -1 : 1;
        b.at([x + side * (h - 0.086), 1.26, room.z - 0.99], side < 0 ? 90 : -90, () => frame(0.55, 0.67));
        b.at([x + side * (h - 0.14), 1.8, room.z + 0.93], () => {
          art.post(wood, 0, -0.035, 0, 0.094, 0.044);
          art.post(glow, 0, 0, 0, 0.076, 0.196);
          art.post(wood, 0, 0.196, 0, 0.094, 0.035);
        });
      }
    }
  }
  if (p.floors === 1) return;

  // Rear cross hall connects both landings. Upper slabs leave the entire
  // flight open. Every flight rises in the same direction (+X).
  const z = back - 1.98,
    run = 4.08,
    half = run / 2,
    start = back - 2.64;
  const slab = (x0, z0, x1, z1) => b.floor(mat(wood), [x0, z0, x1, z1], 0, 0.14);
  slab(-X, back - 1.32, X, back);
  slab(-X, start, -half, back - 1.32);
  slab(half, start, X, back - 1.32);
  if (level.floor === 0) slab(-half, start, half, back - 1.32);
  wall(0, start, 0, width - 0.12, high, false, { u: 0, span: 2.18 });
  for (const side of [-1, 1]) wall(side * X, z + 0.66, side < 0 ? 90 : -90, 2.64, low);
  box(dark, 0, 0.93, back - 1.32, run, 0.084, 0.09);
  b.solid([run, 0.95, 0.08], [0, 0.475, back - 1.32]);
  for (let i = 0; i <= 12; i++) box(wood, -half + (i * run) / 12, 0.45, back - 1.32, 0.048, 0.9, 0.048);
  if (level.floor + 1 < p.floors) {
    const n = 17,
      step = run / n,
      rise = floorHeight / n;
    for (let j = 0; j < n; j++) {
      const x = -half + (j + 0.5) * step,
        y = (j + 1) * rise;
      box(dark, x, y - rise / 2, z, step, rise, 1.21);
      box(wood, x - 0.009, y - 0.021, z, step + 0.018, 0.042, 1.24);
      if (j % 2 === 0) box(dark, x, y + 0.42, z + 0.575, 0.046, 0.84, 0.046);
    }
    const angle = (Math.atan2(floorHeight, run) * 180) / Math.PI,
      length = Math.hypot(run, floorHeight);
    box(gold, 0, floorHeight / 2 + 0.92, z + 0.575, length, 0.062, 0.068, 0, [0, 0, angle]);
    b.solid([length, 0.09, 1.23], [0, floorHeight / 2 + 0.047, z], { rotation: [0, 0, angle] });
  }
  b.light([0, 2.4, back - 0.72], 0xffce81, 4, 6);
}

/** Studio defaults to a cutaway. Use full + stacked for assembled geometry. */
export default function interior(options = {}) {
  const p = buildingPlan(options),
    b = builder(),
    art = interiorArt(b, p.finish);
  const all = ['stacked', 'exploded'].includes(p.display);
  const selected =
    p.display === 'top' ? p.floors - 1 : p.display === 'second' ? Math.min(1, p.floors - 1) : 0;
  const levels = all ? p.levels : [p.levels[selected]];
  const gap = p.display === 'exploded' ? floorHeight + 3.6 : floorHeight;
  for (const [i, level] of levels.entries()) {
    const g = b.at([0, i * gap, 0], () => shell(b, art, p, level));
    g.name = 'level_' + level.floor;
  }
  const evening = p.time === 'evening';
  b.add(new THREE.HemisphereLight(0xffeee0, 0xb99485, evening ? 0.63 : 1.36));
  const sun = new THREE.DirectionalLight(evening ? 0x90b6ed : 0xffe1af, evening ? 0.72 : 2.15);
  sun.position.set(-4, 8, 3);
  b.add(sun);
  const D = p.totalDepth,
    z = (p.depth - D) / 2;
  const height = (levels.length - 1) * gap;
  // Fit the eight corners, including the top of the last storey.
  const aim = new THREE.Vector3(0, (height + 2.85) / 2, z);
  const axis = new THREE.Vector3(0.38, height ? 0.82 : 1.18, 1).normalize();
  const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), axis).normalize();
  const up = new THREE.Vector3().crossVectors(axis, right);
  let distance = 0;
  for (const x of [-p.width / 2, p.width / 2])
    for (const y of [0, height + 3])
      for (const dz of [-D / 2, D / 2]) {
        const v = new THREE.Vector3(x, y - aim.y, dz);
        const half = Math.max(Math.abs(v.dot(right)) / 1.6, Math.abs(v.dot(up)));
        distance = Math.max(distance, v.dot(axis) + half / Math.tan((19 * Math.PI) / 180));
      }
  const views = {
    overview: {
      eye: axis
        .multiplyScalar(distance * 1.04)
        .add(aim)
        .toArray(),
      target: aim.toArray(),
      fov: 38,
    },
    plan: { eye: [0, height + 1.55 * D + 0.7, z + 0.001], target: [0, height, z], fov: 40 },
  };
  const level = levels[0];
  if (p.rows > 1)
    views.hallway = {
      eye: [level.hallX, 1.54, p.depth / 2 - 0.3],
      target: [level.hallX, 1.26, p.back],
      fov: 70,
    };
  if (p.floors > 1)
    views.stairs = {
      eye: [-p.width / 2 + 0.38, 1.65, p.back - 0.34],
      target: [0.45, 1.56, p.back - 1.9],
      fov: 74,
    };
  for (const [i, floor] of levels.entries())
    for (const room of floor.rooms) {
      const side = room.door === 'right' ? 1 : room.door === 'left' ? -1 : 0;
      const view = {
        eye: [
          room.x + side * (room.width / 2 - 0.17),
          i * gap + 1.56,
          room.z + (side ? 0 : room.depth / 2 - 0.17),
        ],
        target: [room.x, i * gap + 1, room.z],
        fov: 77,
      };
      if (!views[room.kind]) views[room.kind] = view;
      else views[room.kind + '_' + room.slot] = view;
    }
  const assignments =
    p.rows === 1 ? [] : levels.flatMap((l) => l.rooms.map(({ slot, suggested }) => ({ slot, suggested })));
  const result = { root: b.root, views, assignments, plan: p };
  if (p.rows > 1 && p.display === 'stacked' && p.walls === 'full') {
    const entrance = p.depth / 2 - 0.65;
    result.player = { spawn: { position: [level.hallX, 0.02, entrance], yaw: 0 }, fov: 73 };
    const route = [];
    // Walk through a doorway on each floor, then take the stairs. Checking
    // height catches false positives from walking underneath the landing.
    for (const l of levels) {
      const room = l.rooms[0],
        x = l.hallX,
        y = l.floor * floorHeight;
      if (!l.floor) for (let z = entrance - 4; z > room.z; z -= 4) route.push({ walk: [x, z] });
      route.push(
        { walk: [x, room.z] },
        { walk: [x - 1.42, room.z] },
        { assert: { player: { near: [x - 1.42, y, room.z], within: 0.25 } } },
        { walk: [x, room.z] },
      );
      if (l === levels.at(-1)) break;
      const landing = p.back - 0.63,
        flight = p.back - 1.98;
      for (const pt of [
        [x, landing],
        [-2.63, landing],
        [-2.63, flight],
        [2.63, flight],
        [2.63, landing],
        [levels[l.floor + 1].hallX, landing],
      ])
        route.push({ walk: pt });
      route.push({ assert: { player: { y_min: y + floorHeight - 0.16, y_max: y + floorHeight + 0.16 } } });
    }
    result.tours = { upstairs: route };
  }
  return result;
}
