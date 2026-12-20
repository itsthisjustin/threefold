// One set of dimensions drives both the concrete and the riding surface.
// The first straight links a long rail, a launch bank and a second rail.
// The side lines are wider, with a spine on one side and a funbox on the other.
import * as THREE from 'three';
import { builder, canvas, rng } from 'threefold/authoring';
import { skyline, skylineTexture } from 'threefold/generators/skyline';
import { artwork } from 'threefold/generators/paint';
import { markings } from './paint.js';

export const course = {
  width: 18,
  length: 30,
  rim: 3,
  lip: 1.55,
  start: 20,
  // A flat deck with a bank on each end and a bevel down each side.
  banks: [
    { x: 0, z: 1, half: 2.15, flat: 0.55, run: 2.8, height: 0.98 },
    { x: 0, z: -17, half: 2.55, flat: 1.9, run: 3.15, height: 1.25 },
    { x: -9, z: 12, half: 2.9, flat: 1.8, run: 3.6, height: 1.28 },
    { x: -9, z: -8, half: 2.6, flat: 0.28, run: 3.3, height: 1.48 },
    { x: 9.4, z: 15, half: 2.3, flat: 0.4, run: 2.7, height: 1.04 },
    { x: 9.4, z: -5, half: 3.2, flat: 4, run: 2.8, height: 0.87 },
  ],
  rails: [
    { x: 1.25, from: 7.9, to: 16, y: 0.48 },
    { x: -1.35, from: -11.5, to: -5.2, y: 0.55 },
    { x: -9, from: -2.8, to: 4.6, y: 0.57 },
    { x: 9.4, from: 3.9, to: 10.3, y: 0.5 },
    { x: 9.4, from: -8.55, to: -1.45, y: 1.32 },
    { x: -6.2, from: -21, to: -14.7, y: 0.66 },
    { x: 6.2, from: -21, to: -14.7, y: 0.66 },
  ],
};

const surface = (color, props) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, ...props });
const lit = (color, power) => surface(color, { emissive: color, emissiveIntensity: power });
function texture(w, h, draw) {
  const sheet = canvas(w, h);
  draw(sheet.getContext('2d'), w, h);
  const map = new THREE.CanvasTexture(sheet);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapT = map.wrapS = THREE.RepeatWrapping;
  return map;
}

function speckle(g, r, w, h, n, scale = 1) {
  const colors = ['#fff9e635', '#41283a35', '#281d2a2c', '#f0efe238'];
  for (let i = 0; i < n; i++) {
    g.fillStyle = r.pick(colors);
    g.fillRect(r.int(0, w), r.int(0, h), r.int(1, 4) * scale, r.int(1, 2) * scale);
  }
}

function concrete(r) {
  const map = texture(1024, 1024, (g, w, h) => {
    g.fillStyle = '#8c9299';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 500; i++) {
      const x = r.int(0, w),
        y = r.int(0, h),
        radius = r.int(10, 118);
      const glow = g.createRadialGradient(x, y, 0, x, y, radius);
      glow.addColorStop(0, r.pick(['#2a203719', '#f9ede31a', '#5a424010']));
      glow.addColorStop(1, '#51475700');
      g.fillStyle = glow;
      g.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    }
    for (let k = 0; k < 2; k++) {
      for (let j = 0; j < w; j += 512) {
        g.fillStyle = '#4237485b';
        g.fillRect(j, 0, 3, w);
        g.fillStyle = '#fff7ef83';
        g.fillRect(j + 3, 0, 1, w);
        for (let i = 0; i < 300; i++) {
          g.fillStyle = r.pick(['#fff7ed58', '#41343a60']);
          g.fillRect(j + r.int(-2, 7), r.int(0, w), r.int(1, 4), r.int(1, 5));
        }
      }
      g.translate(w, 0);
      g.rotate(Math.PI / 2);
    }
    for (let i = 0; i < 58; i++) {
      g.strokeStyle = r.pick(['#1a192439', '#3e373e20', '#fffddd23']);
      g.lineWidth = r.range(0.7, 2.6);
      const x = r.int(0, w),
        y = r.int(0, h);
      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo(x + 22, y - 66, x + r.int(40, 90), y - r.int(140, 200));
      g.stroke();
    }
    speckle(g, r, w, h, 49000, 0.75);
  });
  return surface(0xffffff, { map, roughness: 0.61 });
}

function paintSign(r, words, color, ink) {
  return artwork(1024, 192, (g) => {
    g.fillStyle = color;
    g.fillRect(0, 0, 1024, 192);
    g.save();
    g.transform(1, 0, -0.18, 1, 44, 0);
    for (const u of [0, 1, 2]) {
      g.fillStyle = ink;
      g.fillRect(8 + u * 32, 22, 18, 148);
      g.fillRect(854 + u * 32, 22, 18, 148);
    }
    g.font = '1000 143px sans-serif';
    g.textAlign = 'center';
    g.fillText(words, 475, 147, 700);
    g.restore();
    speckle(g, r, 1024, 192, 6500);
  });
}

// A continuous banked perimeter. The triangles split on the corner bisectors
// so the ride height is the larger of the two piecewise-linear profiles.
function mesh(b, mat, vertices, uv, indices) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return b.add(new THREE.Mesh(geometry, mat));
}
function parkFloor(b, cement, asphalt, white, orange) {
  const { width: w, length: l, rim, lip } = course;
  const level = (x, z) => Math.max(0, Math.abs(x) - w + rim, Math.abs(z) - l + rim) / rim;
  const surfaceY = (x, z) => lip * level(x, z) ** 2;
  const steps = 8;
  const axis = (extent) => Array.from({ length: steps + 1 }, (_, i) => extent - (rim * i) / steps);
  const xs = axis(w),
    zs = axis(l);
  for (let i = 0; i < steps; i++) {
    const p = [],
      uv = [],
      ix = [];
    for (const j of [i, i + 1])
      for (const [sx, sz] of [
        [-1, -1],
        [-1, 1],
        [1, 1],
        [1, -1],
      ]) {
        const x = sx * xs[j],
          z = sz * zs[j];
        p.push(x, surfaceY(x, z), z);
        uv.push(x / 6, z / 6);
      }
    for (let a = 0; a < 4; a++) {
      const n = (a + 1) % 4;
      ix.push(a, n, a + 4, n, n + 4, a + 4);
    }
    mesh(b, i === 0 ? orange : i === 1 ? white : asphalt, p, uv, ix);
  }
  // Bake contact shade into a half-metre grid. Keep the high-frequency
  // details in one repeatable slab texture, independent of park size.
  const floor = new THREE.PlaneGeometry(2 * (w - rim), 2 * (l - rim), 4 * (w - rim), 4 * (l - rim));
  const { position, uv } = floor.attributes,
    colors = [];
  for (let i = 0; i < uv.count; i++) {
    const x = position.getX(i),
      z = -position.getY(i);
    uv.setXY(i, x / 5, z / 5);
    let gap = Math.min(w - rim - Math.abs(x), l - rim - Math.abs(z));
    for (const bank of course.banks) {
      const dx = Math.max(0, Math.abs(x - bank.x) - bank.half - 1);
      const dz = Math.max(0, Math.abs(z - bank.z) - bank.flat - bank.run);
      gap = Math.min(gap, Math.hypot(dx, dz));
    }
    const pool = 1 - 0.43 * Math.exp(-gap * 1.74);
    const patch = 0.11 * Math.sin(x * 0.74 + z * 0.33) + 0.07 * Math.cos(z * 0.8);
    colors.push(pool * (1 + patch), pool, pool * (1 - patch));
  }
  floor.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const slab = cement.clone();
  slab.vertexColors = true;
  const base = b.add(new THREE.Mesh(floor, slab));
  base.rotation.x = -Math.PI / 2;
  base.userData.threefold = { shadow: false };
  // Painted paths flank the three runs. Faded crosswalks lead into the banks.
  for (const x of [-13.7, -5.2, 5.2, 13.7]) {
    b.panel(white, [x, 0.003, 0], 0.093, 52, { rotation: [-90, 0, 0], shadow: false });
    b.panel(orange, [x + 0.14, 0.003, 0], 0.04, 52, { rotation: [-90, 0, 0], shadow: false });
  }
  for (const z of [-24.6, 24.6])
    for (let j = -14; j <= 14; j++) {
      b.panel(j % 6 ? white : orange, [j, 0.004, z], 0.52, 1.65, { rotation: [-90, 0, 0], shadow: false });
    }
}

function funbox(b, bank, cement, asphalt, white, orange, steel, mark, mural) {
  const { x, z, half: w, flat: d, run: s, height: h } = bank;
  const slope = (Math.atan(h / s) * 180) / Math.PI,
    len = Math.hypot(s, h);
  b.at([x, 0, z], () => {
    // One metre side taper meets the end slopes along the diagonals.
    b.panel(asphalt, [0, h, 0], 2 * w, 2 * d, { rotation: [-90, 0, 0] });
    for (const side of [-1, 1])
      b.at([0, 0, 0], side < 0 ? 180 : 0, () => {
        mesh(
          b,
          cement,
          [-w - 1, 0, d + s, w + 1, 0, d + s, w, h, d, -w, h, d],
          [0, 0, (2 * w + 2) / 4, 0, (2 * w + 1) / 4, len / 4, 0.25, len / 4],
          [0, 1, 2, 2, 3, 0]
        );
        mesh(
          b,
          asphalt,
          [w + 1, 0, d + s, w + 1, 0, -d - s, w, h, -d, w, h, d],
          [0, 0, (2 * d + 2 * s) / 4, 0, (2 * d + s) / 4, 0.5, s / 4, 0.5],
          [0, 1, 2, 2, 3, 0]
        );
        b.rod(steel, [-w, h, d], [w, h, d], 0.037, { segments: 10 });
        b.at([0, h * 0.5, d + s * 0.5], [slope - 90, 0, 0], () => {
          for (const sign of [-1, 1]) {
            b.panel(orange, [sign * (w - 0.14), 0, 0.006], 0.2, len, { shadow: false });
            b.panel(white, [sign * (w - 0.35), 0, 0.006], 0.045, len, { shadow: false });
          }
          if (mural) b.panel(mural, [0, 0, 0.009], 2 * w - 0.82, len - 0.12, { shadow: false });
          else b.panel(mark, [0, 0, 0.008], 1.65, 1.65, { shadow: false });
        });
        b.panel(orange, [0, h - 0.048, d + 0.04], w * 2, 0.094, {
          rotation: [slope - 90, 0, 0],
          shadow: false,
        });
      });
  });
}

function handrail(b, rail, orange, steel, ink, shine, soft) {
  const { x, y, from, to } = rail,
    height = y - (y > 1 ? 0.87 : 0);
  const length = to - from,
    mid = (to + from) / 2;
  b.at([x, y - height, mid], () => {
    b.panel(soft, [0, 0.008, 0], 1.05, length + 1.3, { rotation: [-90, 0, 0], shadow: false });
    for (const d of [-length * 0.43, 0, length * 0.43]) {
      b.box(steel, [0, 0.015, d], 0.34, 0.03, 0.25, { bevel: 0.007 });
      b.box(ink, [0, 0.065, d], 0.12, 0.12, 0.12);
      b.rod(orange, [0, 0.08, d], [0, height - 0.045, d], 0.046, { segments: 10 });
    }
    b.rod(orange, [0, height - 0.045, -length / 2], [0, height - 0.045, length / 2], 0.055, { segments: 12 });
    b.box(steel, [0, height + 0.008, 0], 0.058, 0.008, length);
    for (const side of [-1, 1]) {
      b.box(shine, [side * 0.05, height - 0.054, 0], 0.009, 0.011, length - 0.25);
      for (let i = 0; i < 3; i++) {
        const z = side * (length / 2 - 0.08 - i * 0.1);
        b.rod(ink, [0, height - 0.045, z - 0.018], [0, height - 0.045, z + 0.018], 0.056, { segments: 10 });
      }
    }
  });
}

// Only the buildings repeat. The sun is a single landmark when the player
// completes a full turn, even on a phone with a very wide field of view.
function horizon(options, r) {
  const city = skyline(options),
    night = city.sky === 'midnight';
  const tones = {
    dusk: ['#15162f', '#484474', '#d36162', '#ffcf77', '#ffe6ad'],
    ember: ['#1b1328', '#722d56', '#fc5337', '#ffc56d', '#ffebad'],
    midnight: ['#060b24', '#142361', '#3b508b', '#ee7a64', '#d5edff'],
  }[city.sky];
  return texture(4096, 1024, (g, w, h) => {
    const grad = g.createLinearGradient(0, 60, 0, 779);
    for (const [i, y] of [0, 0.43, 0.72, 0.9].entries()) grad.addColorStop(y, tones[i]);
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 1120; i++) {
      g.fillStyle = r.pick(['#ffffef66', '#ffdddc7c', '#eeffff41']);
      const d = r.range(0.6, 2.4);
      g.fillRect(r.int(0, w), r.int(0, night ? 577 : 450), d, d);
    }
    const x = 1960,
      y = 570;
    g.save();
    g.translate(x, y);
    g.scale(1, 1.204);
    const glow = g.createRadialGradient(0, 0, 30, 0, 0, 460);
    glow.addColorStop(0, tones[4] + 'ee');
    glow.addColorStop(0.24, tones[4] + '65');
    glow.addColorStop(1, tones[4] + '00');
    g.fillStyle = glow;
    g.fillRect(-460, -460, 920, 920);
    g.fillStyle = tones[4];
    g.beginPath();
    g.arc(0, 0, night ? 29 : 48, 0, 2 * Math.PI);
    g.fill();
    g.restore();
    // Ragged high-contrast streaks against the low sun.
    for (let i = 0; i < 122; i++) {
      const x = r.int(0, w),
        y = r.int(380, 639),
        width = r.int(26, 204);
      g.fillStyle = i % 3 === 0 ? tones[0] + '24' : tones[4] + '35';
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + width / 3, y - r.int(2, 10));
      g.lineTo(x + width, y - 6);
      g.lineTo(x + width * 0.78, y - 2);
      g.closePath();
      g.fill();
    }
    for (let layer = 0; layer < 3; layer++) {
      const image = skylineTexture(city, { layer, lights: night ? 0.72 : 0.51 }).image;
      for (let i = 0; i < 3; i++) g.drawImage(image, i * 1366, 478, 1366, 546);
    }
  });
}

function roofline(b, options, r, steel, ink, gold, aqua) {
  const map = horizon(options, r.child('sky'));
  const backdrop = surface(0, { metalness: 1, emissive: 0xffffff, emissiveMap: map });
  // A wide, uninterrupted horizon behind the nearby moving silhouettes.
  const p = [],
    uv = [],
    ix = [],
    n = 132;
  for (let i = 0; i <= n; i++) {
    const a = (i / n - 0.5) * Math.PI * 2,
      u = i / n;
    for (const v of [0, 1]) {
      p.push(92 * Math.sin(a), -38 + 120 * v, -92 * Math.cos(a));
      uv.push(u, v);
    }
    if (i < n) {
      const j = i * 2;
      ix.push(j, j + 2, j + 1, j + 2, j + 3, j + 1);
    }
  }
  const sky = mesh(b, backdrop, p, uv, ix);
  sky.userData.threefold = { shadow: false };
  const deco = texture(384, 512, (g, w, h) => {
    g.fillStyle = '#29243f';
    g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 32) {
      for (let x = 0; x < w; x += 24) {
        g.fillStyle = r.pick([
          '#ffc398',
          '#f0ac83',
          '#332844',
          '#344061',
          '#364969',
          '#26233c',
          '#433551',
          '#43425d',
        ]);
        g.fillRect(x + 5, y + 5, 13, r.int(13, 20));
      }
    }
  });
  const towers = surface(0x0d0c18, { emissive: 0xfff2ff, emissiveMap: deco, emissiveIntensity: 0.67 });
  const block = surface(0x332b46, { emissive: 0x161126 });
  for (let i = 0; i < 40; i++) {
    const angle = (i / 40) * Math.PI * 2,
      d = r.range(44, 65);
    const h = r.range(1.5, 8) * (i % 7 === 0 ? 1.66 : 1);
    const w = r.range(5, 11);
    b.at([d * Math.sin(angle), 0, -d * Math.cos(angle)], (-angle * 180) / Math.PI, () => {
      b.box(block, [0, h - 7, 0], w, 14, 5, { shadow: false });
      b.panel(towers, [0, h - 7, 2.509], w - 0.24, 13.65, { shadow: false });
      b.box(block, [0, h + 0.46, 0], w * 0.65, 1, 3.3, { shadow: false });
      if (i % 3 === 0) {
        b.rod(steel, [0, h, 0], [0, h + 3, 0], 0.06, { segments: 6, shadow: false });
        b.box(gold, [0, h + 3, 0], 0.16, 0.21, 0.16, { shadow: false });
      }
    });
  }
  const cedar = surface(0x74505b);
  for (const [x, z, h] of [
    [-14, -36, 5.6],
    [25, 9, 4.9],
    [-25, 23, 4.2],
  ]) {
    b.at([x, h, z], () => {
      for (const k of [-1, 1]) {
        for (const t of [-1, 1]) b.box(steel, [k * 1.18, -2, t * 1.18], 0.14, 7, 0.14);
        b.rod(steel, [1.18, -3, k * 1.18], [-1.18, 1, k * 1.18], 0.069, { segments: 6 });
      }
      b.rod(cedar, [0, 0.4, 0], [0, 4.5, 0], 1.9, { segments: 20 });
      for (let y = 0.5; y < 4.45; y += 0.6) b.rod(ink, [0, y, 0], [0, y + 0.076, 0], 1.94, { segments: 20 });
      b.rod(ink, [0, 4.48, 0], [0, 5.95, 0], 2.2, { r2: 0.06, segments: 20 });
      b.rod(aqua, [0, 3.47, 0], [0, 3.53, 0], 1.93, { segments: 20 });
    });
  }
}

function perimeter(b, options, r, steel, ink, gold, aqua, orange) {
  const { width: w, length: l, lip } = course;
  const banner = paintSign(r, 'ROOF 07', '#df5428', '#191828');
  const stripes = paintSign(r, 'NIGHT SHIFT', '#212139', '#f5d39b');
  const meshFence = artwork(
    512,
    256,
    (g) => {
      g.strokeStyle = '#403951';
      g.lineWidth = 2.6;
      g.beginPath();
      for (let i = -256; i <= 768; i += 32) {
        g.moveTo(i, 0);
        g.lineTo(i + 256, 256);
        g.moveTo(i, 0);
        g.lineTo(i - 256, 256);
      }
      g.stroke();
    },
    { cutout: true }
  );
  for (const side of [-1, 1])
    for (const long of [true, false]) {
      const radius = long ? l : w;
      b.at(
        long ? [side * (w + 3.4), lip, 0] : [0, lip, side * (l + 3.4)],
        (long ? -90 : 0) + ((side > 0 && !long) || (side < 0 && long) ? 180 : 0),
        () => {
          // The strip outside the coping gives the following camera room to turn.
          b.box(ink, [0, -0.23, 1.7], 2 * radius + 6.9, 0.45, 3.5);
          b.rod(steel, [-radius, 0.01, 3.4], [radius, 0.01, 3.4], 0.057, { segments: 8 });
          b.box(steel, [0, 0.21, 0], 2 * radius + 6.86, 0.42, 0.16);
          b.box(steel, [0, 2.08, 0], 2 * radius + 6.86, 0.071, 0.071);
          for (let j = -radius; j <= radius; j += 4) {
            b.box(ink, [j, 1.14, 0], 0.076, 2.3, 0.076);
            b.panel(meshFence, [j, 1.21, 0.018], 4, 1.72, { shadow: false });
            if ((j + radius) % 12 === 0) {
              b.box(orange, [j, 0.61, 0.086], 0.097, 0.79, 0.09);
              b.box(side > 0 ? aqua : gold, [j, 1.13, 0.086], 0.092, 0.36, 0.08);
            }
          }
          if (long)
            b.panel(side === 1 ? banner : stripes, [-radius * 0.49, 1.11, 0.109], 6.2, 1.17, {
              shadow: false,
            });
        }
      );
    }
  // Long sodium lamps draw a line along the outer runs.
  for (const side of [-1, 1])
    for (const z of [-24, -8, 8, 24]) {
      const x = side * 19.4;
      b.at([x, lip, z], side < 0 ? 90 : -90, () => {
        b.rod(steel, [0, -0.3, 0], [0, 5.18, 0], 0.081, { segments: 9 });
        b.rod(steel, [0, 5.14, 0], [0, 5.14, 2.4], 0.081, { segments: 9 });
        b.rod(steel, [0, 4.15, 0], [0, 5.14, 1.36], 0.042, { segments: 7 });
        b.box(ink, [0, 5.16, 2.5], 2.37, 0.23, 0.56, { bevel: 0.036 });
        for (const k of [-1, 1])
          b.box(side > 0 ? aqua : gold, [0, 5.02, 2.5 + k * 0.107], 2.18, 0.081, 0.108);
        b.light([0, 4.91, 2.56], side > 0 ? 0x72d4ff : 0xff924f, options.sky === 'midnight' ? 71 : 28, 13);
      });
    }
  for (const side of [-1, 1]) {
    const color = side < 0 ? '#ffc178' : '#87e1ed';
    const title = artwork(1536, 326, (g) => {
      g.fillStyle = '#221c32';
      g.fillRect(0, 0, 1536, 326);
      for (let i = 0; i < 326; i += 21) {
        g.fillStyle = '#473044';
        g.fillRect(0, i, 1536, 3);
      }
      g.save();
      g.transform(1, 0, -0.16, 1, 56, 0);
      g.font = '1000 198px sans-serif';
      g.textAlign = 'center';
      g.shadowColor = side < 0 ? '#ff5735' : '#78b7ff';
      g.shadowBlur = 30;
      g.fillStyle = color;
      g.fillText('AFTER HOURS', 733, 236, 1324);
      g.strokeStyle = color;
      g.lineWidth = 6;
      g.strokeRect(16, 23, 1445, 278);
      g.restore();
    });
    b.at([side * -7, 5.7, side * (l + 4)], side < 0 ? 0 : 180, () => {
      for (const k of [-1, 1]) b.box(steel, [k * 4.65, -2, -0.15], 0.19, 6.4, 0.26);
      b.box(ink, [0, 0, -0.19], 13.64, 2.99, 0.34);
      b.panel(title, [0, 0, 0], 13.5, 2.87);
      b.box(side < 0 ? gold : aqua, [0, -1.5, 0], 13.6, 0.072, 0.11);
    });
  }
}

export function park(options = {}, falcon) {
  const b = builder(),
    r = rng(options.seed ?? 194).child('park');
  const night = options.sky === 'midnight';
  const cement = concrete(r.child('slab')),
    asphalt = surface(0x5d6175, { map: cement.map });
  const steel = surface(0xc6c5c9, { metalness: 0.58, roughness: 0.3 }),
    ink = surface(0x272536);
  const orange = lit(0xf04716, 0.23),
    gold = lit(0xffb451, 2.6),
    aqua = lit(0xa8faff, 2);
  const white = surface(0xffe9ba, { map: cement.map, emissive: 0x513f37 });
  const mark = artwork(
    256,
    256,
    (g) => {
      g.fillStyle = '#301f37';
      for (const y of [56, 143]) {
        g.beginPath();
        g.moveTo(32, y + 50);
        g.lineTo(128, y - 13);
        g.lineTo(224, y + 50);
        g.lineTo(224, y + 90);
        g.lineTo(128, y + 28);
        g.lineTo(32, y + 90);
        g.fill();
      }
      g.globalCompositeOperation = 'destination-out';
      speckle(g, r, 256, 256, 5800, 1.3);
    },
    { cutout: true }
  );
  const soft = artwork(
    96,
    256,
    (g) => {
      const gradient = g.createLinearGradient(0, 0, 96, 0);
      gradient.addColorStop(0, '#170e2500');
      gradient.addColorStop(0.5, '#170e2568');
      gradient.addColorStop(1, '#170e2500');
      g.fillStyle = gradient;
      g.fillRect(0, 0, 96, 256);
    },
    { transparent: true }
  );
  const mural = surface(0x85acc6, { map: falcon, emissive: 0x112038, emissiveIntensity: 0.96 });
  parkFloor(b, cement, asphalt, white, orange);
  markings(b, r.child('paint'), course);
  for (const bank of course.banks)
    funbox(
      b,
      bank,
      cement,
      asphalt,
      white,
      orange,
      steel,
      mark,
      bank.z === 1 || bank.z === 12 ? mural : undefined
    );
  for (const rail of course.rails) handrail(b, rail, orange, steel, ink, gold, soft);
  roofline(b, options, r.child('roof'), steel, ink, gold, aqua);
  perimeter(b, options, r.child('fence'), steel, ink, gold, aqua, orange);
  const sun = new THREE.DirectionalLight(night ? 0x989aff : 0xffb77b, night ? 1.28 : 4.05);
  sun.position.set(-9, 6, -12);
  b.add(sun);
  b.add(new THREE.HemisphereLight(night ? 0x818ddf : 0xb0c0ff, 0x73638d, night ? 0.94 : 1.1));
  return b.root;
}
