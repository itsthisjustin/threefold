import * as THREE from 'three';
import { builder, canvas, rng } from 'threefold/authoring';

const inks = {
  summit: ['#e6d3a7', '#ec491c', '#1e2430', '#495b62'],
  signal: ['#f9eaaa', '#cee740', '#132727', '#2d5470'],
  tide: ['#f7ecdb', '#d14762', '#141c39', '#537ec5'],
};

export const deckParams = {
  seed: { type: 'integer', min: 1, max: 999999, default: 194, description: 'Grip and graphic wear' },
  printStyle: { type: 'string', values: Object.keys(inks), default: 'summit', description: 'Screen print' },
  width: { type: 'number', min: .18, max: .27, default: .224, description: 'Deck and truck width (m)' },
  kick: { type: 'number', min: 0, max: .08, default: .043, description: 'Rise at the nose and tail (m)' },
  concave: { type: 'number', min: 0, max: .02, default: .007, description: 'Rail rise (m)' },
};

function print(w, h, paint) {
  const surface = canvas(w, h);
  paint(surface.getContext('2d'));
  const map = new THREE.CanvasTexture(surface);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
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
export function deck({ seed = 194, width = .224, kick = .043, concave = .007, printStyle = 'summit',
  title = 'AFTER HOURS', gripLabel = 'AH / 04', gripMap } = {}) {
  if (!(width >= .18 && width <= .27 && kick >= 0 && kick <= .08 && concave >= 0 && concave <= .02))
    throw new RangeError('Deck width, kick or concave outside the supported dimensions');
  const b = builder(), r = rng(seed).child('deck');
  const [paper, accent, ink, shade] = inks[printStyle] || [];
  if (!paper) throw new Error('Unknown print style ' + printStyle);
  const half = width / 2;
  const words = title.trim().split(/\s+/);
  const top = words.shift();
  const bottom = words.join(' ');
  const grip = gripMap ? new THREE.MeshStandardMaterial({ map: gripMap, roughness: .83 }) : print(1024, 256, (g) => {
    g.fillStyle = '#23242b';
    g.fillRect(0, 0, 1024, 256);
    sand(g, r, 1024, 256, 50000);
    g.fillStyle = accent;
    g.fillRect(299, 0, 14, 256);
    g.fillStyle = paper;
    g.fillRect(322, 0, 4, 256);
    g.font = 'italic 900 54px sans-serif';
    g.textAlign = 'center';
    g.fillText(gripLabel, 512, 146, 286);
  });
  const graphic = print(1024, 256, (g) => {
    g.fillStyle = paper;
    g.fillRect(0, 0, 1024, 256);
    g.fillStyle = accent;
    if (printStyle === 'signal') {
      g.save();
      g.translate(512, 128);
      g.rotate(-.33);
      for (let i = -18; i < 19; i++) {
        g.fillStyle = i % 3 === 0 ? accent : i % 2 ? ink : shade;
        g.fillRect(i * 31, -352, i % 3 === 0 ? 26 : 17, 704);
      }
      g.restore();
    } else if (printStyle === 'tide') {
      for (let i = 0; i < 22; i++) {
        g.strokeStyle = [accent, ink, shade, paper][i % 4];
        g.lineWidth = 17;
        g.beginPath();
        for (let x = 0; x <= 1024; x += 4)
          g.lineTo(x, i * 16 - 32 + 36 * Math.sin(x / 71 + i / 5) + Math.cos(x / 14) * 4);
        g.stroke();
      }
    } else {
      g.beginPath();
      g.arc(511, 114, 173, 0, Math.PI * 2);
      g.fill();
      for (let i = 0; i < 6; i++) {
        g.fillStyle = i % 2 ? ink : shade;
        g.beginPath();
        g.moveTo(0, 256);
        for (let x = 0; x <= 1024; x += 8)
          g.lineTo(x, 77 + i * 30 + Math.sin(x / 64 + i) * 37 + r.int(-10, 10));
        g.lineTo(1024, 256);
        g.fill();
      }
    }
    g.save();
    g.translate(506, 119);
    g.rotate(-0.12);
    g.textAlign = 'center';
    g.font = 'italic 1000 88px sans-serif';
    g.lineWidth = 12;
    g.strokeStyle = '#141925';
    for (const [word, y] of [
      [top, bottom ? -2 : 33],
      [bottom, 74],
    ]) {
      g.strokeText(word, 0, y, 380);
      g.fillStyle = '#fff2c4';
      g.fillText(word, 0, y, 380);
    }
    g.restore();
    for (const x of [30, 926]) {
      g.fillStyle = accent;
      g.fillRect(x, 0, 68, 256);
      for (let j = 0; j < 5; j++) {
        g.fillStyle = ink;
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
    const z = (v * 2 - 1) * Math.sqrt(Math.max(0, half ** 2 - Math.max(0, Math.abs(x) - (.43 - half)) ** 2));
    return [x, y + kick * (Math.max(0, Math.abs(x) - 0.26) / 0.17) ** 1.6 + concave * (z / half) ** 2, z];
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
  if (gripMap) {
    // A narrow strip of exposed maple keeps a printed grip legible in flight.
    const rim = new THREE.MeshStandardMaterial({ color: 0xffd36f, emissive: 0xc76618 });
    for (const edge of [0, .96]) surface(rim, (u, v) => point(u, edge + .04 * v, .0095), 1);
  }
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
    b.rod(metal, [x, -0.053, -half + .01], [x, -0.053, half - .01], 0.012);
    for (const s of [-1, 1]) {
      b.rod(tire, [x, -0.053, s * (half - .042)], [x, -0.053, s * (half - .008)], 0.033, { segments: 28 });
      b.rod(black, [x, -0.053, s * (half - .008)], [x, -0.053, s * (half - .007)], 0.018);
      b.rod(metal, [x, -0.053, s * (half - .007)], [x, -0.053, s * (half - .003)], 0.009, { segments: 6 });
      for (const t of [-1, 1])
        b.rod(metal, [x + s * 0.026, 0.008, t * 0.023], [x + s * 0.026, 0.011, t * 0.023], 0.005);
    }
  }
  b.root.name = 'Maple deck';
  return b.root;
}

// Studio framing uses the same model you can place in your own scene.
export const params = deckParams;
export const id = 'deck';
export const views = {
  graphic: { eye: [.31, -.76, .72], target: [0, 0, 0], fov: 32 },
  grip: { eye: [.29, .61, 1.08], target: [0, 0, 0], fov: 29 },
  profile: { eye: [0, .06, 1.11], target: [0, -.01, 0], fov: 30 },
};
export const stage = false;
export default function specimen(options) {
  const root = new THREE.Scene();
  root.background = new THREE.Color(0x20202a);
  root.add(deck(options), new THREE.HemisphereLight(0xffedd0, 0xffdac7, 1.8));
  const rim = new THREE.DirectionalLight(0xffedd0, 2.4);
  rim.position.set(-2, -3, 1);
  const top = new THREE.PointLight(0xbfdeff, 16, 6);
  top.position.set(1, 3, -.2);
  root.add(rim, top);
  return root;
}
