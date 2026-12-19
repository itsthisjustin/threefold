// The Three.js material maps the native shader has no direct counterpart
// for, translated at build time:
//
//   displacementMap  vertices moved along their normals, as Three.js's vertex
//                    shader does (texture red channel x scale + bias; normals
//                    unchanged, as in Three.js)
//   (bumpMap is done per pixel in threefold.fp, exactly as Three.js: its tilt
//   depends on the screen-space height change, which cannot be baked)
//   envMap / scene.environment
//                    an equirectangular radiance atlas prefiltered per roughness
//                    (GGX, like Three.js's PMREM) plus an irradiance level, RGBM
//                    encoded in an RGBA8 image (see ENV_* below and threefold.fp)
//
// Images are RGBA8, row 0 = the top as Three.js samples it (readTexture).
import * as THREE from 'three';

const wrapIndex = (i, n, wrap) => {
  if (wrap === 'clamp') return Math.min(n - 1, Math.max(0, i));
  if (wrap === 'mirror') { const p = ((i % (2 * n)) + 2 * n) % (2 * n); return p < n ? p : 2 * n - 1 - p; }
  return ((i % n) + n) % n;
};

/** Bilinear sample of channel c (0..1) at Three.js UV (u, v); v = 1 is row 0. */
export function sampleUV(img, u, v, c = 0, wrap = ['repeat', 'repeat']) {
  const x = u * img.width - 0.5, y = (1 - v) * img.height - 0.5;
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const at = (xx, yy) => img.data[(wrapIndex(yy, img.height, wrap[1]) * img.width + wrapIndex(xx, img.width, wrap[0])) * 4 + c] / 255;
  return (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy;
}

/**
 * Displace a geometry's vertices as Three.js's displacementmap_vertex chunk:
 * position += normalize(normal) * (texture(displacementMap, uv).x * scale + bias),
 * uv through the map's own transform. Returns a new geometry (normals kept).
 */
export function displaceGeometry(geometry, img, { scale = 1, bias = 0, uvTransform = null, wrap } = {}) {
  const g = geometry.clone();
  const P = g.attributes.position, N = g.attributes.normal, UV = g.attributes.uv;
  if (!N || !UV) return { geometry: g, error: !UV ? 'the geometry has no UVs' : 'the geometry has no normals' };
  const m = uvTransform && new THREE.Matrix3().fromArray(uvTransform), t = new THREE.Vector2(), n = new THREE.Vector3();
  for (let i = 0; i < P.count; i++) {
    t.set(UV.getX(i), UV.getY(i)); if (m) t.applyMatrix3(m);
    const h = sampleUV(img, t.x, t.y, 0, wrap) * scale + bias;
    n.set(N.getX(i), N.getY(i), N.getZ(i)).normalize();
    P.setXYZ(i, P.getX(i) + n.x * h, P.getY(i) + n.y * h, P.getZ(i) + n.z * h);
  }
  P.needsUpdate = true;
  g.computeBoundingBox(); g.computeBoundingSphere();
  return { geometry: g };
}

// --- environment ----------------------------------------------------------------

export const ENV_W = 256, ENV_H = 128;           // one equirect level
export const ENV_LEVELS = 6;                    // roughness 0, 0.2, ..., 1
export const ENV_RANGE = 8;                     // RGBM: rgb x a x ENV_RANGE
// atlas rows, top down: the six radiance levels, then irradiance, then a spare (POT height)
export const ENV_ROWS = 8;

const TWO_PI = Math.PI * 2;
/** Three.js's equirectUv: direction -> (u, v), v = 1 straight up. */
export function equirectUV(d) {
  return [Math.atan2(d.z, d.x) / TWO_PI + 0.5, Math.asin(Math.max(-1, Math.min(1, d.y))) / Math.PI + 0.5];
}
function dirOf(u, v, out = new THREE.Vector3()) {
  const phi = (u - 0.5) * TWO_PI, theta = (v - 0.5) * Math.PI;
  return out.set(Math.cos(theta) * Math.cos(phi), Math.sin(theta), Math.cos(theta) * Math.sin(phi));
}

/**
 * Linear float radiance (Float32Array RGB, w x h, row 0 = up) from a Three.js
 * environment: an equirectangular Texture or DataTexture (any type; float
 * stays HDR), or a CubeTexture of six images with pixel data.
 */
export function environmentRadiance(t, readFloat) {
  if (t.isCubeTexture) {
    const faces = (t.images || t.image || []).map((img) => readFloat({ image: img, flipY: true, colorSpace: t.colorSpace, type: t.type, format: t.format }));
    if (faces.length !== 6 || faces.some((f) => f.error)) return { error: `CubeTexture: ${faces.find((f) => f?.error)?.error || 'six images with pixel data are needed'}` };
    const w = 512, h = 256, out = new Float32Array(w * h * 3), d = new THREE.Vector3();
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      dirOf((x + 0.5) / w, 1 - (y + 0.5) / h, d);
      // OpenGL cube map face selection (what three.js samples), on (-x, y, z):
      // three.js flips x for CubeTexture environments (flipEnvMap)
      const dx = -d.x, dy = d.y, dz = d.z, ax = Math.abs(dx), ay = Math.abs(dy), az = Math.abs(dz);
      let f, sc, tc, ma;
      if (ax >= ay && ax >= az) { ma = ax; if (dx > 0) { f = 0; sc = -dz; tc = -dy; } else { f = 1; sc = dz; tc = -dy; } }
      else if (ay >= az) { ma = ay; if (dy > 0) { f = 2; sc = dx; tc = dz; } else { f = 3; sc = dx; tc = -dz; } }
      else { ma = az; if (dz > 0) { f = 4; sc = dx; tc = -dy; } else { f = 5; sc = -dx; tc = -dy; } }
      const F = faces[f], fu = (sc / ma + 1) / 2, fv = (tc / ma + 1) / 2;
      const px = Math.min(F.width - 1, Math.floor(fu * F.width)), py = Math.min(F.height - 1, Math.floor(fv * F.height));
      const o = (py * F.width + px) * 3;
      out.set([F.data[o], F.data[o + 1], F.data[o + 2]], (y * w + x) * 3);
    }
    return { width: w, height: h, data: out };
  }
  const r = readFloat(t);
  if (r.error) return r;
  return r;
}

/** Bilinear lookup of linear radiance in an equirect float image (row 0 = up). */
function lookup(img, d, out) {
  const [u, v] = equirectUV(d);
  const x = u * img.width - 0.5, y = (1 - v) * img.height - 0.5;
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  out[0] = out[1] = out[2] = 0;
  for (const [xx, yy, k] of [[x0, y0, (1 - fx) * (1 - fy)], [x0 + 1, y0, fx * (1 - fy)], [x0, y0 + 1, (1 - fx) * fy], [x0 + 1, y0 + 1, fx * fy]]) {
    const o = (Math.min(img.height - 1, Math.max(0, yy)) * img.width + ((xx % img.width) + img.width) % img.width) * 3;
    out[0] += img.data[o] * k; out[1] += img.data[o + 1] * k; out[2] += img.data[o + 2] * k;
  }
  return out;
}

function downsample(img, w, h) {
  // box filter to w x h (sources larger than the target)
  const out = new Float32Array(w * h * 3), sx = img.width / w, sy = img.height / h;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let r = 0, g = 0, b = 0, n = 0;
    for (let yy = Math.floor(y * sy); yy < Math.max(Math.floor(y * sy) + 1, Math.floor((y + 1) * sy)); yy++)
      for (let xx = Math.floor(x * sx); xx < Math.max(Math.floor(x * sx) + 1, Math.floor((x + 1) * sx)); xx++) {
        const o = (Math.min(img.height - 1, yy) * img.width + Math.min(img.width - 1, xx)) * 3; r += img.data[o]; g += img.data[o + 1]; b += img.data[o + 2]; n++;
      }
    out.set([r / n, g / n, b / n], (y * w + x) * 3);
  }
  return { width: w, height: h, data: out };
}

// Hammersley points, for deterministic importance sampling
function hammersley(i, n) {
  let b = i; b = ((b << 16) | (b >>> 16)) >>> 0; b = (((b & 0x55555555) << 1) | ((b & 0xAAAAAAAA) >>> 1)) >>> 0;
  b = (((b & 0x33333333) << 2) | ((b & 0xCCCCCCCC) >>> 2)) >>> 0; b = (((b & 0x0F0F0F0F) << 4) | ((b & 0xF0F0F0F0) >>> 4)) >>> 0;
  b = (((b & 0x00FF00FF) << 8) | ((b & 0xFF00FF00) >>> 8)) >>> 0;
  return [i / n, b / 4294967296];
}

/**
 * The atlas: ENV_LEVELS radiance levels prefiltered with GGX at roughness
 * k / (ENV_LEVELS - 1) (split-sum, N = V = R, as PMREM), then the
 * cosine-weighted irradiance (what Three.js reads at roughness 1 for diffuse:
 * the same level 5 here), RGBM in RGBA8, ENV_W x ENV_H per level, top down.
 */
export function prefilterEnvironment(radiance, { samples = 96 } = {}) {
  const src = radiance.width > 1024 ? downsample(radiance, 1024, 512) : radiance;
  const small = downsample(src, 64, 32);
  const levels = [];
  const N = new THREE.Vector3(), T = new THREE.Vector3(), B = new THREE.Vector3(), H = new THREE.Vector3(), L = new THREE.Vector3(), up = new THREE.Vector3();
  const c = [0, 0, 0];
  // the small source's texels as (direction, solid angle), for the exact convolution
  const texels = new Float32Array(64 * 32 * 4), dd = new THREE.Vector3();
  for (let y = 0; y < 32; y++) for (let x = 0; x < 64; x++) {
    const v = 1 - (y + 0.5) / 32;
    dirOf((x + 0.5) / 64, v, dd);
    texels.set([dd.x, dd.y, dd.z, (TWO_PI / 64) * (Math.PI / 32) * Math.cos((v - 0.5) * Math.PI)], (y * 64 + x) * 4);
  }
  for (let k = 0; k < ENV_LEVELS + 1; k++) {
    const irradiance = k === ENV_LEVELS;
    const rough = irradiance ? 1 : k / (ENV_LEVELS - 1), a = rough * rough;
    // blurry levels hold no detail: an exact convolution over a 64 x 32 source (no
    // sampling noise from small bright sources such as a sun), scaled up afterwards
    const blurry = rough > 0.5 || irradiance;
    const LW = blurry ? 64 : ENV_W, LH = blurry ? 32 : ENV_H;
    let out = new Float32Array(LW * LH * 3);
    for (let y = 0; y < LH; y++) for (let x = 0; x < LW; x++) {
      dirOf((x + 0.5) / LW, 1 - (y + 0.5) / LH, N);
      const o = (y * LW + x) * 3;
      if (rough === 0 && !irradiance) { lookup(src, N, c); out.set(c, o); continue; }
      if (blurry) {
        // weight of a source direction L: n.l x solid angle (irradiance), or
        // D_GGX(h) x n.l x solid angle (split sum with N = V = R, as the importance sampler below)
        let r = 0, g = 0, b = 0, wsum = 0;
        for (let k = 0; k < texels.length; k += 4) {
          L.set(texels[k], texels[k + 1], texels[k + 2]);
          const nl = N.dot(L);
          if (nl <= 0) continue;
          let w = nl * texels[k + 3];
          if (!irradiance) { H.copy(N).add(L).normalize(); const nh = N.dot(H), q = nh * nh * (a * a - 1) + 1; w *= (a * a) / (Math.PI * q * q); }
          const so = (k / 4) * 3;
          r += small.data[so] * w; g += small.data[so + 1] * w; b += small.data[so + 2] * w; wsum += w;
        }
        out[o] = r / wsum; out[o + 1] = g / wsum; out[o + 2] = b / wsum;
        continue;
      }
      // sharp levels: GGX importance sampling (Hammersley points, deterministic)
      up.set(Math.abs(N.y) < 0.999 ? 0 : 1, Math.abs(N.y) < 0.999 ? 1 : 0, 0);
      T.crossVectors(up, N).normalize(); B.crossVectors(N, T);
      let r = 0, g = 0, b = 0, wsum = 0;
      for (let i = 0; i < samples; i++) {
        const [e1, e2] = hammersley(i, samples);
        const phi = TWO_PI * e1;
        const ct = Math.sqrt((1 - e2) / (1 + (a * a - 1) * e2)), st = Math.sqrt(1 - ct * ct);
        H.copy(T).multiplyScalar(Math.cos(phi) * st).addScaledVector(B, Math.sin(phi) * st).addScaledVector(N, ct);
        L.copy(H).multiplyScalar(2 * N.dot(H)).sub(N);
        const nl = N.dot(L);
        if (nl > 0) { lookup(src, L, c); r += c[0] * nl; g += c[1] * nl; b += c[2] * nl; wsum += nl; }
      }
      out[o] = r / wsum; out[o + 1] = g / wsum; out[o + 2] = b / wsum;
    }
    if (blurry) {
      const low = { width: LW, height: LH, data: out }, up = new Float32Array(ENV_W * ENV_H * 3), cc = [0, 0, 0];
      for (let y = 0; y < ENV_H; y++) for (let x = 0; x < ENV_W; x++) { lookup(low, dirOf((x + 0.5) / ENV_W, 1 - (y + 0.5) / ENV_H, N), cc); up.set(cc, (y * ENV_W + x) * 3); }
      out = up;
    }
    levels.push(out);
  }
  const W = ENV_W, Hh = ENV_H * ENV_ROWS, data = new Uint8Array(W * Hh * 4);
  levels.forEach((lv, k) => {
    for (let i = 0; i < ENV_W * ENV_H; i++) {
      const R = lv[i * 3], G = lv[i * 3 + 1], Bc = lv[i * 3 + 2];
      const m = Math.min(1, Math.max(R, G, Bc, 1e-6) / ENV_RANGE);
      const M = Math.max(1, Math.ceil(m * 255)) / 255;
      const o = (k * ENV_W * ENV_H + i) * 4;
      data[o] = Math.round(Math.min(1, R / (M * ENV_RANGE)) * 255);
      data[o + 1] = Math.round(Math.min(1, G / (M * ENV_RANGE)) * 255);
      data[o + 2] = Math.round(Math.min(1, Bc / (M * ENV_RANGE)) * 255);
      data[o + 3] = Math.round(M * 255);
    }
  });
  return { width: W, height: Hh, data };
}
