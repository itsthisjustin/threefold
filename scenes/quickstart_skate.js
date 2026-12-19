import * as THREE from 'three';
import { builder, rng } from 'threefold/authoring';
import { artwork } from './lib/showcase.js';

export const stage = false;
export const views = { hero: { eye: [0.38, 0.62, 1.26], target: [0, 0.213, 0], fov: 30 } };
const swipe = (x, y) => ({
  input: {
    touch: [
      [0.5, 0.68],
      [x, y],
    ],
  },
});
const tap = { input: { touch: [[0.5, 0.5]] } };
export const tours = {
  flip: [
    tap,
    { assert: { objects: { deck: { air: false, score: 0 } } } },
    swipe(0.24, 0.61),
    { wait: 0.28 },
    { screenshot: 'kickflip' },
    { wait: 1.4 },
    { assert: { objects: { deck: { trick: 'kickflip', landed: false, score: 0 } } } },
    swipe(0.51, 0.32),
    { wait: 0.9 },
    tap,
    { wait: 0.8 },
    { assert: { objects: { deck: { trick: 'ollie', landed: true, score: 1 } } } },
    { screenshot: 'caught' },
    ...[
      [0.24, 0.64, 'kickflip'],
      [0.82, 0.65, 'heelflip'],
      [0.5, 0.92, 'shove'],
    ].flatMap(([x, y, trick], i) => [
      swipe(x, y),
      { wait: 0.9 },
      tap,
      { wait: 0.8 },
      { assert: { objects: { deck: { trick, landed: true, score: i + 2 } } } },
    ]),
    { screenshot: 'complete' },
    tap,
    { assert: { objects: { deck: { score: 0, air: false } } } },
  ],
};

function print(w, h, paint) {
  const map = artwork(w, h, paint).emissiveMap;
  return new THREE.MeshStandardMaterial({ map, roughness: 0.76 });
}

function sand(g, r, w, h, n) {
  for (let i = 0; i < n; i++) {
    g.fillStyle = r.pick(['#fff5db26', '#0b12282f', '#02082036']);
    g.fillRect(r.int(0, w), r.int(0, h), r.int(1, 4), r.int(1, 3));
  }
}

// A pressed maple deck with rounded ends, a shallow concave and two kicks.
// Sample the same surface for the grip, graphic and contrasting laminations.
function board(b, r) {
  const grip = print(1024, 256, (g) => {
    g.fillStyle = '#23242b';
    g.fillRect(0, 0, 1024, 256);
    sand(g, r, 1024, 256, 50000);
    g.fillStyle = '#ed6526';
    g.fillRect(299, 0, 14, 256);
    g.fillStyle = '#d8d0b6';
    g.fillRect(322, 0, 4, 256);
    g.font = 'italic 900 54px sans-serif';
    g.fillText('AH / 04', 404, 146);
  });
  const graphic = print(1024, 256, (g) => {
    g.fillStyle = '#e6d3a7';
    g.fillRect(0, 0, 1024, 256);
    g.fillStyle = '#ec491c';
    g.beginPath();
    g.arc(511, 114, 173, 0, Math.PI * 2);
    g.fill();
    for (let i = 0; i < 6; i++) {
      g.fillStyle = i % 2 ? '#1e2430' : '#495b62';
      g.beginPath();
      g.moveTo(0, 256);
      for (let x = 0; x <= 1024; x += 8)
        g.lineTo(x, 77 + i * 30 + Math.sin(x / 64 + i) * 37 + r.int(-10, 10));
      g.lineTo(1024, 256);
      g.fill();
    }
    g.save();
    g.translate(506, 119);
    g.rotate(-0.12);
    g.textAlign = 'center';
    g.font = 'italic 1000 88px sans-serif';
    g.lineWidth = 12;
    g.strokeStyle = '#141925';
    for (const [word, y] of [
      ['AFTER', -2],
      ['HOURS', 74],
    ]) {
      g.strokeText(word, 0, y, 380);
      g.fillStyle = '#fff2c4';
      g.fillText(word, 0, y, 380);
    }
    g.restore();
    for (const x of [30, 926]) {
      g.fillStyle = '#ed4e21';
      g.fillRect(x, 0, 68, 256);
      for (let j = 0; j < 5; j++) {
        g.fillStyle = '#151b25';
        g.fillRect(x + j * 13, 0, 5, 256);
      }
    }
    sand(g, r, 1024, 256, 18000);
  });
  const wood = new THREE.MeshStandardMaterial({ color: 0xda9855 });
  const metal = new THREE.MeshStandardMaterial({ color: 0xa8afb5, metalness: 0.55, roughness: 0.32 });
  const tire = new THREE.MeshStandardMaterial({ color: 0xffefcd, roughness: 0.52 });
  const black = new THREE.MeshStandardMaterial({ color: 0x17171a });
  function point(u, v, y) {
    const x = (u - 0.5) * 0.86;
    const z = (v * 2 - 1) * Math.sqrt(Math.max(0, 0.112 ** 2 - Math.max(0, Math.abs(x) - 0.318) ** 2));
    return [x, y + 0.043 * (Math.max(0, Math.abs(x) - 0.26) / 0.17) ** 1.6 + 0.007 * (z / 0.112) ** 2, z];
  }
  function surface(material, vertex, rows, reverse = false) {
    const pos = [],
      uv = [],
      indices = [];
    for (let j = 0; j <= rows; j++)
      for (let i = 0; i <= 96; i++) {
        const u = i / 96,
          v = j / rows;
        pos.push(...vertex(u, v));
        uv.push(u, reverse ? v : 1 - v);
        if (i && j) {
          const a = j * 97 + i;
          indices.push(a - 98, a - 1, a, a - 98, a, a - 97);
        }
      }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(reverse ? indices.reverse() : indices);
    geo.computeVertexNormals();
    b.add(new THREE.Mesh(geo, material));
  }
  surface(grip, (u, v) => point(u, v, 0.009), 16);
  surface(graphic, (u, v) => point(u, v, -0.009), 16, true);
  for (const edge of [0, 1])
    for (const [lo, hi, m] of [
      [-0.009, -0.003, wood],
      [-0.003, 0, black],
      [0, 0.009, wood],
    ])
      surface(m, (u, v) => point(u, edge, lo + (hi - lo) * v), 1, edge === 1);
  for (const x of [-0.245, 0.245]) {
    b.box(metal, [x, -0.017, 0], 0.088, 0.018, 0.068, { bevel: 0.006 });
    b.rod(metal, [x, -0.022, 0], [x, -0.057, 0], 0.021, { r2: 0.014 });
    b.rod(metal, [x, -0.053, -0.102], [x, -0.053, 0.102], 0.012);
    for (const s of [-1, 1]) {
      b.rod(tire, [x, -0.053, s * 0.07], [x, -0.053, s * 0.104], 0.033, { segments: 28 });
      b.rod(black, [x, -0.053, s * 0.104], [x, -0.053, s * 0.105], 0.018);
      b.rod(metal, [x, -0.053, s * 0.105], [x, -0.053, s * 0.109], 0.009, { segments: 6 });
      for (const t of [-1, 1])
        b.rod(metal, [x + s * 0.026, 0.008, t * 0.023], [x + s * 0.026, 0.011, t * 0.023], 0.005);
    }
  }
}

export default function afterHours() {
  const b = builder(),
    r = rng(194);
  const concrete = print(1024, 1024, (g) => {
    g.fillStyle = '#797775';
    g.fillRect(0, 0, 1024, 1024);
    sand(g, r, 1024, 1024, 160000);
    for (let i = 0; i < 280; i++) {
      g.strokeStyle = r.pick(['#342a2c33', '#e2ccb92a']);
      g.lineWidth = r.range(0.5, 4);
      const x = r.int(0, 1024),
        y = r.int(0, 1024);
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + r.int(-40, 90), y + 55);
      g.stroke();
    }
    g.strokeStyle = '#343039';
    g.lineWidth = 4;
    g.strokeRect(0, 0, 1024, 1024);
    g.fillStyle = '#dfa34a';
    g.fillRect(0, 174, 1024, 19);
  });
  const rail = new THREE.MeshStandardMaterial({ color: 0x252930, metalness: 0.47, roughness: 0.4 });
  const orange = new THREE.MeshStandardMaterial({ color: 0xd14d19 });
  const neon = new THREE.MeshStandardMaterial({ emissive: 0xff793b, emissiveIntensity: 3 });
  for (let x = -2; x <= 2; x++)
    for (let z = -2; z <= 1; z++)
      b.panel(concrete, [x * 1.8, 0, z * 1.8], 1.8, 1.8, { rotation: [-90, 0, 0] });
  // A low grind box, black coping and a guard rail along the roof.
  for (let i = 0; i < 4; i++)
    b.box(concrete, [0.85, 0.04 + i * 0.04, -0.78 - i * 0.15], 0.94, 0.08 + i * 0.08, 0.18, { bevel: 0.009 });
  b.box(concrete, [-0.89, 0.11, -0.85], 1.1, 0.22, 0.42, { bevel: 0.008 });
  b.box(rail, [-0.89, 0.217, -0.636], 1.1, 0.024, 0.024);
  for (const x of [-1.27, -0.53]) b.rod(orange, [x, 0, -0.45], [x, 0.225, -0.45], 0.012);
  b.rod(orange, [-1.4, 0.229, -0.45], [-0.39, 0.229, -0.45], 0.015);
  b.box(concrete, [0, 0.12, -1.54], 7, 0.24, 0.14);
  for (let i = -9; i <= 9; i++) b.box(rail, [i * 0.35, 0.58, -1.54], 0.017, 0.7, 0.017);
  for (const y of [0.31, 0.57, 0.92]) b.box(rail, [0, y, -1.54], 7, 0.012, 0.017);
  for (const x of [-1.65, 0.19, 1.61]) {
    b.rod(rail, [x, 0, -1.46], [x, 0.94, -1.46], 0.022);
    b.box(neon, [x, 0.7, -1.43], 0.015, 0.39, 0.015);
    b.light([x, 0.57, -1.36], 0xff7739, 0.22, 1.6);
  }
  // Hazy city silhouette and scattered lit windows.
  const city = artwork(2048, 768, (g) => {
    const sky = g.createLinearGradient(0, 0, 0, 640);
    sky.addColorStop(0, '#232945');
    sky.addColorStop(0.57, '#be736b');
    sky.addColorStop(0.74, '#ffad65');
    sky.addColorStop(1, '#292338');
    g.fillStyle = sky;
    g.fillRect(0, 0, 2048, 768);
    for (let j = 0; j < 3; j++)
      for (let x = 0; x < 2048;) {
        const y = r.int(302, 460) + j * 84,
          w = r.int(30, 123);
        g.fillStyle = ['#705065', '#42374c', '#21243a'][j];
        g.fillRect(x, y, w, 768 - y);
        g.fillRect(x + w * 0.4, y - 16, w * 0.26, 22);
        for (let v = y + 9; v < 768; v += 13)
          for (let u = x + 6; u < x + w - 5; u += 10) {
            if (!r.chance(0.31)) continue;
            g.fillStyle = r.pick(['#ffaf62', '#e9a169', '#8397ae']);
            g.fillRect(u, v, 4, 5);
          }
        x += w + 3;
      }
  });
  b.panel(city, [0, 0.94, -2.64], 8, 3, { shadow: false });
  b.moving('deck', [0, 0.086, 0], { script: './scripts/skate.ts' }, () => board(b, r));
  const shade = artwork(
    256,
    128,
    (g) => {
      g.scale(2, 1);
      const shadow = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      shadow.addColorStop(0, '#080713c9');
      shadow.addColorStop(1, '#08071300');
      g.fillStyle = shadow;
      g.fillRect(0, 0, 128, 128);
    },
    { transparent: true },
  );
  b.moving('contact', [0, 0.001, 0], () => {
    b.panel(shade, [0, 0, 0], 1.04, 0.39, { rotation: [-90, 0, 0], shadow: false });
  });
  const sun = new THREE.DirectionalLight(0xffbd87, 2.8);
  sun.position.set(-4, 4, -4);
  b.add(sun);
  b.add(new THREE.HemisphereLight(0xffe2c2, 0x8891cf, 1.12));
  b.light([0.04, 0.41, 0.72], 0xffb57c, 0.56, 1.36);
  // Four stamps form a line. Lit stamps persist between attempts.
  function caption(id, text, x, y, size, color, width, icon) {
    const lit = id?.startsWith('stamp') || id === 'catch_now' || id === 'complete';
    const w = width ?? Math.ceil(size * text.length * 0.65 + 52);
    const h = 50;
    const mat = artwork(w, h, (g) => {
      g.fillStyle = lit ? '#ff914f' : '#191923';
      g.beginPath();
      g.roundRect(0, 0, w, h, 12);
      g.fill();
      g.textBaseline = 'middle';
      g.textAlign = 'center';
      if (icon) {
        g.fillStyle = lit ? '#191923' : '#ff914f';
        g.font = 'bold 24px sans-serif';
        g.fillText(lit ? '✓' : icon, 24, h / 2);
      }
      g.fillStyle = lit ? '#191923' : color;
      g.font = 'bold ' + size + 'px monospace';
      g.fillText(text, w / 2 + (icon ? 15 : 0), h / 2, w - (icon ? 54 : 24));
    }, { cutout: true });
    const depth = id?.startsWith('stamp') ? 0.51 : 0.52,
      unit = (2 * depth * Math.tan(Math.PI / 12)) / 720;
    const cam = new THREE.PerspectiveCamera();
    cam.position.fromArray(views.hero.eye);
    cam.lookAt(...views.hero.target);
    const pos = cam.localToWorld(new THREE.Vector3((x - 640) * unit, (360 - y) * unit, -depth));
    const draw = () =>
      b.panel(mat, pos.toArray(), w * unit, h * unit, { shadow: false }).quaternion.copy(cam.quaternion);
    if (id) b.moving(id, [0, 0, 0], {}, draw);
    else draw();
  }
  caption(null, 'AFTER HOURS', 142, 54, 24, '#ff914f', 220, '⁄⁄');
  const names = ['OLLIE', 'KICKFLIP', 'HEELFLIP', 'SHOVE-IT'];
  names.forEach((name, i) => {
    const x = 646 + i * 151;
    const icon = ['↑', '←', '→', '↓'][i];
    caption(null, name, x, 54, 18, '#fff0db', 143, icon);
    caption('stamp' + i, name, x, 54, 18, '#191923', 143, icon);
  });
  for (const [id, msg] of Object.entries({
    ready: 'FLICK IN ANY DIRECTION TO POP',
    air: 'WAIT FOR THE GRIP TAPE',
    catch_now: 'TAP TO CATCH',
    caught: 'CAUGHT',
    miss: 'MISSED   /   FLICK TO RETRY',
    land: 'LANDED   /   FLICK AGAIN',
    complete: 'ALL FOUR LANDED   /   TAP TO REPLAY',
  }))
    caption(id, msg, 640, 663, 21, '#ffebc5');
  return b.root;
}
