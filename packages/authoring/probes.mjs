// Light probes.
//
// Three.js has two kinds, and ThreeFold translates both as Three.js renders
// them (packages/scene/normalize.mjs -> the Defold shader):
//
//   THREE.LightProbe      one set of L2 spherical-harmonic coefficients,
//                         added to every lit surface's indirect diffuse
//                         (its position is ignored, as in Three.js).
//   a LightProbeGrid      a box of probes (core WebGLRenderer: any Light with
//                         isLightProbeGrid, boundingBox, resolution and a 3D
//                         `texture` atlas); each fragment inside it gets the
//                         trilinearly interpolated irradiance of the probes
//                         around it, so moving objects pick up the room's
//                         bounce light and colour.
//
// Three.js's own grid (examples/jsm/lighting/LightProbeGrid.js) bakes on the
// GPU with WebGPURenderer only. `probeGrid()` here makes the same object with
// a CPU-filled Data3DTexture (the same atlas layout), which WebGLRenderer
// reads natively, and `bakeProbes()` fills it (or a single LightProbe) by
// ray tracing the scene in plain JS: the compiler (Node) and the browser
// preview run exactly this code, so both targets get the same coefficients.
//
// The bake: for each probe, `samples` directions (spherical Fibonacci) are
// traced; a hit returns the surface's outgoing Lambert radiance (emissive +
// albedo / pi x (direct light with shadow rays + ambient + hemisphere +
// indirect)), a miss the background colour. Indirect light at a hit comes
// from the previous pass's probes (`bounces` extra passes), the way
// Three.js's grid bake does it (a surface outside the grid takes its nearest
// probes, so its bounce isn't lost). The radiance is projected onto L2 spherical
// harmonics (Three.js's basis; irradiance is evaluated with its
// shGetIrradianceAt). Diffuse only: specular, textures (albedo is the
// material's colour) and transmission are not traced.
import * as THREE from 'three';
import { buildBVH, raycast } from '../scene/ao.mjs';

const PAD = 1;   // atlas padding slices at each end of a sub-volume (Three.js ATLAS_PADDING)

/** A LightProbeGrid that WebGLRenderer draws and ThreeFold translates; same API as Three.js's. */
export class ProbeGrid extends THREE.Light {
  constructor(width = 1, height = 1, depth = 1, widthProbes, heightProbes, depthProbes) {
    super(0xffffff, 1);
    this.isLightProbeGrid = true;
    this.type = 'LightProbeGrid';
    this.width = width; this.height = height; this.depth = depth;
    this.resolution = new THREE.Vector3(
      widthProbes ?? Math.max(1, Math.round(width)),
      heightProbes ?? Math.max(1, Math.round(height)),
      depthProbes ?? Math.max(1, Math.round(depth)));
    for (const k of ['x', 'y', 'z']) {
      const n = this.resolution[k];
      if (!Number.isInteger(n) || n < 1 || n > 64) throw new Error(`probeGrid: ${k} resolution ${n} must be an integer 1..64`);
    }
    this.boundingBox = new THREE.Box3();
    this.priority = 0;
    const { x: nx, y: ny, z: nz } = this.resolution;
    this.data = new Float32Array(nx * ny * 7 * (nz + 2 * PAD) * 4);
    this.texture = new THREE.Data3DTexture(this.data, nx, ny, 7 * (nz + 2 * PAD));
    Object.assign(this.texture, { format: THREE.RGBAFormat, type: THREE.FloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, unpackAlignment: 1 });
    this.texture.needsUpdate = true;
    this.updateBoundingBox();
  }

  get count() { return this.resolution.x * this.resolution.y * this.resolution.z; }

  getProbePosition(ix, iy, iz, target = new THREE.Vector3()) {
    const p = this.position, r = this.resolution;
    return target.set(
      p.x - this.width / 2 + (ix + 0.5) * this.width / r.x,
      p.y - this.height / 2 + (iy + 0.5) * this.height / r.y,
      p.z - this.depth / 2 + (iz + 0.5) * this.depth / r.z);
  }

  /** As Three.js: the box is centred on `position` (local position; call after moving the grid). */
  updateBoundingBox() {
    this.boundingBox.setFromCenterAndSize(this.position, new THREE.Vector3(this.width, this.height, this.depth));
  }

  _texel(x, y, slice) { const { x: nx, y: ny } = this.resolution; return ((slice * ny + y) * nx + x) * 4; }

  /** Write a probe's coefficients (SphericalHarmonics3 or 27 floats, c0.rgb .. c8.rgb). */
  setProbe(ix, iy, iz, sh) {
    const flat = new Float32Array(28);
    if (sh.coefficients) sh.coefficients.forEach((c, k) => { flat[k * 3] = c.x; flat[k * 3 + 1] = c.y; flat[k * 3 + 2] = c.z; });
    else flat.set(sh.slice(0, 27));
    const nz = this.resolution.z, span = nz + 2 * PAD;
    for (let t = 0; t < 7; t++) {
      const slices = [t * span + PAD + iz];
      if (iz === 0) slices.push(t * span);                // padding copies of the end slices
      if (iz === nz - 1) slices.push(t * span + PAD + nz);
      for (const s of slices) this.data.set(flat.subarray(t * 4, t * 4 + 4), this._texel(ix, iy, s));
    }
    this.texture.needsUpdate = true;
  }

  /** A probe's 27 coefficients (c0.rgb .. c8.rgb). */
  getProbe(ix, iy, iz) {
    const out = new Float32Array(27), span = this.resolution.z + 2 * PAD;
    for (let t = 0; t < 7; t++) {
      const i = this._texel(ix, iy, t * span + PAD + iz);
      for (let c = 0; c < 4 && t * 4 + c < 27; c++) out[t * 4 + c] = this.data[i + c];
    }
    return out;
  }

  copy(source, recursive) {
    super.copy(source, recursive);
    this.width = source.width; this.height = source.height; this.depth = source.depth;
    this.resolution.copy(source.resolution);
    this.priority = source.priority;
    this.data = source.data.slice();
    const t = source.texture;
    this.texture = new THREE.Data3DTexture(this.data, t.image.width, t.image.height, t.image.depth);
    Object.assign(this.texture, { format: t.format, type: t.type, minFilter: t.minFilter, magFilter: t.magFilter, generateMipmaps: false, unpackAlignment: 1 });
    this.texture.needsUpdate = true;
    this.boundingBox.copy(source.boundingBox);
    return this;
  }
}

/** `probeGrid({ size: [w, h, d], position: [x, y, z], resolution: [nx, ny, nz], priority })` */
export function probeGrid({ size = [1, 1, 1], position = [0, 0, 0], resolution, priority = 0, name = 'probes' } = {}) {
  const g = new ProbeGrid(size[0], size[1], size[2], ...(resolution || []));
  g.name = name;
  g.position.set(...position);
  g.priority = priority;
  g.updateBoundingBox();
  return g;
}

// --- spherical harmonics (Three.js's basis and irradiance) ---------------------

/** Three.js SphericalHarmonics3.getBasisAt. */
function basis(x, y, z, out) {
  out[0] = 0.282095;
  out[1] = 0.488603 * y; out[2] = 0.488603 * z; out[3] = 0.488603 * x;
  out[4] = 1.092548 * x * y; out[5] = 1.092548 * y * z;
  out[6] = 0.315392 * (3 * z * z - 1);
  out[7] = 1.092548 * x * z; out[8] = 0.546274 * (x * x - y * y);
  return out;
}

/** Three.js shGetIrradianceAt (lights_pars_begin): irradiance for a unit normal from 27 coefficients. */
export function irradianceAt(c, n, out = [0, 0, 0]) {
  const [x, y, z] = n;
  const w = [0.886227, 2 * 0.511664 * y, 2 * 0.511664 * z, 2 * 0.511664 * x, 2 * 0.429043 * x * y, 2 * 0.429043 * y * z,
    0.743125 * z * z - 0.247708, 2 * 0.429043 * x * z, 0.429043 * (x * x - y * y)];
  out[0] = out[1] = out[2] = 0;
  for (let k = 0; k < 9; k++) for (let ch = 0; ch < 3; ch++) out[ch] += c[k * 3 + ch] * w[k];
  return out;
}

/** Three.js getLightProbeGridIrradiance, on the CPU (null outside the grid, unless
 *  clamp: then the nearest probes, which the bake uses for bounce light off
 *  surfaces outside the grid). */
export function sampleGrid(grid, pos, n, clamp = false) {
  const r = grid.resolution, b = grid.boundingBox;
  const res = [r.x, r.y, r.z], mn = b.min.toArray(), mx = b.max.toArray();
  const sp = [0, 1, 2].map((a) => (mx[a] - mn[a]) / res[a]);
  const s = [0, 1, 2].map((a) => pos[a] + n[a] * sp[a] * 0.5);
  if (!clamp) for (let a = 0; a < 3; a++) if (s[a] < mn[a] - sp[a] * 0.01 || s[a] > mx[a] + sp[a] * 0.01) return null;
  // texel coordinates of the probe centres, clamped to the outermost ones
  const f = [0, 1, 2].map((a) => Math.min(res[a] - 1, Math.max(0, (s[a] - mn[a]) / sp[a] - 0.5)));
  const i0 = f.map(Math.floor), w = f.map((v, a) => v - i0[a]);
  const c = new Float32Array(27);
  for (let corner = 0; corner < 8; corner++) {
    const d = [corner & 1, (corner >> 1) & 1, (corner >> 2) & 1];
    const idx = d.map((o, a) => Math.min(res[a] - 1, i0[a] + o));
    const wt = d.reduce((acc, o, a) => acc * (o ? w[a] : 1 - w[a]), 1);
    if (!wt) continue;
    const p = grid.getProbe(idx[0], idx[1], idx[2]);
    for (let k = 0; k < 27; k++) c[k] += p[k] * wt;
  }
  return irradianceAt(c, n).map((v) => Math.max(0, v));
}

// --- the bake ------------------------------------------------------------------

function fibonacci(n) {
  const out = [], ga = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const y = 1 - (2 * (i + 0.5)) / n, r = Math.sqrt(Math.max(0, 1 - y * y));
    out.push([Math.cos(ga * i) * r, y, Math.sin(ga * i) * r]);
  }
  return out;
}

const lin = (c, k = 1) => [c.r * k, c.g * k, c.b * k];   // THREE.Color is linear already

function inViewmodel(o) { for (let p = o; p; p = p.parent) if (p.userData?.threefold?.viewmodel) return true; return false; }
function shown(o) { for (let p = o; p; p = p.parent) if (p.visible === false) return false; return true; }

/** The static surfaces and lights the bake sees. */
function gather(scene, opts) {
  const tris = [], surf = [], lights = [];
  let ambient = [0, 0, 0];
  const hemis = [];
  const v = new THREE.Vector3();
  scene.traverse((o) => {
    if (!shown(o) || inViewmodel(o) || opts.exclude?.(o)) return;
    if (o.isLight) {
      if (o.isLightProbe || o.isLightProbeGrid || !(o.intensity > 0)) return;
      if (opts.lights && !opts.lights(o)) return;
      if (o.isAmbientLight) ambient = ambient.map((a, i) => a + lin(o.color, o.intensity)[i]);
      else if (o.isHemisphereLight) hemis.push({ sky: lin(o.color, o.intensity), ground: lin(o.groundColor, o.intensity), dir: new THREE.Vector3().setFromMatrixPosition(o.matrixWorld).normalize() });
      else if (o.isDirectionalLight) {
        const p = new THREE.Vector3().setFromMatrixPosition(o.matrixWorld), t = new THREE.Vector3().setFromMatrixPosition(o.target.matrixWorld);
        lights.push({ type: 'directional', color: lin(o.color, o.intensity), dir: p.sub(t).normalize() });
      } else if (o.isPointLight || o.isSpotLight) {
        const L = { type: o.isSpotLight ? 'spot' : 'point', color: lin(o.color, o.intensity), pos: new THREE.Vector3().setFromMatrixPosition(o.matrixWorld), range: o.distance, decay: o.decay };
        if (o.isSpotLight) {
          L.dir = new THREE.Vector3().setFromMatrixPosition(o.target.matrixWorld).sub(L.pos).normalize();
          L.cosOuter = Math.cos(o.angle); L.cosInner = Math.cos(o.angle * (1 - o.penumbra));
        }
        lights.push(L);
      }
      return;
    }
    if (!o.isMesh || !o.geometry?.attributes?.position) return;
    const m = Array.isArray(o.material) ? o.material[0] : o.material;
    if (!m || (m.transparent && m.opacity < 0.5)) return;
    const metal = m.metalness ?? 0;
    const albedo = m.color ? lin(m.color, 1 - metal) : [0.8, 0.8, 0.8];
    const emissive = m.emissive ? lin(m.emissive, m.emissiveIntensity ?? 1) : [0, 0, 0];
    const double = m.side === THREE.DoubleSide;
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry;
    const P = g.attributes.position;
    const count = o.isInstancedMesh ? o.count : 1;
    const im = new THREE.Matrix4(), wm = new THREE.Matrix4();
    for (let k = 0; k < count; k++) {
      if (o.isInstancedMesh) { o.getMatrixAt(k, im); wm.multiplyMatrices(o.matrixWorld, im); } else wm.copy(o.matrixWorld);
      const flip = wm.determinant() < 0;
      for (let i = 0; i + 2 < P.count; i += 3) {
        const corner = flip ? [i, i + 2, i + 1] : [i, i + 1, i + 2];
        for (const j of corner) { v.fromBufferAttribute(P, j).applyMatrix4(wm); tris.push(v.x, v.y, v.z); }
        surf.push({ albedo, emissive, double });
      }
    }
    if (g !== o.geometry) g.dispose();
  });
  return { tris: Float32Array.from(tris), surf, lights, ambient, hemis };
}

/**
 * Bake a ProbeGrid (probeGrid()) or a THREE.LightProbe (at its world position)
 * from the scene's static surfaces and lights.
 * opts: samples (rays per probe, default 256), bounces (extra passes, default 1),
 * sky (linear [r, g, b] or THREE.Color radiance for rays that escape; default the
 * scene's background colour, else black), exclude(object) (leave meshes or lights
 * out: moving or switchable ones), lights(light) (a filter), maxDistance (100).
 * Returns stats: { probes, rays, inside, ms }.
 */
export function bakeProbes(target, scene, opts = {}) {
  const t0 = Date.now();
  const samples = opts.samples ?? 256, bounces = opts.bounces ?? 1, maxD = opts.maxDistance ?? 100;
  if (!(samples >= 16 && samples <= 16384)) throw new Error(`bakeProbes: samples ${samples} must be 16..16384`);
  if (!(bounces >= 0 && bounces <= 8)) throw new Error(`bakeProbes: bounces ${bounces} must be 0..8`);
  if (!target?.isLightProbeGrid && !target?.isLightProbe) throw new Error('bakeProbes: target must be a probeGrid() or a THREE.LightProbe');
  if (target.isLightProbeGrid && !target.getProbe) throw new Error('bakeProbes: Three.js\'s own LightProbeGrid bakes on the GPU (WebGPU); use probeGrid() from threefold/authoring');
  scene.updateMatrixWorld(true);
  const sceneOf = (o) => { let r = o; while (r.parent) r = r.parent; return r; };
  const root = sceneOf(scene);
  const sky = opts.sky ? (opts.sky.isColor ? lin(opts.sky) : opts.sky) : root.background?.isColor ? lin(root.background) : [0, 0, 0];
  const G = gather(scene, opts);
  const bvh = buildBVH(G.tris);
  const dirs = fibonacci(samples);
  const B = dirs.map(([x, y, z]) => basis(x, y, z, new Float32Array(9)));
  const w4 = (4 * Math.PI) / samples;

  // probe positions
  const probes = [];
  if (target.isLightProbeGrid) {
    const r = target.resolution;
    for (let iz = 0; iz < r.z; iz++) for (let iy = 0; iy < r.y; iy++) for (let ix = 0; ix < r.x; ix++) {
      probes.push({ ix, iy, iz, p: target.getProbePosition(ix, iy, iz).toArray() });
    }
  } else probes.push({ p: new THREE.Vector3().setFromMatrixPosition(target.matrixWorld).toArray() });

  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), nrm = new THREE.Vector3();
  const visible = (o, d, dist) => raycast(bvh, o, d, dist) === Infinity;
  // direct + ambient + hemisphere irradiance at a surface point
  const directAt = (p, n) => {
    const E = [...G.ambient];
    for (const h of G.hemis) {
      const wgt = 0.5 * (n[0] * h.dir.x + n[1] * h.dir.y + n[2] * h.dir.z) + 0.5;
      for (let c = 0; c < 3; c++) E[c] += h.ground[c] + (h.sky[c] - h.ground[c]) * wgt;
    }
    const o = [p[0] + n[0] * 1e-3, p[1] + n[1] * 1e-3, p[2] + n[2] * 1e-3];
    for (const L of G.lights) {
      let d, dist, k;
      if (L.type === 'directional') { d = [L.dir.x, L.dir.y, L.dir.z]; dist = maxD; k = 1; } else {
        d = [L.pos.x - p[0], L.pos.y - p[1], L.pos.z - p[2]];
        dist = Math.hypot(...d); d = d.map((x) => x / dist);
        // Three.js getDistanceAttenuation
        k = 1 / Math.max(Math.pow(dist, L.decay), 0.01);
        if (L.range > 0) k *= Math.pow(Math.min(1, Math.max(0, 1 - Math.pow(dist / L.range, 4))), 2);
        if (L.type === 'spot') {
          const cd = -(d[0] * L.dir.x + d[1] * L.dir.y + d[2] * L.dir.z);
          const t = Math.min(1, Math.max(0, (cd - L.cosOuter) / Math.max(1e-6, L.cosInner - L.cosOuter)));
          k *= t * t * (3 - 2 * t);
        }
      }
      const ndl = n[0] * d[0] + n[1] * d[1] + n[2] * d[2];
      if (ndl <= 0 || k <= 0 || !visible(o, d, dist - 2e-3)) continue;
      for (let c = 0; c < 3; c++) E[c] += L.color[c] * k * ndl;
    }
    return E;
  };

  let inside = 0, rays = 0;
  let previous = null;   // the last pass's coefficients per probe, for the bounce
  const indirectAt = (p, n) => {
    if (!previous) return [0, 0, 0];
    if (target.isLightProbeGrid) return sampleGrid(target, p, n, true);
    return irradianceAt(previous[0], n).map((v) => Math.max(0, v));
  };
  for (let pass = 0; pass <= bounces; pass++) {
    const result = [];
    for (const pr of probes) {
      const c = new Float32Array(27);
      let back = 0;
      for (let s = 0; s < samples; s++) {
        const d = dirs[s];
        const t = raycast(bvh, pr.p, d, maxD); rays++;
        let L;
        if (t === Infinity) L = sky;
        else {
          const tri = raycast.tri, S = G.surf[tri], b = tri * 9, T = G.tris;
          e1.set(T[b + 3] - T[b], T[b + 4] - T[b + 1], T[b + 5] - T[b + 2]);
          e2.set(T[b + 6] - T[b], T[b + 7] - T[b + 1], T[b + 8] - T[b + 2]);
          nrm.crossVectors(e1, e2).normalize();
          const isBack = nrm.x * d[0] + nrm.y * d[1] + nrm.z * d[2] > 0;
          if (isBack && !S.double) { back++; L = [0, 0, 0]; } else {
            if (isBack) nrm.negate();
            const hp = [pr.p[0] + d[0] * t, pr.p[1] + d[1] * t, pr.p[2] + d[2] * t];
            const n = [nrm.x, nrm.y, nrm.z];
            const E = directAt(hp, n), I = indirectAt(hp, n);
            L = [0, 1, 2].map((ch) => S.emissive[ch] + S.albedo[ch] / Math.PI * (E[ch] + I[ch]));
          }
        }
        const Y = B[s];
        for (let k = 0; k < 9; k++) {
          const wk = Y[k] * w4;
          c[k * 3] += L[0] * wk; c[k * 3 + 1] += L[1] * wk; c[k * 3 + 2] += L[2] * wk;
        }
      }
      if (pass === bounces && back * 2 > samples) inside++;
      result.push(c);
    }
    // write this pass (the next pass's indirect reads it)
    previous = result;
    if (target.isLightProbeGrid) probes.forEach((pr, i) => target.setProbe(pr.ix, pr.iy, pr.iz, result[i]));
  }
  if (target.isLightProbe) target.sh.coefficients.forEach((v, k) => v.set(previous[0][k * 3], previous[0][k * 3 + 1], previous[0][k * 3 + 2]));
  return { probes: probes.length, rays, inside, ms: Date.now() - t0 };
}
