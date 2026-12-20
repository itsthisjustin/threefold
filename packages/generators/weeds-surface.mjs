// WeedsJS supplies masks for its node materials. Decode them into one
// standard PBR atlas so Three.js, GLB and Defold share the same surfaces.
// https://github.com/maxliebscher/WeedsJS/blob/61e8996336a2bcd4471cc1c79b4be88d381d1bb6/src/tissue.js
import * as THREE from 'three';
import { getPlantMap } from 'weedsjs/geometry';
import { rng } from '../authoring/rng.mjs';

const size = 1024, cell = 204, gutter = 6, span = cell - gutter * 2;
const tiles = [
  'tissue', 'petal', 'pollen', 'stem', 'blade',
  'grain', 'climber', 'vine', 'gardenLeaf', 'produce',
  'fruit', 'pad', 'palmate', 'strap', 'rootSkin',
  'boxHedge', 'yewHedge', 'bark', 'padPetal', 'seed',
];
const sources = { petal: 'tissue', pollen: 'tissue', fruit: 'produce', bark: 'vine', padPetal: 'pad',
  stem: null, blade: null, grain: null, seed: null };
const saturate = v => Math.max(0, Math.min(1, v));
const byte = x => Math.round(255 * saturate(x));
const srgb = Array.from({ length: 1025 }, (_, i) =>
  byte(new THREE.Color(i / 1024, 0, 0).convertLinearToSRGB().r));

function tileFor({ material: m, species }, organ) {
  if (organ === 'leaf' && (m.map === 'boxHedge' || m.map === 'yewHedge')) return 'tissue';
  if (organ === 'flower' || organ === 'petal') return m.map === 'pad' ? 'padPetal' : 'petal';
  if (organ === 'head' || organ === 'kernel' || organ === 'fruit' || organ === 'cob') {
    if (m.map === 'produce') return 'fruit';
    if (species === 'cattail' || species === 'teasel') return 'seed';
    return m.map ? 'pollen' : 'grain';
  }
  if (organ === 'blade' || organ === 'awn' || organ === 'ear') return 'blade';
  if (organ === 'bark' || organ === 'wood') return 'bark';
  if (m.storageMap && /root|tuber|stolon/.test(organ)) return 'rootSkin';
  if (/stem|stalk|tendril|petiole|vein|branch/.test(organ)) return 'stem';
  return m.map || 'blade';
}

// Raw UVs vary by organ and may overlap. Keep them for authors and use
// UV0 for the atlas. Duplicated border pixels protect the lower mip levels.
export function mapPlantUVs(geometry) {
  const { material } = geometry.userData;
  const { uv, organ } = geometry.attributes;
  const atlas = new THREE.BufferAttribute(new Float32Array(uv.count * 2), 2);
  const origins = material.organs.map(name => {
    const tile = tiles.indexOf(tileFor(geometry.userData, name));
    if (tile < 0) throw new RangeError('Unknown WeedsJS material ' + material.map);
    return [(tile % 5) * cell + gutter + .5, Math.floor(tile / 5) * cell + gutter + .5];
  });
  // Hedge cores have path-distance UVs. The leaves along their edges
  // use signed widths. Clamping either convention would smear the map.
  const hedge = material.map === 'boxHedge' || material.map === 'yewHedge';
  let length = 1, height = 1;
  if (hedge) for (let i = 0; i < uv.count; i++) {
    if (organ.getX(i) !== 0) continue;
    length = Math.max(length, uv.getX(i));
    height = Math.max(height, uv.getY(i));
  }
  for (let i = 0; i < uv.count; i++) {
    const part = organ.getX(i);
    const [x, y] = origins[part];
    let u = uv.getX(i), v = uv.getY(i);
    if (hedge) {
      if (part === 0) { u /= length; v /= height; }
      else u = u * .5 + .5;
    }
    atlas.setXY(i, (x + saturate(u) * (span - 1)) / size,
      (y + saturate(v) * (span - 1)) / size);
  }
  geometry.setAttribute('plantUv', uv);
  geometry.setAttribute('uv', atlas);
}

function texture(data, name, color = false) {
  // GLTFExporter uses drawImage to convert the normal map's handedness
  // on meshes without tangents. Canvas pixels keep the same UV orientation
  // as the raw RGBA arrays used in the compiler and by native tools.
  let t;
  if (typeof document === 'undefined') t = new THREE.DataTexture(data, size, size);
  else {
    const sheet = document.createElement('canvas');
    sheet.width = sheet.height = size;
    sheet.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(data.buffer), size, size), 0, 0);
    t = new THREE.CanvasTexture(sheet);
    t.flipY = false;
  }
  t.name = 'WeedsJS ' + name;
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

let cached;
export function plantTextures() {
  if (cached) return cached;
  const pigment = new Uint8Array(4 * size * size).fill(255);
  const relief = new Uint8Array(pigment.length);
  // Leave a tangent-space neutral normal in unused space for distant mips.
  new Uint32Array(relief.buffer).fill(new Uint32Array(Uint8Array.of(128, 128, 255, 255).buffer)[0]);
  // glTF shares roughness (G) and metalness (B). Packing here also keeps
  // GLTFExporter from drawing a raw DataTexture onto a browser canvas.
  const rough = new Uint8Array(pigment.length);
  new Uint32Array(rough.buffer).fill(new Uint32Array(Uint8Array.of(255, 255, 0, 255).buffer)[0]);
  const height = new Float32Array(size * size);
  const masks = new Map();
  for (const [tile, kind] of tiles.entries()) {
    const key = Object.hasOwn(sources, kind) ? sources[kind] : kind;
    if (key && !masks.has(key)) masks.set(key, getPlantMap(key));
    const map = masks.get(key);
    const noise = rng(991).child(kind);
    const ox = tile % 5 * cell, oy = Math.floor(tile / 5) * cell;
    for (let j = 0; j < span; j++) for (let i = 0; i < span; i++) {
      const u = i / (span - 1), v = j / (span - 1);
      const pixel = (oy + gutter + j) * size + ox + gutter + i;
      let r = 0, g = 0, b = 0, a = 0;
      if (map) {
        const hedge = kind === 'boxHedge' || kind === 'yewHedge';
        const x = hedge ? (3 * u) % 1 : u, y = hedge ? (2 * v) % 1 : v;
        const k = 4 * (Math.round(y * (map.height - 1)) * map.width + Math.round(x * (map.width - 1)));
        r = map.data[k] / 255; g = map.data[k+1] / 255; b = map.data[k+2] / 255; a = map.data[k+3] / 255;
      }
      let h = 0, light = .79, warmth = 0, matte = .77;
      const fleck = noise.range(-1, 1);
      switch (kind) {
        case 'tissue': h = (g - .5) * 2.45; warmth = h * .47; matte = .62; break;
        case 'petal': case 'padPetal':
          h = (b - .5) * 1.95; light = .67 + .26 * v; warmth = h * .31; break;
        case 'pollen': h = (r - .5) * 1.72; warmth = a * .44; light += a * .3; break;
        case 'pad': h = (g - .5) * 2; warmth = .43 * r + a * .34; matte = .38; break;
        case 'palmate': h = (g - .5) * 1.37 + (b - .5) * .23; warmth = a * .24 + r * .19; break;
        case 'strap': h = (g - .5) * 1.34 + a * .1; warmth = r * .24; break;
        case 'gardenLeaf': h = (g - .5) * 1.34 + r * .26 + b * .21; warmth = r * .45 + .16 * a; break;
        case 'produce': h = (g - .5) * 1.25 + r * .28; warmth = r * .34; break;
        case 'fruit': h = (b - .5) * .6 + (a - .5) * .48; matte = .36; break;
        case 'rootSkin': h = (g - .5) * .86 - .56 * r - .76 * b + .26 * a; break;
        case 'climber': h = (b - .5) * .48 + .23 * (a - .5) + .34 * Math.max(r, g);
          warmth = Math.max(r, g) * .56; break;
        case 'vine': h = (g - .5) * .73 + r * .37; warmth = .44 * r; break;
        case 'bark': h = (a - .5) * .87; matte = .92; break;
        case 'boxHedge': case 'yewHedge': h = (r - (kind === 'boxHedge' ? .63 : .67)) * 1.36;
          warmth = .22 * g; break;
        case 'seed': h = fleck * .3 + .11 * Math.cos(v * 105); matte = .94; break;
        default: {
          // Cereal blades, stems and ears have no upstream lookup. The
          // rib and longitudinal fibres follow each curved blade's own UVs.
          const lane = u + .012 * Math.sin(7 * v + 3 * u) + fleck * .002;
          const rib = Math.exp(-Math.abs(u - .5) * 41);
          const grain = kind === 'grain';
          h = .078 * Math.sin(lane * 119) + .062 * Math.sin(lane * 54 + v * 4)
            + rib * .19 + fleck * .057 + (grain ? .12 * Math.cos(38 * v - Math.abs(u - .5) * 5) : 0);
          light = .62 + v * .31;
          warmth = rib * .24 + v * .07;
        }
      }
      const base = light + .89 * h + .026 * fleck;
      const off = pixel * 4;
      pigment[off] = srgb[Math.round(1024 * saturate(base + warmth * .41))];
      pigment[off+1] = srgb[Math.round(1024 * saturate(base + warmth * .14))];
      pigment[off+2] = srgb[Math.round(1024 * saturate(base - warmth * .28))];
      rough[off+1] = byte(matte - h * .18);
      height[pixel] = h + fleck * .018;
    }
    for (let y = 0; y < cell; y++) for (let x = 0; x < cell; x++) {
      const i = Math.max(gutter, Math.min(cell - gutter - 1, x));
      const j = Math.max(gutter, Math.min(cell - gutter - 1, y));
      const pixel = (oy + j) * size + ox + i, off = ((oy + y) * size + ox + x) * 4;
      if (x !== i || y !== j) {
        pigment.copyWithin(off, pixel * 4, pixel * 4 + 4);
        rough[off + 1] = rough[pixel * 4 + 1];
      }
      const dx = 2.2 * (height[pixel - 1] - height[pixel + 1]);
      const dy = 2.2 * (height[pixel - size] - height[pixel + size]);
      const n = .5 / Math.hypot(dx, dy, 1);
      relief[off] = byte(.5 + dx * n);
      relief[off+1] = byte(.5 + dy * n);
      relief[off+2] = byte(.5 + n);
      relief[off+3] = 255;
    }
  }
  const mr = texture(rough, 'roughness + metalness');
  return cached = {
    map: texture(pigment, 'pigment', true),
    normalMap: texture(relief, 'veins'),
    roughnessMap: mr, metalnessMap: mr,
  };
}
