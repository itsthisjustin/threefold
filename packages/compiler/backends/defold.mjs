// Defold backend ("native mesh" backend).
//
// Writes a compiled scene into a Defold project:
//   main/render/<batch>.buffer + .mesh      one mesh component per batch
//   main/preview.collection                 one game object per motion group
//                                           (hierarchy kept), mesh components,
//                                           collision objects
//   main/generated/scene.lua                materials, lighting, views,
//                                           objects (runtime metadata), player
//   main/generated/sources.json             batch/body -> source object ids
//
// Why .buffer/.mesh rather than .glb + .model: a Defold model shares shader
// constants across its materials (verified), it flattens glTF hierarchy, and
// .buffer streams allow custom vertex attributes (baked light, tints) later.
// Compatible InstancedMeshes use a single-primitive .glb and shared .model instead.

import { createHash } from 'node:crypto';
import { instanceGLB, instanceMaterial, litModelMaterial } from './defold_instances.mjs';
import { TONE_MAPPINGS } from '../lighting.mjs';

import { encodePNG } from '../../scene/textures.mjs';
import { samplerFilters, shaderFileName, shaderMaterialText, shaderMeshData, shaderWarnings } from './defold_shader.mjs';
import * as THREE from 'three';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../../..');
// Surface sampler names tex0..tex5 in threefold.fp. Deforming meshes also reserve unit 1 for morph_data.
const SLOTS = [['albedo', 'white'], ['normal', 'flat_normal'], ['orm', 'white'], ['emissive', 'white'], ['light', 'white'], ['env', 'white']];
// 8x8 neutral textures for unused sampler slots: white, and a flat tangent-space normal (0, 0, 1)
const FILLERS = Object.fromEntries([['white', [255, 255, 255]], ['flat_normal', [128, 128, 255]]].map(([name, rgb]) => {
  const data = new Uint8Array(8 * 8 * 4);
  for (let i = 0; i < 64; i++) data.set([...rgb, 255], i * 4);
  return [name, { width: 8, height: 8, data }];
}));
const RESERVED = new Set(['preview', 'player', 'camera']);

const f6 = (v) => (Number.isFinite(v) ? +v.toFixed(6) : 0);

// A valid JavaScript property name (for example a route's `end`) can be
// reserved in Lua. Quote it as a table key everywhere we serialize data.
const luaKeywords = new Set('and break do else elseif end false for function goto if in local nil not or repeat return then true until while'.split(' '));
function luaString(text) {
  // Lua 5.1 accepts decimal byte escapes, not JSON's Unicode escapes.
  const escaped = text.replace(/["\\\x00-\x1f]/g, c =>
    c === '"' || c === '\\' ? '\\' + c : '\\' + String(c.charCodeAt(0)).padStart(3, '0'));
  return '"' + escaped + '"';
}
function luaKey(k) {
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(k) && !luaKeywords.has(k) ? k : '[' + luaString(k) + ']';
}

function luaLiteral(v, ind = '') {
  if (v === null || v === undefined) return 'nil';
  if (typeof v === 'boolean') return String(v);
  if (typeof v === 'number') return Number.isFinite(v) ? String(f6(v)) : '0';
  if (typeof v === 'string') return luaString(v);
  const next = ind + '  ';
  if (Array.isArray(v)) {
    if (v.every((x) => typeof x === 'number')) return `{ ${v.map((x) => luaLiteral(x)).join(', ')} }`;
    return `{\n${v.map((x) => next + luaLiteral(x, next)).join(',\n')}\n${ind}}`;
  }
  const keys = Object.keys(v).filter((k) => v[k] !== undefined).sort();
  if (!keys.length) return '{}';
  return `{\n${keys.map((k) => `${next}${luaKey(k)} = ${luaLiteral(v[k], next)}`).join(',\n')}\n${ind}}`;
}

// The declared passes for the render script: targets (sizes, attachments) and, per pass, its
// camera, target, clears, the target textures its materials sample (bound by sampler name),
// and the polygon offset of its depth materials.
export function passesData(ir, batches, warnings) {
  if (!ir.passes?.length) return { targets: [], passes: [] };
  const inputs = (pick) => {
    const seen = new Map();
    for (const b of batches) {
      if (!pick(b)) continue;
      for (const smp of ir.materials[b.material]?.shader?.samplers || []) {
        if (!smp.target) continue;
        const v = { sampler: smp.name, target: smp.target.target + 1, attachment: smp.target.attachment === 'depth' ? 'depth' : `color${smp.target.attachment}` };
        const prev = seen.get(smp.name);
        if (prev && (prev.target !== v.target || prev.attachment !== v.attachment)) warnings.push(`passes: sampler ${smp.name} reads two different targets in one pass; the first is bound`);
        else seen.set(smp.name, v);
      }
    }
    return [...seen.values()];
  };
  const passes = ir.passes.map((p, i) => {
    const mine = (b) => (p.scene === 'main' ? b.pass === undefined : b.pass === i);
    const own = batches.filter((b) => b.pass === i);
    const quadState = p.quad && own.length === 1 ? ir.materials[own[0].material]?.shader?.state : undefined;
    const offset = own.map((b) => ir.materials[b.material]?.shader?.state.polygon_offset).find(Boolean);
    const t = p.target !== null ? ir.targets[p.target] : null;
    // Three.js counts polygon offset units in steps of the target's depth format; Defold's depth buffer is 24-bit
    const units = offset ? offset[1] * 2 ** (24 - (t?.depth?.type === 16 ? 16 : 24)) : undefined;
    const cam = typeof p.camera === 'object' ? { view: p.camera.view, projection: p.camera.projection } : p.camera;
    return { name: p.name, kind: p.scene === 'main' ? 'main' : p.quad ? 'quad' : 'scene', camera: cam, target: p.target !== null ? p.target + 1 : undefined,
      opaque_quad_side: quadState?.blending === 'none' ? quadState.side : undefined,
      once: p.once || undefined, sample_offset: p.sampleOffset, clear_color: p.clear.color || undefined, clear_depth: p.clear.depth, inputs: inputs(mine),
      polygon_offset: offset ? { factor: offset[0], units } : undefined };
  });
  const targets = ir.targets.map((t) => ({ name: t.name, sample_count: t.samples > 1 ? t.samples : undefined, fixed: t.size.fixed, share: t.size.share, round: t.size.round, color: t.color, depth: t.depth || undefined }));
  return { targets, passes };
}

// Use the positions of the actual emitted triangles in component space.
// Defold transforms the box with its game object, including rigid animation.
function meshBounds(b) {
  if (b.skin || b.morph || b.instances || !b.positions.length) return;
  const p = b.positions;
  const bounds = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i += 3) {
    for (let axis = 0; axis < 3; axis++) {
      const v = p[i + axis];
      bounds[axis] = Math.min(bounds[axis], v);
      bounds[axis + 3] = Math.max(bounds[axis + 3], v);
    }
  }
  return bounds.map(f6);
}

function bufferJSON(b, uvSwap) {
  const n = b.positions.length / 3;
  const s = (arr, k, map) => {
    const parts = new Array(n * k);
    for (let i = 0; i < n * k; i++) parts[i] = f6(map ? map(i) : arr[i]);
    return parts.join(',');
  };
  const uv = uvSwap ? (i) => b.uvs[i ^ 1] : null;
  return `[\n{ "name": "position", "type": "float32", "count": 3, "data": [${s(b.positions, 3)}] },\n` +
    `{ "name": "normal", "type": "float32", "count": 3, "data": [${s(b.normals, 3)}] },\n` +
    `{ "name": "texcoord0", "type": "float32", "count": 2, "data": [${uv ? s(b.uvs, 2, uv) : s(b.uvs, 2)}] },\n` +
    `{ "name": "color", "type": "float32", "count": 4, "data": [${s(b.colors, 4)}] },\n` +
    // baked local AO (1 = open); always present: a missing attribute would read 0
    `{ "name": "ao", "type": "float32", "count": 1, "data": [${b.ao ? s(b.ao, 1) : Array(n).fill('1').join(',')}] }` +
    // every lit vertex program reads texcoord1 (a light map on uv1), and Metal refuses a
    // pipeline whose vertex buffer lacks an attribute the shader declares: always written
    `,\n{ "name": "texcoord1", "type": "float32", "count": 2, "data": [${b.uv1 ? s(b.uv1, 2) : Array(n * 2).fill('0').join(',')}] }` +
    // the skinned vertex programs read morph_vertex too (morph before skinning): Metal needs the stream
    (b.morph_vertex || b.skin ? `,\n{ "name": "morph_vertex", "type": "float32", "count": 1, "data": [${b.morph_vertex ? s(b.morph_vertex, 1) : Array(n).fill('0').join(',')}] }` : '') +
    (b.skin ? `,\n{ "name": "skin_index", "type": "float32", "count": 4, "data": [${s(b.skin_index, 4)}] },\n{ "name": "skin_weight", "type": "float32", "count": 4, "data": [${s(b.skin_weight, 4)}] }` : '') +
    // a translated ShaderMaterial's own attributes (streams named as in the shader)
    (b.custom ? Object.entries(b.custom).map(([k, c]) => `,\n{ "name": ${JSON.stringify(k)}, "type": "float32", "count": ${c.size}, "data": [${s(c.data, c.size)}] }`).join('') : '') + '\n]\n';
}

/**
 * A mesh's morph deltas as an RGBA8 image the vertex shader decodes
 * (threefold_morph.glsl): 16-bit fixed point in [-range, range], two texels
 * per vector, position deltas (vertex-major, then target) then normal deltas.
 */
export function morphImage(m) {
  const vectors = m.targets * m.vertices;
  const parts = [m.position, m.normal].filter(Boolean);
  const texels = vectors * 2 * parts.length;
  // power-of-two sizes: Defold's texture build resizes others (mipmaps), which would blend the data
  const pot = (n) => 2 ** Math.ceil(Math.log2(Math.max(1, n)));
  const width = Math.min(2048, pot(texels));
  const height = pot(Math.ceil(texels / width));
  const data = new Uint8Array(width * height * 4);
  const ranges = parts.map((a) => Math.max(1e-6, a.reduce((mx, v) => Math.max(mx, Math.abs(v)), 0)));
  parts.forEach((a, pi) => {
    const R = ranges[pi], base = pi * vectors * 2;
    for (let k = 0; k < vectors; k++) for (let c = 0; c < 3; c++) {
      const q = Math.max(0, Math.min(65535, Math.round((a[k * 3 + c] / R * 0.5 + 0.5) * 65535)));
      const byte = ((base + k * 2) * 4) + c * 2;   // x: RG, y: BA of the first texel, z: RG of the second
      data[byte] = q >> 8; data[byte + 1] = q & 255;
    }
  });
  // Defold uploads an image bottom row first: texel row y is image row height - 1 - y
  const flipped = new Uint8Array(data.length), row = width * 4;
  for (let y = 0; y < height; y++) flipped.set(data.subarray(y * row, (y + 1) * row), (height - 1 - y) * row);
  return { width, height, data: flipped, position_range: ranges[0], normal_range: m.normal ? ranges[1] : 0 };
}

/**
 * Per skinned mesh: the game-object path from the top to every bone (the
 * runtime composes their local transforms, so the pose is this frame's), and
 * the bone's constant matrix boneInverse x bindMatrix, as 12 row-major numbers.
 */
function skinsFor(ir, groups, goId) {
  const out = {};
  for (const n of ir.nodes) {
    if (!n.skin) continue;
    const chain = (id) => { const c = []; for (let g = groups.get(id); g; g = g.parent ? groups.get(g.parent) : null) c.unshift(goId.get(g.id)); return c; };
    const rows = (m) => [0, 1, 2].flatMap((r) => [0, 1, 2, 3].map((c) => m[c * 4 + r]));
    out[n.id] = {
      bones: n.skin.bones.map((b) => chain(b)),
      bind: n.skin.bind.map((m) => rows(m).map((v) => +v.toFixed(7)).join(' ')),
      detached: n.skin.detached ? rows(n.skin.detached).map((v) => +v.toFixed(7)).join(' ') : undefined,
    };
  }
  return out;
}

const q = (s) => JSON.stringify(s); // protobuf text strings use the same escaping

function collisionText(body) {
  const type = { static: 'COLLISION_OBJECT_TYPE_STATIC', kinematic: 'COLLISION_OBJECT_TYPE_KINEMATIC', trigger: 'COLLISION_OBJECT_TYPE_TRIGGER' }[body.type];
  let data = [];
  const shapes = body.shapes.map((s) => {
    const index = data.length;
    let st, vals;
    if (s.type === 'box') { st = 'TYPE_BOX'; vals = s.size.map((x) => x / 2); }
    else if (s.type === 'sphere') { st = 'TYPE_SPHERE'; vals = [s.radius]; }
    else { st = 'TYPE_CAPSULE'; vals = [s.radius, Math.max(0, (s.height || 0) - 2 * s.radius)]; }
    data.push(...vals);
    const [x, y, z] = s.position, [rx, ry, rz, rw] = s.rotation;
    return `  shapes {\n    shape_type: ${st}\n    position { x: ${f6(x)} y: ${f6(y)} z: ${f6(z)} }\n    rotation { x: ${f6(rx)} y: ${f6(ry)} z: ${f6(rz)} w: ${f6(rw)} }\n    index: ${index}\n    count: ${vals.length}\n  }\n`;
  }).join('');
  return `type: ${type}\nmass: 0.0\nfriction: 0.5\nrestitution: 0.0\ngroup: ${q(body.collision_group)}\n` +
    body.mask.map((m) => `mask: ${q(m)}\n`).join('') +
    `embedded_collision_shape {\n${shapes}${data.map((d) => `  data: ${f6(d)}\n`).join('')}}\n`;
}

/**
 * @param {object} compiled  result of compile()
 * @param {{ project: string, lighting?: object, views?: object, mode?: string, pngCompression?: number }} opts
 */
export function writeDefold(compiled, opts) {
  const { ir, groups, batches, bodies, objects } = compiled;
  // Bob decodes PNGs again when creating the final texture assets. Let
  // callers tune time spent compressing intermediate images without changing
  // the pixel data. Reject bad values before clearing any existing output.
  if (opts.pngCompression !== undefined && (!Number.isInteger(opts.pngCompression) || opts.pngCompression < 0 || opts.pngCompression > 9))
    throw new RangeError('pngCompression must be an integer from 0 to 9');
  const { toneMapping = TONE_MAPPINGS[0] } = opts.lighting ?? {};
  if (!TONE_MAPPINGS.includes(toneMapping)) throw new RangeError('Unknown lighting.toneMapping');
  const P = opts.project;
  const warnings = [];
  const rm = (d) => fs.rmSync(path.join(P, d), { recursive: true, force: true });
  rm('main/render'); rm('main/generated'); rm('main/textures'); rm('main/materials'); rm('main/shaders'); rm('main/sounds');
  for (const d of ['main/render', 'main/generated', 'main/materials', 'main/shaders', 'main/textures', 'main/sounds']) fs.mkdirSync(path.join(P, d), { recursive: true });
  // Never mutate the shared input template when switching between scenes.
  fs.writeFileSync(path.join(P, 'main/generated/game.input_binding'),
    compiled.bindings ?? fs.readFileSync(new URL('../../../preview/input/game.input_binding', import.meta.url)));
  for (const f of ['materials/threefold.material', 'materials/threefold_noshadow.material', 'materials/threefold_viewmodel.material', 'materials/threefold_transparent.material', 'materials/threefold_shadow.material', 'shaders/threefold_wind.glsl', 'shaders/threefold.vp', 'shaders/threefold.fp', 'shaders/threefold_shadow.vp', 'shaders/threefold_shadow.fp',
    'materials/threefold_skinned.material', 'materials/threefold_skinned_shadow.material', 'shaders/threefold_skinned.vp', 'shaders/threefold_skinned_shadow.vp',
    'materials/threefold_morph.material', 'materials/threefold_morph_shadow.material', 'shaders/threefold_morph.vp', 'shaders/threefold_morph_shadow.vp', 'shaders/threefold_morph.glsl',
    'materials/threefold_unlit.material', 'materials/threefold_unlit_transparent.material', 'shaders/threefold_unlit.vp', 'shaders/threefold_unlit.fp']) {
    fs.copyFileSync(path.join(ROOT, 'main', f), path.join(P, 'main', f));
  }

  const color = 'main/shaders/threefold_color.glsl';
  fs.writeFileSync(path.join(P, color), (toneMapping === 'legacy' ? '#define THREEFOLD_LEGACY_COLOR 1\n' : '') +
    fs.readFileSync(path.join(ROOT, color), 'utf8'));
  const litTemplate = fs.readFileSync(path.join(P, 'main/materials/threefold.material'), 'utf8');
  const depthTemplate = fs.readFileSync(path.join(P, 'main/materials/threefold_shadow.material'), 'utf8');
  for (const suffix of ['.vp', '.fp', '_shadow.vp']) {
    const code = fs.readFileSync(path.join(P, 'main/shaders/threefold' + suffix), 'utf8');
    fs.writeFileSync(path.join(P, 'main/shaders/threefold_instanced' + suffix),
      code.replace('#version 140', '#version 140\n#define THREEFOLD_INSTANCED 1'));
  }
  fs.writeFileSync(path.join(P, 'main/materials/threefold_instanced_shadow.material'),
    instanceMaterial(depthTemplate, 'model_instanced', true));

  // Keep two-sided opaque geometry in distinct predicates. Drawing a second
  // reversed copy of every fern would also duplicate the vertex buffers.
  // Reuse the lit declarations, changing only the resource identity and tag.
  const variants = new Set();
  function twoSidedMaterial(casts, pass = '') {
    const suffix = pass + (casts ? '_double' : '_double_noshadow');
    const name = 'threefold' + suffix;
    const output = '/main/materials/' + name + '.material';
    if (!variants.has(name)) {
      const template = fs.readFileSync(path.join(P, 'main/materials/threefold' + pass + '.material'), 'utf8');
      const tag = 'model' + suffix;
      const variant = template.replace('name: "threefold' + pass + '"', 'name: "' + name + '"')
        .replace('tags: "model' + pass + '"', 'tags: "' + tag + '"');
      if (!variant.includes('tags: "' + tag + '"')) throw Error('Missing model tag in ThreeFold material');
      fs.writeFileSync(path.join(P, output), variant);
      variants.add(name);
    }
    return output;
  }

  function modelMaterial(casts, double, mat) {
    const suffix = (double ? '_double' : '') + (casts ? '' : '_noshadow');
    // Noncasters can reuse the existing color-only predicates.
    const tag = (casts ? 'model_instanced' : 'model') + suffix;
    const source = litModelMaterial(litTemplate, tag, mat, opts.lighting);
    const name = 'threefold_instanced' + suffix + '_' + createHash('sha256').update(source).digest('hex').slice(0, 12);
    const output = '/main/materials/' + name + '.material';
    if (!variants.has(name)) {
      fs.writeFileSync(path.join(P, output), source);
      variants.add(name);
    }
    return output;
  }

  // The sampler is part of a material in Defold. Preserve the template's
  // render tags and shaders, sharing variants regardless of image identity.
  function withSampling(base, sampling) {
    if (!sampling) return base;
    const filters = new Map();
    let name = path.basename(base, '.material');
    const code = mode => mode === 'nearest' ? 'n' : 'l';
    for (const [index, [slot]] of SLOTS.entries()) {
      const mode = sampling[slot];
      if (!mode) continue;
      filters.set('tex' + index, samplerFilters(mode));
      name += '_' + index + code(mode.min_filter) + (mode.mipmaps ? code(mode.mip_filter) : '0') + code(mode.filter);
    }
    const output = '/main/materials/' + name + '.material';
    if (variants.has(name)) return output;
    const template = fs.readFileSync(path.join(P, base), 'utf8');
    const variant = template.replace(/^name: "[^"]+"/m, 'name: "' + name + '"')
      .replace(/samplers\s*\{\s*name:\s*"(tex\d+)"[^}]*\}/g, (block, key) => {
        const f = filters.get(key);
        if (!f) return block;
        filters.delete(key);
        return block.replace(/filter_min: \w+/, 'filter_min: ' + f.min)
          .replace(/filter_mag: \w+/, 'filter_mag: ' + f.mag)
          .replace(/ *max_anisotropy: [\d.]+\n/, '');
      });
    if (filters.size) throw Error('Missing sampler in ' + base + ': ' + [...filters.keys()].join(', '));
    fs.writeFileSync(path.join(P, output), variant);
    variants.add(name);
    return output;
  }

  // --- materials, from the IR
  const copied = new Set();
  const copyTex = (file, name, png) => {
    const dst = `/main/textures/${name}.png`;
    if (!copied.has(dst)) {
      if (png) fs.writeFileSync(path.join(P, dst), encodePNG(png, opts.pngCompression));
      else fs.copyFileSync(file, path.join(P, dst));
      copied.add(dst);
    }
    return dst;
  };
  const filler = (slot) => {
    const name = SLOTS.find((s) => s[0] === slot)[1];
    return copyTex(null, `filler_${name}`, FILLERS[name]);
  };

  const matParams = {};
  for (const [id, m] of Object.entries(ir.materials)) {
    // textures authored on the Three.js material (exported by normalize as RGBA8)
    const maps = {};
    for (const [slot, texId] of Object.entries(m.maps || {})) {
      const t = ir.textures?.[texId];
      if (!t) { warnings.push(`${id}: ${slot} texture ${texId} missing from the IR; ignored`); continue; }
      maps[slot] = { png: t, name: texId };
    }
    const p = { id, blend: !!m.blend, base_color: m.base_color, alpha: m.opacity, roughness: m.roughness, metallic: m.metalness, emissive: m.emissive, maps, texture_scale: 1, normal_strength: m.normal_strength ?? 1, uv_swap: false, alpha_test: m.alpha_test };
    matParams[id] = p;
  }

  // --- game objects: one per motion group
  const goId = new Map();
  const used = new Set(RESERVED);
  for (const g of groups.values()) {
    let id = g.id.replace(/[^A-Za-z0-9_-]/g, '_'), n = 2;
    while (used.has(id)) id = `${g.id}_${n++}`;
    used.add(id); goId.set(g.id, id);
  }
  const rootGroup = ir.nodes[0].id;
  const zoneGo = new Map();
  const comps = new Map([...groups.keys()].map((k) => [k, { components: [], embedded: [] }]));
  const meshes = [];
  const instanceSets = [];
  const shapes = new Map();
  const shaderMeshes = [];          // translated ShaderMaterials: not in `meshes` (no ThreeFold constants)
  const shaderFiles = new Set();
  const nodeById = new Map(ir.nodes.map((n) => [n.id, n]));
  const sources = { batches: {}, bodies: {} };

  for (const b of batches) {
    const mp = matParams[b.material];
    let holder = b.group;
    if (b.group === rootGroup && b.zone) {
      // static world geometry: one game object per zone
      if (!zoneGo.has(b.zone)) {
        let id = `zone_${b.zone}`.replace(/[^A-Za-z0-9_-]/g, '_');
        while (used.has(id)) id += '_';
        used.add(id); zoneGo.set(b.zone, id); comps.set(`zone:${b.zone}`, { components: [], embedded: [] });
      }
      holder = `zone:${b.zone}`;
    }
    // a translated ShaderMaterial (roadmap R1): its own programs and material
    const shader = ir.materials[b.material]?.shader;
    if (shader) {
      const name = b.id, base = shaderFileName(b.material), cast = !!b.cast_shadow && !b.depth;
      fs.writeFileSync(path.join(P, `main/render/${name}.buffer`), bufferJSON(b, false));
      if (!shaderFiles.has(base)) {
        fs.writeFileSync(path.join(P, `main/shaders/${base}.vp`), shader.vertex);
        fs.writeFileSync(path.join(P, `main/shaders/${base}.fp`), shader.fragment);
        shaderFiles.add(base);
      }
      const matFile = `/main/materials/${base}${b.depth ? '_depth' : cast ? '_cast' : ''}.material`;
      if (!shaderFiles.has(matFile)) { fs.writeFileSync(path.join(P, matFile), shaderMaterialText(b.material, shader, cast, b.depth)); shaderFiles.add(matFile); }
      const textures = shader.samplers.map((smp) => (smp.texture && ir.textures[smp.texture] ? copyTex(null, smp.texture, ir.textures[smp.texture]) : filler('albedo')));
      fs.writeFileSync(path.join(P, `main/render/${name}.mesh`), `material: ${q(matFile)}\nvertices: ${q(`/main/render/${name}.buffer`)}\n${textures.map((t) => `textures: ${q(t)}\n`).join('')}position_stream: "position"\nnormal_stream: "normal"\n`);
      const c = comps.get(holder);
      const comp = `mesh_${c.components.length}`;
      c.components.push(`components {\n  id: ${q(comp)}\n  component: ${q(`/main/render/${name}.mesh`)}\n}\n`);
      const go = holder.startsWith('zone:') ? zoneGo.get(b.zone) : goId.get(b.group);
      // the object it belongs to: above any game objects made only to keep the shader's object space
      let owner = b.group;
      for (let n = nodeById.get(owner); n?.object_space && n.parent; n = nodeById.get(owner)) owner = nodeById.get(n.parent).group;
      // skinned: threefold.runtime.skin sets its bones (only a program that reads them declares the constant)
      const skin = b.skin && shader.constants?.vertex?.includes('bones') ? b.skin : undefined;
      if (b.skin && !skin) warnings.push(`${b.skin}: material ${b.material} on a SkinnedMesh doesn't include the skinning chunks; drawn in its bind pose, as in Three.js`);
      shaderMeshes.push({ go, owner: owner !== b.group ? goId.get(owner) : undefined, component: comp, batch: name, material: b.material, uniforms: shaderMeshData(shader), skin });
      warnings.push(...shaderWarnings(b.material, shader, b, ir.passes?.[shader.pass]?.quad));
      sources.batches[name] = { go, component: comp, material: b.material, shader: true, zone: b.zone, triangles: b.triangles, sources: b.sources };
      continue;
    }
    const resolved = SLOTS.map(([slot]) => mp.maps?.[slot]);
    const last = resolved.reduce((acc, r, i) => (r ? i + 1 : acc), 0);
    // Unbound samplers default to unit 0. Keep that unit off the previous
    // frame's color target, even on meshes with no authored textures.
    const textures = [];
    for (let i = 0; i < Math.max(1, last); i++) textures.push(resolved[i] ? copyTex(resolved[i].file, resolved[i].name, resolved[i].png) : filler(SLOTS[i][0]));
    // A shadow override uses the mesh's textures by index. Defold compacts
    // unused samplers, so both passes start with tex0 and morph_data. Keep
    // normal/ORM/etc. after that pair even on a skin without morph targets.
    let morph;
    if (b.morph) {
      const img = morphImage(b.morph);
      textures.splice(1, 0, copyTex(null, `morph_${b.morph.node.replace(/[^A-Za-z0-9_]/g, '_')}`, img));
      morph = { node: b.morph.node, name: ir.nodes.find((x) => x.id === b.morph.node)?.name, targets: b.morph.targets, vertices: b.morph.vertices, width: img.width, normals: !!b.morph.normal,
        scale: [img.position_range, img.normal_range], names: b.morph.names.map((n) => n ?? ''), weights: b.morph.weights };
    } else if (b.skin && textures.length > 1) {
      textures.splice(1, 0, filler('albedo'));
    }
    const name = b.id;
    const uvSwap = !!(mp.uv_swap && ir.materials[b.material]?.uv !== 'world');
    if (!b.instances) fs.writeFileSync(path.join(P, `main/render/${name}.buffer`), bufferJSON(b, uvSwap));
    const blend = mp.alpha < 0.999 || mp.blend;
    if (b.skin && blend) warnings.push(`${b.skin}: transparent skinned meshes are drawn opaque`);
    if (b.morph && !b.skin && blend) warnings.push(`${b.morph.node}: transparent meshes with morph targets are drawn opaque`);
    // shadow: false (userData.threefold) draws with a material the shadow pass skips;
    // skinned and morph meshes always cast (their shadow pass needs their own vertex program)
    if (!b.cast_shadow && !b.viewmodel && (b.skin || b.morph)) warnings.push(`${b.skin || b.morph.node}: shadow: false is not supported on skinned or morph meshes; it casts`);
    // a viewmodel's meshes: their own pass, after the world, depth cleared, own projection
    if (b.viewmodel && (b.skin || b.morph || blend)) warnings.push(`${b.viewmodel}: ${b.skin ? 'skinned' : b.morph ? 'morph' : 'transparent'} meshes in a viewmodel are drawn with the world, not in the viewmodel pass`);
    const vmPass = b.viewmodel && !b.skin && !b.morph && !blend;
    const double = ir.materials[b.material]?.double_sided;
    const deform = b.skin ? '_skinned' : b.morph ? '_morph' : '';
    const record = {
      material: {
        id: mp.id, base_color: mp.base_color, alpha: mp.alpha, roughness: mp.roughness, metallic: mp.metallic, emissive: mp.emissive,
        rain_exposure: ir.materials[b.material]?.rain_exposure,
        tex_params: [resolved[0] ? 1 : 0, 1 / mp.texture_scale, resolved[1] ? mp.normal_strength : 0, resolved[2] ? 1 : 0],
        // x = emissive map on, y = alpha test (Three.js alphaTest: cut out below it)
        tex_params2: [resolved[3] ? 1 : 0, mp.alpha_test ?? ir.materials[b.material]?.alpha_test ?? 0, ir.materials[b.material]?.thin_transmission ?? 0, 0],
        // x = light map intensity (0 = none), y = its UV set, z = environment intensity (0 = none), w = environment rotation about Y
        tex_params3: [resolved[4] ? ir.materials[b.material]?.light?.intensity ?? 1 : 0, ir.materials[b.material]?.light?.channel ? 1 : 0,
          resolved[5] ? ir.materials[b.material]?.environment?.intensity ?? 1 : 0, ir.materials[b.material]?.environment?.rotation ?? 0],
      },
      bounds: meshBounds(b),
      cast_shadow: b.cast_shadow,
      skin: b.skin,
      morph,
    };
    const baseMaterial = b.instances ? modelMaterial(b.cast_shadow, double, record.material)
      : vmPass ? '/main/materials/threefold_viewmodel.material'
      : deform ? (double ? twoSidedMaterial(true, deform) : '/main/materials/threefold' + deform + '.material')
      : blend ? '/main/materials/threefold_transparent.material'
      : double ? twoSidedMaterial(b.cast_shadow !== false)
      : b.cast_shadow === false ? '/main/materials/threefold_noshadow.material' : '/main/materials/threefold.material';
    const material = withSampling(baseMaterial, ir.materials[b.material]?.sampling);
    const owner = holder.startsWith('zone:') ? zoneGo.get(b.zone) : goId.get(b.group);
    const info = { material: b.material, zone: b.zone, triangles: b.triangles, sources: b.sources };
    const c = comps.get(holder);
    if (b.instances) {
      const bytes = instanceGLB(b);
      const hash = createHash('sha256').update(bytes).digest('hex');
      if (!shapes.has(hash)) {
        shapes.set(hash, `/main/render/${name}.glb`);
        fs.writeFileSync(path.join(P, shapes.get(hash)), bytes);
      }
      const glb = shapes.get(hash);
      const samplers = textures.map((t, i) => `  textures { sampler: "tex${i}" texture: ${q(t)} }`).join('\n');
      fs.writeFileSync(path.join(P, 'main/render', name + '.model'),
        `mesh: ${q(glb)}\nmaterials {\n  name: "surface"\n  material: ${q(material)}\n${samplers}\n}\n`);
      fs.writeFileSync(path.join(P, 'main/render', name + '.go'),
        `components { id: "model" component: "/main/render/${name}.model" }\n`);
      let prefix = 'tf_' + name + '_';
      while ([...used].some(id => id.startsWith(prefix))) prefix += '_';
      const anchor = prefix + 'base';
      (c.children ??= []).push(anchor);
      const colors = b.instances.some(t => t.color) ? b.instances.map(t => (t.color ?? [1, 1, 1]).join(' ')).join(' ') : undefined;
      const set = { ...record, id: b.sources[0], owner, prefix, colors, count: b.instances.length, dynamic: b.dynamic, pool: b.pool };
      instanceSets.push({ set, anchor, batch: b });
      sources.batches[name] = { ...info, go: anchor, prefix, component: 'model', glb, count: set.count };
      continue;
    }
    fs.writeFileSync(path.join(P, `main/render/${name}.mesh`), `material: ${q(material)}\nvertices: ${q(`/main/render/${name}.buffer`)}\n${textures.map((t) => `textures: ${q(t)}\n`).join('')}position_stream: "position"\nnormal_stream: "normal"\n`);
    const comp = `mesh_${c.components.length}`;
    c.components.push(`components {\n  id: ${q(comp)}\n  component: ${q(`/main/render/${name}.mesh`)}\n}\n`);
    meshes.push({ ...record, go: owner, component: comp, batch: name });
    sources.batches[name] = { ...info, go: owner, component: comp, uv_swap: uvSwap || undefined };
  }

  // --- Points, Lines, Sprites (compile.mjs prims): unlit meshes, expanded in
  // threefold_unlit.vp; lines as line primitives
  const unlit = [];
  for (const b of compiled.prims || []) {
    const mp = matParams[b.material];
    const m = ir.materials[b.material];
    const albedo = mp.maps?.albedo;
    const tex = albedo ? copyTex(albedo.file, albedo.name, albedo.png) : filler('albedo');
    const n = b.positions.length / 3;
    const s = (arr, k) => Array.from(arr.slice(0, n * k), f6).join(',');
    fs.writeFileSync(path.join(P, `main/render/${b.id}.buffer`), `[\n{ "name": "position", "type": "float32", "count": 3, "data": [${s(b.positions, 3)}] },\n` +
      `{ "name": "texcoord0", "type": "float32", "count": 2, "data": [${s(b.uvs, 2)}] },\n{ "name": "color", "type": "float32", "count": 4, "data": [${s(b.colors, 4)}] },\n` +
      `{ "name": "offset", "type": "float32", "count": 2, "data": [${s(b.offsets, 2)}] }\n]\n`);
    const material = b.transparent ? '/main/materials/threefold_unlit_transparent.material' : '/main/materials/threefold_unlit.material';
    fs.writeFileSync(path.join(P, `main/render/${b.id}.mesh`), `material: ${q(material)}\nvertices: ${q(`/main/render/${b.id}.buffer`)}\ntextures: ${q(tex)}\n` +
      `primitive_type: ${b.kind === 'lines' ? 'PRIMITIVE_LINES' : 'PRIMITIVE_TRIANGLES'}\nposition_stream: "position"\n`);
    const c = comps.get(b.group);
    const comp = `unlit_${c.components.length}`;
    c.components.push(`components {\n  id: ${q(comp)}\n  component: ${q(`/main/render/${b.id}.mesh`)}\n}\n`);
    unlit.push({ go: goId.get(b.group), component: comp, batch: b.id, kind: b.kind, base_color: mp.base_color, alpha: mp.alpha,
      params: b.params, tex: [albedo ? 1 : 0, m.alpha_test ?? 0, m.unlit.fog ? 1 : 0, 0] });
    sources.batches[b.id] = { go: goId.get(b.group), component: comp, material: b.material, kind: b.kind, vertices: b.vertices, sources: b.sources };
  }

  bodies.forEach((body, i) => {
    const c = comps.get(body.group);
    const id = `collision_${i}`;
    c.embedded.push(`embedded_components {\n  id: ${q(id)}\n  type: "collisionobject"\n  data: ${q(collisionText(body))}\n}\n`);
    sources.bodies[`${goId.get(body.group)}#${id}`] = { type: body.type, group: body.collision_group, shapes: body.shapes.length, sources: body.sources };
  });


  // --- sounds: one sound component on the emitter's game object
  const sounds = {};
  const nodeOf = new Map(ir.nodes.map((n) => [n.id, n]));
  for (const a of ir.audio || []) {
    const n = nodeOf.get(a.node);
    if (!n || !comps.has(n.group) || !fs.existsSync(a.sound)) { warnings.push(`sound ${a.id}: ${!fs.existsSync(a.sound) ? `file ${a.sound} not found` : 'no game object'}; skipped`); continue; }
    const ext = path.extname(a.sound).toLowerCase();
    const base = a.id.replace(/[^A-Za-z0-9_]/g, '_');
    fs.copyFileSync(a.sound, path.join(P, `main/sounds/${base}${ext}`));
    // gain is applied by the runtime (distance, volume); the resource plays at 1
    fs.writeFileSync(path.join(P, `main/sounds/${base}.sound`), `sound: ${q(`/main/sounds/${base}${ext}`)}\nlooping: ${a.loop ? 1 : 0}\ngroup: "master"\ngain: 1.0\npan: 0.0\nspeed: 1.0\n`);
    const c = comps.get(n.group);
    const comp = `sound_${base}`;
    c.components.push(`components {\n  id: ${q(comp)}\n  component: ${q(`/main/sounds/${base}.sound`)}\n}\n`);
    // the emitter's offset inside its game object (zero when it is its own)
    const off = new THREE.Vector3().setFromMatrixPosition(new THREE.Matrix4().fromArray(groups.get(n.group).world).invert().multiply(new THREE.Matrix4().fromArray(n.world)));
    sounds[a.id] = { go: goId.get(n.group), component: comp, loop: !!a.loop, gain: a.gain, autoplay: !!a.autoplay, positional: a.positional !== false,
      ref_distance: a.ref_distance, rolloff: a.rolloff, max_distance: a.max_distance, distance_model: a.distance_model, offset: off.toArray().map((v) => +v.toFixed(6)) };
  }

  // --- collection
  const out = ['name: "preview"\nscale_along_z: 0\n'];
  const instance = (id, data, children, pos, rot, scale) => {
    let s = `embedded_instances {\n  id: ${q(id)}\n`;
    for (const ch of children) s += `  children: ${q(ch)}\n`;
    s += `  data: ${q(data)}\n`;
    if (pos) s += `  position { x: ${f6(pos[0])} y: ${f6(pos[1])} z: ${f6(pos[2])} }\n`;
    if (rot) s += `  rotation { x: ${f6(rot[0])} y: ${f6(rot[1])} z: ${f6(rot[2])} w: ${f6(rot[3])} }\n`;
    if (scale) s += `  scale3 { x: ${f6(scale[0])} y: ${f6(scale[1])} z: ${f6(scale[2])} }\n`;
    return s + '}\n';
  };
  // Reuse each rigid prototype's components, including its kinematic
  // collision and interaction shapes. Only the host owns the factories.
  let host = 'components {\n  id: "preview"\n  component: "/main/preview.script"\n}\n';
  const factories = {};
  let factoryIndex = 0;
  for (const [id, obj] of Object.entries(objects)) {
    if (!obj.spawnable) continue;
    const name = 'spawn_' + factoryIndex++;
    const c = comps.get(id);
    if (obj.script) c.components.push('components { id: "relay" component: "/threefold/runtime/relay.script" }\n');
    fs.writeFileSync(path.join(P, 'main/render', name + '.go'), c.components.join('') + c.embedded.join(''));
    fs.writeFileSync(path.join(P, 'main/render', name + '.factory'), `prototype: "/main/render/${name}.go"\n`);
    host += `components { id: "${name}" component: "/main/render/${name}.factory" }\n`;
    factories[id] = name;
  }
  out.push(instance('preview', host, []));
  for (const g of groups.values()) {
    const c = comps.get(g.id);
    const children = [...groups.values()].filter((x) => x.parent === g.id).map((x) => goId.get(x.id));
    if (g.id === rootGroup) children.push(...zoneGo.values());
    children.push(...(c.children ?? []));
    const isRoot = g.id === rootGroup;
    const sc = g.scale.some((v) => Math.abs(v - 1) > 1e-5) ? g.scale : null;
    if (sc && c.embedded.length) warnings.push(`${g.id}: scaled game object with collision; Defold collision shapes ignore game object scale`);
    out.push(instance(goId.get(g.id), c.components.join('') + c.embedded.join(''), children, isRoot ? null : g.position, isRoot ? null : g.rotation, sc));
  }
  for (const [zone, id] of zoneGo) {
    const c = comps.get(`zone:${zone}`);
    out.push(instance(id, c.components.join(''), c.children ?? []));
  }
  for (const { set, anchor, batch } of instanceSets) {
    const { position, rotation, scale } = batch.base;
    const ids = batch.instances.map((_, i) => set.prefix + i);
    out.push(instance(anchor, '', ids, position, rotation, scale));
    batch.instances.forEach((pose, i) => {
      const [x, y, z] = pose.position.map(f6), [a, b, c, w] = pose.rotation.map(f6), [sx, sy, sz] = pose.scale.map(f6);
      out.push(`instances { id: "${ids[i]}" prototype: "/main/render/${batch.id}.go"
  position { x: ${x} y: ${y} z: ${z} }
  rotation { x: ${a} y: ${b} z: ${c} w: ${w} }
  scale3 { x: ${sx} y: ${sy} z: ${sz} }
}\n`);
    });
  }
  fs.writeFileSync(path.join(P, 'main/preview.collection'), out.join(''));

  // --- runtime data
  const objs = {};
  for (const [id, o] of Object.entries(objects)) objs[id] = { ...o, go: o.go || goId.get(id) };
  // moving lights follow their game object (threefold.runtime.lights)
  const lighting = opts.lighting && {
    ...opts.lighting,
    // chain: the game objects from the top down to the light's (the runtime composes this frame's transform)
    point_lights: (opts.lighting.point_lights || []).map((p) => {
      if (!p.moving) return p;
      const chain = []; for (let g = groups.get(p.moving.group); g; g = g.parent ? groups.get(g.parent) : null) chain.unshift(goId.get(g.id));
      return { ...p, moving: { ...p.moving, go: goId.get(p.moving.group), chain } };
    }),
  };
  if (lighting?.point_lights.some((p) => p.moving && !p.moving.go)) warnings.push('a moving light has no game object; it stays where it was authored');
  const scene = {
    asset: ir.id,
    // Swapping visuals keeps the same save. Generated levels can opt into
    // separate files without changing their scene IDs or artifact paths.
    persist: Object.values(objects).some((o) => o.persistent) || undefined,
    save_key: compiled.saveKey,
    gamepad_disconnect: compiled.gamepadDisconnect,
    mode: opts.mode || 'scene',
    default_view: opts.defaultView || Object.keys(opts.views)[0],
    views: opts.views,
    // the light grid's number lists as strings (Lua 5.1 limits constants per chunk)
    lighting: lighting && {
      ...lighting,
      light_grid: lighting.light_grid ? { ...lighting.light_grid, lights: lighting.light_grid.lights.join(' '), cells: lighting.light_grid.cells.join(' '), indices: lighting.light_grid.indices.join(' '), stats: undefined } : lighting.light_grid,
      probes: lighting.probes ? { ...lighting.probes, data: lighting.probes.data.join(' '), stats: undefined } : undefined,
    },
    meshes,
    instances: instanceSets.map(({ set }) => set),
    shader_meshes: shaderMeshes,
    unlit,
    objects: objs,
    factories: factoryIndex ? factories : undefined,
    // sampled clips (packages/scene/animation.mjs); channels as compact strings
    // (Lua 5.1 limits constants per chunk), parsed by threefold.runtime.animation
    animations: (ir.animations || []).map((c) => ({
      name: c.name, duration: c.duration, rate: c.rate,
      events: (c.events || []).map((e) => ({ time: e.time, name: e.name })),
      // morph target weights: per mesh node, `targets` weights per sample
      morph_tracks: (c.morph_tracks || []).map((t) => ({ node: t.node, samples: t.samples, targets: t.targets, weights: t.morph.join(' ') })),
      tracks: c.tracks.filter((t) => goId.has(t.node)).map((t) => ({ object: t.node, go: goId.get(t.node), samples: t.samples, position: t.position.join(' '), rotation: t.rotation.join(' '), scale: t.scale.join(' ') })),
    })),
    autoplay: ir.autoplay || [],
    sounds,
    // skinned meshes: bone game objects and each bone's constant matrix (row-major 3x4, as a string)
    skins: skinsFor(ir, groups, goId),
    player: opts.player || null,
    // first-person viewmodels: placed at the camera every frame, drawn in their own pass
    viewmodels: ir.nodes.filter((n) => n.viewmodel && goId.has(n.id)).map((n) => ({ id: n.id, go: goId.get(n.id), fov: n.viewmodel.fov, near: n.viewmodel.near })),
    stats: compiled.stats,
  };
  // declared passes (normalize: opts.passes): the render script runs them in order
  const passes = passesData(ir, batches, warnings);
  if (instanceSets.some(({ batch }) => batch.cast_shadow)) passes.instanced = true;
  fs.writeFileSync(path.join(P, 'main/generated/passes.lua'), `-- GENERATED by \`threefold compile\` from ${ir.source || ir.id}. Do not edit.\nreturn ${luaLiteral(passes)}\n`);
  const controls = path.join(P, 'main/generated/controls.lua');
  if (opts.player) fs.copyFileSync(path.join(ROOT, 'stdlib/player-bridge.lua'), controls);
  else fs.writeFileSync(controls, 'return {}\n');
  fs.writeFileSync(path.join(P, 'main/generated/scene.lua'), `-- GENERATED by \`threefold compile\` from ${ir.source || ir.id}. Do not edit.\nreturn ${luaLiteral(scene)}\n`);
  fs.writeFileSync(path.join(P, 'main/generated/sources.json'), JSON.stringify(sources, null, 1));
  return { warnings, meshes: meshes.length, models: compiled.stats.model_instances,
    gameObjects: groups.size + zoneGo.size + instanceSets.length + compiled.stats.model_instances, sources };
}
