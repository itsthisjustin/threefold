// Three.js scene graph -> ThreeFold intermediate scene representation (IR).
//
// The IR is the contract between authoring, the compiler backends and the
// previews. It is engine-independent: meters, right-handed, +Y up, front +Z,
// colors in sRGB (what the Defold shaders and material presets expect),
// matrices column-major like Three.js. See docs/scene-format.md.
//
// normalize() never drops an object silently: anything it cannot represent
// becomes a diagnostic { level: "error"|"warning", code, node, message }.

import * as THREE from 'three';
import { animatedTargets, morphMeshes, sampleClips } from './animation.mjs';
import { convertThin } from '../authoring/thin.mjs';
import fs from 'node:fs';
import { translate, packValue, usesSkinning } from '../compiler/glsl.mjs';
import { shaderTexture } from './textures.mjs';
const fsExists = (f) => fs.existsSync(f);
import { validateMetadata } from './metadata.mjs';
import { applyBoxUVs, applyWorldUVs, uvModeFor } from './uv.mjs';
import { materialTextures, readTextureFloat } from './textures.mjs';
import { displaceGeometry, environmentRadiance, prefilterEnvironment } from './maps.mjs';

export const MAX_BONES = 64;
export const MAX_MORPHS = 64;   // morph targets per mesh (threefold.vp morph_weights[16])
export const IR_FORMAT = 'threefold.scene';
// Version 2 stores mesh UVs before the texture transform. Each material
// group applies its own transform during batching.
export const IR_VERSION = 2;

const BEHAVIOUR_KEYS = ['script', 'interaction', 'collectible', 'container', 'inspectable', 'spawnable'];

function srgb(color) {
  const c = new THREE.Color();
  color.getRGB(c, THREE.SRGBColorSpace);
  return [round(c.r), round(c.g), round(c.b)];
}
const round = (v, p = 1e6) => Math.round(v * p) / p;
const EMPTY_TEXTURE = Object.assign(new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1), { name: 'empty', needsUpdate: true });
const arr = (m) => Array.from(m.elements, (v) => round(v, 1e7));

function slug(s) {
  return String(s).replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'node';
}

// ---------------------------------------------------------------------------
// Materials

const SUPPORTED_MATERIALS = new Set(['MeshStandardMaterial', 'MeshPhysicalMaterial']);
// Points, Lines and Sprites: drawn unlit, as Three.js draws them (shaders
// main/shaders/threefold_unlit.*): camera-facing points and sprites, 1-pixel lines
const UNLIT = { PointsMaterial: 'points', LineBasicMaterial: 'lines', LineDashedMaterial: 'lines', SpriteMaterial: 'sprite' };
const APPROXIMATED = { MeshBasicMaterial: 'unlit: rendered as emissive', MeshLambertMaterial: 'roughness 1, metalness 0', MeshPhongMaterial: 'roughness from shininess', MeshToonMaterial: 'roughness 1' };

function materialIR(mat, id, diag, opts = {}) {
  const meta = mat.userData?.threefold || {};
  const type = mat.type;
  const ir = {
    id,
    name: mat.name || undefined,
    source: type,
    base_color: [1, 1, 1],
    opacity: mat.opacity ?? 1,
    roughness: 1,
    metalness: 0,
    emissive: [0, 0, 0],
    vertex_colors: !!mat.vertexColors,
    alpha_test: mat.alphaTest > 0 ? mat.alphaTest : undefined,
    double_sided: mat.side === THREE.DoubleSide,
    uv: uvModeFor(meta.uv),
    maps: {},
  };
  // Two-sided, thin diffuse sheets such as cutout leaves. Opt in per
  // material so ordinary alpha-tested fences and textiles remain opaque.
  if (meta.thinTransmission != null) {
    if (Number.isFinite(meta.thinTransmission) && meta.thinTransmission >= 0 && meta.thinTransmission <= 1)
      ir.thin_transmission = meta.thinTransmission;
    else diag('error', 'thin-transmission', 'thinTransmission must be a number between 0 and 1.');
  }
  // Runtime wetness is authored independently of base roughness. Only the
  // game knows when this substrate is exposed to rain.
  if (meta.rainExposure != null) {
    if (Number.isFinite(meta.rainExposure) && meta.rainExposure >= 0 && meta.rainExposure <= 1)
      ir.rain_exposure = meta.rainExposure;
    else diag('error', 'rain-exposure', 'rainExposure must be a number between 0 and 1.');
  }
  if (mat.transparent === false && ir.opacity < 1) ir.opacity = 1;

  if (UNLIT[type]) {
    if (mat.color) ir.base_color = srgb(mat.color);
    ir.unlit = {
      kind: UNLIT[type],
      size: mat.size ?? 1,                                  // PointsMaterial
      size_attenuation: mat.sizeAttenuation !== false,      // PointsMaterial, SpriteMaterial
      rotation: mat.rotation || 0,                          // SpriteMaterial
      fog: mat.fog !== false,
    };
    if (type === 'LineDashedMaterial') diag('warning', 'material-approximated', 'LineDashedMaterial is drawn as a solid line (no dashes).');
    if (mat.linewidth && mat.linewidth !== 1) diag('warning', 'material-approximated', `linewidth ${mat.linewidth}: lines are 1 pixel wide, as in WebGL (use Line2 from three/addons as a mesh, or convertThin, for thick lines).`);
  } else if (SUPPORTED_MATERIALS.has(type) || APPROXIMATED[type]) {
    if (mat.color) ir.base_color = srgb(mat.color);
    if (typeof mat.roughness === 'number') ir.roughness = mat.roughness;
    if (typeof mat.metalness === 'number') ir.metalness = mat.metalness;
    if (mat.emissive) {
      const e = srgb(mat.emissive);
      const k = mat.emissiveIntensity ?? 1;
      ir.emissive = e.map((v) => round(v * k));
    }
    if (type === 'MeshBasicMaterial') {
      ir.emissive = ir.base_color.slice();
      ir.base_color = [0, 0, 0];
    } else if (type === 'MeshPhongMaterial') {
      ir.roughness = round(Math.sqrt(2 / ((mat.shininess ?? 30) + 2)));
    }
    if (APPROXIMATED[type]) diag('warning', 'material-approximated', `${type} is approximated (${APPROXIMATED[type]}). Use MeshStandardMaterial for a faithful conversion.`);
    if (type === 'MeshPhysicalMaterial') {
      for (const k of ['clearcoat', 'transmission', 'sheen', 'iridescence', 'thickness']) {
        if (mat[k] > 0) diag('warning', 'material-feature', `MeshPhysicalMaterial.${k} is not supported by the Defold renderer; it is ignored.`);
      }
      if (mat.transmission > 0 && ir.opacity >= 1) {
        ir.opacity = round(1 - mat.transmission * 0.85);
        diag('warning', 'material-substitution', `transmission ${mat.transmission} substituted with opacity ${ir.opacity}.`);
      }
    }
    // texture maps (files, DataTexture, CanvasTexture) are exported by
    // normalize() below
  } else if (type === 'ShaderMaterial' || type === 'RawShaderMaterial') {
    ir.shader = shaderIR(mat, diag, opts);
    ir.blend = ir.shader.state.blending !== 'none';
    ir.vertex_colors = ir.shader.attributes.some((a) => a.name === 'color');
  } else {
    diag('error', 'material-unsupported', `${type} is not supported. Use MeshStandardMaterial or MeshPhysicalMaterial.`);
  }
  if (ir.opacity < 1 && !mat.transparent) ir.opacity = 1;
  return ir;
}

// Three.js blending constants -> the translated material's blend state
const BLENDING = { [THREE.NoBlending]: 'none', [THREE.NormalBlending]: 'normal', [THREE.AdditiveBlending]: 'additive' };
const SIDES = { [THREE.FrontSide]: 'front', [THREE.BackSide]: 'back', [THREE.DoubleSide]: 'double' };

/**
 * A ShaderMaterial / RawShaderMaterial, translated to Defold GLSL
 * (packages/compiler/glsl.mjs; roadmap R1 path A), with its uniforms'
 * current values packed as the runtime sets them and its render state.
 * Sampler textures are exported by normalize() (they need the IR's texture table).
 */
// An InstancedMesh (or an InstancedBufferGeometry) under a ShaderMaterial, as one geometry:
// every instance's copy of the vertices, in the mesh's own space, with what Three.js gives the
// shader per instance as per-vertex attributes: tf_instance_c0..3 (instanceMatrix's columns),
// instanceColor, each InstancedBufferAttribute (instance k's value, meshPerAttribute honoured),
// tf_vertex_id (the vertex's index in the shared geometry: gl_VertexID) and tf_instance_id.
function expandInstances(obj, warn) {
  const g = obj.geometry;
  const count = obj.isInstancedMesh ? obj.count : Math.min(g.instanceCount ?? Infinity, ...Object.values(g.attributes).filter((a) => a.isInstancedBufferAttribute).map((a) => a.count * (a.meshPerAttribute || 1)));
  const n = g.attributes.position.count;
  if (!Number.isFinite(count)) { warn('an InstancedBufferGeometry without instanceCount or instanced attributes: drawn once'); }
  const N = Number.isFinite(count) ? count : 1;
  const out = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(g.attributes)) {
    const size = a.itemSize, arr = new Float32Array(N * n * size);
    const per = a.isInstancedBufferAttribute ? a.meshPerAttribute || 1 : 0;
    for (let k = 0; k < N; k++) {
      if (per) { const at = Math.floor(k / per); for (let i = 0; i < n; i++) for (let j = 0; j < size; j++) arr[(k * n + i) * size + j] = [a.getX, a.getY, a.getZ, a.getW][j].call(a, at); }
      else for (let i = 0; i < n; i++) for (let j = 0; j < size; j++) arr[(k * n + i) * size + j] = [a.getX, a.getY, a.getZ, a.getW][j].call(a, i);
    }
    out.setAttribute(name, new THREE.BufferAttribute(arr, size));
  }
  const vid = new Float32Array(N * n), iid = new Float32Array(N * n);
  for (let k = 0; k < N; k++) for (let i = 0; i < n; i++) { vid[k * n + i] = i; iid[k * n + i] = k; }
  out.setAttribute('tf_vertex_id', new THREE.BufferAttribute(vid, 1));
  out.setAttribute('tf_instance_id', new THREE.BufferAttribute(iid, 1));
  if (obj.isInstancedMesh) {
    const cols = [0, 1, 2, 3].map(() => new Float32Array(N * n * 4)), m = new THREE.Matrix4();
    for (let k = 0; k < N; k++) {
      obj.getMatrixAt(k, m);
      for (let c = 0; c < 4; c++) for (let i = 0; i < n; i++) cols[c].set(m.elements.slice(c * 4, c * 4 + 4), (k * n + i) * 4);
    }
    cols.forEach((a, c) => out.setAttribute(`tf_instance_c${c}`, new THREE.BufferAttribute(a, 4)));
    if (obj.instanceColor) {
      const col = new Float32Array(N * n * 3), cc = new THREE.Color();
      for (let k = 0; k < N; k++) { obj.getColorAt(k, cc); for (let i = 0; i < n; i++) cc.toArray(col, (k * n + i) * 3); }
      out.setAttribute('instanceColor', new THREE.BufferAttribute(col, 3));
    }
  }
  const src = g.index ? g.index.array : null, len = src ? src.length : n;
  const start = Math.min(len, Math.max(0, g.drawRange.start));
  // Drop an incomplete triangle per copy, before concatenating the copies.
  const end = start + 3 * Math.floor(Math.max(0, Math.min(len - start, g.drawRange.count)) / 3);
  const index = new Uint32Array(N * (end - start));
  for (let k = 0; k < N; k++) for (let t = start; t < end; t++) index[k * (end - start) + t - start] = (src ? src[t] : t) + k * n;
  out.setIndex(new THREE.BufferAttribute(index, 1));
  if (g.groups.length > 1) warn('material groups on an instanced shader mesh are not translated; the first material draws it');
  return out;
}

// A DataArrayTexture's layers, one above the other, as one 2D DataTexture (its data is
// already layer after layer); glsl.mjs samples layer k in v from k/n to (k+1)/n.
function stackLayers(t) {
  const { width, height, depth, data } = t.image;
  const s = new THREE.DataTexture(data, width, height * depth, t.format, t.type);
  for (const k of ['wrapS', 'wrapT', 'magFilter', 'minFilter', 'colorSpace', 'generateMipmaps', 'flipY', 'name']) s[k] = t[k];
  s.needsUpdate = true;
  return s;
}

function shaderIR(mat, diag, { skinned = false, instancing = null, centerVaryings = false } = {}) {
  const raw = mat.type === 'RawShaderMaterial';
  const uniforms = mat.uniforms || {};
  const srgbSamplers = Object.entries(uniforms).filter(([, u]) => u?.value?.isTexture && u.value.colorSpace === THREE.SRGBColorSpace).map(([k]) => k);
  // macros Three.js's WebGLProgram defines for a ShaderMaterial (not a RawShaderMaterial)
  const implicit = raw ? {} : {
    ...(mat.vertexColors ? { USE_COLOR: '' } : {}),
    ...(mat.side === THREE.DoubleSide ? { DOUBLE_SIDED: '' } : mat.side === THREE.BackSide ? { FLIP_SIDED: '' } : {}),
    // an InstancedMesh: USE_INSTANCING (and USE_INSTANCING_COLOR with instance colours)
    ...(instancing?.matrix ? { USE_INSTANCING: '' } : {}),
    ...(instancing?.color ? { USE_INSTANCING_COLOR: '' } : {}),
  };
  const tr = translate({ vertexShader: mat.vertexShader, fragmentShader: mat.fragmentShader, raw, defines: mat.defines, implicit, srgbSamplers, skinned, centerVaryings });
  for (const e of tr.errors) diag('error', 'shader', e);
  for (const w of tr.warnings) diag('warning', 'shader', w);
  if (mat.lights) diag('error', 'shader', 'lights: true asks Three.js to supply its light and shadow uniforms, which have no Defold counterpart; compute the lighting in the shader from your own uniforms, or use a ThreeFold hook material');
  if (mat.fog) diag('warning', 'shader', 'fog: true is ignored (Three.js fog uniforms are not supplied); add fog in the shader');
  if (mat.wireframe) diag('warning', 'shader', 'wireframe is not supported; drawn solid');
  if (mat.onBeforeRender && mat.onBeforeRender !== THREE.Material.prototype.onBeforeRender) diag('warning', 'shader', 'onBeforeRender does not run in the game; set changing uniforms from a script (setUniform)');
  if (mat.glslVersion && mat.glslVersion !== THREE.GLSL1 && mat.glslVersion !== THREE.GLSL3) diag('warning', 'shader', `glslVersion ${mat.glslVersion} is treated as GLSL ES 3.00`);
  const out = [];
  for (const u of tr.uniforms) {
    // a texture array's layer count (glsl.mjs stacks its layers)
    if (u.synthetic) { out.push({ ...u, value: packValue(u, uniforms[u.name.replace(/^tf_layers_/, '')]?.value?.image?.depth ?? 1) }); continue; }
    const entry = uniforms[u.name];
    if (!entry) diag('warning', 'shader', `uniform ${u.name} has no value in material.uniforms; it starts at zero`);
    else if (entry.value?.isTexture) { diag('error', 'shader', `uniform ${u.name} is declared ${u.type} but its value is a texture`); continue; }
    const value = packValue(u, entry?.value);
    if (entry && entry.value != null && value.some((v) => v.some((x) => !Number.isFinite(x)))) diag('error', 'shader', `uniform ${u.name}: its value can't be read as ${u.type}${u.count !== undefined ? `[${u.count}]` : ''}`);
    out.push({ ...u, value });
  }
  const blending = BLENDING[mat.blending] ?? 'normal';
  if (!(mat.blending in BLENDING)) diag('warning', 'shader', `blending mode ${mat.blending} is not supported; normal alpha blending is used`);
  return {
    raw,
    vertex: tr.vertex, fragment: tr.fragment,
    uniforms: out,
    samplers: tr.samplers.map((smp) => ({ ...smp, texture: null })),
    attributes: tr.attributes,
    constants: tr.constants,
    state: {
      // Three.js blends NormalBlending only for transparent materials
      blending: blending === 'normal' && !mat.transparent ? 'none' : blending,
      side: SIDES[mat.side] ?? 'front',
      depth_write: mat.depthWrite !== false,
      depth_test: mat.depthTest !== false,
    },
  };
}

// ---------------------------------------------------------------------------
// Geometry

function geometryIR(geom, diag) {
  let g = geom;
  if (!g.isBufferGeometry) { diag('error', 'geometry-unsupported', 'not a BufferGeometry'); return null; }
  if (!g.attributes.position) { diag('error', 'geometry-empty', 'geometry has no position attribute'); return null; }
  if (!g.attributes.normal) {
    g = g.clone();
    g.computeVertexNormals();
    diag('warning', 'normals-computed', 'geometry had no normals; computed smooth normals.');
  }
  const attrs = {};
  const take = (name, out = name) => {
    const a = g.attributes[name];
    if (!a) return;
    if (a.isInterleavedBufferAttribute) {
      const flat = new Float32Array(a.count * a.itemSize);
      for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) flat[i * a.itemSize + k] = [a.getX, a.getY, a.getZ, a.getW][k].call(a, i);
      attrs[out] = { itemSize: a.itemSize, array: flat };
    } else if (a.isFloat16BufferAttribute) {
      // half floats: stored as their 16-bit patterns, decoded as the GPU reads them
      attrs[out] = { itemSize: a.itemSize, array: Float32Array.from(a.array, (v) => THREE.DataUtils.fromHalfFloat(v)) };
    } else {
      attrs[out] = { itemSize: a.itemSize, array: Float32Array.from(a.array, (v, i) => (a.normalized ? THREE.MathUtils.denormalize(v, a.array) : v)) };
    }
  };
  take('position'); take('normal'); take('uv'); take('uv1'); take('uv2', 'uv1'); take('color'); take('tangent');
  take('skinIndex', 'skin_index'); take('skinWeight', 'skin_weight');
  for (const name of Object.keys(g.attributes)) {
    if (!['position', 'normal', 'uv', 'uv1', 'uv2', 'color', 'tangent', 'skinIndex', 'skinWeight'].includes(name)) take(name, `custom_${name}`);
  }
  // morph targets: per vertex, every target's position (and normal) delta
  const mp = g.morphAttributes?.position, mn = g.morphAttributes?.normal;
  if (mp?.length) {
    const n = g.attributes.position.count, T = mp.length;
    const deltas = (list, base) => {
      const out = new Float32Array(n * T * 3);
      for (let t = 0; t < T; t++) for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) {
        const v = [list[t].getX, list[t].getY, list[t].getZ][k].call(list[t], i);
        out[(i * T + t) * 3 + k] = g.morphTargetsRelative ? v : v - [base.getX, base.getY, base.getZ][k].call(base, i);
      }
      return out;
    };
    attrs.morph_position = { itemSize: T * 3, array: deltas(mp, g.attributes.position) };
    if (mn?.length === T) attrs.morph_normal = { itemSize: T * 3, array: deltas(mn, g.attributes.normal) };
  }
  // Catch invalid numbers before color conversion, batching or JSON encoding
  // can turn them into a plausible zero. Report the original mesh and vertex.
  for (const [name, { array, itemSize }] of Object.entries(attrs)) {
    for (let i = 0; i < array.length; i++) {
      if (!Number.isFinite(array[i])) {
        diag('error', 'geometry-nonfinite', `${name} at vertex ${Math.floor(i / itemSize)}, component ${i % itemSize} is ${array[i]}`);
        return null;
      }
    }
  }
  if (attrs.color && attrs.color.itemSize === 3) {
    const c = attrs.color.array, out = new Float32Array((c.length / 3) * 4);
    for (let i = 0; i < c.length / 3; i++) { out[i * 4] = c[i * 3]; out[i * 4 + 1] = c[i * 3 + 1]; out[i * 4 + 2] = c[i * 3 + 2]; out[i * 4 + 3] = 1; }
    attrs.color = { itemSize: 4, array: out };
  }
  if (attrs.color) {
    // Three.js vertex colors are linear; the IR is sRGB like everything else
    const c = attrs.color.array;
    for (let i = 0; i < c.length; i++) if (i % 4 !== 3) c[i] = round(linearToSRGB(c[i]));
  }
  const count = g.attributes.position.count;
  let index;
  if (g.index) index = Uint32Array.from(g.index.array);
  else { index = new Uint32Array(count); for (let i = 0; i < count; i++) index[i] = i; }
  const groups = g.groups.length ? g.groups.map((x) => ({ start: x.start, count: x.count, materialIndex: x.materialIndex ?? 0 })) : [{ start: 0, count: index.length, materialIndex: 0 }];
  return { attributes: attrs, index, groups, vertexCount: count };
}

/**
 * A Points, Line or Sprite object's drawing data, in its own space: points'
 * and lines' vertices (with sRGB vertex colours when the material uses
 * them) in draw order, a line's segments as vertex pairs (Line: a strip,
 * LineLoop: closed, LineSegments: pairs), and a sprite's four corner offsets
 * (Three.js's unit quad moved by center, scaled by the world scale, turned
 * by the material's rotation), which the shader adds in view space.
 */
function primIR(obj, kind, m) {
  if (kind === 'sprite') {
    const e = obj.matrixWorld.elements;
    const sx = Math.hypot(e[0], e[1], e[2]), sy = Math.hypot(e[4], e[5], e[6]);
    const cx = obj.center.x - 0.5, cy = obj.center.y - 0.5, c = Math.cos(m.unlit.rotation), s = Math.sin(m.unlit.rotation);
    const offsets = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]].flatMap(([x, y]) => {
      const ax = (x - cx) * sx, ay = (y - cy) * sy;
      return [round(c * ax - s * ay), round(s * ax + c * ay)];
    });
    return { kind, offsets };
  }
  const g = obj.geometry, P = g.attributes.position;
  const col = m.vertex_colors && g.attributes.color;
  const start = g.drawRange.start, total = g.index ? g.index.count : P.count;
  const end = Math.min(total, g.drawRange.count === Infinity ? total : start + g.drawRange.count);
  const order = [];
  for (let i = start; i < end; i++) order.push(g.index ? g.index.getX(i) : i);
  const positions = [], colors = [];
  for (const i of order) {
    positions.push(round(P.getX(i)), round(P.getY(i)), round(P.getZ(i)));
    if (col) colors.push(round(linearToSRGB(col.getX(i))), round(linearToSRGB(col.getY(i))), round(linearToSRGB(col.getZ(i))), col.itemSize === 4 ? round(col.getW(i)) : 1);
  }
  const prim = { kind, positions, colors: col ? colors : undefined };
  if (kind === 'lines') {
    const n = order.length, seg = [];
    if (obj.isLineSegments) for (let i = 0; i + 1 < n; i += 2) seg.push(i, i + 1);
    else {
      for (let i = 0; i + 1 < n; i++) seg.push(i, i + 1);
      if (obj.isLineLoop && n > 2) seg.push(n - 1, 0);
    }
    prim.segments = seg;
  }
  return prim;
}

// A shader-readable depth attachment cannot be resolved with hardware MSAA
// on Metal. For a main pass with its own cleared target, draw a rotated grid
// of samples instead. Resolve linear colour before any subsequent passes and
// expose one real depth sample (averaging depths would invent surfaces).
function coveragePasses(passes) {
  const offsets = [[-1/8, -3/8], [3/8, -1/8], [-3/8, 1/8], [1/8, 3/8]];
  return passes.flatMap((pass, index) => {
    const t = pass.target;
    if (!t?.isRenderTarget || t.samples !== 4 || !t.depthTexture?.isDepthTexture || t.textures?.length !== 1 ||
        (pass.scene ?? 'main') !== 'main' || pass.material || !pass.clear?.color || pass.clear.depth === false ||
        passes.some((other, i) => i !== index && other.target === t)) return [pass];

    const name = pass.name || `pass_${index}`;
    const uniforms = {};
    const taps = offsets.map((offset, i) => {
      const target = new THREE.WebGLRenderTarget(t.width, t.height, { type: t.texture.type });
      target.userData = t.userData;
      // Defold HTML5 uses 16-bit depth renderbuffers but 24-bit depth
      // textures. Mixing them changes which surface wins at long range.
      // Only the first depth is read later, but all four need equal precision.
      target.depthTexture = t.depthTexture.clone();
      uniforms[`tf_tap${i}`] = { value: target.texture };
      return { ...pass, name: `${name}_sample_${i}`, target, sampleOffset: offset };
    });
    const material = new THREE.ShaderMaterial({
      name: `${name}_resolve`, uniforms,
      vertexShader: 'varying vec2 tc; void main() { tc = uv; gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: `uniform sampler2D tf_tap0, tf_tap1, tf_tap2, tf_tap3;
        varying vec2 tc;
        void main() {
          gl_FragColor = 0.25 * (texture2D(tf_tap0, tc) + texture2D(tf_tap1, tc)
                              + texture2D(tf_tap2, tc) + texture2D(tf_tap3, tc));
        }`,
    });
    return [...taps, { name: material.name, target: t, material, once: pass.once, depthFrom: taps[0].target }];
  });
}

function linearToSRGB(c) {
  return c < 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 0.41666) - 0.055;
}

// ---------------------------------------------------------------------------

/**
 * Normalize a Three.js object (Scene, Group, Mesh, ...) into the IR.
 * @param {THREE.Object3D} root
 * @param {{ id?: string, source?: string, seed?: number, params?: object, views?: object, scene?: object }} opts
 */
export function normalize(root, opts = {}) {
  root.updateMatrixWorld(true);
  const diagnostics = [];
  // Points/Lines/Sprites are translated as Three.js draws them (node.prim,
  // below). opts.convertThin turns them into static lit geometry instead
  // (the same as calling convertThin from threefold/authoring).
  if (opts.convertThin) {
    const n = convertThin(root, { pointSize: opts.pointSize, lineWidth: opts.lineWidth });
    if (n) diagnostics.push({ level: 'warning', code: 'thin-converted', node: root.name || 'root', message: `${n} Points/Line/Sprite object(s) converted to static geometry (quads/ribbons facing +Z, lit); they do not face the camera.` });
  }
  const ir = {
    format: IR_FORMAT,
    version: IR_VERSION,
    units: 'meters', up: '+Y', front: '+Z', handedness: 'right', color_space: 'srgb',
    id: slug(opts.id || root.userData?.threefold?.id || root.name || 'scene'),
    source: opts.source,
    seed: opts.seed,
    params: opts.params || {},
    materials: {},
    geometries: {},
    textures: {},          // id -> { width, height, data: RGBA8 (top row first), color_space, sources, wrap, filter, mipmaps }
    nodes: [],
    zones: {},
    lights: [],
    targets: [],           // render targets of declared passes (opts.passes)
    passes: [],            // declared passes, in order (empty: the world straight to the screen)
    views: {},
    player: null,
    lighting: opts.scene?.lighting || null,
    lightingStates: opts.scene?.lightingStates || null,
    tours: opts.scene?.tours || {},
    audio: [],
    diagnostics,
  };

  const matIds = new Map();
  const geoIds = new Map();
  const usedIds = new Set();
  const nodeById = new Map();
  const objId = new Map(), idObj = new Map();
  // animation clips (Three.js convention: root.animations; or the source's export)
  const clips = opts.animations || root.animations || [];
  const animated = animatedTargets(root, clips, (level, code, node, message) => diagnostics.push({ level, code, node, message }));
  for (const c of clips) for (const w of c.userData?.threefold?.warnings || []) diagnostics.push({ level: 'warning', code: 'animation', node: c.name, message: w });
  // skeletons: every bone is its own game object (the runtime reads their world transforms)
  const bones = new Set(), skinned = [];
  root.traverse((o) => { if (o.isSkinnedMesh && o.skeleton) for (const b of o.skeleton.bones) bones.add(b); });

  // IDs are only added in this traversal. Thousands of unnamed siblings
  // must not rescan every earlier suffix, including explicit colliding IDs.
  const nextSuffix = new Map();
  function uniqueId(base) {
    const prefix = slug(base);
    let id = prefix, n = nextSuffix.get(prefix) ?? 2;
    while (usedIds.has(id)) id = `${prefix}_${n++}`;
    nextSuffix.set(prefix, n);
    usedIds.add(id);
    return id;
  }

  // the environment a standard material reflects: its envMap, else the scene's
  const sceneEnv = root.isScene ? root.environment : null;
  const envIds = new Map();
  function environmentId(t, where) {
    if (envIds.has(t)) return envIds.get(t);
    let id = null;
    if (!t.isCubeTexture && t.mapping !== THREE.EquirectangularReflectionMapping && t.mapping !== THREE.EquirectangularRefractionMapping) {
      diagnostics.push({ level: 'warning', code: 'texture', node: where, message: 'envMap: a 2D texture needs mapping = EquirectangularReflectionMapping (or use a CubeTexture); ignored' });
    } else {
      const rad = environmentRadiance(t, readTextureFloat);
      if (rad.error) diagnostics.push({ level: 'warning', code: 'texture', node: where, message: `envMap: ${rad.error}; ignored` });
      else {
        const img = prefilterEnvironment(rad);
        id = `env_${envIds.size}_${(t.uuid || '').slice(0, 8)}`;
        ir.textures[id] = { width: img.width, height: img.height, data: img.data, color_space: 'rgbm', sources: [t.name || t.uuid], wrap: ['repeat', 'clamp'], filter: 'linear', mipmaps: false };
      }
    }
    envIds.set(t, id);
    return id;
  }

  const displaced = new Map();   // material -> displacement (maps.mjs), applied per mesh

  const variantIds = new Map();   // 'skinned' | 'instanced' | 'instanced_colour' -> (material -> id)
  // a SkinnedMesh with a ShaderMaterial and no customDepthMaterial: Three.js casts its shadow
  // with MeshDepthMaterial, skinned; the same, as a translated depth material (one per side)
  const skinDepths = new Map();
  const skinDepth = (m) => {
    if (!skinDepths.has(m.side)) skinDepths.set(m.side, new THREE.ShaderMaterial({
      name: `skinned_depth_${SIDES[m.side] ?? 'front'}`, side: m.side,
      vertexShader: '#include <common>\n#include <skinning_pars_vertex>\nvoid main() {\n#include <beginnormal_vertex>\n#include <skinbase_vertex>\n#include <skinnormal_vertex>\n#include <begin_vertex>\n#include <skinning_vertex>\n#include <project_vertex>\n}',
      fragmentShader: 'void main() { gl_FragColor = vec4(1.0); }',
    }));
    return skinDepths.get(m.side);
  };
  // a MeshDepthMaterial, as the ShaderMaterial Three.js runs for it (depth only; a map's alpha
  // cuts out with alphaTest; polygon offset kept)
  const depthShaders = new Map();
  const depthShader = (m) => {
    if (!depthShaders.has(m)) {
      const cut = !!m.map && m.alphaTest > 0;
      const sm = new THREE.ShaderMaterial({
        name: m.name || 'depth', side: m.side, colorWrite: m.colorWrite,
        polygonOffset: m.polygonOffset, polygonOffsetFactor: m.polygonOffsetFactor, polygonOffsetUnits: m.polygonOffsetUnits,
        defines: cut ? { USE_CUTOUT: '' } : {},
        uniforms: cut ? { map: { value: m.map }, alphaTest: { value: m.alphaTest }, opacity: { value: m.opacity }, uvTransform: { value: m.map.matrix.clone() } } : {},
        vertexShader: 'varying vec2 vMapUv;\n#ifdef USE_CUTOUT\nuniform mat3 uvTransform;\n#endif\nvoid main() {\n#ifdef USE_CUTOUT\n  vMapUv = (uvTransform * vec3(uv, 1.0)).xy;\n#endif\n  vec4 p = vec4(position, 1.0);\n#ifdef USE_INSTANCING\n  p = instanceMatrix * p;\n#endif\n  gl_Position = projectionMatrix * viewMatrix * modelMatrix * p;\n}',
        fragmentShader: 'varying vec2 vMapUv;\n#ifdef USE_CUTOUT\nuniform sampler2D map;\nuniform float alphaTest, opacity;\n#endif\nvoid main() {\n#ifdef USE_CUTOUT\n  if (opacity * texture2D(map, vMapUv).a < alphaTest) discard;\n#endif\n  gl_FragColor = vec4(1.0);\n}',
      });
      if (m.map) m.map.updateMatrix();
      depthShaders.set(m, sm);
    }
    return depthShaders.get(m);
  };
  let visitingPass = null;          // the declared pass whose scene is being visited
  function materialId(mat, where, obj) {
    if (mat?.isMeshDepthMaterial) mat = depthShader(mat);
    // a ShaderMaterial on a SkinnedMesh compiles with USE_SKINNING, as Three.js does: its own variant
    const skinned = !!(mat?.isShaderMaterial && obj?.isSkinnedMesh && obj.geometry?.attributes?.skinIndex && usesSkinning(mat));
    // a ShaderMaterial on an InstancedMesh compiles with USE_INSTANCING(_COLOR), as in Three.js
    const instancing = mat?.isShaderMaterial && obj?.isInstancedMesh ? { matrix: true, color: !!obj.instanceColor } : null;
    // in a declared pass: a material of its own (drawn under that pass's tags)
    const variant = [skinned ? 'skinned' : instancing ? (instancing.color ? 'instanced_colour' : 'instanced') : '', visitingPass !== null ? `pass${visitingPass}` : ''].filter(Boolean).join('_');
    const ids = variant ? (variantIds.get(variant) || variantIds.set(variant, new Map()).get(variant)) : matIds;
    if (ids.has(mat)) return ids.get(mat);
    const meta = mat.userData?.threefold || {};
    const base = (mat.name || `${mat.type}_${Object.keys(ir.materials).length}`) + (variant ? `_${variant}` : '');
    let id = slug(base).toLowerCase(), n = 2;
    while (ir.materials[id]) id = `${slug(base).toLowerCase()}_${n++}`;
    const diag = (level, code, message) => diagnostics.push({ level, code, node: where, material: id, message });
    ir.materials[id] = materialIR(mat, id, diag, { skinned, instancing, centerVaryings: coverage && visitingPass === null });
    if (ir.materials[id].shader) {
      if (visitingPass !== null) ir.materials[id].shader.pass = visitingPass;
      if (mat.polygonOffset) ir.materials[id].shader.state.polygon_offset = [mat.polygonOffsetFactor, mat.polygonOffsetUnits];
      if (mat.colorWrite === false) ir.materials[id].shader.state.color_write = false;
    }
    ids.set(mat, id);
    for (const smp of ir.materials[id].shader?.samplers || []) {
      let t = mat.uniforms?.[smp.name]?.value;
      if (t == null) {
        // Three.js binds an empty texture for a null sampler: it reads (0, 0, 0, 1)
        diag('warning', 'shader', `sampler ${smp.name} is null; it reads (0, 0, 0, 1), as in Three.js`);
        t = EMPTY_TEXTURE;
      }
      if (!t?.isTexture) { diag('error', 'shader', `sampler ${smp.name} has no texture in material.uniforms`); continue; }
      // a declared pass's render target: bound by the render script when it is drawn
      if (targetOf.has(t)) {
        const ref = targetOf.get(t);
        if (smp.shadow && ref.attachment !== 'depth') { diag('error', 'shader', `sampler ${smp.name} is a sampler2DShadow but its value is not a render target's depthTexture`); continue; }
        if (smp.shadow && t.compareFunction !== THREE.LessEqualCompare) diag('warning', 'shader', `sampler ${smp.name}: depth compared with LessEqual (compareFunction ${t.compareFunction} is not translated)`);
        ref.read = true; smp.target = { target: ref.target, attachment: ref.attachment }; smp.mipmaps = false; smp.wrap = ['clamp', 'clamp'];
        // a depth attachment is sampled unfiltered (WebGL2 can't filter depth without a compare
        // mode; a shadow sampler filters in tf_shadow); colour as its texture says
        smp.filter = smp.min_filter = ref.attachment === 'depth' || t.minFilter === THREE.NearestFilter ? 'nearest' : 'linear';
        continue;
      }
      if (t.isRenderTargetTexture || t.isDepthTexture) { diag('error', 'shader', `sampler ${smp.name}: render target ${t.name || ''} is not drawn by any declared pass (export passes)`); continue; }
      if (smp.layers && !t.isDataArrayTexture) { diag('error', 'shader', `sampler ${smp.name} is a sampler2DArray but its value is not a DataArrayTexture`); continue; }
      if (t.isCubeTexture || t.isData3DTexture || (t.isDataArrayTexture && !smp.layers) || t.isRenderTargetTexture || t.isDepthTexture) { diag('error', 'shader', `sampler ${smp.name}: ${t.constructor.name} is not supported yet (2D textures and texture arrays only)`); continue; }
      const img = shaderTexture(smp.layers ? stackLayers(t) : t);
      if (img.error) { diag('error', 'shader', `sampler ${smp.name}: ${img.error}`); continue; }
      if (!ir.textures[img.id]) ir.textures[img.id] = img;
      smp.texture = img.id;
      smp.wrap = img.wrap; smp.filter = img.filter; smp.min_filter = img.min_filter; smp.mipmaps = img.mipmaps;
      smp.mip_filter = img.mip_filter;
      // Three.js WebGLTextures only enables anisotropy with linear magnification
      // and linear interpolation between mip levels. Read the original sampler
      // even when the pixels came from stackLayers or a deduplicated texture.
      if (img.mipmaps && img.filter === 'linear' && img.mip_filter === 'linear' &&
          Number.isFinite(t.anisotropy) && t.anisotropy > 1) smp.anisotropy = t.anisotropy;
    }
    if ((SUPPORTED_MATERIALS.has(mat.type) || APPROXIMATED[mat.type] || UNLIT[mat.type])) {
      const r = materialTextures(mat);
      if (r.light) ir.materials[id].light = r.light;
      if (r.displacement) displaced.set(mat, r.displacement);
      const env = mat.envMap || ((mat.isMeshStandardMaterial) ? sceneEnv : null);
      if (env) {
        const tid = environmentId(env, where);
        if (tid) {
          ir.materials[id].maps.env = tid;
          const rot = mat.envMap ? mat.envMapRotation : root.environmentRotation;
          ir.materials[id].environment = { intensity: (mat.envMapIntensity ?? 1) * (mat.envMap ? 1 : root.environmentIntensity ?? 1), rotation: rot?.y ?? 0 };
          if (rot && (Math.abs(rot.x) > 1e-6 || Math.abs(rot.z) > 1e-6)) diag('warning', 'texture', 'envMapRotation: only the rotation about Y is translated');
        }
      }
      for (const w of r.warnings) diag('warning', 'texture', w);
      for (const [slot, img] of Object.entries(r.textures)) {
        if (!ir.textures[img.id]) { const { uv_transform, normal_scale, ...t } = img; ir.textures[img.id] = t; }
        ir.materials[id].maps[slot] = img.id;
        // Image ids are content hashes. The same pixels can be sampled
        // differently by two slots, even on the same mesh.
        const { filter, min_filter, mip_filter, mipmaps } = img;
        if (filter === 'nearest' || min_filter === 'nearest' || mip_filter === 'nearest' || !mipmaps) {
          ir.materials[id].sampling ??= {};
          ir.materials[id].sampling[slot] = { filter, min_filter, mip_filter, mipmaps };
        }
        if (slot === 'normal') ir.materials[id].normal_strength = img.normal_scale;
        // a transparent material whose map has alpha blends even at opacity 1 (as in Three.js)
        if (slot === 'albedo' && mat.transparent) {
          for (let i = 3; i < img.data.length; i += 4) if (img.data[i] < 255) { ir.materials[id].blend = true; break; }
        }
      }
      if (r.uv_transform) ir.materials[id].uv_transform = r.uv_transform;
    }
    return id;
  }

  function geometryId(geom, where, uvMode, worldScale, matrixWorld, range) {
    // Box UVs depend on scale, world UVs on the whole placement.
    const projection = uvMode === 'box' ? `|box|${worldScale.toArray().map((v) => v.toFixed(5)).join(',')}`
      : uvMode === 'world' ? `|world|${matrixWorld.elements.map((v) => v.toFixed(5)).join(',')}` : '';
    const key = geom.uuid + projection + (range ? `|range|${range.start}|${range.count}|${range.grouped}` : '');
    if (geoIds.has(key)) return geoIds.get(key);
    const diag = (level, code, message) => diagnostics.push({ level, code, node: where, message });
    let g = geom;
    if (uvMode === 'box') g = applyBoxUVs(geom, worldScale);
    if (uvMode === 'world') g = applyWorldUVs(geom, matrixWorld);
    const gir = geometryIR(g, diag);
    if (!gir) return null;
    if (range) {
      const end = Math.min(gir.index.length, range.start + range.count);
      const groups = range.grouped ? gir.groups : [{ start: 0, count: gir.index.length, materialIndex: 0 }];
      gir.groups = groups.flatMap(group => {
        const start = Math.max(0, range.start, group.start);
        const count = Math.floor((Math.min(end, group.start + group.count) - start) / 3) * 3;
        return count > 0 ? [{ start, count, materialIndex: group.materialIndex }] : [];
      });
    }
    const id = `g${geoIds.size}`;
    ir.geometries[id] = gir;
    geoIds.set(key, id);
    return id;
  }

  function visit(obj, parentId, inherited) {
    const where = parentId ? `${parentId}/${obj.name || obj.type}` : (obj.name || obj.type);
    const raw = obj.userData?.threefold;
    const meta = raw ? { ...raw } : {};
    if (raw) for (const e of validateMetadata(raw, where)) diagnostics.push({ level: 'error', code: 'metadata', node: where, message: e });

    if (meta.instances && !obj.isInstancedMesh)
      diagnostics.push({ level: 'error', code: 'instancing', node: where, message: 'instances requires a THREE.InstancedMesh' });
    if (['dynamic', 'pool'].includes(meta.instances) && !meta.id)
      diagnostics.push({ level: 'error', code: 'instancing', node: where, message: meta.instances + ' instances need an explicit id' });
    if (obj.isInstancedMesh && (!Number.isSafeInteger(obj.count) || obj.count < 0 ||
        obj.count > obj.instanceMatrix.count || (obj.instanceColor && obj.count > obj.instanceColor.count))) {
      diagnostics.push({ level: 'error', code: 'instancing', node: where, message: 'Invalid InstancedMesh count or too few instance matrices or colors' });
      return;
    }
    if (obj.visible === false) {
      diagnostics.push({ level: 'warning', code: 'hidden', node: where, message: 'invisible object (visible = false) is skipped with its children.' });
      return;
    }

    const id = uniqueId(meta.id || (parentId ? `${parentId}.${obj.name || obj.type.toLowerCase()}` : obj.name || 'root'));
    const zone = meta.zone || inherited.zone || null;
    const autoInstance = meta.autoInstance ?? inherited.autoInstance;
    const behaviour = BEHAVIOUR_KEYS.some((k) => meta[k]);
    // A translated ShaderMaterial reads position and normal in the mesh's own space, as
    // Three.js passes them: such a mesh keeps its transform (its own game object) rather
    // than being merged into its group's space, unless the material says its shader
    // doesn't care (userData.threefold.space = 'world', e.g. it only uses modelMatrix * position).
    // an instanced mesh whose material is a ShaderMaterial: its instances are expanded into one
    // geometry that keeps their own space, with the instance matrix (and colour, and any
    // InstancedBufferAttribute) per vertex, for the shader to apply as Three.js has it do
    const shaderInstanced = obj.isMesh && (obj.isInstancedMesh || obj.geometry?.isInstancedBufferGeometry) && [].concat(obj.material).some((m) => m?.isShaderMaterial || m?.isMeshDepthMaterial);
    const objectSpace = obj.isMesh && (shaderInstanced || !obj.isInstancedMesh) && [].concat(obj.material, obj.customDepthMaterial ?? []).some((m) => (m?.isShaderMaterial || m?.isMeshDepthMaterial) && m.userData?.threefold?.space !== 'world');
    const independent = meta.motion === 'independent' || (meta.motion !== 'static' && (behaviour || animated.has(obj) || bones.has(obj) || meta.audio || meta.viewmodel || objectSpace)) || !parentId;
    if (meta.viewmodel && (!parentId || inherited.viewmodel || inherited.group !== ir.nodes[0]?.id)) diagnostics.push({ level: 'error', code: 'viewmodel', node: where, message: 'a viewmodel must be a top-level group (a child of the root, not inside another moving object or viewmodel): it is placed at the camera every frame' });
    if (behaviour && meta.motion === 'static') diagnostics.push({ level: 'error', code: 'motion', node: where, message: 'objects with behaviour or spawnable templates cannot be motion: "static"' });
    if ((behaviour || meta.persistent) && !raw?.id) diagnostics.push({ level: 'error', code: 'id-required', node: where, message: 'objects with behaviour or persistent state need an explicit userData.threefold.id' });

    const node = {
      id,
      name: obj.name || undefined,
      type: obj.type,
      parent: parentId,
      matrix: arr(obj.matrix),
      world: arr(obj.matrixWorld),
      zone,
      motion: independent ? 'independent' : 'static',
      // independent only to keep a translated shader's object space: still part of its parent's bounds
      object_space: (objectSpace && parentId && meta.motion !== 'independent' && !(behaviour || animated.has(obj) || bones.has(obj) || meta.audio || meta.viewmodel)) || undefined,
      group: null, // motion group (filled below)
    };
    for (const w of meta.contract?.warnings || []) diagnostics.push({ level: 'warning', code: 'contract', node: where, message: w });
    if (meta.viewmodel) node.viewmodel = { fov: meta.viewmodel.fov ?? null, near: meta.viewmodel.near ?? 0.01 };
    if (inherited.viewmodel || meta.viewmodel) node.in_viewmodel = inherited.viewmodel || id;
    for (const k of ['collision', 'script', 'props', 'interaction', 'container', 'collectible', 'inspectable', 'lock', 'power', 'persistent', 'anchors', 'acoustics', 'audio', 'custom', 'contract', 'visual', 'spawnable']) {
      if (meta[k] !== undefined) node[k] = meta[k];
    }
    if (meta.zone) {
      ir.zones[meta.zone] = ir.zones[meta.zone] || { id: meta.zone, root: id };
      if (meta.acoustics) ir.zones[meta.zone].acoustics = meta.acoustics;
    }
    node.group = independent ? id : inherited.group;
    // Keep parents before their synthetic children. Consumers use nodes[0]
    // as the world even when the entire source is one InstancedMesh.
    ir.nodes.push(node);

    if (obj.isMesh) {
      // morph targets: deltas in the geometry (morph_position/morph_normal), weights here;
      // the vertex shader blends them (threefold.vp, threefold_skinned.vp)
      const morphs = obj.geometry?.morphAttributes?.position?.length || 0;
      if (morphs && obj.isInstancedMesh) diagnostics.push({ level: 'warning', code: 'morph-targets', node: where, message: 'morph targets on an InstancedMesh are not translated; the base shape is drawn' });
      else if (morphs > MAX_MORPHS) diagnostics.push({ level: 'error', code: 'morph-targets', node: where, message: `${morphs} morph targets; at most ${MAX_MORPHS} per mesh` });
      else if (morphs) {
        const names = new Array(morphs).fill(null);
        for (const [k, i] of Object.entries(obj.morphTargetDictionary || {})) if (i < morphs) names[i] = k;
        node.morph = { targets: morphs, names, weights: Array.from({ length: morphs }, (_, i) => round(obj.morphTargetInfluences?.[i] ?? 0)) };
      }
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      const ids = mats.map((m) => materialId(m, where, obj));
      const modes = ids.map((m) => ir.materials[m].uv);
      const uvMode = (raw?.uv) || (modes.includes('world') ? 'world' : modes.includes('box') ? 'box' : 'keep');
      const ws = new THREE.Vector3(); obj.matrixWorld.decompose(new THREE.Vector3(), new THREE.Quaternion(), ws);
      const range = obj.geometry.drawRange;
      const partial = range.start || range.count < (obj.geometry.index ?? obj.geometry.attributes.position)?.count;
      if (obj.isInstancedMesh) {
        node.instances = obj.count;
        node.instanceColors = !!obj.instanceColor;
        node.instanceMode = meta.instances ?? 'auto';
      } else if (autoInstance !== undefined) node.autoInstance = autoInstance;
      if (obj.isInstancedMesh || autoInstance !== false) {
        if (mats.some(m => m?.transparent)) node.instanceFallback = 'transparent material';
        else if (mats.some(m => ![THREE.NormalBlending, THREE.NoBlending].includes(m.blending))) node.instanceFallback = 'custom blending';
        else if (obj.customDepthMaterial || obj.customDistanceMaterial) node.instanceFallback = 'custom depth or distance material';
        else if (mats.some(m => m.displacementMap)) node.instanceFallback = 'displacement map';
        else if (partial) node.instanceFallback = 'partial draw range';
      }
      // displacementMap: the vertices move along their normals (once per geometry and material)
      let geom = shaderInstanced ? expandInstances(obj, (message) => diagnostics.push({ level: 'warning', code: 'instancing', node: where, message })) : obj.geometry;
      const dmat = mats.find((m) => displaced.has(m));
      if (dmat) {
        const key = `${geom.uuid}|${dmat.uuid}`;
        if (!displaced.has(key)) {
          const d = displaced.get(dmat);
          const res = displaceGeometry(geom, d.img, { scale: d.scale, bias: d.bias, uvTransform: d.uv_transform, wrap: d.wrap });
          if (res.error) diagnostics.push({ level: 'warning', code: 'texture', node: where, message: `displacementMap: ${res.error}; not displaced` });
          displaced.set(key, res.error ? geom : res.geometry);
        }
        geom = displaced.get(key);
        if (mats.filter((m) => displaced.has(m)).length > 1) diagnostics.push({ level: 'warning', code: 'texture', node: where, message: 'several materials of this mesh have displacement maps; the first displaces the whole mesh' });
      }
      if (obj.isInstancedMesh && !shaderInstanced) {
        const gid = geometryId(geom, where, uvMode, ws, obj.matrixWorld,
          partial ? { ...range, grouped: Array.isArray(obj.material) } : undefined);
        const tint = obj.instanceColor ? new THREE.Color() : null;
        for (let i = 0; gid && i < obj.count; i++) {
          const m = new THREE.Matrix4(); obj.getMatrixAt(i, m);
          const w = obj.matrixWorld.clone().multiply(m);
          const inst = { id: uniqueId(`${id}_${i}`), type: 'InstancedMesh.instance', parent: id, matrix: arr(m), world: arr(w), zone, motion: 'static', group: node.group, mesh: { geometry: gid, materials: ids } };
          if (tint) {
            obj.getColorAt(i, tint);
            inst.mesh.instance_color = srgb(tint);
          }
          if (!inst.matrix.every(Number.isFinite) || (tint && !inst.mesh.instance_color.every(Number.isFinite)))
            diagnostics.push({ level: 'error', code: 'instancing', node: where, message: 'invalid matrix or color at instance ' + i });
          inst.cast_shadow = visitingPass === null && !node.in_viewmodel && (raw?.shadow ?? inherited.shadow) !== false;
          if (visitingPass !== null) inst.pass = visitingPass;
          if (node.in_viewmodel) inst.in_viewmodel = node.in_viewmodel;
          ir.nodes.push(inst);
        }
      } else {
        const gid = geometryId(geom, where, uvMode, ws, obj.matrixWorld,
          partial && !shaderInstanced ? { ...range, grouped: Array.isArray(obj.material) } : undefined);
        if (gid) node.mesh = { geometry: gid, materials: ids };
        if (obj.isSkinnedMesh && gid) skinned.push([node, obj]);
        // Three.js draws shadows with customDepthMaterial when there is one (else its default
        // depth material: the mesh's positions, whatever its own shader does to them)
        const dm = obj.customDepthMaterial ?? (obj.isSkinnedMesh && obj.geometry.attributes.skinIndex && mats.some((m) => m.isShaderMaterial) ? skinDepth(mats[0]) : null);
        if (dm && gid) {
          if (dm.isShaderMaterial) node.mesh.depth_material = materialId(dm, where, obj);
          else if (!dm.isMeshDepthMaterial || dm.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile || dm.displacementMap || dm.alphaMap || dm.map)
            diagnostics.push({ level: 'warning', code: 'shader', node: where, message: `customDepthMaterial ${dm.type}: only a ShaderMaterial is translated; the shadow uses the mesh's positions` });
        }
        if (obj.customDistanceMaterial) diagnostics.push({ level: 'warning', code: 'shader', node: where, message: 'customDistanceMaterial is ignored (no point-light shadow maps)' });
      }
      // ThreeFold: every mesh casts unless metadata (own or inherited) says shadow: false
      node.cast_shadow = !inherited.viewmodel && (raw?.shadow ?? inherited.shadow) !== false;   // a viewmodel casts no sun shadow
    }

    if (obj.isPoints || obj.isLine || obj.isSprite) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      if (mats.length > 1) diagnostics.push({ level: 'warning', code: 'material-groups', node: where, message: `${obj.type} with ${mats.length} materials: drawn with the first` });
      const matId = materialId(mats[0], where, obj);
      const m = ir.materials[matId];
      const want = obj.isSprite ? 'sprite' : obj.isPoints ? 'points' : 'lines';
      if (m.unlit?.kind !== want) diagnostics.push({ level: 'error', code: 'material-unsupported', node: where, material: matId, message: `${obj.type} needs a ${{ sprite: 'SpriteMaterial', points: 'PointsMaterial', lines: 'LineBasicMaterial' }[want]}, not ${m.source}` });
      else node.prim = { ...primIR(obj, want, m), material: matId };
    }

    if (obj.isLight) {
      const lmeta = meta.light || obj.userData?.threefold?.light || {};
      const L = { id, type: obj.type.replace('Light', '').toLowerCase(), color: srgb(obj.color), intensity: obj.intensity, node: id, zone, group: lmeta.group, dynamic: !!lmeta.dynamic, flashlight: !!lmeta.flashlight };
      if (obj.isPointLight || obj.isSpotLight) { L.range = obj.distance || 0; L.decay = obj.decay; }
      if (obj.isSpotLight) { L.angle = THREE.MathUtils.radToDeg(obj.angle); L.penumbra = obj.penumbra; }
      if (obj.isDirectionalLight || obj.isSpotLight) {
        const p = new THREE.Vector3().setFromMatrixPosition(obj.matrixWorld);
        const t = new THREE.Vector3().setFromMatrixPosition(obj.target.matrixWorld);
        L.direction = p.clone().sub(t).normalize().toArray().map((v) => round(v)); // direction TO the light
      }
      if (obj.isHemisphereLight) L.ground_color = srgb(obj.groundColor);
      // light probes: Three.js's L2 spherical harmonics (linear, intensity applied)
      if (obj.isLightProbe) {
        L.type = 'probe';
        L.sh = obj.sh.coefficients.flatMap((c) => [c.x, c.y, c.z]).map((v) => round(v * obj.intensity));
      }
      if (obj.isLightProbeGrid) {
        L.type = 'probe_grid';
        const data = obj.texture?.image?.data;
        if (!obj.getProbe || !data) {
          diagnostics.push({ level: 'error', code: 'light-probe-grid', node: where, message: 'LightProbeGrid without CPU data (Three.js\'s own grid bakes on the GPU with WebGPU): make it with probeGrid() and fill it with bakeProbes() from threefold/authoring' });
        } else {
          const r = obj.resolution;
          const probes = [];
          for (let iz = 0; iz < r.z; iz++) for (let iy = 0; iy < r.y; iy++) for (let ix = 0; ix < r.x; ix++) {
            for (const v of obj.getProbe(ix, iy, iz)) probes.push(round(v * obj.intensity));
          }
          if (probes.some((v) => !Number.isFinite(v))) diagnostics.push({ level: 'error', code: 'light-probe-grid', node: where, message: 'LightProbeGrid has non-finite coefficients' });
          // as WebGLRenderer: the grid's boundingBox as given (updateBoundingBox() uses its local position)
          L.grid = { min: obj.boundingBox.min.toArray().map((v) => round(v)), max: obj.boundingBox.max.toArray().map((v) => round(v)),
            resolution: [r.x, r.y, r.z], priority: obj.priority ?? 0, probes };
        }
      }
      L.position = new THREE.Vector3().setFromMatrixPosition(obj.matrixWorld).toArray().map((v) => round(v));
      // the sun casts shadows unless its metadata says shadow: false (Three.js
      // defaults castShadow to false); other lights cast none natively
      L.cast_shadow = obj.isDirectionalLight ? raw?.shadow !== false : !!obj.castShadow;
      ir.lights.push(L);
      if (obj.isRectAreaLight) diagnostics.push({ level: 'warning', code: 'light-approximated', node: where, message: 'RectAreaLight is approximated as a point light.' });
    }
    if (obj.isCamera && parentId) {
      const p = new THREE.Vector3().setFromMatrixPosition(obj.matrixWorld);
      const dir = new THREE.Vector3(0, 0, -1).transformDirection(obj.matrixWorld);
      ir.views[slug(obj.name || id)] = { eye: p.toArray().map((v) => round(v)), target: p.clone().add(dir).toArray().map((v) => round(v)), fov: obj.fov || 50 };
    }
    if (meta.audio) {
      const a = meta.audio;
      if (!/\.(wav|ogg)$/i.test(a.sound)) diagnostics.push({ level: 'error', code: 'audio', node: where, message: `sound ${a.sound}: only .wav (16-bit PCM) and .ogg (Vorbis) play in Defold` });
      else if (opts.checkFiles !== false && globalThis.process?.versions?.node && !fsExists(a.sound)) diagnostics.push({ level: 'error', code: 'audio', node: where, message: `sound file ${a.sound} not found` });
      ir.audio.push({ id, node: id, zone, position: new THREE.Vector3().setFromMatrixPosition(obj.matrixWorld).toArray().map((v) => round(v)),
        loop: false, gain: 1, autoplay: false, positional: true, ref_distance: 1, rolloff: 1, max_distance: a.radius ?? 10000, distance_model: 'inverse', ...a });
    }

    if (inherited.pass !== undefined && inherited.pass !== null) { node.pass = inherited.pass; node.cast_shadow = false; }
    nodeById.set(id, node);
    objId.set(obj, id); idObj.set(id, obj);
    for (const child of obj.children) {
      if (obj.isLight && child === obj.target) continue;
      // The neutral presentation floor belongs to the world. Exclude it
      // from the asset's interaction bounds and independently moving group.
      if (obj === root && child.isThreeFoldStage && parentId) {
        visit(child, parentId, inherited);
        continue;
      }
      visit(child, id, { zone, group: node.group, shadow: raw?.shadow ?? inherited.shadow, autoInstance, viewmodel: node.in_viewmodel, pass: inherited.pass });
    }
  }

  // declared passes (export passes): their targets, and what each texture of one is
  const passList = coveragePasses(opts.passes || []);
  const coverage = passList.some(p => p.depthFrom);
  const targetIdx = new Map();
  const targetOf = new Map();            // texture -> { target, attachment }
  const targetSize = (t) => {
    const s = t.userData?.threefold?.size;
    if (!s) return { fixed: [t.width, t.height] };
    return { share: [].concat(s.share).length === 1 ? [s.share, s.share].flat() : s.share, round: [].concat(s.round ?? 'floor').length === 1 ? [s.round ?? 'floor', s.round ?? 'floor'].flat() : s.round };
  };
  const PIXEL = { [THREE.HalfFloatType]: 'rgba16f', [THREE.FloatType]: 'rgba32f' };
  for (const p of passList) {
    const t = p.target;
    if (!t || targetIdx.has(t)) continue;
    if (!t.isRenderTarget && !t.isWebGLRenderTarget) { diagnostics.push({ level: 'error', code: 'pass', node: p.name, message: 'target must be a WebGLRenderTarget (or null for the screen)' }); continue; }
    const k = ir.targets.length;
    targetIdx.set(t, k);
    const textures = t.textures ?? [t.texture];
    textures.forEach((tex, i) => targetOf.set(tex, { target: k, attachment: i }));
    if (t.depthTexture) targetOf.set(t.depthTexture, { target: p.depthFrom ? targetIdx.get(p.depthFrom) : k, attachment: 'depth' });
    let samples = p.depthFrom ? 1 : t.samples ?? 0;
    if (!Number.isInteger(samples) || samples < 0 || samples > 0xffffffff) {
      diagnostics.push({ level: 'error', code: 'pass', node: p.name, message: `target ${k}: samples must be a nonnegative 32-bit integer` });
      samples = 0;
    } else if (samples > 1 && t.depthTexture) {
      // Metal rejects a multisampled shader-readable depth attachment. The
      // OpenGL adapter also resolves only colour. Preserve the depth reads.
      diagnostics.push({ level: 'warning', code: 'pass', node: p.name, message: `target ${k}: Defold cannot resolve a sampled depth texture with MSAA. Using one sample instead of ${samples}.` });
      samples = 1;
    }
    ir.targets.push({ name: slug(t.texture?.name || p.name || `target_${k}`).toLowerCase() || `target_${k}`, size: targetSize(t), samples: samples || 1,
      color: textures.map((tex) => ({ pixel: PIXEL[tex.type] || 'rgba8', filter: tex.minFilter === THREE.NearestFilter ? 'nearest' : 'linear' })),
      depth: p.depthFrom ? null : t.depthTexture ? { sampled: true, type: t.depthTexture.type === THREE.UnsignedShortType ? 16 : t.depthTexture.type === THREE.FloatType ? 32 : 24 } : t.depthBuffer ? { sampled: false, type: 24 } : null });
  }

  // The first motion group is the fixed Defold world. When the returned
  // object itself has gameplay or its own instance transforms, give it an
  // identity parent in the IR only, so the mesh can keep its transform.
  // Keep the real hierarchy and animation bindings rooted at the source.
  const rootMeta = root.userData?.threefold;
  if (root.visible && (root.isInstancedMesh || BEHAVIOUR_KEYS.some(k => rootMeta?.[k]))) {
    const world = new THREE.Group();
    world.name = 'threefold_world';
    const ids = new Set();
    root.traverse(o => { if (o.userData?.threefold?.id) ids.add(slug(o.userData.threefold.id)); });
    while (ids.has(world.name)) world.name += '_0';
    visit(world, null, { zone: null, group: null });
    visit(root, world.name, { zone: null, group: world.name });
  } else visit(root, null, { zone: null, group: null });

  // each declared pass: its scene's objects (or a full-screen quad for a material) as nodes of
  // that pass, its camera's matrices, its target, what it clears
  passList.forEach((p, i) => {
    const name = slug(p.name || `pass_${i}`).toLowerCase();
    const entry = { name, target: p.target ? targetIdx.get(p.target) ?? null : null, once: !!p.once,
      clear: { color: p.clear?.color ? [...p.clear.color] : null, depth: p.clear?.depth !== false } };
    if (p.scene === 'main' || (!p.scene && !p.material)) entry.scene = 'main';
    else {
      let obj = p.scene;
      if (p.material) {
        // a full-screen pass, as Three.js draws one: a 2x2 plane its vertex shader places
        obj = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), p.material);
        obj.frustumCulled = false; entry.quad = true;
      }
      obj.name = obj.name || `pass_${name}`;
      obj.updateMatrixWorld(true);
      visitingPass = i;
      visit(obj, null, { zone: null, group: null, pass: i });
      visitingPass = null;
      entry.scene = 'own';
    }
    if (p.camera === 'main' || entry.scene === 'main' || (!p.camera && !entry.quad)) entry.camera = 'main';
    else if (entry.quad) entry.camera = 'quad';
    else {
      p.camera.updateMatrixWorld();
      entry.camera = { view: arr(p.camera.matrixWorldInverse), projection: arr(p.camera.projectionMatrix) };
    }
    if (p.sampleOffset) entry.sampleOffset = p.sampleOffset;
    ir.passes.push(entry);
  });
  // a target with a depth attachment whose colour nothing reads (a shadow map) keeps depth only
  for (const [tex, ref] of targetOf) if (ref.attachment !== 'depth' && ref.read) ir.targets[ref.target].color_read = true;
  for (const t of ir.targets) { if (t.depth && !t.color_read && t.color.length) t.color = []; delete t.color_read; }
  if (passList.length && !passList.some((p) => p.scene === 'main' || (!p.scene && !p.material))) diagnostics.push({ level: 'warning', code: 'pass', node: 'passes', message: 'no pass draws the main scene' });
  if (passList.length && passList.at(-1).target) diagnostics.push({ level: 'error', code: 'pass', node: 'passes', message: 'the last pass must draw to the screen (target: null)' });

  // skins: per bone, the constant part of its skinning matrix (boneInverse x bindMatrix);
  // the runtime multiplies each bone's world transform in front of it every frame
  for (const [node, obj] of skinned) {
    const sk = obj.skeleton;
    if (!ir.geometries[node.mesh.geometry].attributes.skin_index) { diagnostics.push({ level: 'warning', code: 'skinning', node: node.id, message: 'SkinnedMesh without skinIndex/skinWeight attributes: drawn in its bind pose' }); continue; }
    if (sk.bones.length > MAX_BONES) { diagnostics.push({ level: 'error', code: 'skinning', node: node.id, message: `${sk.bones.length} bones; at most ${MAX_BONES} per skinned mesh` }); continue; }
    const missing = sk.bones.filter((b) => !objId.has(b));
    if (missing.length) { diagnostics.push({ level: 'error', code: 'skinning', node: node.id, message: `bones outside the scene: ${missing.map((b) => b.name).join(', ')}` }); continue; }
    node.skin = {
      bones: sk.bones.map((b) => objId.get(b)),
      bind: sk.boneInverses.map((inv) => arr(inv.clone().multiply(obj.bindMatrix))),
      // detached: the mesh's own transform (and the inverse bind matrix) apply too
      detached: obj.bindMode === 'detached' ? arr(obj.matrixWorld.clone().multiply(obj.bindMatrixInverse)) : undefined,
    };
  }

  // sampled clips, relative to each animated object's parent game object
  const groupObj = (nodeId) => { const n = nodeById.get(nodeId); const parent = n?.parent && nodeById.get(n.parent); return parent ? idObj.get(parent.group) : null; };
  ir.animations = sampleClips(root, clips, animated, objId, groupObj, { morphs: morphMeshes(root, clips) });
  const autoplay = opts.autoplay ?? root.userData?.threefold?.autoplay ?? [];
  ir.autoplay = (Array.isArray(autoplay) ? autoplay : [autoplay]).map((a) => (typeof a === 'string' ? { clip: a, loop: true } : a));
  for (const a of ir.autoplay) if (!ir.animations.some((c) => c.name === a.clip)) diagnostics.push({ level: 'error', code: 'animation', node: a.clip, message: `autoplay: no clip named '${a.clip}' (clips: ${ir.animations.map((c) => c.name).join(', ') || 'none'})` });

  for (const [k, v] of Object.entries(opts.views || {})) ir.views[k] = v;
  if (opts.scene?.player) ir.player = opts.scene.player;
  for (const e of opts.scene?.audio || []) ir.audio.push(e);
  return ir;
}

/** Count errors and warnings. */
export function summarize(ir) {
  const errors = ir.diagnostics.filter((d) => d.level === 'error');
  const warnings = ir.diagnostics.filter((d) => d.level === 'warning');
  return { errors, warnings };
}
