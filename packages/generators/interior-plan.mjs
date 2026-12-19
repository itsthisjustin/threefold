// Metres, Y up. A room's plan is local to its floor centre. Rectangles are
// axis-aligned, including the already rotated footprint of each furnishing.
import { rng } from 'threefold/authoring';
import { parseParameters } from '../authoring/params.mjs';

const choice = (description, ...values) => ({ type: 'string', description, values, default: values[0] });
const integer = (description, min, max, value) => ({
  type: 'integer',
  description,
  min,
  max,
  default: value,
});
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
  bedSize: choice('Bed size', 'auto', 'double', 'single'),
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
  bedroom: ['bed', 'nightstand', 'wardrobe', 'chest', 'chair', 'nightstand', 'fern'],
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
export const effectTypes = new Set(Object.values(effects).flat());
const banks = { apartment: [2, 2], railroad: [1, 3], residence: [2, 3] };
const backs = { 0: 'back', 90: 'left', 180: 'front', '-90': 'right' };
const againstWall = new Set([
  'bed',
  'nightstand',
  'wardrobe',
  'desk',
  'bookcase',
  'chest',
  'sink',
  'stove',
  'fridge',
]);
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

// +Z is the usable face of each piece. Keep all fitting rules in the
// furniture's local frame, even when the anchor faces a side wall.
const facing = { 0: [0, 1], 90: [1, 0], 180: [0, -1], '-90': [-1, 0] };
function rect({ x, z, yaw }, u, v, w, d) {
  const [s, c] = facing[yaw];
  return { x: x + c * u + s * v, z: z - s * u + c * v, w: s ? d : w, d: s ? w : d };
}
const widthOf = (a) => (a.yaw % 180 === 0 ? a.w : a.d);
const depthOf = (a) => (a.yaw % 180 === 0 ? a.d : a.w);
const bedAisle = 0.75;
const bedFoot = 0.84;
const standGap = 0.08;
const frontDepth = {
  wardrobe: 0.95,
  chest: 0.88,
  nightstand: 0.58,
  bookcase: 0.6,
  fridge: 0.84,
  stove: 0.65,
  sink: 0.65,
  sofa: 0.6,
  chair: 0.6,
};

// Access is usable floor, not extra collision. Two drawers can share an
// aisle. Neither may open into furniture, an existing solid or a wall.
function accessFor(a) {
  const w = widthOf(a),
    d = depthOf(a);
  const area = (face, u, v, across, depth) => ({
    owner: a.id,
    face,
    ...rect(a, u, v, across, depth),
  });
  if (a.type === 'bed')
    return [
      area('left', -(w + bedAisle) / 2, 0, bedAisle, d),
      area('right', (w + bedAisle) / 2, 0, bedAisle, d),
      area('foot', 0, (d + bedFoot) / 2, w + 2 * bedAisle, bedFoot),
    ];
  const space = frontDepth[a.type];
  return space ? [area('front', 0, (d + space) / 2, w, space)] : [];
}

// Prefer the middle of a seat or work surface. Offset along the same face
// when the centre would obstruct a passage. A coffee table can also serve
// the arm of a sofa in a shallow waiting area.
function companions(anchor, type) {
  const w = widthOf(anchor),
    d = depthOf(anchor);
  const [W, D] = sizes[type];
  const at = (u, v, width = W, depth = D) => ({ ...rect(anchor, u, v, width, depth), yaw: anchor.yaw });
  const options = [];
  if (type === 'coffee') {
    for (const u of anchor.type === 'chair' ? [0] : [0, 0.37, -0.37]) options.push(at(u, (d + D) / 2 + 0.62));
    for (const s of [-1, 1]) options.push(at(s * ((w + W) / 2 + 0.14), 0.09));
    // A short bay may only have space for a small end table.
    for (const s of [-1, 1]) options.push(at(s * (w / 2 + 0.36), 0.04, 0.49, 0.49));
  } else {
    const spread = anchor.type === 'desk' ? [0, -0.34, 0.34] : [-0.34, 0.34, 0];
    for (const s of anchor.type === 'desk' ? [1] : [1, -1])
      for (const u of spread) options.push(at(u, s * ((d + D) / 2 + 0.12)));
    if (anchor.type === 'dining') for (const s of [-1, 1]) options.push(at(s * ((w + W) / 2 + 0.12), 0));
  }
  return options;
}

// The planner never consumes layout randomness when choosing decoration.
// The entrance always has a clear approach toward the middle.
export function roomPlan({
  kind = 'study',
  width = 5,
  depth = 4.6,
  door = 'front',
  seed = 281,
  bedSize = 'auto',
  wallInset = 0.11,
  density = 3,
  resident = 'mixed',
  clutter = 3,
  belongings = 17,
  reserved = [],
  pieces,
  supportWalls,
} = {}) {
  if (
    !Object.hasOwn(kits, kind) ||
    !['front', 'left', 'right', 'back'].includes(door) ||
    ![width, depth].every((n) => Number.isFinite(n) && n >= 3 && n <= 30) ||
    !params.bedSize.values.includes(bedSize) ||
    !Number.isFinite(wallInset) ||
    wallInset < 0 ||
    wallInset >= Math.min(width, depth) / 2 ||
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
  if (
    pieces !== undefined &&
    (!Array.isArray(pieces) || pieces.some((type) => typeof type !== 'string' || !Object.hasOwn(sizes, type)))
  )
    throw new RangeError('Expected an ordered list of furniture types');
  if (
    supportWalls !== undefined &&
    (!Array.isArray(supportWalls) || supportWalls.some((w) => !Object.values(backs).includes(w)))
  )
    throw new RangeError('Expected support walls named front, back, left or right');
  const X = width / 2,
    Z = depth / 2,
    r = rng(seed),
    personal = rng(seed).child('belongings' + belongings);
  const person = resident === 'mixed' ? personal.pick(Object.keys(effects)) : resident;
  const requested = pieces ?? kits[kind].slice(0, [0, 3, 5, 7][density]);
  // A narrow bedroom needs an approach through the door and around the
  // foot of the bed. Its centre can be occupied by the mattress.
  const horizontalDoor = door === 'front' || door === 'back';
  const half = horizontalDoor ? Z : X;
  const reach = kind === 'hallway' ? 0 : Math.max(0.35, half - 0.96);
  const lane = horizontalDoor
    ? { x: 0, z: ((door === 'front' ? 1 : -1) * (Z + reach)) / 2, w: 1.14, d: Z - reach }
    : { x: ((door === 'right' ? 1 : -1) * (X + reach)) / 2, z: 0, w: X - reach, d: 1.14 };
  const clear = [lane, ...reserved];
  if (kind === 'hallway') clear.push({ x: 0, z: 0, w: 1.4, d: depth });
  for (const a of clear) {
    if (![a.x, a.z, a.w, a.d].every(Number.isFinite) || a.w <= 0 || a.d <= 0)
      throw new RangeError('Keep-clear areas need x, z and positive w, d');
    if (a.maxHeight !== undefined && !(Number.isFinite(a.maxHeight) && a.maxHeight >= 0))
      throw new RangeError('A height limit must be a non-negative number');
    if (a.occupied !== undefined && typeof a.occupied !== 'boolean')
      throw new RangeError('occupied must be a boolean');
  }
  const obstacles = clear.filter((a) => a.occupied);
  const furniture = [],
    access = [];
  const inside = (a, inset) =>
    Math.abs(a.x) + a.w / 2 <= X - inset + 1e-6 && Math.abs(a.z) + a.d / 2 <= Z - inset + 1e-6;
  function fits(a) {
    return (
      inside(a, Math.min(wallInset, 0.1)) &&
      !clear.some((b) => a.h > (b.maxHeight ?? 0) && intersects(a, b, 0.05)) &&
      !furniture.some((b) => intersects(a, b, 0.065)) &&
      !access.some((b) => intersects(a, b, 0.01)) &&
      accessFor(a).every(
        (b) =>
          inside(b, Math.min(wallInset, 0.09)) &&
          !furniture.some((c) => intersects(b, c, 0.01)) &&
          !obstacles.some((c) => intersects(b, c)),
      )
    );
  }
  function add(a) {
    furniture.push(a);
    access.push(...accessFor(a));
  }
  const byWall = (yaw) => !supportWalls || supportWalls.includes(backs[yaw]);
  function alongWall(yaw, u, d, inset) {
    const horizontal = yaw % 180 === 0;
    const far = (horizontal ? Z : X) - d / 2 - inset;
    return horizontal ? { x: u, z: yaw === 0 ? -far : far, yaw } : { x: yaw === 90 ? -far : far, z: u, yaw };
  }
  const item = (index, pose, w = sizes[requested[index]][0]) => {
    const type = requested[index],
      [, d, h] = sizes[type];
    const footprint =
      pose.w == null ? rect(pose, 0, 0, w, d) : { x: pose.x, z: pose.z, w: pose.w, d: pose.d };
    return { id: type + '_' + index, type, ...footprint, yaw: pose.yaw, h, effects: [] };
  };
  const stands = requested.flatMap((type, i) => (type === 'nightstand' ? [i] : []));
  const beds = requested.filter((type) => type === 'bed').length;
  let remainingBeds = beds;

  // Try the bed and its bedside tables as one arrangement. The small
  // cabinets replace only the head end of their corresponding aisle.
  function sleepGroup(index, walls) {
    const [, d] = sizes.bed,
      [sw, sd] = sizes.nightstand;
    const sides = shuffle([-1, 1], r);
    const widths = bedSize === 'auto' ? [sizes.bed[0], 1.06] : [bedSize === 'single' ? 1.06 : sizes.bed[0]];
    const paired = stands.slice(0, stands.length > remainingBeds ? 2 : 1);
    remainingBeds--;
    // Check the next storage pieces before committing to a centred bed.
    // Moving the headboard along the wall can free a whole wardrobe bay.
    const storage = [];
    for (let i = index + 1; i < requested.length; i++) {
      if (requested[i] === 'nightstand') continue;
      if (!['wardrobe', 'chest'].includes(requested[i]) || storage.length === 2) break;
      storage.push(i);
    }
    let best;
    for (const w of widths) {
      const candidates = [];
      for (const yaw of walls.filter(byWall)) {
        const horizontal = yaw % 180 === 0;
        const limit = (horizontal ? X : Z) - w / 2 - bedAisle - 0.1;
        if (limit < 0) continue;
        // Start centred, then try an offset on either side of obstructions.
        const offsets = new Set([0, -limit, limit]);
        for (const c of [...clear, ...furniture, ...access]) {
          const centre = horizontal ? c.x : c.z;
          const half = (horizontal ? c.w : c.d) / 2 + w / 2;
          for (const sign of [-1, 1]) {
            offsets.add(centre + sign * (half + 0.07));
            offsets.add(centre + sign * (half + bedAisle + 0.02));
          }
        }
        for (const u of offsets) if (Math.abs(u) <= limit + 1e-6) candidates.push({ u, yaw });
      }
      candidates.sort((a, b) => Math.abs(a.u) - Math.abs(b.u));
      for (const { u, yaw } of candidates) {
        const bed = item(index, alongWall(yaw, u, d, wallInset), w);
        if (!fits(bed)) continue;
        const tables = [];
        for (const side of sides) {
          if (tables.length === paired.length) break;
          const pos = rect(bed, side * ((w + sw) / 2 + standGap), (sd - d) / 2, sw, sd);
          const table = item(paired[tables.length], { ...pos, yaw });
          if (fits(table)) tables.push({ side, table });
        }
        if (best && tables.length < best.tables.length) continue;
        const count = furniture.length,
          areas = access.length;
        add(bed);
        for (const { table } of tables) add(table);
        for (const i of storage) place(requested[i], i);
        const fitted = furniture.length - count - tables.length - 1;
        furniture.length = count;
        access.length = areas;
        if (!best || tables.length > best.tables.length || fitted > best.fitted)
          best = { bed, tables, fitted };
        if (tables.length === paired.length && fitted === storage.length) break;
      }
      if (best?.tables.length === paired.length && best.fitted === storage.length) break;
    }
    if (!best) return;
    const { bed, tables } = best;
    stands.splice(0, tables.length);
    add(bed);
    for (const { side, table } of tables) {
      const aisle = access.find((b) => b.owner === bed.id && b.face === (side < 0 ? 'left' : 'right'));
      Object.assign(aisle, rect(bed, (side * (widthOf(bed) + bedAisle)) / 2, sd / 2, bedAisle, d - sd));
      add(table);
    }
  }

  // Seat a table and its chairs together, before filling the remaining
  // corners. Never move a companion to an unrelated wall as a fallback.
  const attached = new Map();
  for (const [type, preferred, alternate] of [
    ['coffee', 'sofa', 'chair'],
    ['stool', 'dining', 'desk'],
  ]) {
    const anchor = requested.indexOf(requested.includes(preferred) ? preferred : alternate);
    if (anchor < 0) continue;
    requested.forEach((t, i) => {
      if (t === type) attached.set(i, anchor);
    });
  }
  function place(type, index) {
    if (attached.has(index)) return;
    if (type === 'nightstand' && beds) return;
    const random = beds && type !== 'bed' ? r.child(type + '_' + index) : r;
    const [w, d] = sizes[type];
    const candidates = [];

    const sink = furniture.find((a) => a.type === 'sink');
    if (sink && (type === 'fridge' || type === 'stove')) {
      for (const sign of shuffle([-1, 1], random)) {
        const u = sign * ((widthOf(sink) + w) / 2 + 0.075);
        const v = (d - depthOf(sink)) / 2;
        candidates.push({ ...rect(sink, u, v, w, d), yaw: sink.yaw });
      }
    }
    if (type === 'dining' || type === 'coffee') {
      // Face the table into the room, leaving a usable side for stools.
      const yaw = { left: -90, right: 90, front: 0, back: 180 }[door];
      candidates.push(alongWall(yaw, 0, d, 0.66));
      for (const face of [yaw, 0, 90, -90, 180]) {
        for (const u of [-0.33, 0.33, 0]) candidates.push(alongWall(face, u, d, 0.85));
      }
    }
    const walls = shuffle([0, 90, 180, -90], random);
    if (index === 0) walls.sort((a, b) => Number(Math.abs(a) === 180) - Number(Math.abs(b) === 180));
    if (type === 'bed') return sleepGroup(index, walls);
    const edges = [];
    for (const yaw of walls) {
      const horizontal = yaw % 180 === 0;
      const along = (horizontal ? X : Z) - w / 2 - 0.18;
      const onWall = (u) => alongWall(yaw, u, d, againstWall.has(type) ? wallInset : 0.16);
      for (const fraction of shuffle([0, -1, 1, -0.55, 0.55], random))
        candidates.push(onWall(along * fraction));
      // Fit into stretches of free wall between existing pieces and lanes.
      for (const a of [...clear, ...furniture, ...access]) {
        const centre = horizontal ? a.x : a.z;
        const delta = (w + (horizontal ? a.w : a.d)) / 2 + (a.owner ? 0.015 : 0.07);
        edges.push(onWall(centre - delta), onWall(centre + delta));
      }
    }

    const partners = [...attached].filter(([, owner]) => owner === index).map(([i]) => i);
    let best;
    for (const pose of [...candidates, ...edges]) {
      if (againstWall.has(type) && !byWall(pose.yaw)) continue;
      const a = item(index, pose);
      if (!fits(a)) continue;
      if (!partners.length) return add(a);
      const count = furniture.length,
        areas = access.length;
      add(a);
      for (const i of partners) {
        const other = requested[i];
        for (const pos of companions(a, other)) {
          const b = item(i, pos);
          if (fits(b)) {
            add(b);
            break;
          }
        }
      }
      if (furniture.length === count + 1 + partners.length) return;
      if (!best || best.length < furniture.length - count) best = furniture.slice(count);
      furniture.length = count;
      access.length = areas;
    }
    best?.forEach(add);
  }
  requested.forEach(place);
  const order = new Map(requested.map((type, i) => [type + '_' + i, i]));
  furniture.sort((a, b) => order.get(a.id) - order.get(b.id));
  const placed = new Set(furniture.map((a) => order.get(a.id)));
  const skipped = requested.filter((_, i) => !placed.has(i));
  let signature = true;
  for (const a of furniture) {
    const { type, id } = a;
    if (['desk', 'nightstand', 'chest', 'coffee', 'dining', 'sink'].includes(type)) {
      const pool = [...new Set(effects[person])];
      const options = shuffle(signature ? pool.slice(1) : pool, personal.child(id));
      if (signature) options.push(pool[0]);
      const slots =
        type === 'nightstand' || widthOf(a) < 0.8
          ? [0]
          : type === 'sink'
            ? [0.46]
            : type === 'desk'
              ? [0, 0.5]
              : [0, -0.36, 0.36];
      for (const offset of slots.slice(0, clutter)) a.effects.push({ type: options.pop(), x: offset });
      signature = false;
    }
  }
  return { kind, width, depth, door, seed, resident: person, clear, access, furniture, skipped };
}

// Offsets are measured to the right when facing each exterior wall from inside.
// Reserve the full curtain width and room for the sill, including any objects
// on top of a desk or dresser. Keep the windows independent of cutaway mode.
function windowsFor(room, sides) {
  const windows = {};
  for (const side of sides) {
    const horizontal = side === 'back' || side === 'front';
    const edge = (horizontal ? room.depth : room.width) / 2;
    const end = (horizontal ? room.width : room.depth) / 2 - 0.2;
    let gaps = [[-end, end]];
    for (const a of room.furniture) {
      const distance = edge - { back: -a.z, front: a.z, left: -a.x, right: a.x }[side];
      // The hem hangs at 0.93 m. Seats fit beneath it. Allow room above
      // cabinets and desks even if a different seed adds a lamp or a plant.
      if (distance - (horizontal ? a.d : a.w) / 2 > 0.32 || a.h < 0.74 || a.type === 'sofa' || a.type === 'chair')
        continue;
      const u = { back: a.x, front: -a.x, left: -a.z, right: a.z }[side];
      const margin = (horizontal ? a.w : a.d) / 2 + 0.12;
      gaps = gaps
        .flatMap(([lo, hi]) => [
          [lo, Math.min(hi, u - margin)],
          [Math.max(lo, u + margin), hi],
        ])
        .filter(([lo, hi]) => hi - lo >= 0.8);
    }
    const [gap] = gaps.sort(([a, b], [c, d]) => d - c - (b - a));
    if (!gap || gap[1] - gap[0] < 1.52) continue;
    const span = gap[1] - gap[0] >= 2.18 ? 2.18 : 1.52;
    const u = Math.max(gap[0] + span / 2, Math.min(0, gap[1] - span / 2));
    const slot = gaps
      .flatMap(([a, b]) => [
        [Math.max(u + span / 2, a), b],
        [a, Math.min(u - span / 2, b)],
      ])
      .find(([a, b]) => b - a >= 0.86);
    windows[side] = { u, span, ...(slot && { picture: (slot[0] + slot[1]) / 2 }) };
  }
  return windows;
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
      if (
        !/^[123][LR][123]$/.test(slot) ||
        !Object.hasOwn(kits, kind) ||
        extra.length ||
        assignments.has(slot)
      )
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
        const outside = [];
        if (row === 0 && count === 1 && !(single && kind === 'hallway')) outside.push('back');
        if (!single && row === rows - 1) outside.push('front');
        if (col === 0) outside.push('left');
        if (single || col === 1) outside.push('right');
        rooms.push({
          ...room,
          windows: windowsFor(room, outside),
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
