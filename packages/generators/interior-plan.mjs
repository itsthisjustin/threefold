// Metres, Y up. A room's plan is local to its floor centre. Rectangles are
// axis-aligned, including the already rotated footprint of each furnishing.
import { rng } from 'threefold/authoring';
import { parseParameters } from '../authoring/params.mjs';

const choice = (description, ...values) => ({ type: 'string', description, values, default: values[0] });
const integer = (description, min, max, value) => ({ type: 'integer', description, min, max, default: value });
export const params = {
  seed: integer('Layout seed', 1, 999999, 281),
  layout: choice(
    'Floor plan',
    'apartment',
    'railroad',
    'residence',
    'kitchen',
    'bedroom',
    'lounge',
    'study',
    'hallway',
  ),
  floors: integer('Building floors', 1, 3, 1),
  rooms: { type: 'string', default: 'auto', description: 'Room assignments', editor: 'assignments' },
  display: choice('Show floors', 'exploded', 'ground', 'second', 'top', 'stacked'),
  walls: choice('Wall height', 'cutaway', 'full'),
  width: { type: 'number', min: 4.6, max: 6, default: 5, description: 'Room width (m)' },
  depth: { type: 'number', min: 4.2, max: 6, default: 4.6, description: 'Room depth (m)' },
  resident: choice('Personal belongings', 'mixed', 'botanist', 'photographer', 'writer', 'watchmaker'),
  density: integer('Furniture density', 1, 3, 3),
  clutter: integer('Personal effects', 0, 3, 3),
  belongings: integer('Belongings seed', 1, 999999, 17),
  finish: choice('Decor', 'heritage', 'coastal', 'ember'),
  time: choice('Lighting', 'afternoon', 'evening'),
};
const sizes = {
  bed: [1.68, 2.06, 1.05],
  wardrobe: [1.24, 0.64, 2.06],
  nightstand: [0.58, 0.51, 0.56],
  sofa: [2.08, 0.91, 0.88],
  chair: [0.86, 0.83, 0.91],
  coffee: [1.13, 0.62, 0.44],
  bookcase: [1.18, 0.38, 1.94],
  desk: [1.58, 0.78, 0.79],
  chest: [1.16, 0.49, 0.87],
  sink: [1.38, 0.65, 2.06],
  stove: [0.76, 0.66, 0.91],
  fridge: [0.78, 0.73, 1.85],
  dining: [1.36, 0.83, 0.77],
  stool: [0.43, 0.43, 0.47],
  fern: [0.72, 0.72, 1.15],
};
const kits = {
  bedroom: ['bed', 'nightstand', 'wardrobe', 'chest', 'chair', 'fern', 'bookcase'],
  lounge: ['sofa', 'coffee', 'chair', 'bookcase', 'fern', 'chest', 'chair'],
  study: ['desk', 'stool', 'bookcase', 'chest', 'chair', 'fern', 'bookcase'],
  kitchen: ['sink', 'stove', 'fridge', 'dining', 'stool', 'stool', 'fern'],
  hallway: ['chest', 'fern', 'bookcase', 'chair', 'fern'],
};
const effects = {
  botanist: ['plant', 'plant', 'journal', 'tea', 'books', 'portrait'],
  photographer: ['camera', 'portrait', 'books', 'film', 'tea', 'journal'],
  writer: ['journal', 'books', 'tea', 'books', 'portrait', 'plant'],
  watchmaker: ['clock', 'tools', 'journal', 'tea', 'portrait', 'books'],
};
const banks = { apartment: [2, 2], railroad: [1, 3], residence: [2, 3] };
export const floorHeight = 3.12;
export const intersects = (a, b, gap = 0) =>
  Math.abs(a.x - b.x) < (a.w + b.w) / 2 + gap && Math.abs(a.z - b.z) < (a.d + b.d) / 2 + gap;

function shuffle(list, r) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = r.int(0, i);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// The planner never consumes layout randomness when choosing decoration.
// The entrance always has a clear approach toward the middle.
export function roomPlan({
  kind = 'study',
  width = 5,
  depth = 4.6,
  door = 'front',
  seed = 281,
  density = 3,
  resident = 'mixed',
  clutter = 3,
  belongings = 17,
  reserved = [],
} = {}) {
  if (
    !Object.hasOwn(kits, kind) ||
    !['front', 'left', 'right', 'back'].includes(door) ||
    ![width, depth].every((n) => Number.isFinite(n) && n >= 3 && n <= 30) ||
    !Number.isInteger(seed) ||
    !Number.isInteger(belongings) ||
    !Number.isInteger(density) ||
    density < 1 ||
    density > 3 ||
    !Number.isInteger(clutter) ||
    clutter < 0 ||
    clutter > 3 ||
    (resident !== 'mixed' && !Object.hasOwn(effects, resident))
  )
    throw new RangeError('Invalid room dimensions or furnishing settings');
  const X = width / 2,
    Z = depth / 2,
    r = rng(seed),
    personal = rng(seed).child('belongings' + belongings);
  const person = resident === 'mixed' ? personal.pick(Object.keys(effects)) : resident;
  const reach = kind === 'bedroom' ? 0.35 : 0;
  const lane =
    door === 'front' || door === 'back'
      ? { x: 0, z: ((door === 'front' ? 1 : -1) * (Z + reach)) / 2, w: 1.14, d: Z - reach }
      : { x: ((door === 'right' ? 1 : -1) * (X + reach)) / 2, z: 0, w: X - reach, d: 1.14 };
  const clear = [lane, ...reserved];
  if (kind === 'hallway') clear.push({ x: 0, z: 0, w: 1.4, d: depth });
  for (const a of clear)
    if (![a.x, a.z, a.w, a.d].every(Number.isFinite) || a.w <= 0 || a.d <= 0)
      throw new RangeError('Keep-clear areas need x, z and positive w, d');
  const furniture = [],
    skipped = [];
  function place(type, index) {
    const [w, d, h] = sizes[type];
    const id = type + '_' + index;
    const candidates = [];
    // Prefer grouping pieces around their anchor. Local +Z faces into the room.
    const anchor = furniture.find(
      (a) =>
        ({
          nightstand: 'bed',
          coffee: 'sofa',
          stool: kind === 'study' ? 'desk' : 'dining',
          stove: 'sink',
          fridge: 'sink',
        })[type] === a.type,
    );
    if (anchor) {
      const { x, z, yaw } = anchor,
        angle = (yaw * Math.PI) / 180;
      for (const sign of shuffle([-1, 1], r)) {
        const alongside = ['nightstand', 'stove', 'fridge'].includes(type);
        const u = alongside
          ? sign * (sizes[anchor.type][0] / 2 + w / 2 + 0.09)
          : type === 'stool' && kind === 'kitchen'
            ? sign * 0.36
            : 0;
        const v = alongside ? 0 : sizes[anchor.type][1] / 2 + d / 2 + (type === 'coffee' ? 0.39 : 0.12);
        candidates.push([
          x + u * Math.cos(angle) + v * Math.sin(angle),
          z - u * Math.sin(angle) + v * Math.cos(angle),
          yaw,
        ]);
      }
    }
    if (type === 'dining' || type === 'coffee') {
      // Float a table away from the wall when there is room for seating.
      const side = door === 'left' ? 1 : -1;
      if (door === 'right' || door === 'left') candidates.push([side * (X - 1.02), 0, 90]);
      else candidates.push([0, (door === 'back' ? 1 : -1) * (Z - 1.05), 0]);
    }
    const walls = shuffle([0, 90, 180, -90], r);
    if (index === 0) walls.sort((a, b) => Number(Math.abs(a) === 180) - Number(Math.abs(b) === 180));
    for (const yaw of walls) {
      const along = (yaw % 180 === 0 ? X : Z) - w / 2 - 0.18;
      const inset = (yaw % 180 === 0 ? Z : X) - d / 2 - 0.16;
      for (const fraction of shuffle([0, -1, 1, -0.55, 0.55], r)) {
        const u = along * fraction;
        candidates.push(yaw % 180 === 0 ? [u, yaw === 0 ? -inset : inset, yaw] : [yaw === 90 ? -inset : inset, u, yaw]);
      }
    }
    for (const [x, z, yaw] of candidates) {
      const a = { id, type, x, z, yaw, w: yaw % 180 === 0 ? w : d, d: yaw % 180 === 0 ? d : w, h };
      if (
        Math.abs(x) + a.w / 2 > X - 0.13 ||
        Math.abs(z) + a.d / 2 > Z - 0.13 ||
        clear.some((b) => intersects(a, b, 0.05)) ||
        furniture.some((b) => intersects(a, b, 0.065))
      )
        continue;
      a.effects = [];
      if (['desk', 'nightstand', 'chest', 'coffee', 'dining', 'sink'].includes(type)) {
        const signature = !furniture.some((item) => item.effects.length);
        const pool = effects[person];
        const options = shuffle(signature ? pool.slice(1) : pool, personal.child(id));
        if (signature) options.push(pool[0]);
        const slots =
          type === 'nightstand' ? [0] : type === 'sink' ? [0.46] : type === 'desk' ? [0, 0.5] : [0, -0.36, 0.36];
        for (const offset of slots.slice(0, clutter)) a.effects.push({ type: options.pop(), x: offset });
      }
      furniture.push(a);
      return;
    }
    skipped.push(type);
  }
  kits[kind].slice(0, [0, 3, 5, 7][density]).forEach(place);
  return { kind, width, depth, door, seed, resident: person, clear, furniture, skipped };
}

export function buildingPlan(options = {}) {
  const p = parseParameters(params, options);
  const [cols, rows] = banks[p.layout] || [1, 1];
  const single = rows === 1,
    count = single ? 1 : p.floors;
  const hallWidth = single ? 0 : 1.85;
  const width = cols * p.width + hallWidth,
    depth = rows * p.depth,
    back = -depth / 2;
  const assignments = new Map();
  if (p.rooms !== 'auto')
    for (const pair of p.rooms.split(',')) {
      const [slot, kind, ...extra] = pair.split(':');
      if (!/^[123][LR][123]$/.test(slot) || !Object.hasOwn(kits, kind) || extra.length || assignments.has(slot))
        throw new RangeError('Expected unique room assignments such as 1L1:kitchen,2R2:bedroom');
      assignments.set(slot, kind);
    }
  const levels = [];
  for (let floor = 0; floor < count; floor++) {
    const r = rng(p.seed).child('floor' + floor);
    const programme =
      cols === 1
        ? ['bedroom', 'study', floor ? 'lounge' : 'kitchen']
        : floor === 0
          ? ['kitchen', 'lounge', 'bedroom', 'study', 'bedroom', 'study']
          : ['bedroom', 'study', 'bedroom', 'lounge', 'bedroom', 'study'];
    const types = shuffle(programme.slice(0, cols * rows), r);
    const hallX = single ? 0 : cols === 1 ? p.width / 2 : r.range(-0.38, 0.38);
    const rooms = [];
    for (let col = 0; col < cols; col++) {
      const side = col === 0 ? -1 : 1;
      const w = single ? p.width : cols === 1 ? p.width : p.width - side * hallX;
      let z = back;
      for (let row = 0; row < rows; row++) {
        const end = row === rows - 1 ? depth / 2 : back + (row + 1) * p.depth + r.range(-0.25, 0.25);
        const id = 'floor_' + floor + '_room_' + col + '_' + row;
        const slot = floor + 1 + (col ? 'R' : 'L') + (row + 1);
        const suggested = single ? p.layout : types.pop();
        const kind = single ? suggested : (assignments.get(slot) ?? suggested);
        const room = roomPlan({
          ...p,
          kind,
          width: w,
          depth: end - z,
          door: single ? 'front' : col ? 'left' : 'right',
          seed: rng(p.seed).child(id).int(1, 999999),
        });
        rooms.push({
          ...room,
          id,
          slot,
          suggested,
          x: single ? 0 : hallX + (side * (hallWidth + w)) / 2,
          z: (end + z) / 2,
          col,
          row,
        });
        z = end;
      }
    }
    levels.push({ floor, y: floor * floorHeight, hallX, rooms });
  }
  return {
    ...p,
    width,
    depth,
    back,
    hallWidth,
    levels,
    cols,
    rows,
    floors: count,
    totalDepth: depth + (count > 1 ? 2.64 : 0),
  };
}
