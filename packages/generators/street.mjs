import * as THREE from 'three';
import { builder, rng } from 'threefold/authoring';
import { artwork } from './paint.mjs';

const shops = {
  market: { name: 'PINE   MART', paint: '#982c21', trim: '#ffe5a2' },
  pharmacy: { name: 'CROSSROADS   RX', paint: '#205351', trim: '#eef5d1' },
  records: { name: 'SIDE   B   RECORDS', paint: '#383357', trim: '#ffba61' },
};
const foliage = {
  autumn: ['#244137', '#456231', '#798332', '#a6a33e', '#d7b840', '#b3541c', '#e68a21', '#ffbd41'],
  june: ['#112f33', '#204834', '#406336', '#597b37', '#78a139', '#245332', '#61952e', '#b1c94e'],
  frost: ['#28363f', '#3f5860', '#718089', '#909b9c', '#bbc5c2', '#91624f', '#ab7965', '#d19e72'],
};
export const id = 'street';
export const stage = false;
export const views = {
  street: { eye: [28, 22, 32], target: [-.7, 1.1, -.8], fov: 19 },
  storefront: { eye: [1.5, 1.7, 3.1], target: [-1.55, 2.12, -6.38], fov: 34 },
  patrol: { eye: [11.6, 2.3, -1.95], target: [7, .97, 2.91], fov: 37 },
};
export const params = {
  seed: { type: 'integer', default: 331, min: 1, max: 999999, description: 'Street seed' },
  shop: { type: 'string', default: 'market', values: Object.keys(shops), description: 'Storefront' },
  season: { type: 'string', default: 'autumn', values: Object.keys(foliage), description: 'Roadside foliage' },
  time: { type: 'string', default: 'sunset', values: ['sunset', 'night', 'overcast'], description: 'Lighting' },
  boarded: { type: 'boolean', default: true, description: 'Barricade windows' },
  traffic: { type: 'integer', default: 3, min: 0, max: 3, description: 'Parked cars' },
};

/** Vehicle yaw in degrees, collider axes in world XZ. Small changes to
 * decoration never shift a car, doorway or entry lane. */
export function streetPlan({ seed = 331, shop = 'market', season = 'autumn', time = 'sunset',
  boarded = true, traffic = 3 } = {}) {
  if (!Object.hasOwn(shops, shop) || !Object.hasOwn(foliage, season) || !params.time.values.includes(time))
    throw new Error('Unknown street palette');
  if (!Number.isInteger(traffic) || traffic < 0 || traffic > 3) throw new RangeError('Use 0–3 parked cars');
  const r = rng(seed).child('parking');
  const cars = [
    [-5, 2.73, -9, r.pick(['#376d71', '#863c2e', '#5d6356'])],
    [4.2, -2.88, 182, r.pick(['#ad6135', '#537144', '#654660'])],
    [7, 2.91, 5, 'patrol'],
  ].slice(0, traffic).map(([x, z, yaw, color]) => ({
    x: x + r.range(-.54, .54), z: z + r.range(-.1, .1), yaw: yaw + r.range(-4, 4), color,
  }));
  const cover = cars.map(({ x, z, yaw }) => ({
    x, z, halfX: 2.32, halfZ: 1, cos: Math.cos(yaw * Math.PI / 180), sin: Math.sin(yaw * Math.PI / 180),
  }));
  const trees = [[-5, 7, 3.9], [-1.6, 9.2, 3.1], [2.5, 9.2, 2.8], [5, 9.6, 3.7], [9, -7, 4], [10, -5, 3], [-10, 6.9, 4]]
    .map(([x, z, h]) => ({ x: x + r.range(-.4, .4), z, height: h * r.range(.9, 1.12), warm: r.chance(.45) }));
  return { seed, shop: { ...shops[shop] }, boarded, season, time, trees, cars, cover };
}

export function streetLights(root, plan) {
  const night = plan.time === 'night', clouds = plan.time === 'overcast';
  const sun = new THREE.DirectionalLight(night ? 0x9cbbff : clouds ? 0xdfedff : 0xffcb89,
    night ? .91 : clouds ? 1.33 : 3.15);
  sun.position.set(-7, clouds ? 10 : 5, 3);
  root.add(sun, new THREE.HemisphereLight(night ? 0x9db7ff : 0xbddcff, 0x686d96, night ? .55 : clouds ? 2.3 : 1.42));
}

export function street(plan = streetPlan(), { extended = false } = {}) {
  const b = builder(), r = rng(plan.seed).child('wear');
  const night = plan.time === 'night';
  const mats = new Map();
  function mat(color, emissiveIntensity = 0) {
    const key = color + '_' + emissiveIntensity;
    if (!mats.has(key))
      mats.set(
        key,
        new THREE.MeshStandardMaterial({ color, roughness: 0.84, emissive: color, emissiveIntensity }),
      );
    return mats.get(key);
  }
  const black = mat('#1a1c20'),
    iron = mat('#434648'),
    glass = mat('#21383f'),
    cream = mat('#e3d5af'),
    red = mat(plan.shop.paint),
    wood = mat('#895b35');
  const box = (m, x, y, z, w, h, d, rot = 0) => b.box(m, [x, y, z], w, h, d, { rotation: [0, rot, 0] });
  function sign(text, w, h, bg, fg) {
    return artwork(w, h, (g) => {
      g.fillStyle = bg;
      g.fillRect(0, 0, w, h);
      g.font = '900 ' + Math.floor(h * 0.76) + 'px sans-serif';
      g.fillStyle = fg;
      g.textAlign = 'center';
      g.fillText(text, w / 2, h * 0.76, w * 0.91);
    });
  }
  // Gravel, tar repairs and faded highway paint.
  const road = new THREE.MeshStandardMaterial({ roughness: 0.94 });
  road.map = artwork(1536, 1536, (g) => {
    g.fillStyle = '#595956';
    g.fillRect(0, 0, 1536, 1536);
    for (let i = 0; i < 88000; i++) {
      g.fillStyle = r.pick(['#2d252328', '#10172029', '#dacdb122']);
      g.fillRect(r.int(0, 1535), r.int(0, 1535), r.int(1, 6), r.int(1, 3));
    }
    for (let i = 0; i < 170; i++) {
      let x = r.int(0, 1536),
        y = r.int(0, 1536);
      g.strokeStyle = '#25222b80';
      g.beginPath();
      g.moveTo(x, y);
      for (let j = 0; j < 13; j++) g.lineTo((x += r.int(-9, 9)), (y += r.int(0, 9)));
      g.stroke();
    }
    for (const y of [761, 772])
      for (let x = 0; x < 1536; x += 2) {
        g.fillStyle = r.chance(0.15) ? '#ac8650' : '#edb84b';
        g.fillRect(x, y, 2, r.int(4, 6));
      }
    for (const y of [602, 934]) {
      g.fillStyle = '#c2b698';
      g.fillRect(0, y, 1536, 4);
    }
    for (let i = 0; plan.boarded && i < 32; i++) {
      const x = r.int(400, 1136),
        y = r.int(600, 935);
      for (let j = 0; j < 42; j++) {
        const s = r.range(1, 9);
        g.fillStyle = '#551e1cc0';
        g.fillRect(x + r.range(-35, 35) / s, y + r.range(-60, 60) / s, s, s * 0.7);
      }
    }
  }).emissiveMap;
  // A fitted diagonal camera sees farther up the street on tablets. Keep the
  // center line, texture density and seeded detail in the play area unchanged.
  const width = extended ? 56 : 36;
  road.map.repeat.x = width / 36;
  road.map.offset.x = (1 - road.map.repeat.x) / 2;
  b.panel(road, [0, 0, 0], width, 36, { rotation: [-90, 0, 0] });
  const tufts = rng(plan.seed).child('grass');
  const grass = new THREE.MeshStandardMaterial({
    map: artwork(1536, 576, (g) => {
      g.fillStyle = plan.season === 'frost' ? '#898f8f' : plan.season === 'june' ? '#405528' : '#555c2c';
      g.fillRect(0, 0, 1536, 576);
      for (let i = 0; i < 5200; i++) {
        const x = tufts.int(0, 1536),
          y = tufts.int(0, 576);
        g.fillStyle = tufts.pick(['#292e17aa', '#a4a83ea0', '#ce94307a', '#7c853ca8']);
        for (let j = 0; j < 40; j++)
          g.fillRect(x + tufts.int(-15, 15), y + tufts.int(-14, 14), tufts.int(1, 4), tufts.int(1, 6));
      }
    }).emissiveMap,
  });
  const vergeWidth = extended ? width : 32;
  const vergeDepth = extended ? 24 : 12;
  grass.map.repeat.set(vergeWidth / 32, vergeDepth / 12);
  grass.map.offset.x = (1 - grass.map.repeat.x) / 2;
  for (const side of [-1, 1]) {
    b.panel(grass, [0, 0.045, side * (4.5 + vergeDepth / 2)], vergeWidth, vergeDepth, { rotation: [-90, 0, 0] });
    if (extended) for (let i = 13; i <= 20; i++) {
      for (const x of [-i * 1.33, i * 1.33]) {
        box(mat('#999281'), x, 0.09, side * 5.39, 1.31, 0.16, 2.23);
        box(cream, x, 0.095, side * 4.18, 1.31, 0.19, 0.17);
      }
    }
    for (let i = -12; i <= 12; i++) {
      box(mat(r.pick(['#938c79', '#a89b8c', '#999281'])), i * 1.33, 0.09, side * 5.39, 1.31, 0.16, 2.23);
      box(cream, i * 1.33, 0.095, side * 4.18, 1.31, 0.19, 0.17);
    }
    for (let i = 0; i < 420; i++) {
      const x = r.range(-14, 14),
        z = side * r.range(3.5, 7.9);
      box(
        mat(r.pick(['#8e692c', '#715631', '#b79043', '#504530'])),
        x,
        Math.abs(z) < 4.1 ? 0.014 : Math.abs(z) > 6.51 ? 0.054 : 0.184,
        z,
        r.range(0.04, 0.19),
        0.012,
        0.067,
        r.range(0, 180),
      );
    }
  }
  // Patchy verge, split rails and trees framing the street.
  for (let i = 0; i < 1500; i++) {
    const x = r.range(-10, 11),
      z = r.range(6.5, 11);
    const leaf = mat(r.pick(['#4c5633', '#777944', '#a19646', '#425132', '#565827']));
    b.box(leaf, [x, 0.087, z], 0.026, r.range(0.09, 0.29), 0.023, {
      rotation: [r.int(-37, 37), 0, r.int(-30, 30)],
    });
  }
  for (let x = -10; x < 10; x += 1.8) {
    box(wood, x, 0.66, 7.38, 0.16, 1.27, 0.16);
    for (const y of [0.4, 1]) box(wood, x + 0.9, y, 7.35, 1.8, 0.16, 0.11);
  }
  // Split the crown into overlapping sprays. Cutouts let the sun reach the
  // lower boughs and cast individual leaf shadows on the pavement.
  const forest = rng(plan.seed).child('leaves');
  const leaves = foliage[plan.season];
  const sprays = [0, 1, 2, 4, 5].map((first) => {
    const map = artwork(256, 256, (g) => {
      for (let i = 0; i < 42; i++) {
        const angle = forest.range(0, Math.PI * 2),
          d = forest.range(8, 100);
        const x = 128 + d * Math.cos(angle),
          y = 128 + d * Math.sin(angle);
        g.strokeStyle = '#423523';
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(128, 128);
        g.lineTo(x, y);
        g.stroke();
        for (let j = 0; j < 28; j++) {
          g.save();
          g.translate(x + forest.range(-20, 20), y + forest.range(-17, 17));
          g.rotate(forest.range(-1.6, 1.6));
          g.fillStyle = leaves[first + forest.int(0, 2)];
          g.beginPath();
          g.ellipse(0, 0, forest.range(6, 13), forest.range(3, 6), 0, 0, Math.PI * 2);
          g.fill();
          g.restore();
        }
      }
    }).emissiveMap;
    return new THREE.MeshStandardMaterial({ map, alphaTest: 0.34, side: THREE.DoubleSide, roughness: 1 });
  });
  const bark = mat('#503a2c');
  function tree(x, z, h, autumn) {
    const fork = [x - 0.1, h * 0.46, z + 0.12];
    b.rod(bark, [x, 0, z], fork, 0.16, { r2: 0.1 });
    for (let j = 0; j < 13; j++) {
      const a = j * 2.4,
        d = 1.13 * (1 - j / 17);
      const tip = [x + d * Math.cos(a), h * (0.61 + j * 0.039), z + d * Math.sin(a)];
      b.rod(bark, fork, tip, 0.068, { r2: 0.018, segments: 6 });
      for (let k = 0; k < 6; k++) {
        const phi = k * 2.4;
        const end = [
          tip[0] + 0.4 * Math.cos(phi),
          tip[1] + forest.range(0.12, 0.62),
          tip[2] + 0.4 * Math.sin(phi),
        ];
        b.rod(bark, tip, end, 0.025, { r2: 0.006, segments: 4 });
        const tone = autumn ? 3 + (j > 6 ? 1 : 0) : Math.min(2, Math.floor((j + k) / 6));
        b.panel(sprays[tone], end, 1.3, 1.2, {
          rotation: [forest.range(-85, -8), forest.range(-65, 65), k * 42],
        });
      }
    }
  }
  for (const t of plan.trees) tree(t.x, t.z, t.height, t.warm);

  const shadow = artwork(
    128,
    128,
    (g) => {
      const grad = g.createRadialGradient(64, 64, 3, 64, 64, 64);
      grad.addColorStop(0, '#090a14dd');
      grad.addColorStop(0.5, '#090a1499');
      grad.addColorStop(1, '#090a1400');
      g.fillStyle = grad;
      g.fillRect(0, 0, 128, 128);
    },
    { transparent: true },
  );
  // Boarded storefront.
  box(mat('#804736'), -3, 2, -9.12, 15, 4, 5);
  for (let i = 0; i < 21; i++)
    for (let j = 0; j < 32; j++)
      box(
        mat(r.pick(['#974f37', '#9e5842', '#753f30', '#925039'])),
        -10.3 + j * 0.46 + (i % 2) * 0.23,
        0.21 + i * 0.18,
        -6.6,
        0.448,
        0.169,
        0.055,
      );
  for (const x of [-9, -6, -3, 0, 3]) {
    box(cream, x, 1.56, -6.55, 2.7, 2.42, 0.13);
    box(glass, x, 1.56, -6.44, 2.52, 2.22, 0.12);
    for (const u of [-0.64, 0, 0.64]) box(iron, x + u, 1.56, -6.35, 0.043, 2.25, 0.055);
    if (night) {
      box(mat('#fcae57', 1.55), x, 2.31, -6.366, 2.33, .064, .034);
      b.light([x, 2.34, -5.82], 0xffb567, 5.7, 5.5);
    }
    if (plan.boarded) for (const y of [0.78, 1.23, 1.64])
      b.box(wood, [x, y, -6.29], 2.77, 0.21, 0.09, { rotation: [0, 0, r.int(-16, 16)] });
  }
  for (let i = 0; i < 48; i++)
    b.box(i % 2 ? red : cream, [-10.32 + i * 0.31, 2.99, -6], 0.31, 0.16, 1.43, { rotation: [17, 0, 0] });
  box(red, -3, 3.73, -6.45, 15, 0.96, 0.42);
  b.panel(sign(plan.shop.name, 768, 100, plan.shop.paint, plan.shop.trim), [-0.5, 3.74, -6.22], 6.8, 0.88);
  box(iron, -3, 4.28, -9, 15.27, 0.19, 5.4);
  for (const x of [5.4, 7.35]) {
    box(mat('#365445'), x, 0.87, -5.66, 1.87, 1.42, 1.38);
    box(black, x, 1.61, -5.66, 1.96, 0.14, 1.44);
    for (const u of [-0.69, 0, 0.69]) box(iron, x + u, 0.84, -4.96, 0.065, 1.29, 0.08);
  }
  function car(x, z, turn, body) {
    b.at([x, 0, z], turn, () => {
      b.panel(shadow, [0, 0.026, 0], 6.7, 3.6, { rotation: [-90, 0, 0], shadow: false });
      box(black, 0, 0.45, 0, 4.43, 0.35, 1.83);
      b.box(body, [0, 0.78, 0], 4.55, 0.68, 1.93, { bevel: 0.13 });
      b.box(glass, [-0.18, 1.31, 0], 2.54, 0.75, 1.75, { bevel: 0.21 });
      b.box(body, [-0.18, 1.7, 0], 2.13, 0.11, 1.63, { bevel: 0.05 });
      for (const end of [-1, 1]) {
        b.box(glass, [-0.18 + end * 1.18, 1.366, 0], 0.09, 0.79, 1.65, { rotation: [0, 0, end * 34] });
        for (const side of [-1, 1]) {
          b.box(body, [-0.18 + end * 1.18, 1.366, side * 0.83], 0.086, 0.79, 0.08, {
            rotation: [0, 0, end * 34],
          });
          box(iron, end * 1.68 - 0.12, 1.125, side * 0.7, 0.77, 0.012, 0.016);
        }
      }
      if (body === cream) {
        box(black, 0, 1.81, 0, 0.32, 0.1, 1.4);
        for (const side of [-1, 1]) {
          const tint = side > 0 ? 0x008dff : 0xff2121;
          box(mat(tint, 2), 0, 1.93, side * 0.43, 0.29, 0.18, 0.55);
          b.light([0, 2.07, side * 0.51], tint, night ? 13 : 4.5, 4.2);
          box(black, 0, 0.83, side * 0.972, 2.14, 0.25, 0.03);
        }
      }
      for (const s of [-1, 1]) {
        box(iron, s * 2.27, 0.56, 0, 0.15, 0.18, 1.91);
        box(black, s * 2.28, 0.84, 0, 0.06, 0.28, 0.81);
        for (let j = 0; j < 4; j++) box(iron, s * 2.32, 0.74 + 0.062 * j, 0, 0.02, 0.019, 0.77);
        box(cream, s * 2.36, 0.57, 0, 0.02, 0.12, 0.41);
        box(black, 0.88, 1.2, s * 1.03, 0.18, 0.12, 0.23);
        box(iron, -0.12, 0.85, s * 0.968, 0.019, 0.54, 0.01);
        for (const t of [-1, 1]) {
          box(s === 1 ? cream : red, s * 2.28, 0.88, t * 0.66, 0.07, 0.2, 0.4);
          b.rod(black, [s * 1.46, 0.41, t * 0.76], [s * 1.46, 0.41, t * 1.025], 0.415);
          b.rod(iron, [s * 1.46, 0.41, t * 1.02], [s * 1.46, 0.41, t * 1.04], 0.23);
          box(body, s * 0.72 - 0.22, 1.37, t * 0.87, 0.09, 0.58, 0.08);
          box(iron, s * 0.52 - 0.31, 1, t * 0.97, 0.19, 0.048, 0.03);
        }
        box(body, -0.17, 1.37, s * 0.87, 0.095, 0.65, 0.08);
        box(black, 0, 0.59, s * 0.97, 2.08, 0.065, 0.03);
      }
    });
  }

  for (const c of plan.cars) car(c.x, c.z, c.yaw, c.color === 'patrol' ? cream : mat(c.color));

  for (const [x, z] of [
    [-7, 7.8],
    [4.65, -4.56],
    [8.9, 8.1],
  ]) {
    box(wood, x, 3, z, 0.18, 6, 0.18);
    box(wood, x, 5.47, z, 0.16, 0.15, 2.3);
    for (const u of [-0.9, 0, 0.9]) {
      box(iron, x, 5.62, z + u, 0.12, 0.28, 0.12);
      b.wire(
        black,
        [
          [x - 15, 5.7, z + u],
          [x - 7, 5.05, z + u],
          [x, 5.7, z + u],
          [x + 7, 5.05, z + u],
          [x + 15, 5.7, z + u],
        ],
        0.018,
      );
    }
  }
  if (night) {
    for (const x of [-5.5, 5.5]) {
      b.rod(iron, [x, .1, -4.4], [x, 4.71, -4.4], .055);
      b.rod(iron, [x, 4.7, -4.4], [x, 4.7, -3], .05);
      box(mat('#fff0b7', 3), x, 4.62, -3, .7, .12, .42);
      b.light([x, 4.4, -3], 0xffb363, 58, 10);
    }
    b.light([0, 3.8, 2], 0x89b4ff, 22, 10);
  }
  return b.root;
}

export default function block(options) {
  const plan = streetPlan(options);
  const root = street(plan);
  streetLights(root, plan);
  return root;
}
