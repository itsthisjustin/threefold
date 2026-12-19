import * as THREE from 'three';
import { canvas, rng } from 'threefold/authoring';
import { interiorFinishes } from './interior-finishes.mjs';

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

function rug(c, r) {
  for (const [s, color] of [
    [0, '#542c28'],
    [6, '#efc78e'],
    [10, '#963e32'],
    [21, '#263d43'],
    [46, '#eebd76'],
    [50, '#873934'],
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
      c.fillStyle = '#af6841';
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
function runner(c, r) {
  c.fillStyle = '#243a3e';
  c.fillRect(0, 0, 512, 512);
  for (let j = 0; j < 4; j++) {
    const y = 64 + j * 128;
    for (const [size, tint] of [
      [62, '#ac6540'],
      [58, '#d4ad72'],
      [52, '#843f32'],
      [39, '#d5ad79'],
      [34, '#234449'],
      [18, '#a15d42'],
      [12, '#cf9961'],
    ]) {
      c.beginPath();
      c.moveTo(256 - 2.62 * size, y);
      for (const sign of [-1, 1]) {
        c.lineTo(256, y + sign * size);
        c.lineTo(256 - sign * 2.62 * size, y);
      }
      c.fillStyle = tint;
      c.fill();
    }
  }
  for (const x of [12, 63, 77, 427, 441, 492]) {
    c.fillStyle = '#d7aa71';
    c.fillRect(x, 0, 7, 512);
  }
  for (const x of [41, 471])
    for (let y = 7; y < 512; y += 16) {
      c.fillStyle = '#ae633f';
      c.fillRect(x - 12, y - 2, 24, 4);
      c.fillRect(x - 4, y - 5, 8, 10);
    }
  for (let y = 0; y < 512; y++) {
    c.fillStyle = r.pick(['#ffffff0c', '#1609071d', '#0606040f']);
    c.fillRect(0, y, 512, 1);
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
    for (let x = 0; x <= 512; x += 8)
      c.lineTo(x, 202 + j * 69 + Math.sin(x / 67 + j * 1.6) * 52 + r.range(-7, 7));
    c.lineTo(512, 512);
    c.fill();
  }
}
// Materials are shared across a whole building. Small props have no physics.
export function interiorArt(b, finish = 'heritage', { material, collision = true, lights = true } = {}) {
  if (!Object.hasOwn(palettes, finish)) throw new RangeError('Unknown interior finish');
  const [teal, red, gold, wood, dark] = palettes[finish];
  const cache = new Map();
  const roles = new Map(
    Object.entries({
      primary: teal,
      accent: red,
      trim: gold,
      wood,
      darkWood: dark,
      ink,
      ivory,
      brass,
      leaf,
      clay,
    }).map(([name, color]) => [color, name]),
  );
  const surfaces = interiorFinishes();
  function mat(c, surface) {
    if (c.isMaterial) return c;
    const role = roles.get(c) ?? 'detail';
    if (!surface && (c === wood || c === dark)) surface = 'veneer';
    const key = c + '/' + (surface || '');
    if (!cache.has(key)) {
      const override = material?.(c, role, surface);
      if (override != null && !override.isMaterial) throw new TypeError('Expected a Three.js material');
      cache.set(
        key,
        override ??
          (surface ? surfaces(surface, c) : new THREE.MeshStandardMaterial({ color: c, roughness: 0.79 })),
      );
    }
    return cache.get(key);
  }
  // A furnishing pass in an existing building needs no floor or wall textures.
  const prints = new Map();
  function print(fn) {
    if (!prints.has(fn))
      prints.set(fn, new THREE.MeshStandardMaterial({ map: painted(fn), roughness: 0.93 }));
    return prints.get(fn);
  }
  // Composite the metre-scaled floor and wool rug into the same UV space
  // before painting contact shadows. Cut the rug out of all three maps so
  // timber joints do not shine through the cloth.
  function flooring(room) {
    const { width, depth, kind } = room;
    const tiled = kind === 'kitchen',
      hallway = kind === 'hallway';
    const base = surfaces(tiled ? 'terrazzo' : 'parquet');
    const yarn = tiled ? null : surfaces('linen');
    const carpet = tiled ? null : print(hallway || kind === 'study' ? runner : rug).map.image;
    const dimensions = hallway
      ? [168, 12, 176, 488]
      : kind === 'study'
        ? [148, 58, 216, 396]
        : [91, 104, 330, 304];
    const composite = (key) =>
      painted((c) => {
        function repeat(map) {
          const dx = 512 / (width * map.repeat.x),
            dy = 512 / (depth * map.repeat.y);
          for (let y = 0; y < 512; y += dy)
            for (let x = 0; x < 512; x += dx) c.drawImage(map.image, x, y, dx + 0.4, dy + 0.4);
        }
        repeat(base[key]);
        if (key === 'map') {
          c.globalCompositeOperation = 'multiply';
          c.fillStyle = tiled ? '#eddbbd' : '#' + new THREE.Color(wood).getHexString();
          c.fillRect(0, 0, 512, 512);
          if (tiled) {
            const size = 128 / (width * base.map.repeat.x),
              height = 128 / (depth * base.map.repeat.y);
            c.fillStyle = '#668889';
            for (let i = 0; i * size < 512; i++)
              for (let j = 0; j * height < 512; j++)
                if ((i + j) % 2) c.fillRect(i * size, j * height, size, height);
          }
          c.globalCompositeOperation = 'source-over';
        }
        if (carpet) {
          c.save();
          c.beginPath();
          c.rect(...dimensions);
          c.clip();
          if (key === 'map') {
            c.drawImage(carpet, ...dimensions);
            c.globalCompositeOperation = 'multiply';
          }
          repeat(yarn[key]);
          c.restore();
        }
        if (key !== 'map') return;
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
    const normalMap = composite('normalMap'),
      roughnessMap = composite('roughnessMap');
    normalMap.colorSpace = roughnessMap.colorSpace = THREE.NoColorSpace;
    return new THREE.MeshStandardMaterial({
      name: kind + ' floor',
      map: composite('map'),
      normalMap,
      roughnessMap,
      roughness: 1,
    });
  }
  const glow = lights
    ? new THREE.MeshStandardMaterial({ color: ivory, emissive: 0xffb452, emissiveIntensity: 1.35 })
    : ivory;
  const box = (c, x, y, z, w, h, d, bevel = 0, rotation) =>
    b.box(mat(c), [x, y, z], w, h, d, { bevel, rotation });
  const post = (c, x, y, z, r, h, r2 = r) => b.rod(mat(c), [x, y, z], [x, y + h, z], r, { r2, segments: 12 });
  const dot = (c, x, y, z, w, h, d, rotation) =>
    b.oval(mat(c), [x, y, z], w, h, d, { segments: 8, rings: 5, rotation });
  const both = [-1, 1];
  let glass;
  function window(span, time) {
    const half = (span - 0.5) / 2;
    if (!glass) {
      const dusk = time === 'evening';
      const sky = painted((c, r) => {
        const g = c.createLinearGradient(0, 0, 70, 512);
        g.addColorStop(0, dusk ? '#243966' : '#83a7be');
        g.addColorStop(0.76, dusk ? '#967686' : '#f8ead6');
        g.addColorStop(1, dusk ? '#d49d7a' : '#fff2ce');
        c.fillStyle = g;
        c.fillRect(0, 0, 512, 512);
        for (let i = 0; i < 135; i++) {
          c.fillStyle = dusk ? '#1c314d27' : '#355a5931';
          c.beginPath();
          c.arc(r.range(-8, 520), r.range(330, 550), r.range(10, 56), 0, Math.PI * 2);
          c.fill();
        }
      });
      glass = new THREE.MeshStandardMaterial({
        color: 0x273238,
        emissive: 0xffffff,
        emissiveMap: sky,
        emissiveIntensity: dusk ? 0.62 : 1.42,
        roughness: 0.27,
      });
    }
    b.panel(glass, [0, 1.79, 0.068], 2 * half, 1.4);
    const panes = span > 2 ? 3 : 2;
    for (let i = 0; i <= panes; i++) box(wood, half * ((i * 2) / panes - 1), 1.79, 0.09, 0.045, 1.48, 0.048);
    for (const y of [1.08, 1.84, 2.51]) box(dark, 0, y, 0.096, half * 2 + 0.05, 0.05, 0.047);
    box(ivory, 0, 1.043, 0.113, half * 2 + 0.2, 0.065, 0.106);
    b.rod(mat(brass), [-half - 0.23, 2.58, 0.151], [half + 0.23, 2.58, 0.151], 0.014);
    for (const side of both) {
      const cloth = new THREE.PlaneGeometry(0.32, 1.63, 36, 8);
      const pos = cloth.attributes.position,
        uv = cloth.attributes.uv;
      for (let i = 0; i < pos.count; i++) {
        const x = uv.getX(i),
          y = uv.getY(i),
          wave = Math.cos(8 * Math.PI * x);
        pos.setXYZ(i, pos.getX(i) * (1.16 - 0.26 * y), pos.getY(i) + 0.012 * wave * (1 - y), 0.031 * wave);
        uv.setXY(i, x * 0.32, y * 1.63);
      }
      cloth.computeVertexNormals();
      const curtain = new THREE.Mesh(cloth, mat(teal, 'linen'));
      curtain.userData.threefold = { uv: 'keep' };
      curtain.position.set(side * (half + 0.043), 1.756, 0.158);
      b.add(curtain);
    }
  }
  function frame(w, h) {
    box(dark, 0, h / 2, 0, w, h, 0.038);
    box(ivory, 0, h / 2, 0.021, w * 0.89, h * 0.88, 0.008);
    b.panel(print(picture), [0, h / 2, 0.027], w * 0.76, h * 0.76);
  }
  function plant(scale, r = rng(183)) {
    const group = b.group('plant', () => {
      post(clay, 0, 0, 0, 0.065, 0.125, 0.092);
      post(0xe28c5b, 0, 0.105, 0, 0.098, 0.03);
      post(dark, 0, 0.136, 0, 0.08, 0.004);
      // Fold each blade along its vein. Older outer leaves droop below the
      // rosette while new growth stays upright in the centre.
      const phase = r.range(0, 360);
      for (let j = 0; j < 16; j++)
        b.at([0, 0.138, 0], phase + 137.51 * j, () => {
          const age = j / 15;
          const spread = 0.146 - 0.116 * age;
          const lift = r.range(0.13, 0.175) + 0.127 * age;
          const curve = r.range(-0.034, 0.034);
          const vertices = [],
            indices = [];
          for (let i = 0; i <= 7; i++) {
            const t = i / 7;
            const x = spread * t;
            const y = lift * t + (1 - age) * (0.074 * Math.sin(Math.PI * t) - 0.128 * t * t);
            const z = curve * t * t;
            const w = 0.001 + 0.033 * Math.sin(Math.PI * t);
            vertices.push(x, y, z - w, x, y + w * 0.38, z, x, y, z + w, x, y + w * 0.16, z);
            if (i === 0) continue;
            for (let side = 0; side < 4; side++) {
              const a = (i - 1) * 4 + side,
                c = (i - 1) * 4 + ((side + 1) % 4);
              indices.push(a, c, a + 4, c, c + 4, a + 4);
            }
          }
          const geometry = new THREE.BufferGeometry();
          geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
          geometry.setIndex(indices);
          geometry.computeVertexNormals();
          b.add(new THREE.Mesh(geometry, mat([leaf, 0x719443, 0x345947][j % 3])));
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
    if (type === 'camera') {
      box(ink, 0, 0.055, 0, 0.164, 0.11, 0.075, 0.009);
      box(0xc9bdb1, 0, 0.1, 0, 0.169, 0.023, 0.082);
      for (const [z, r, c] of [
        [0.04, 0.048, brass],
        [0.055, 0.041, ink],
        [0.081, 0.026, teal],
      ])
        b.rod(mat(c), [0, 0.052, z], [0, 0.052, z + 0.022], r, { segments: 12 });
      post(brass, 0.055, 0.11, 0, 0.013, 0.012);
    }
    if (type === 'film') {
      // A loose print, two labelled rolls and a discarded cap.
      b.at([0.043, 0, 0.028], -13, () => {
        box(ivory, 0, 0.003, 0, 0.129, 0.006, 0.115);
        b.panel(print(picture), [0, 0.007, -0.007], 0.118, 0.089, { rotation: [-90, 0, 0] });
      });
      for (const [x, z, c] of [
        [-0.091, 0.01, gold],
        [-0.05, -0.05, red],
      ]) {
        post(ink, x, 0, z, 0.027, 0.078);
        post(c, x, 0.008, z, 0.028, 0.061);
        post(ink, x, 0.078, z, 0.014, 0.009);
      }
      post(ink, 0.041, 0, -0.069, 0.031, 0.011);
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
    if (collision) b.solid([w, h, d], [0, h / 2, 0]);
    if (type === 'fern') plant(2.32, r);
    if (type === 'bed') {
      legs(w, 0.24, d);
      box(dark, 0, 0.265, 0, w, 0.21, d, 0.024);
      box(wood, 0, 0.64, -0.98, w, 0.82, 0.09, 0.04);
      box(wood, 0, 1.027, -0.975, w, 0.046, 0.108, 0.014);
      box(mat(ivory, 'linen'), 0, 0.43, 0, w - 0.06, 0.19, 1.94, 0.064);
      for (const i of w < 1.5 ? [0] : both)
        box(mat(0xffedcf, 'linen'), i * 0.385, 0.595, -0.68, 0.68, 0.17, 0.38, 0.078, [7, i * 4, 0]);
      box(mat(teal, 'wool'), 0, 0.53, 0.25, w - 0.02, 0.18, 1.51, 0.08);
      box(mat(0xd9c599, 'linen'), 0, 0.623, -0.388, w - 0.11, 0.043, 0.17, 0.02);
      box(mat(red, 'linen'), 0, 0.632, 0.633, w - 0.07, 0.048, 0.39, 0.022);
      for (const j of both) box(gold, 0, 0.657, 0.633 + j * 0.137, w - 0.14, 0.005, 0.014);
    }
    if (type === 'sofa' || type === 'chair') {
      const n = type === 'sofa' ? 3 : 1,
        c = mat(type === 'sofa' ? teal : red, 'linen');
      legs(w, 0.19, d);
      box(c, 0, 0.268, 0, w, 0.28, d, 0.055);
      box(c, 0, 0.593, -d / 2 + 0.118, w, 0.57, 0.23, 0.071);
      for (const i of both) box(c, i * (w / 2 - 0.082), 0.46, 0, 0.164, 0.35, d, 0.059);
      for (let i = 0; i < n; i++) {
        const x = ((i - (n - 1) / 2) * (w - 0.32)) / n;
        box(c, x, 0.425, 0.084, (w - 0.35) / n, 0.166, d - 0.215, 0.061);
        box(c, x, 0.666, -0.182, (w - 0.35) / n, 0.427, 0.195, 0.074, [-9, 0, 0]);
      }
      box(mat(gold, 'wool'), w * 0.5 - 0.35, 0.65, 0.014, 0.309, 0.331, 0.142, 0.057, [-14, -14, -12]);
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
        if (lights) b.light([-0.52, h + 0.28, 0.05], 0xffb85d, 0.42, 1.65);
      }
    }
    if (type === 'sink') {
      const h = 0.91;
      cabinet(w, h - 0.108, d, 3);
      // Freestanding hutch with a tiled splashback and a china shelf.
      box(dark, 0, 1.445, -0.295, w, 1.1, 0.05);
      box(mat(ivory, 'ceramic'), 0, 1.214, -0.262, w - 0.04, 0.61, 0.02);
      for (const y of [1.013, 1.05]) box(mat(teal, 'enamel'), 0, y, -0.249, w - 0.041, 0.015, 0.009);
      box(wood, 0, 1.54, -0.162, w, 0.046, 0.304);
      for (const sign of both) {
        box(teal, sign * 0.341, 1.815, -0.16, 0.657, 0.485, 0.312, 0.009);
        box(wood, sign * 0.341, 1.815, -0.003, 0.58, 0.406, 0.023);
        dot(brass, sign * 0.1, 1.7, 0.019, 0.036, 0.036, 0.03);
      }
      // Split the worktop around a recessed bowl. Leave the dry side clear
      // for whichever belongings this room puts on the counter.
      const stone = mat(ivory, 'terrazzo'),
        bowl = mat(0x96aaa3, 'enamel');
      box(stone, -0.59, h - 0.054, 0, 0.2, 0.108, d);
      box(stone, 0.4, h - 0.054, 0, 0.58, 0.108, d);
      for (const side of both) {
        box(stone, -0.19, h - 0.054, side * 0.258, 0.6, 0.108, 0.134);
        box(bowl, -0.19, h - 0.043, side * 0.191, 0.626, 0.107, 0.022, 0.008);
        box(bowl, -0.19 + side * 0.3, h - 0.043, 0, 0.022, 0.107, 0.368, 0.008);
      }
      box(bowl, -0.19, h - 0.097, 0, 0.61, 0.021, 0.38, 0.009);
      post(ink, -0.19, h - 0.086, 0, 0.037, 0.006);
      post(brass, -0.19, h, -0.223, 0.032, 0.043);
      b.wire(
        mat(brass),
        [
          [-0.19, h, -0.223],
          [-0.19, h + 0.193, -0.223],
          [-0.19, h + 0.258, -0.18],
          [-0.19, h + 0.266, -0.09],
          [-0.19, h + 0.21, -0.044],
        ],
        0.015,
        { segments: 14, sides: 8 },
      );
      for (const side of both) post(brass, -0.19 + side * 0.139, h, -0.222, 0.022, 0.058, 0.033);
    }
    if (type === 'fridge' || type === 'stove') {
      box(mat(ivory, 'enamel'), 0, h / 2, -0.029, w, h, d - 0.062, 0.04);
      if (type === 'fridge') {
        for (const [y, size] of [
          [0.682, 1.276],
          [1.59, 0.49],
        ]) {
          box(mat(0xe5cda6, 'enamel'), 0, y, 0.307, 0.757, size, 0.095, 0.028);
          box(ink, -0.198, y + 0.14, 0.367, 0.242, 0.032, 0.025, 0.009);
          box(brass, -0.198, y + 0.148, 0.383, 0.222, 0.014, 0.016, 0.005);
        }
        box(red, 0.17, 1.14, 0.359, 0.141, 0.163, 0.006);
        box(ivory, 0.143, 1.114, 0.365, 0.127, 0.156, 0.005, 0, [0, 0, -8]);
        dot(teal, 0.15, 1.18, 0.374, 0.046, 0.046, 0.024);
        for (let i = 0; i < 4; i++) box(dark, 0.14, 1.128 - i * 0.018, 0.369, 0.076, 0.004, 0.002);
      } else {
        box(ink, 0, 0.415, 0.294, 0.697, 0.52, 0.054, 0.017);
        box(teal, 0, 0.4, 0.322, 0.574, 0.344, 0.006);
        box(brass, 0, 0.645, 0.341, 0.58, 0.032, 0.042);
        for (const i of both)
          for (const j of both) {
            post(ink, i * 0.172, h, j * 0.15, 0.108, 0.016);
            b.loop(mat(0x63635e), [i * 0.172, h + 0.016, j * 0.15], 0.082, 0.005, {
              rotation: [90, 0, 0],
              sides: 4,
              segments: 16,
            });
          }
        for (let j = 0; j < 4; j++) dot(ink, (j - 1.5) * 0.143, 0.794, 0.29, 0.068, 0.068, 0.055);
        post(red, 0.172, h + 0.016, -0.15, 0.114, 0.134);
        post(ink, 0.172, h + 0.15, -0.15, 0.12, 0.017);
        post(brass, 0.172, h + 0.167, -0.15, 0.026, 0.024);
        box(ink, 0.172, h + 0.106, 0.023, 0.042, 0.028, 0.157, 0.01);
      }
    }
    for (const item of a.effects)
      b.at([item.x, (type === 'sink' ? 0.91 : h) + 0.002, 0], r.range(-7, 7), () => effect(item.type));
  }
  return {
    box,
    post,
    frame,
    window,
    furniture,
    effect,
    mat,
    teal,
    red,
    wood,
    dark,
    gold,
    ivory,
    get carpet() {
      return print(runner);
    },
    get floor() {
      return surfaces('parquet', wood);
    },
    flooring,
    glow,
  };
}
