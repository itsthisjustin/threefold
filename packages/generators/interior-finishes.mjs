// Repeating, metre-scaled surfaces shared by the building and by existing
// room shells. Every map is generated in the authoring process.
import * as T from 'three';
import { canvas, rng } from 'threefold/authoring';

// Tile width (m), relief at one texel, UV projection.
const surfaces = {
  veneer: [1.27, 0.45, 'box'],
  parquet: [2.04, 1.6, 'world'],
  wallpaper: [1.44, 0.32, 'world'],
  limewash: [2, 0.4, 'world'],
  ceramic: [1.2, 1.72, 'world'],
  terrazzo: [1.92, 1.05, 'world'],
  linen: [0.46, 0.72, 'box'],
  wool: [0.57, 0.73, 'box'],
  enamel: [0.84, 0.24, 'box'],
};
const clamp = (x) => Math.min(1, Math.max(x, 0));
const fract = (x) => x - Math.floor(x);
const tau = 2 * Math.PI;
function field(r) {
  const data = Float32Array.from({ length: 256 * 256 }, () => r.float() - 0.5);
  return (u, v, w, h = w) => {
    const x = u * w,
      y = v * h,
      i = Math.floor(x),
      j = Math.floor(y),
      a = (x - i) ** 2 * (3 - 2 * (x - i)),
      b = (y - j) ** 2 * (3 - 2 * (y - j));
    const X = ((i % w) + w) % w,
      Z = (X + 1) % w,
      Y = (((j % h) + h) % h) * 256,
      Q = (Y + 256) % (h * 256);
    return (
      (data[Y + X] * (1 - a) + data[Y + Z] * a) * (1 - b) + (data[Q + X] * (1 - a) + data[Q + Z] * a) * b
    );
  };
}

// A two-colour block print with alternating sprays on a half drop. Draw
// across the boundary before adding paper fibres and broken ink.
function blockPrint(n) {
  const sheet = canvas(n, n),
    g = sheet.getContext('2d');
  g.scale(n / 1024, n / 1024);
  g.fillStyle = '#101010';
  g.fillRect(0, 0, 1024, 1024);
  for (let j = -1; j <= 4; j++)
    for (let i = -1; i <= 4; i++) {
      g.save();
      g.translate(i * 256 + (j % 2) * 128, j * 256);
      for (let s of [-1, 1]) {
        g.save();
        g.scale(s, 1);
        g.strokeStyle = '#6c6c6c';
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(0, 116);
        g.bezierCurveTo(9, 31, 104, 48, 124, -105);
        g.stroke();
        g.fillStyle = '#848484';
        for (let k = 0; k < 5; k++) {
          g.save();
          g.translate([8, 31, 59, 82, 103][k], [84, 57, 34, 12, -21][k]);
          g.rotate([0.04, 0.31, 0.63, 0.52, 0.32][k]);
          g.beginPath();
          g.moveTo(0, 0);
          g.quadraticCurveTo(-26, -17, -15, -49);
          g.quadraticCurveTo(6, -35, 0, 0);
          g.fill();
          g.fillStyle = '#a0a0a0';
          g.beginPath();
          g.moveTo(0, 0);
          g.quadraticCurveTo(23, 0, 32, -25);
          g.quadraticCurveTo(7, -26, 0, 0);
          g.fill();
          g.restore();
        }
        g.strokeStyle = '#bebebe';
        g.beginPath();
        g.moveTo(0, 92);
        g.bezierCurveTo(0, -25, 71, -17, 62, -83);
        g.bezierCurveTo(54, -107, 31, -85, 47, -73);
        g.stroke();
        g.fillStyle = '#c2c2c2';
        for (let k = 0; k < 5; k++) {
          g.beginPath();
          g.arc(10 + k * 11, 107 - k * 10, 3, 0, tau);
          g.fill();
        }
        g.restore();
      }
      g.fillStyle = '#aaaaaa';
      for (let i = 0; i < 8; i++) {
        g.save();
        g.translate(0, -35);
        g.rotate((tau * i) / 8);
        g.beginPath();
        g.ellipse(0, -16, 6, 14, 0, 0, tau);
        g.fill();
        g.restore();
      }
      g.fillStyle = '#e8e8e8';
      g.beginPath();
      g.arc(0, -35, 7, 0, tau);
      g.fill();
      g.restore();
    }
  return g.getImageData(0, 0, n, n).data;
}

function materials(type) {
  const [scale, power] = surfaces[type],
    n = type === 'parquet' || type === 'wallpaper' ? 1024 : 512;
  const r = rng(5347).child(type),
    noise = field(r);
  const maps = Array.from({ length: 3 }, () => canvas(n, n).getContext('2d'));
  const [a, b, c] = maps.map((g) => g.createImageData(n, n));
  const relief = new Float32Array(n * n);
  const print = type === 'wallpaper' ? blockPrint(n) : null;
  for (let y = 0, k = 0; y < n; y++)
    for (let x = 0; x < n; x++, k++) {
      const u = (x + 0.5) / n,
        v = (y + 0.5) / n,
        grit = r.float() - 0.5;
      const patina = noise(u, v, 4) + 0.48 * noise(u, v, 9) + 0.28 * noise(u, v, 25);
      let base = 227,
        warmth = 0,
        height = 0.5,
        rough = 185;
      if (type === 'veneer' || type === 'parquet') {
        let X = u,
          Y = v,
          joint = 0,
          tint = 0;
        if (type === 'parquet') {
          // A staggered diagonal lattice of four-to-one staves. Grain runs
          // along each individual piece, including across the tile edge.
          const h = (u + v) * 12,
            j = (v - u) * 12,
            i = Math.floor(h),
            l = Math.floor(j),
            d = (i - l + 24) % 8;
          const along = d < 4 ? fract(h) + d : fract(j) + 7 - d,
            across = d < 4 ? fract(j) : fract(h);
          const seed = d < 4 ? noise((i - d) / 12, l / 12, 12) : noise(i / 12, (l - 7 + d) / 12, 12);
          X = along / 4 + seed;
          Y = across * 0.18 + seed * 3;
          tint = seed * 67;
          const edge = Math.min(along, 4 - along, across, 1 - across);
          joint = clamp(1 - edge * 32 + grit * 0.12);
        }
        const knot = noise(X, Y, 4, 6),
          warp = Y + 0.035 * knot + 0.007 * noise(X, Y, 7, 18);
        const grain = warp * 53 + 1.65 * noise(X, warp, 3, 17) + 0.4 * noise(X, warp, 8, 48);
        const fibre = noise(X, warp, 19, 219);
        const ring = (0.5 + 0.5 * Math.cos(tau * grain)) ** 4;
        const pore = clamp((fibre - 0.31) * 10);
        base =
          (type === 'parquet' ? 206 : 219) +
          tint +
          noise(X, warp, 3, 22) * 44 +
          fibre * 32 +
          grit * 12 -
          18 * ring -
          32 * pore -
          joint * 138;
        warmth = (base - 199) * 0.18;
        height = 0.48 + 0.02 * grit - 0.062 * ring - 0.061 * pore - 0.41 * joint;
        rough = 114 + noise(X, warp, 9, 137) * 41 + patina * 48 + 23 * ring + 118 * joint;
      } else if (type === 'linen' || type === 'wool') {
        const a = Math.cos(tau * u * 133),
          b = Math.cos(tau * v * 135),
          warp = a * b;
        const weave = grit * 19 + warp * 14 + patina * 17 + noise(u, v, 81) * 25;
        base = 225 + weave;
        height = 0.48 + warp * 0.073 + grit * 0.117;
        rough = 226 + weave * 0.35;
        if (type === 'wool') {
          for (const t of [fract(u * 2), fract(v * 2)]) {
            if (t < 0.304) base -= 37;
            if ((t > 0.057 && t < 0.108) || (t > 0.206 && t < 0.23) || (t > 0.49 && t < 0.536)) base -= 27;
            if ((t > 0.364 && t < 0.391) || (t > 0.707 && t < 0.718)) {
              base += 27;
              warmth += 14;
            }
          }
        }
      } else if (type === 'ceramic' || type === 'terrazzo') {
        const glazed = type === 'ceramic',
          row = Math.floor(v * (glazed ? 8 : 4)),
          X = fract(u * 4 + (glazed ? 0.5 * row : 0)),
          Y = fract(v * (glazed ? 8 : 4));
        const edge = Math.min(X, 1 - X, Y * (glazed ? 0.5 : 1), (1 - Y) * (glazed ? 0.5 : 1));
        const joint = clamp(1 - edge * (glazed ? 66 : 82) + grit * 0.1);
        const tile = noise(
          (Math.floor(u * 4 + (glazed ? 0.5 * row : 0)) % 4) / 4,
          row / (glazed ? 8 : 4),
          4,
          glazed ? 8 : 4,
        );
        const chip = glazed ? 0 : noise(u, v, 149) > 0.18 ? grit * 76 - 37 : noise(u, v, 85) < -0.35 ? 28 : 0;
        base = (glazed ? 231 : 214) + tile * 23 + patina * 14 + grit * (glazed ? 5 : 19) + chip - joint * 89;
        height = 0.48 - 0.216 * joint + grit * 0.015 - (glazed ? 0.115 * clamp(1 - edge * 19) : 0);
        rough = (glazed ? 84 : 146) + joint * 93 + patina * 29 + grit * 18;
      } else if (type === 'wallpaper' || type === 'limewash') {
        const pigment = print ? print[k * 4] / 255 : 0;
        const fibre = noise(u, v, 141, 163);
        base = (print ? 233 : 219) - pigment * 73 + 19 * patina + grit * 11 + fibre * 12;
        warmth = 3 + patina * 8 + pigment * 9;
        height = 0.5 + grit * 0.086 + fibre * 0.18 + pigment * 0.145;
        rough = 211 - 54 * pigment + grit * 26;
      } else {
        base = 236 + patina * 9 + grit * 4;
        height = 0.5 + grit * 0.045;
        rough = 94 + patina * 33 + grit * 22;
      }
      relief[k] = height;
      a.data.set([base + warmth, base, base - warmth, 255], k * 4);
      c.data.set([rough, rough, rough, 255], k * 4);
    }
  for (let y = 0, k = 0; y < n; y++)
    for (let x = 0; x < n; x++, k++) {
      const dx = power * (relief[y * n + ((x + n - 1) % n)] - relief[y * n + ((x + 1) % n)]);
      // +V is up on a CanvasTexture.
      const dy = power * (relief[((y + 1) % n) * n + x] - relief[((y + n - 1) % n) * n + x]);
      const s = 127 / Math.hypot(dx, dy, 1);
      b.data.set([128 + dx * s, 128 + dy * s, 128 + s, 255], k * 4);
    }
  return maps.map((g, i) => {
    g.putImageData([a, b, c][i], 0, 0);
    const texture = new T.CanvasTexture(g.canvas);
    texture.wrapS = texture.wrapT = T.RepeatWrapping;
    texture.repeat.setScalar(1 / scale);
    if (i === 0) texture.colorSpace = T.SRGBColorSpace;
    return texture;
  });
}

// Scope map and tint sharing to a scene. Callers can also supply their own
// MeshStandardMaterials via the existing furnishings material callback.
export function interiorFinishes() {
  const textures = new Map(),
    variants = new Map();
  return (type, tint = 0xffffff) => {
    if (!Object.hasOwn(surfaces, type)) throw new RangeError('Unknown interior surface ' + type);
    const id = type + '/' + tint;
    if (!variants.has(id)) {
      if (!textures.has(type)) textures.set(type, materials(type));
      const [map, normalMap, roughnessMap] = textures.get(type);
      const m = new T.MeshStandardMaterial({ map, normalMap, roughnessMap, color: tint, roughness: 1 });
      m.name = type;
      m.userData.threefold = { uv: surfaces[type][2] };
      variants.set(id, m);
    }
    return variants.get(id);
  };
}
