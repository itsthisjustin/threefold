import * as THREE from 'three';
import { canvas, rng } from 'threefold/authoring';

const palettes = {
  heritage: [0x42635e, 0xa94c34, 0xdca55c, 0xb08154, 0x70442d],
  coastal: [0x537c8f, 0x386683, 0xd98c61, 0xc99b69, 0x654335],
  ember: [0x77433e, 0x506451, 0xd99342, 0xa86640, 0x55372e],
};
const ink = 0x27282c,
  ivory = 0xf4dec0,
  brass = 0xd59b52,
  leaf = 0x4f7950,
  clay = 0xb55532;

function painted(paint) {
  const surface = canvas(512, 512);
  paint(surface.getContext('2d'), rng(835));
  const map = new THREE.CanvasTexture(surface);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  return map;
}

function boards(c, r) {
  for (let j = 0; j < 18; j++) {
    const y = (j * 512) / 18;
    for (let i = -1; i < 3; i++) {
      const x = i * 220 + (j % 3) * 73;
      c.fillStyle = r.pick(['#a36845', '#995738', '#b77a50', '#a46142', '#985f43']);
      c.fillRect(x, y, 222, 30);
      for (let k = 0; k < 76; k++) {
        c.fillStyle = k % 2 ? '#511d111c' : '#ffc78c22';
        c.fillRect(x + r.float() * 180, y + r.float() * 28, r.range(8, 51), r.range(0.2, 1.4));
      }
      c.fillStyle = '#4b291f';
      c.fillRect(x, y, 220, 1.6);
      c.fillRect(x, y, 1.5, 29);
      c.fillStyle = '#f1b470';
      c.fillRect(x, y + 2, 220, 0.65);
    }
  }
}
function rug(c, r) {
  for (const [s, color] of [
    [0, '#542c28'],
    [6, '#efc78e'],
    [10, '#a34231'],
    [21, '#263d43'],
    [46, '#eebd76'],
    [50, '#9d3929'],
  ]) {
    c.fillStyle = color;
    c.fillRect(s, s, 512 - 2 * s, 512 - 2 * s);
  }
  for (let j = 0; j < 4; j++) {
    for (let i = 0; i < 15; i++) {
      c.fillStyle = i % 2 ? '#edbc73' : '#c55d37';
      c.fillRect(38 + 30 * i, 28, 14, 10);
      c.fillRect(42 + 30 * i, 24, 6, 18);
    }
    c.translate(512, 0);
    c.rotate(Math.PI / 2);
  }
  for (let x = 76; x < 500; x += 40)
    for (let y = 76; y < 500; y += 40) {
      c.fillStyle = '#d2824d';
      c.fillRect(x - 3, y - 10, 6, 20);
      c.fillRect(x - 8, y - 3, 16, 6);
    }
  c.translate(256, 256);
  c.rotate(Math.PI / 4);
  for (const [s, color] of [
    [129, '#e3a769'],
    [122, '#263d43'],
    [92, '#eab773'],
    [84, '#aa4633'],
    [43, '#f3cea0'],
    [36, '#254550'],
  ]) {
    c.fillStyle = color;
    c.fillRect(-s, -s, s * 2, s * 2);
  }
  c.fillStyle = '#48201525';
  for (let i = 0; i < 13000; i++) c.fillRect(r.range(-360, 360), r.range(-360, 360), 3, 2);
}
function runner(c) {
  c.fillStyle = '#273b42';
  c.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 24; i++) {
    c.fillStyle = ['#34595c', '#406669', '#b46b49', '#d49d67', '#26424b', '#22343b'][i % 6];
    c.fillRect(0, 10 + i * 21, 512, 18);
  }
  for (const x of [8, 22, 482, 496]) {
    c.fillStyle = '#ebc58d';
    c.fillRect(x, 0, 7, 512);
  }
}
function picture(c, r) {
  c.fillStyle = '#f7d9a0';
  c.fillRect(0, 0, 512, 512);
  c.fillStyle = '#ce603e';
  c.beginPath();
  c.arc(342, 142, 72, 0, 7);
  c.fill();
  for (let j = 0; j < 4; j++) {
    c.fillStyle = ['#bd8870', '#945749', '#486460', '#22393b'][j];
    c.beginPath();
    c.moveTo(0, 512);
    for (let x = 0; x <= 512; x += 8) c.lineTo(x, 202 + j * 69 + Math.sin(x / 67 + j * 1.6) * 52 + r.range(-7, 7));
    c.lineTo(512, 512);
    c.fill();
  }
}
function tile(c) {
  c.fillStyle = '#eed6ad';
  c.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 12; i++)
    for (let j = 0; j < 12; j++) {
      c.fillStyle = (i + j) % 2 ? '#4e7471' : '#e6c197';
      c.fillRect((i * 512) / 12, (j * 512) / 12, 41, 41);
    }
}

// Materials are shared across a whole building. Small props have no physics.
export function interiorArt(b, finish = 'heritage') {
  const [teal, red, gold, wood, dark] = palettes[finish];
  const cache = new Map();
  function mat(c) {
    if (c.isMaterial) return c;
    if (!cache.has(c)) cache.set(c, new THREE.MeshStandardMaterial({ color: c, roughness: 0.79 }));
    return cache.get(c);
  }
  const print = (fn) => new THREE.MeshStandardMaterial({ map: painted(fn), roughness: 0.93 });
  const floor = print(boards),
    carpet = print(runner),
    printArt = print(picture);
  const medallion = painted(rug),
    tiles = painted(tile);
  // Bake the contact shading into the floor so it stays with the GLB too.
  function flooring(room) {
    return print((c) => {
      const { width, depth, kind } = room;
      c.drawImage(kind === 'kitchen' ? tiles.image : floor.map.image, 0, 0);
      if (kind !== 'kitchen') {
        const long = kind === 'hallway',
          stripes = long || kind === 'bedroom';
        c.drawImage(
          stripes ? carpet.map.image : medallion.image,
          long ? 168 : 91,
          long ? 12 : 104,
          long ? 176 : 330,
          long ? 488 : 304,
        );
      }
      c.scale(512 / width, 512 / depth);
      c.translate(width / 2, depth / 2);
      for (let j = 1; j <= 12; j++) {
        const f = j * 0.023;
        c.strokeStyle = '#28160d0b';
        c.lineWidth = f * 2;
        c.strokeRect(-width / 2, -depth / 2, width, depth);
        c.fillStyle = '#21100c12';
        for (const { x, z, w, d } of room.furniture)
          c.fillRect(x - w / 2 - f * 0.53, z - d / 2 - f * 0.53, w + f * 1.06, d + f * 1.06);
      }
    });
  }
  const glow = new THREE.MeshStandardMaterial({ color: ivory, emissive: 0xffb452, emissiveIntensity: 1.35 });
  const box = (c, x, y, z, w, h, d, bevel = 0, rotation) => b.box(mat(c), [x, y, z], w, h, d, { bevel, rotation });
  const post = (c, x, y, z, r, h, r2 = r) => b.rod(mat(c), [x, y, z], [x, y + h, z], r, { r2, segments: 12 });
  const dot = (c, x, y, z, w, h, d, rotation) =>
    b.oval(mat(c), [x, y, z], w, h, d, { segments: 8, rings: 5, rotation });
  const both = [-1, 1];
  function frame(w, h) {
    box(dark, 0, h / 2, 0, w, h, 0.038);
    box(ivory, 0, h / 2, 0.021, w * 0.89, h * 0.88, 0.008);
    b.panel(printArt, [0, h / 2, 0.027], w * 0.76, h * 0.76);
  }
  function plant(scale) {
    const group = b.group('plant', () => {
      post(clay, 0, 0, 0, 0.065, 0.125, 0.092);
      post(0xe28c5b, 0, 0.105, 0, 0.098, 0.03);
      post(dark, 0, 0.136, 0, 0.08, 0.004);
      for (let j = 0; j < 12; j++)
        b.at([0, 0.13, 0], 137 * j, () => {
          dot([leaf, 0x719443, 0x345947][j % 3], 0.05, 0.075 + j * 0.007, 0, 0.085, 0.23, 0.034, [
            0,
            0,
            22 + (j % 5) * 10,
          ]);
        });
    });
    group.scale.setScalar(scale);
  }
  function effect(type) {
    if (type === 'plant') plant(0.9);
    if (type === 'portrait') frame(0.195, 0.235);
    if (type === 'tea') {
      post(ivory, 0, 0, 0, 0.084, 0.013);
      post(teal, 0, 0.013, 0, 0.049, 0.09, 0.056);
      post(0x472415, 0, 0.104, 0, 0.048, 0.002);
      b.loop(mat(teal), [0.06, 0.064, 0], 0.029, 0.008);
    }
    if (type === 'journal' || type === 'tools') {
      box(type === 'journal' ? red : dark, 0, 0.012, 0, 0.226, 0.024, 0.172, 0.006);
      box(ivory, 0, 0.026, 0, 0.204, 0.006, 0.152);
      for (let j = 0; j < 5; j++) box(ink, -0.024, 0.0295, j * 0.02 - 0.04, 0.12 - j * 0.009, 0.001, 0.003);
      box(brass, 0.045, 0.035, 0, 0.012, 0.012, 0.164, 0, 21);
      if (type === 'tools') {
        post(ink, -0.045, 0.032, 0, 0.047, 0.012);
        post(brass, -0.045, 0.044, 0, 0.038, 0.006);
      }
    }
    if (type === 'camera' || type === 'film') {
      box(ink, 0, 0.055, 0, 0.164, 0.11, 0.075, 0.009);
      box(0xc9bdb1, 0, 0.1, 0, 0.169, 0.023, 0.082);
      for (const [z, r, c] of [
        [0.04, 0.048, brass],
        [0.055, 0.041, ink],
        [0.081, 0.026, teal],
      ])
        b.rod(mat(c), [0, 0.052, z], [0, 0.052, z + 0.022], r, { segments: 12 });
      post(brass, 0.055, 0.11, 0, 0.013, 0.012);
      if (type === 'film') post(ink, -0.107, 0, 0, 0.025, 0.082);
    }
    if (type === 'clock') {
      box(dark, 0, 0.086, 0, 0.21, 0.17, 0.084, 0.013);
      for (const [z, c, r] of [
        [0.041, brass, 0.078],
        [0.05, ivory, 0.069],
      ])
        b.rod(mat(c), [0, 0.09, z], [0, 0.09, z + 0.009], r, { segments: 20 });
      box(ink, 0, 0.112, 0.061, 0.006, 0.05, 0.005);
      box(ink, 0.015, 0.09, 0.061, 0.036, 0.006, 0.005);
      box(wood, 0, 0.013, 0, 0.244, 0.026, 0.11);
    }
    if (type === 'books')
      for (let j = 0; j < 3; j++)
        b.at([0, j * 0.044, 0], [-5, 6, 1][j], () => {
          box([red, teal, dark][j], 0, 0.022, 0, 0.197, 0.044, 0.148);
          box(ivory, 0, 0.022, 0.006, 0.19, 0.03, 0.139);
        });
  }
  function legs(w, h, d) {
    for (const i of both)
      for (const j of both) box(dark, i * (w / 2 - 0.073), h / 2, j * (d / 2 - 0.073), 0.076, h, 0.076);
  }
  function cabinet(w, h, d, n) {
    box(dark, 0, h / 2, 0, w - 0.035, h, d - 0.058);
    box(wood, 0, h - 0.023, 0, w, 0.046, d, 0.009);
    for (let j = 0; j < n; j++) {
      const y = 0.065 + ((h - 0.13) * (j + 0.5)) / n;
      box(wood, 0, y, d / 2 - 0.026, w - 0.07, (h - 0.13) / n - 0.017, 0.038, 0.006);
      box(brass, 0, y, d / 2 + 0.004, 0.156, 0.021, 0.034);
    }
  }
  function furniture(a, seed) {
    const { type, h } = a,
      w = a.yaw % 180 === 0 ? a.w : a.d,
      d = a.yaw % 180 === 0 ? a.d : a.w;
    const r = rng(seed).child(a.id);
    b.solid([w, h, d], [0, h / 2, 0]);
    if (type === 'fern') plant(2.32);
    if (type === 'bed') {
      legs(w, 0.24, d);
      box(dark, 0, 0.265, 0, w, 0.21, d, 0.024);
      box(wood, 0, 0.64, -0.98, w, 0.82, 0.09, 0.04);
      box(ivory, 0, 0.43, 0, 1.62, 0.19, 1.94, 0.064);
      for (const i of both) box(0xffedcf, i * 0.385, 0.595, -0.68, 0.68, 0.17, 0.38, 0.078, [7, i * 4, 0]);
      box(teal, 0, 0.53, 0.25, 1.66, 0.18, 1.51, 0.08);
      box(0xd9c599, 0, 0.623, -0.388, 1.57, 0.043, 0.17, 0.02);
      box(red, 0, 0.632, 0.633, 1.61, 0.048, 0.39, 0.022);
      for (const j of both) box(gold, 0, 0.657, 0.633 + j * 0.137, 1.54, 0.005, 0.014);
    }
    if (type === 'sofa' || type === 'chair') {
      const n = type === 'sofa' ? 3 : 1,
        c = type === 'sofa' ? teal : red;
      legs(w, 0.19, d);
      box(c, 0, 0.268, 0, w, 0.28, d, 0.055);
      box(c, 0, 0.593, -d / 2 + 0.118, w, 0.57, 0.23, 0.071);
      for (const i of both) box(c, i * (w / 2 - 0.082), 0.46, 0, 0.164, 0.35, d, 0.059);
      for (let i = 0; i < n; i++) {
        const x = ((i - (n - 1) / 2) * (w - 0.32)) / n;
        box(c, x, 0.425, 0.084, (w - 0.35) / n, 0.166, d - 0.215, 0.061);
        box(c, x, 0.666, -0.182, (w - 0.35) / n, 0.427, 0.195, 0.074, [-9, 0, 0]);
      }
      box(gold, w * 0.5 - 0.35, 0.65, 0.014, 0.309, 0.331, 0.142, 0.057, [-14, -14, -12]);
    }
    if (type === 'chest' || type === 'nightstand') cabinet(w, h, d, 3);
    if (type === 'wardrobe') {
      box(dark, 0, h / 2, 0, w, h, d - 0.08);
      box(wood, 0, h - 0.041, 0, w + 0.04, 0.082, d, 0.01);
      for (const i of both) {
        box(wood, i * 0.294, 1, d / 2 - 0.049, 0.57, 1.804, 0.064);
        box(dark, i * 0.294, 1, d / 2 - 0.013, 0.47, 1.63, 0.015);
        box(wood, i * 0.294, 1, d / 2 - 0.004, 0.431, 1.58, 0.014);
        post(brass, i * 0.071, 0.89, d / 2 + 0.02, 0.018, 0.18);
      }
    }
    if (type === 'bookcase') {
      box(dark, 0, h / 2, -0.158, w, h, 0.064);
      for (const i of both) box(wood, i * (w / 2 - 0.023), h / 2, 0, 0.046, h, d);
      for (let i = 0; i <= 5; i++) {
        const y = 0.08 + 0.364 * i;
        box(wood, 0, y, 0, w, 0.04, d);
        if (i === 5) break;
        const count = r.int(7, 13);
        for (let j = 0; j < count; j++) {
          const x = (i % 2 ? 1 : -1) * (0.486 - j * 0.078),
            bh = r.range(0.19, 0.318);
          box(r.pick([teal, red, gold, ivory, ink, dark]), x, y + 0.02 + bh / 2, 0, 0.071, bh, 0.24);
          box(brass, x, y + 0.068, 0.121, 0.06, 0.013, 0.004);
        }
      }
    }
    if (['desk', 'dining', 'coffee', 'stool'].includes(type)) {
      legs(w, h - 0.05, d);
      box(type === 'stool' ? red : wood, 0, h - 0.036, 0, w, 0.072, d, 0.016);
      if (type === 'desk') {
        b.at([-0.514, 0, 0], () => cabinet(0.46, 0.71, 0.71, 3));
        post(brass, -0.536, h, -0.124, 0.129, 0.027);
        post(ink, -0.536, h, -0.124, 0.021, 0.46);
        post(glow, -0.536, h + 0.33, -0.124, 0.193, 0.214, 0.114);
        b.light([-0.52, h + 0.28, 0.05], 0xffb85d, 0.42, 1.65);
      }
    }
    if (type === 'sink') {
      const h = 0.91;
      cabinet(w, h - 0.03, d, 3);
      // Freestanding hutch with a tiled splashback and a china shelf.
      box(dark, 0, 1.445, -0.295, w, 1.1, 0.05);
      for (let i = 0; i < 9; i++)
        for (let j = 0; j < 4; j++)
          box((i + j) % 3 ? ivory : teal, (i - 4) * 0.148, 0.999 + 0.144 * j, -0.263, 0.143, 0.139, 0.018);
      box(wood, 0, 1.54, -0.162, w, 0.046, 0.304);
      for (const sign of both) {
        box(teal, sign * 0.341, 1.815, -0.16, 0.657, 0.485, 0.312, 0.009);
        box(wood, sign * 0.341, 1.815, -0.003, 0.58, 0.406, 0.023);
        dot(brass, sign * 0.1, 1.7, 0.019, 0.036, 0.036, 0.03);
      }
      box(ivory, 0, h - 0.019, 0, w, 0.038, d);
      box(ink, -0.19, h + 0.003, 0, 0.651, 0.009, 0.402, 0.004);
      box(0x8da8a1, -0.19, h + 0.009, 0, 0.587, 0.006, 0.345);
      post(brass, -0.19, h, -0.247, 0.018, 0.26);
      box(brass, -0.19, h + 0.25, -0.148, 0.036, 0.036, 0.221);
      post(brass, -0.19, h + 0.185, -0.05, 0.018, 0.07);
    }
    if (type === 'fridge' || type === 'stove') {
      box(ivory, 0, h / 2, -0.029, w, h, d - 0.062, 0.04);
      if (type === 'fridge') {
        for (const [y, size] of [
          [0.682, 1.276],
          [1.59, 0.49],
        ]) {
          box(0xe5cda6, 0, y, 0.307, 0.757, size, 0.095, 0.028);
          box(ink, -0.198, y + 0.14, 0.376, 0.242, 0.026, 0.042);
        }
        box(red, 0.17, 1.14, 0.359, 0.141, 0.163, 0.006);
        box(ivory, 0.143, 1.114, 0.365, 0.127, 0.156, 0.005, 0, [0, 0, -8]);
        dot(teal, 0.15, 1.18, 0.374, 0.046, 0.046, 0.024);
        for (let i = 0; i < 4; i++) box(dark, 0.14, 1.128 - i * 0.018, 0.369, 0.076, 0.004, 0.002);
      } else {
        box(ink, 0, 0.415, 0.294, 0.697, 0.52, 0.054, 0.017);
        box(teal, 0, 0.4, 0.322, 0.574, 0.344, 0.006);
        box(brass, 0, 0.645, 0.341, 0.58, 0.032, 0.042);
        for (const i of both) for (const j of both) post(ink, i * 0.172, h, j * 0.15, 0.108, 0.016);
        for (let j = 0; j < 4; j++) dot(ink, (j - 1.5) * 0.143, 0.794, 0.29, 0.068, 0.068, 0.055);
        post(red, 0.172, h + 0.016, -0.15, 0.114, 0.134);
        post(ink, 0.172, h + 0.15, -0.15, 0.12, 0.017);
      }
    }
    for (const item of a.effects)
      b.at([item.x, (type === 'sink' ? 0.91 : h) + 0.002, 0], r.range(-7, 7), () => effect(item.type));
  }
  return {
    box,
    post,
    frame,
    furniture,
    effect,
    mat,
    teal,
    red,
    wood,
    dark,
    gold,
    ivory,
    carpet,
    floor,
    flooring,
    glow,
  };
}
