// Textures authored on Three.js materials: image files,
// DataTexture and CanvasTexture are turned into RGBA8 images ready for the
// native renderer, with colour-space semantics preserved:
//   albedo  -> sRGB-encoded (the Defold shader decodes it). A texture Three.js
//              treats as linear (NoColorSpace / LinearSRGBColorSpace) is
//              encoded to sRGB here, so both renderers see the same colour.
//   normal  -> raw data, never gamma-converted (tangent space, +Y up).
//   orm     -> packed R = occlusion, G = roughness, B = metallic, with the
//              material's roughness / metalness / aoMapIntensity factors baked
//              in (the shader uses the map values as they are).
// Includes a dependency-free PNG decoder and encoder (8-bit, all colour types
// except palette with transparency handled as opaque).

import fs from 'node:fs';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import jpeg from 'jpeg-js';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';

/** Both standalone files and glTF use the same top-to-bottom RGBA8 layout. */
export function decodeJPEG(bytes) {
  const { width, height, data } = jpeg.decode(bytes, { useTArray: true, formatAsRGBA: true, maxMemoryUsageInMB: 1024 });
  return { width, height, data };
}

// --- PNG ------------------------------------------------------------------

const SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

/** Decode a PNG into { width, height, data: Uint8Array RGBA }. 8-bit and 16-bit depths; palette supported. */
export function decodePNG(buf) {
  if (!Buffer.from(buf.subarray(0, 8)).equals(SIG)) throw new Error('not a PNG file');
  let o = 8, width, height, depth, ctype, interlace, palette, trns;
  const idat = [];
  while (o < buf.length) {
    const len = buf.readUInt32BE(o), type = buf.toString('latin1', o + 4, o + 8), d = buf.subarray(o + 8, o + 8 + len);
    if (type === 'IHDR') { width = d.readUInt32BE(0); height = d.readUInt32BE(4); depth = d[8]; ctype = d[9]; interlace = d[12]; }
    else if (type === 'PLTE') palette = d;
    else if (type === 'tRNS') trns = d;
    else if (type === 'IDAT') idat.push(d);
    else if (type === 'IEND') break;
    o += 12 + len;
  }
  if (interlace) throw new Error('interlaced PNGs are not supported; re-save without interlacing');
  if (depth !== 8 && depth !== 16 && !(ctype === 3 && depth <= 8)) throw new Error(`PNG bit depth ${depth} is not supported`);
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[ctype];
  const bpp = Math.max(1, (channels * depth) / 8);
  const stride = Math.ceil((width * channels * depth) / 8);
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const px = new Uint8Array(stride * height);
  let prev = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)], line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)), cur = px.subarray(y * stride, (y + 1) * stride);
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? cur[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
      let v = line[i];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      cur[i] = v & 0xff;
    }
    prev = cur;
  }
  const out = new Uint8Array(width * height * 4);
  const sample = (y, x, ch) => {
    if (depth === 16) return px[y * stride + (x * channels + ch) * 2];
    if (depth < 8) { const bit = x * depth; return (px[y * stride + (bit >> 3)] >> (8 - depth - (bit & 7))) & ((1 << depth) - 1); }
    return px[y * stride + x * channels + ch];
  };
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = (y * width + x) * 4;
    if (ctype === 3) { const k = sample(y, x, 0); out[i] = palette[k * 3]; out[i + 1] = palette[k * 3 + 1]; out[i + 2] = palette[k * 3 + 2]; out[i + 3] = trns && k < trns.length ? trns[k] : 255; }
    else if (ctype === 0) { const g = sample(y, x, 0); out[i] = out[i + 1] = out[i + 2] = g; out[i + 3] = 255; }
    else if (ctype === 4) { const g = sample(y, x, 0); out[i] = out[i + 1] = out[i + 2] = g; out[i + 3] = sample(y, x, 1); }
    else { out[i] = sample(y, x, 0); out[i + 1] = sample(y, x, 1); out[i + 2] = sample(y, x, 2); out[i + 3] = ctype === 6 ? sample(y, x, 3) : 255; }
  }
  return { width, height, data: out };
}

/** Encode RGBA8 { width, height, data } as a PNG (deterministic bytes). */
export function encodePNG({ width, height, data }, level = 9) {
  const chunk = (type, d) => { const len = Buffer.alloc(4); len.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(type, 'latin1'), d]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, crc]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) { raw[y * (width * 4 + 1)] = 0; Buffer.from(data.buffer, data.byteOffset + y * width * 4, width * 4).copy(raw, y * (width * 4 + 1) + 1); }
  return Buffer.concat([SIG, chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level })), chunk('IEND', Buffer.alloc(0))]);
}

// --- colour ---------------------------------------------------------------

const LIN2SRGB = new Uint8Array(256), SRGB2LIN = new Uint8Array(256);
for (let i = 0; i < 256; i++) {
  const c = i / 255;
  LIN2SRGB[i] = Math.round(255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055));
  SRGB2LIN[i] = Math.round(255 * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
}

// --- extraction -------------------------------------------------------------

/** Where a texture's pixels come from, or null (with a reason). */
function fileOf(t) {
  const f = t.userData?.threefold?.file || t.userData?.file || (typeof t.source?.data?.src === 'string' ? t.source.data.src : undefined);
  if (!f) return null;
  if (f instanceof URL || /^file:/.test(f)) return fileURLToPath(f);
  return f;
}

/**
 * Pixels of a Three.js texture as RGBA8, row 0 = the top of the image as
 * Three.js samples it (flipY honoured). Returns { width, height, data, kind,
 * linear } or { error }.
 */
export function readTexture(t) {
  const img = t.source?.data ?? t.image;
  let w, h, data, kind;
  if (t.isDataTexture || (img && img.data && img.width && img.height && !img.getContext)) {
    kind = 'data';
    ({ width: w, height: h } = img);
    const src = img.data;
    const ch = { [THREE.RGBAFormat]: 4, [THREE.RGFormat]: 2, [THREE.RedFormat]: 1 }[t.format];
    if (!ch) return { error: `DataTexture format ${t.format} is not supported (use RGBAFormat, RGFormat or RedFormat)` };
    if (t.type === THREE.HalfFloatType) return { error: 'HalfFloatType DataTextures are not supported; use UnsignedByteType or FloatType' };
    const isFloat = t.type === THREE.FloatType || src instanceof Float32Array;
    data = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      for (let c = 0; c < 4; c++) {
        let v = c < ch ? src[i * ch + c] : c === 3 ? (isFloat ? 1 : 255) : (ch === 1 ? src[i * ch] : 0);
        if (isFloat) v = Math.round(Math.min(1, Math.max(0, v)) * 255);
        data[i * 4 + c] = v;
      }
    }
    // DataTexture rows start at the bottom (flipY is false and GL's origin is bottom-left)
    if (!t.flipY) data = flipRows(data, w, h);
  } else if (img && typeof img.getContext === 'function') {
    kind = 'canvas';
    const ctx = img.getContext('2d');
    if (!ctx?.getImageData) return { error: 'CanvasTexture: the canvas has no 2D context with getImageData' };
    w = img.width; h = img.height;
    data = new Uint8Array(ctx.getImageData(0, 0, w, h).data);
    if (!t.flipY) data = flipRows(data, w, h);
  } else {
    const file = fileOf(t);
    if (t.isCanvasTexture) return { error: 'CanvasTexture without a canvas: the compiler runs in Node, which has no DOM. Make the canvas with canvas(width, height) from threefold/authoring (a real canvas in Node and in the browser)' };
    if (!file) return { error: 'texture has no pixels and no file reference (use texture(url) from threefold/authoring, a DataTexture, or set texture.userData.threefold = { file })' };
    if (!fs.existsSync(file)) return { error: `texture file ${file} not found` };
    const decode = /\.png$/i.test(file) ? decodePNG : /\.jpe?g$/i.test(file) ? decodeJPEG : null;
    if (!decode) return { error: `texture file ${file}: only PNG and JPEG are supported for export (convert WebP/KTX2 to PNG)` };
    try { ({ width: w, height: h, data } = decode(fs.readFileSync(file))); } catch (e) { return { error: `texture file ${file}: ${e.message}` }; }
    kind = 'file';
    if (t.flipY === false) data = flipRows(data, w, h);
  }
  const linear = t.colorSpace !== THREE.SRGBColorSpace;
  return { width: w, height: h, data, kind, linear, file: fileOf(t) || undefined };
}

/**
 * Linear float RGB of a texture (row 0 = the top as Three.js samples it): float
 * DataTextures keep their range (HDR environments); 8-bit sources are decoded
 * from sRGB when tagged so. For environment maps (maps.mjs).
 */
export function readTextureFloat(t) {
  const img = t.source?.data ?? t.image;
  const isFloat = t.type === THREE.FloatType || img?.data instanceof Float32Array;
  if (isFloat && img?.data && img.width) {
    const { width: w, height: h } = img, ch = t.format === THREE.RGBFormat ? 3 : { [THREE.RGBAFormat]: 4, [THREE.RGFormat]: 2, [THREE.RedFormat]: 1 }[t.format] ?? 4;
    let out = new Float32Array(w * h * 3);
    for (let i = 0; i < w * h; i++) for (let c = 0; c < 3; c++) out[i * 3 + c] = Math.max(0, img.data[i * ch + Math.min(c, ch - 1)]);
    if (!t.flipY) {
      const o = new Float32Array(out.length), row = w * 3;
      for (let y = 0; y < h; y++) o.set(out.subarray(y * row, (y + 1) * row), (h - 1 - y) * row);
      out = o;
    }
    return { width: w, height: h, data: out };
  }
  const r = readTexture(t.isTexture ? t : Object.assign(new THREE.Texture(), { image: t.image, flipY: t.flipY, colorSpace: t.colorSpace }));
  if (r.error) return r;
  const out = new Float32Array(r.width * r.height * 3);
  const dec = (v) => { const c = v / 255; return r.linear ? c : c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  for (let i = 0; i < r.width * r.height; i++) for (let c = 0; c < 3; c++) out[i * 3 + c] = dec(r.data[i * 4 + c]);
  return { width: r.width, height: r.height, data: out };
}

function flipRows(d, w, h) {
  const o = new Uint8Array(d.length), row = w * 4;
  for (let y = 0; y < h; y++) o.set(d.subarray(y * row, (y + 1) * row), (h - 1 - y) * row);
  return o;
}

/** Nearest-neighbour resample (for packing maps of different sizes). */
function resample(img, w, h) {
  if (img.width === w && img.height === h) return img.data;
  const o = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const sx = Math.min(img.width - 1, Math.floor((x + 0.5) * img.width / w)), sy = Math.min(img.height - 1, Math.floor((y + 0.5) * img.height / h));
    o.set(img.data.subarray((sy * img.width + sx) * 4, (sy * img.width + sx) * 4 + 4), (y * w + x) * 4);
  }
  return o;
}

const WRAP = { [THREE.RepeatWrapping]: 'repeat', [THREE.ClampToEdgeWrapping]: 'clamp', [THREE.MirroredRepeatWrapping]: 'mirror' };

/** The material's texture transform as a 3x3 UV matrix, or null when identity. */
export function uvTransformOf(t) {
  if (!t) return null;
  if (t.matrixAutoUpdate) t.updateMatrix();
  const e = t.matrix.elements;
  const id = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  return e.every((v, i) => Math.abs(v - id[i]) < 1e-9) ? null : Array.from(e);
}

const hash = (data, w, h) => crypto.createHash('sha256').update(`${w}x${h}`).update(data).digest('hex').slice(0, 16);

/**
 * Build the native images for a material. Returns { textures: { slot: image },
 * warnings: [...] } where image = { id, width, height, data, color_space,
 * sources, wrap, filter, mipmaps, uv_transform }.
 */
export function materialTextures(mat) {
  const warnings = [], textures = {};
  const props = (t) => ({
    wrap: [WRAP[t.wrapS] || 'repeat', WRAP[t.wrapT] || 'repeat'],
    ...textureFiltering(t),
    uv_transform: uvTransformOf(t),
  });
  const read = (key) => {
    const t = mat[key];
    if (!t) return null;
    const r = readTexture(t);
    if (r.error) { warnings.push(`${key}: ${r.error}; ignored`); return null; }
    r.source = r.file || `${r.kind}:${t.name || t.uuid.slice(0, 8)}`;
    return { t, ...r };
  };
  const albedo = read('map');
  const alphaMap = read('alphaMap');
  if (albedo) {
    const d = new Uint8Array(albedo.data);
    // the native shader decodes albedo from sRGB: encode linear data first
    if (albedo.linear) for (let i = 0; i < d.length; i++) if ((i & 3) !== 3) d[i] = LIN2SRGB[d[i]];
    textures.albedo = { width: albedo.width, height: albedo.height, data: d, color_space: 'srgb', converted: albedo.linear ? 'linear->srgb' : undefined, sources: [albedo.source], ...props(albedo.t) };
  }
  if (alphaMap) {
    // Three.js reads alphaMap's green channel and multiplies it into the
    // albedo alpha: packed into the albedo map's alpha (a white map if none)
    const w = textures.albedo?.width ?? alphaMap.width, h = textures.albedo?.height ?? alphaMap.height;
    const A = resample(alphaMap, w, h);
    if (!textures.albedo) textures.albedo = { width: w, height: h, data: new Uint8Array(w * h * 4).fill(255), color_space: 'srgb', sources: [], ...props(alphaMap.t) };
    else if (alphaMap.width !== w || alphaMap.height !== h) warnings.push(`alphaMap ${alphaMap.width}x${alphaMap.height} resampled to the map's ${w}x${h}`);
    const d = textures.albedo.data;
    for (let i = 0; i < w * h; i++) d[i * 4 + 3] = Math.round(d[i * 4 + 3] * A[i * 4 + 1] / 255);
    textures.albedo.sources = [...textures.albedo.sources, alphaMap.source];
    textures.albedo.alpha_map = true;
  }
  const emissive = read('emissiveMap');
  if (emissive) {
    const d = new Uint8Array(emissive.data);
    if (emissive.linear) for (let i = 0; i < d.length; i++) if ((i & 3) !== 3) d[i] = LIN2SRGB[d[i]];
    textures.emissive = { width: emissive.width, height: emissive.height, data: d, color_space: 'srgb', sources: [emissive.source], ...props(emissive.t) };
  }
  const normal = read('normalMap');
  if (normal) {
    if (!normal.linear) warnings.push('normalMap is tagged sRGB; normal maps are data and are used without colour conversion');
    // GLTFLoader reverses Y when it derives tangents. Preserve both signs
    // in RG. A negative strength in the native shader selects bump mapping.
    const { x, y } = mat.normalScale ?? { x: 1, y: 1 };
    const strength = Math.max(Math.abs(x), Math.abs(y));
    let data = normal.data;
    if (x !== strength || y !== strength) {
      data = new Uint8Array(data);
      const sx = x / strength, sy = y / strength;
      for (let i = 0; i < data.length; i += 4) {
        data[i] = Math.round(127.5 + (data[i] - 127.5) * sx);
        data[i + 1] = Math.round(127.5 + (data[i + 1] - 127.5) * sy);
      }
    }
    textures.normal = { width: normal.width, height: normal.height, data, color_space: 'linear', sources: [normal.source], normal_scale: strength, ...props(normal.t) };
  }
  // bumpMap: the height (red) goes in the normal map's slot and the shader perturbs the
  // normal per pixel as Three.js does (threefold.fp bump_normal); a normalMap wins, as in Three.js
  if (mat.bumpMap && !normal) {
    const bump = read('bumpMap');
    if (bump) {
      const d = new Uint8Array(bump.data);
      if (!bump.linear) for (let i = 0; i < d.length; i++) if ((i & 3) !== 3) d[i] = SRGB2LIN[d[i]];
      // the normal strength's negative is the bump scale (tex_params.z < 0 = bump mode)
      textures.normal = { width: bump.width, height: bump.height, data: d, color_space: 'linear', sources: [bump.source], normal_scale: -(mat.bumpScale ?? 1), ...props(bump.t) };
    }
  } else if (mat.bumpMap) warnings.push('bumpMap is ignored when there is a normalMap (as in Three.js)');
  // lightMap: baked irradiance (sRGB-encoded like albedo); the shader adds albedo / pi x it x lightMapIntensity
  let light = null;
  const lm = read('lightMap');
  if (lm) {
    const d = new Uint8Array(lm.data);
    if (lm.linear) for (let i = 0; i < d.length; i++) if ((i & 3) !== 3) d[i] = LIN2SRGB[d[i]];
    textures.light = { width: lm.width, height: lm.height, data: d, color_space: 'srgb', sources: [lm.source], ...props(lm.t) };
    light = { intensity: mat.lightMapIntensity ?? 1, channel: mat.lightMap.channel ?? 0 };
    if (light.channel > 1) warnings.push(`lightMap uses UV channel ${light.channel}; only uv and uv1 are translated (using uv1)`);
  }
  // displacementMap: applied to the geometry by normalize() (displaceGeometry)
  let displacement = null;
  const dm = read('displacementMap');
  if (dm) displacement = { img: dm, scale: mat.displacementScale ?? 1, bias: mat.displacementBias ?? 0, uv_transform: uvTransformOf(dm.t), wrap: props(dm.t).wrap };
  const rough = read('roughnessMap'), metal = mat.metalnessMap === mat.roughnessMap ? rough : read('metalnessMap'), ao = mat.aoMap === mat.roughnessMap ? rough : read('aoMap');
  if (rough || metal || ao) {
    const imgs = [rough, metal, ao].filter(Boolean);
    const w = Math.max(...imgs.map((i) => i.width)), h = Math.max(...imgs.map((i) => i.height));
    if (imgs.some((i) => i.width !== w || i.height !== h)) warnings.push(`roughness/metalness/ao maps differ in size; resampled to ${w}x${h}`);
    const R = rough && resample(rough, w, h), M = metal && resample(metal, w, h), A = ao && resample(ao, w, h);
    const kr = mat.roughness ?? 1, km = mat.metalness ?? 0, ka = mat.aoMapIntensity ?? 1;
    const d = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      // Three.js reads roughness from G, metalness from B, occlusion from R
      const occ = A ? 1 + (A[i * 4] / 255 - 1) * ka : 1;
      d[i * 4] = Math.round(255 * Math.min(1, Math.max(0, occ)));
      d[i * 4 + 1] = Math.round((R ? R[i * 4 + 1] : 255) * kr);
      d[i * 4 + 2] = Math.round((M ? M[i * 4 + 2] : 255) * km);
      d[i * 4 + 3] = 255;
    }
    const base = rough || metal || ao;
    textures.orm = { width: w, height: h, data: d, color_space: 'linear', sources: imgs.map((i) => i.source), ...props(base.t) };
    if (ao && mat.aoMap?.channel !== undefined && mat.aoMap.channel !== (base.t.channel ?? 0)) warnings.push('aoMap uses a different UV channel; the native renderer uses UV0 for all maps');
  }
  for (const key of ['clearcoatMap', 'specularMap', 'gradientMap']) if (mat[key]) warnings.push(`${key} is not exported yet; ignored`);
  // Standard materials currently use repeat wrapping on all slots.
  for (const [slot, img] of Object.entries(textures)) {
    img.id = `tex_${hash(img.data, img.width, img.height)}`;
    if (img.wrap.some((w) => w !== 'repeat')) warnings.push(`${slot} map wraps ${img.wrap.join('/')}; the native material repeats (author UVs inside 0..1 for clamp)`);
  }
  const transforms = new Set(Object.entries(textures).filter(([k]) => k !== 'light' || light?.channel === 0).map(([, i]) => JSON.stringify(i.uv_transform)));
  if (transforms.size > 1) warnings.push('the maps of this material have different texture transforms; using the albedo map\'s for all');
  return { textures, warnings, light, displacement, uv_transform: (textures.albedo || textures.normal || textures.orm)?.uv_transform || null };
}

// Use the same WebGL sampling modes on stock and translated materials.
function textureFiltering(t) {
  const min = t.minFilter;
  return {
    filter: t.magFilter === THREE.NearestFilter ? 'nearest' : 'linear',
    min_filter: [THREE.NearestFilter, THREE.NearestMipmapNearestFilter, THREE.NearestMipmapLinearFilter].includes(min) ? 'nearest' : 'linear',
    mip_filter: [THREE.NearestMipmapNearestFilter, THREE.LinearMipmapNearestFilter].includes(min) ? 'nearest' : 'linear',
    mipmaps: t.generateMipmaps !== false && min !== THREE.NearestFilter && min !== THREE.LinearFilter,
  };
}

/**
 * A texture bound to a ShaderMaterial sampler, exported as it is stored
 * (no colour conversion: an sRGB-tagged texture is decoded in the
 * translated shader, as Three.js's sRGB texture formats decode it in
 * hardware). Wrap and filter go to the generated material's sampler.
 * Returns { id, width, height, data, srgb, wrap, filter, mipmaps, source } or { error }.
 */
export function shaderTexture(t) {
  const r = readTexture(t);
  if (r.error) return r;
  return {
    id: `tex_${hash(r.data, r.width, r.height)}`, width: r.width, height: r.height, data: r.data,
    srgb: t.colorSpace === THREE.SRGBColorSpace, color_space: t.colorSpace === THREE.SRGBColorSpace ? 'srgb' : 'linear',
    wrap: [WRAP[t.wrapS] || 'clamp', WRAP[t.wrapT] || 'clamp'],
    ...textureFiltering(t),
    sources: [r.file || `${r.kind}:${t.name || t.uuid.slice(0, 8)}`],
  };
}
