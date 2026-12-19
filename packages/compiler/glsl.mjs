// Three.js ShaderMaterial GLSL -> Defold GLSL (#version 140).
//
// Roadmap R1, path A (docs/roadmap.md). A ShaderMaterial's own GLSL is
// translated mechanically; what Three.js's renderer supplies around it is
// mapped onto Defold:
//
//   built-in uniforms   modelMatrix, viewMatrix, projectionMatrix,
//                       modelViewMatrix, normalMatrix, cameraPosition,
//                       isOrthographic -> Defold constants (WORLD, VIEW,
//                       PROJECTION, NORMAL) and tf_camera (set by the render
//                       script every frame)
//   attributes          position, normal, uv, uv1, color -> ThreeFold's
//                       streams; any other attribute -> a stream of its name
//   user uniforms       packed into vec4 (or mat4) constants named tf_u_<name>
//                       inside a uniform block; a vec4/mat4 uniform is a #define
//                       alias of its constant, any other a global of its own
//                       type unpacked at the top of main() (float = .x, int =
//                       int(.x), mat3 = mat3(m)), so the author's code is never
//                       rewritten and GLSL scoping holds
//   samplers            kept, in declaration order; sRGB textures are decoded
//                       in the shader (Three.js decodes them in hardware)
//   GLSL ES 1.00        attribute/varying/gl_FragColor/texture2D -> 1.40 forms
//
// Rejected: Three.js shader chunks (#include <...>), which need Three.js's
// renderer state; struct uniforms.

import { ShaderChunk } from 'three';

const PRECISION = /\b(highp|mediump|lowp)\b/;
const SAMPLER = /^[iu]?sampler(2D|3D|Cube|2DArray|2DShadow|CubeShadow|2DArrayShadow)$/;
const STAGES = ['vertex', 'fragment'];

// Three.js's own uniforms for a (non-raw) ShaderMaterial and their Defold form:
// an alias of a Defold constant (#define), or a global filled at the top of main()
const BUILTIN_UNIFORMS = {
  modelMatrix: { alias: 'mtx_world', needs: ['mtx_world'] },
  viewMatrix: { alias: 'mtx_view', needs: ['mtx_view'] },
  projectionMatrix: { alias: 'mtx_proj', needs: ['mtx_proj'] },
  modelViewMatrix: { global: 'mat4', init: 'mtx_view * mtx_world', needs: ['mtx_view', 'mtx_world'] },
  normalMatrix: { global: 'mat3', init: 'mat3(mtx_normal)', needs: ['mtx_normal'] },
  // the fragment stage reads the render script's tf_camera; the vertex stage derives both from
  // its own view and projection (a user constant in both stages reaches only one of them in Defold)
  cameraPosition: { global: 'vec3', init: 'tf_camera.xyz', needs: ['tf_camera'],
    vertex: { init: '-vec3(dot(mtx_view[0].xyz, mtx_view[3].xyz), dot(mtx_view[1].xyz, mtx_view[3].xyz), dot(mtx_view[2].xyz, mtx_view[3].xyz))', needs: ['mtx_view'] } },
  isOrthographic: { global: 'bool', init: 'tf_camera.w > 0.5', needs: ['tf_camera'],
    vertex: { init: 'mtx_proj[2][3] == 0.0', needs: ['mtx_proj'] } },
  // instancing: ThreeFold expands an InstancedMesh into world-space geometry (each instance's
  // matrix applied to its vertices), so the matrix the shader would apply again is the identity
  instanceMatrix: { global: 'mat4', init: 'mat4(1.0)', needs: [] },
  // skinning (a SkinnedMesh): ThreeFold's bone matrices take a vertex straight to world
  // space, so the chunks' bindMatrixInverse * (...) * bindMatrix, followed by the author's
  // modelMatrix, is the identity around them (Three.js keeps bindMatrixInverse = inverse
  // of the mesh's world matrix for an attached skin)
  bindMatrix: { global: 'mat4', init: 'mat4(1.0)', needs: [] },
  bindMatrixInverse: { global: 'mat4', init: 'tf_inverse_affine(mtx_world)', needs: ['mtx_world'], helper: 'tf_inverse_affine' },
};

// helper functions some built-ins need (GLSL ES 1.00, which Defold's web shaders target, has no inverse())
const HELPERS = {
  // sampler2DShadow with LinearFilter and LessEqualCompare, as the GPU filters it: the four
  // nearest depths compared with the reference, weighted bilinearly (Defold samples depth
  // textures without a compare mode)
  tf_shadow: `float tf_shadow(highp sampler2D s, highp vec3 p) {
    highp vec2 size = vec2(textureSize(s, 0));
    highp vec2 t = p.xy * size - 0.5;
    highp vec2 f = fract(t);
    ivec2 i0 = ivec2(floor(t)), hi = ivec2(size) - 1;
    highp float z = clamp(p.z, 0.0, 1.0);
    float a = step(z, texelFetch(s, clamp(i0, ivec2(0), hi), 0).r);
    float b = step(z, texelFetch(s, clamp(i0 + ivec2(1, 0), ivec2(0), hi), 0).r);
    float c = step(z, texelFetch(s, clamp(i0 + ivec2(0, 1), ivec2(0), hi), 0).r);
    float d = step(z, texelFetch(s, clamp(i0 + ivec2(1, 1), ivec2(0), hi), 0).r);
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}`,
  tf_inverse_affine: `highp mat4 tf_inverse_affine(highp mat4 m) {
    highp mat3 a = mat3(m);
    highp vec3 c0 = cross(a[1], a[2]), c1 = cross(a[2], a[0]), c2 = cross(a[0], a[1]);
    highp float d = dot(a[0], c0);
    highp mat3 inv = mat3(c0.x, c1.x, c2.x, c0.y, c1.y, c2.y, c0.z, c1.z, c2.z) / d;
    return mat4(vec4(inv[0], 0.0), vec4(inv[1], 0.0), vec4(inv[2], 0.0), vec4(-(inv * m[3].xyz), 1.0));
}`,
};

// Three.js shader chunks that are plain GLSL (functions, local code): included, with
// their own #if/#ifdef resolved (USE_SKINNING in the skinned variant, else only the
// material's defines). The others need Three.js's renderer state and are refused.
const PURE_CHUNKS = ['common', 'packing', 'begin_vertex', 'beginnormal_vertex', 'defaultnormal_vertex', 'project_vertex',
  'skinning_pars_vertex', 'skinbase_vertex', 'skinnormal_vertex', 'skinning_vertex'];
const SKIN_CHUNKS = ['skinning_pars_vertex', 'skinbase_vertex', 'skinnormal_vertex', 'skinning_vertex'];
// ThreeFold's bone matrices in place of Three.js's bone texture (threefold_skinned.vp's layout:
// 3 rows of a row-major 3x4 per bone, set every frame by threefold.runtime.skin)
const CHUNK_OVERRIDES = {
  skinning_pars_vertex: `#ifdef USE_SKINNING
mat4 getBoneMatrix(const in float i) {
    int k = int(i + 0.5) * 3;
    vec4 r0 = bones[k], r1 = bones[k + 1], r2 = bones[k + 2];
    return mat4(r0.x, r1.x, r2.x, 0.0, r0.y, r1.y, r2.y, 0.0, r0.z, r1.z, r2.z, 0.0, r0.w, r1.w, r2.w, 1.0);
}
#endif`,
};

/**
 * Resolve #if / #ifdef / #ifndef / #elif / #else / #endif in a chunk's text:
 * `defined(X)` and numeric defines, anything else undefined (0).
 */
function preprocess(src, defines, { keepLines = false } = {}) {
  defines = { ...defines };     // #define / #undef in the text change it from here on
  const val = (name, depth = 0) => {
    if (!(name in defines)) return 0;
    const v = defines[name];
    if (v === true || v === '') return 1;
    if (typeof v === 'string' && /^[A-Za-z_]\w*$/.test(v.trim()) && depth < 8) return val(v.trim(), depth + 1);
    return Number(v) || 0;
  };
  const evaluate = (expr) => {
    const js = expr.replace(/\/\/.*$/, '').replace(/defined\s*\(\s*(\w+)\s*\)/g, (_, n) => (n in defines ? '1' : '0'))
      .replace(/defined\s+(\w+)/g, (_, n) => (n in defines ? '1' : '0'))
      .replace(/\b[A-Za-z_]\w*\b/g, (n) => String(val(n)));
    if (!/^[\d\s()!<>=&|+\-*/%.]*$/.test(js)) return false;
    try { return !!Function(`return (${js});`)(); } catch { return false; }
  };
  const out = [], stack = [];   // { active, taken }
  const active = () => stack.every((f) => f.active);
  for (const line of src.split('\n')) {
    const m = line.match(/^\s*#\s*(ifdef|ifndef|if|elif|else|endif)\b\s*(.*)$/);
    if (!m) {
      if (active()) {
        const d = line.match(/^\s*#\s*(define|undef)\s+([A-Za-z_]\w*)(\([^)]*\))?\s*(.*)$/);
        if (d) { if (d[1] === 'define') defines[d[2]] = d[3] ? true : d[4].replace(/\/\/.*$/, '').trim(); else delete defines[d[2]]; }
        out.push(line);
      } else if (keepLines) out.push('');
      continue;
    }
    if (keepLines) out.push('');
    const [, kw, rest] = m;
    const name = rest.replace(/\/\/.*$/, '').trim();
    if (kw === 'ifdef' || kw === 'ifndef' || kw === 'if') {
      const c = kw === 'ifdef' ? name in defines : kw === 'ifndef' ? !(name in defines) : evaluate(rest);
      stack.push({ active: c, taken: c });
    } else if (kw === 'elif') {
      const f = stack.at(-1); if (!f) continue;
      f.active = !f.taken && evaluate(rest); f.taken ||= f.active;
    } else if (kw === 'else') {
      const f = stack.at(-1); if (!f) continue;
      f.active = !f.taken; f.taken = true;
    } else stack.pop();
  }
  return out.join('\n');
}

/**
 * Replace `#include <chunk>` for the pure chunks (recursively). Returns the text and, per
 * output line, the author's line it came from (a chunk's lines: its #include's), for messages.
 */
function expandChunks(src, defines) {
  const out = [], lines = [];
  const expand = (text) => text.split('\n').flatMap((l) => {
    const m = l.match(/^\s*#include\s*<(\w+)>\s*$/);
    return m && PURE_CHUNKS.includes(m[1]) ? expand(preprocess(CHUNK_OVERRIDES[m[1]] ?? ShaderChunk[m[1]] ?? '', defines)) : [l];
  });
  src.split('\n').forEach((l, i) => { for (const x of expand(l)) { out.push(x); lines.push(i + 1); } });
  return { text: out.join('\n'), lines };
}
// Defold constants behind them (type in the .material)
export const BUILTIN_CONSTANTS = {
  mtx_world: { glsl: 'mat4', type: 'CONSTANT_TYPE_WORLD' },
  mtx_view: { glsl: 'mat4', type: 'CONSTANT_TYPE_VIEW' },
  mtx_proj: { glsl: 'mat4', type: 'CONSTANT_TYPE_PROJECTION' },
  mtx_normal: { glsl: 'mat4', type: 'CONSTANT_TYPE_NORMAL' },
  tf_camera: { glsl: 'vec4', type: 'CONSTANT_TYPE_USER' },
  tf_sample_offset: { glsl: 'vec4', type: 'CONSTANT_TYPE_USER' },
  bones: { glsl: 'vec4', type: 'CONSTANT_TYPE_USER', count: 192 },   // 64 bones x 3 rows (threefold.runtime.skin)
};
// Three.js attribute names -> ThreeFold's buffer streams
const BUILTIN_ATTRIBUTES = { position: 'position', normal: 'normal', uv: 'texcoord0', uv1: 'texcoord1', color: 'color', skinIndex: 'skin_index', skinWeight: 'skin_weight' };
// what Three.js declares for a non-raw ShaderMaterial (WebGLProgram's prefix)
// instanceColor: Three.js declares it with USE_INSTANCING_COLOR; here it's a per-vertex stream of that name
const IMPLICIT_ATTRIBUTES = { position: 'vec3', normal: 'vec3', uv: 'vec2', uv1: 'vec2', color: 'vec3', skinIndex: 'vec4', skinWeight: 'vec4', instanceColor: 'vec3' };
const IMPLICIT_UNIFORMS = {
  vertex: ['modelMatrix', 'modelViewMatrix', 'projectionMatrix', 'viewMatrix', 'normalMatrix', 'cameraPosition', 'isOrthographic', 'bindMatrix', 'bindMatrixInverse', 'instanceMatrix'],
  fragment: ['viewMatrix', 'cameraPosition', 'isOrthographic'],
};

// How a user uniform of each GLSL type is stored (vec4 or mat4) and read back
const PACK = {
  float: ['vec4', (e) => `${e}.x`], vec2: ['vec4', (e) => `${e}.xy`], vec3: ['vec4', (e) => `${e}.xyz`], vec4: ['vec4', (e) => e],
  int: ['vec4', (e) => `int(${e}.x)`], ivec2: ['vec4', (e) => `ivec2(${e}.xy)`], ivec3: ['vec4', (e) => `ivec3(${e}.xyz)`], ivec4: ['vec4', (e) => `ivec4(${e})`],
  uint: ['vec4', (e) => `uint(${e}.x)`], uvec2: ['vec4', (e) => `uvec2(${e}.xy)`], uvec3: ['vec4', (e) => `uvec3(${e}.xyz)`], uvec4: ['vec4', (e) => `uvec4(${e})`],
  bool: ['vec4', (e) => `(${e}.x != 0.0)`], bvec2: ['vec4', (e) => `notEqual(${e}.xy, vec2(0.0))`], bvec3: ['vec4', (e) => `notEqual(${e}.xyz, vec3(0.0))`], bvec4: ['vec4', (e) => `notEqual(${e}, vec4(0.0))`],
  mat2: ['mat4', (e) => `mat2(${e})`], mat3: ['mat4', (e) => `mat3(${e})`], mat4: ['mat4', (e) => e],
};

/** Strip comments, keeping line breaks so positions still count lines. */
function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')).replace(/\/\/[^\n]*/g, '');
}

/** Index of the bracket that closes the one at `open` (same kind), or -1. */
function closing(src, open) {
  const o = src[open], c = { '(': ')', '[': ']', '{': '}' }[o];
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === o) depth++;
    else if (src[i] === c && --depth === 0) return i;
  }
  return -1;
}

/** Global declarations: `uniform vec4 a[6], b;` etc. Returns them and the source without them. */
function declarations(src) {
  const decls = [];
  const re = /(?<=^|[;}\n])()([ \t]*)((?:layout\s*\([^)]*\)\s*)?(?:(?:flat|smooth|noperspective|centroid|invariant)\s+)*)(uniform|attribute|varying|in|out)\s+((?:(?:highp|mediump|lowp)\s+)?)(\w+)\s+([^;{}()]+);/g;
  const body = src.replace(re, (all, lead, ws, quals, storage, prec, type, names, offset) => {
    const line = src.slice(0, offset + lead.length).split('\n').length;
    for (const part of names.split(',')) {
      const m = part.trim().match(/^(\w+)\s*(?:\[\s*(\w+)\s*\])?$/);
      if (!m) { decls.push({ storage, type, bad: part.trim(), line }); continue; }
      decls.push({ storage, type, name: m[1], count: m[2], quals: quals.trim(), precision: prec.trim(), line });
    }
    // blank the declaration out, keeping its line breaks
    return lead + ws + all.slice(lead.length + ws.length).replace(/[^\n]/g, '');
  });
  return { decls, body };
}

function evalCount(count, defines) {
  if (count === undefined) return undefined;
  if (/^\d+$/.test(count)) return +count;
  const d = defines?.[count];
  if (d !== undefined && /^\d+$/.test(String(d))) return +d;
  return NaN;
}

/**
 * Translate a ShaderMaterial's two stages.
 *
 * @param {object} m
 * @param {string} m.vertexShader
 * @param {string} m.fragmentShader
 * @param {boolean} [m.raw]          RawShaderMaterial: nothing is declared implicitly
 * @param {object} [m.defines]       material.defines
 * @param {Set<string>|string[]} [m.srgbSamplers]  samplers whose texture is sRGB-tagged
 * @returns {{ vertex: string, fragment: string, uniforms: object[], samplers: object[], attributes: object[],
 *             constants: { vertex: string[], fragment: string[] }, errors: string[], warnings: string[] }}
 */
export const usesSkinning = (m) => SKIN_CHUNKS.some((c) => new RegExp(`#include\\s*<${c}>`).test(String(m.vertexShader || '')));

export function translate(m) {
  const errors = [], warnings = [];
  // a SkinnedMesh's variant: Three.js defines USE_SKINNING for it
  // the material's defines, and those Three.js adds for this material and mesh (WebGLProgram's
  // prefix: USE_SKINNING on a SkinnedMesh, and m.implicit from the compiler: USE_COLOR, DOUBLE_SIDED, ...)
  const defines = { ...(m.implicit || {}), ...(m.defines || {}), ...(m.skinned ? { USE_SKINNING: '' } : {}) };
  const srgb = new Set(m.srgbSamplers || []);
  const uniforms = new Map();       // user uniform name -> { type, count, stages }
  const samplers = new Map();       // name -> { type, precision }
  const attributes = new Map();     // shader name -> { type, stream }
  const out = {};
  const constants = { vertex: new Set(), fragment: new Set() };

  for (const stage of STAGES) {
    const expanded = expandChunks(String(m[`${stage}Shader`] || ''), defines);
    // conditionals resolved as Three.js's GLSL compiler resolves them, with the macros it defines
    // (the material's and its own), so declarations in a branch it drops don't exist; lines kept
    let src = preprocess(expanded.text, defines, { keepLines: true });
    const where = (line) => `${stage} shader${line ? ` line ${expanded.lines[line - 1] ?? line}` : ''}`;
    for (const inc of src.matchAll(/#include\s*<(\w+)>/g)) errors.push(`${where(src.slice(0, inc.index).split('\n').length)}: Three.js shader chunk <${inc[1]}> needs Three.js's renderer (lights, shadows, fog, maps) and has no Defold counterpart; write the GLSL out, or use a ThreeFold hook material (translated chunks: ${PURE_CHUNKS.join(', ')})`);
    src = stripComments(src)
      .replace(/^[ \t]*#version[^\n]*$/gm, '')
      .replace(/^[ \t]*#extension[^\n]*$/gm, '')
      .replace(/^[ \t]*precision\s+\w+\s+\w+\s*;/gm, '');
    const { decls, body } = declarations(src);
    let text = body;
    const ins = [], outs = [], fragOuts = [];

    for (const d of decls) {
      if (d.bad) { errors.push(`${where(d.line)}: can't parse the declaration of "${d.bad}"`); continue; }
      const prec = d.precision || (/(float|vec|mat|sampler)/.test(d.type) ? 'highp' : '');
      const decl = (storage) => `${d.quals ? d.quals + ' ' : ''}${storage} ${prec ? prec + ' ' : ''}${d.type} ${d.name}${d.count ? `[${d.count}]` : ''};`;
      if (d.storage === 'uniform') {
        if (BUILTIN_UNIFORMS[d.name]) continue;               // a RawShaderMaterial declaring Three.js's own
        if (SAMPLER.test(d.type)) {
          if (d.count) { errors.push(`${where(d.line)}: sampler array ${d.name}[${d.count}] is not supported`); continue; }
          if (!samplers.has(d.name)) samplers.set(d.name, { name: d.name, type: d.type, precision: prec });
          // a texture array: its layers stacked in one 2D texture (Defold has no array texture
          // resource for a material); the layer count is a uniform the compiler fills
          if (d.type === 'sampler2DArray') {
            const n = `tf_layers_${d.name}`;
            const u = uniforms.get(n) || { name: n, type: 'float', count: undefined, stages: new Set(), synthetic: true };
            u.stages.add(stage); uniforms.set(n, u);
          }
          continue;
        }
        if (!PACK[d.type]) { errors.push(`${where(d.line)}: uniform ${d.name} of type ${d.type} is not supported (struct uniforms aren't translated; use separate uniforms)`); continue; }
        const count = evalCount(d.count, defines);
        if (Number.isNaN(count)) { errors.push(`${where(d.line)}: the size of uniform array ${d.name}[${d.count}] must be a number or a numeric define`); continue; }
        const u = uniforms.get(d.name) || { name: d.name, type: d.type, count, stages: new Set() };
        if (u.type !== d.type || u.count !== count) errors.push(`${where(d.line)}: uniform ${d.name} is declared differently in the two stages`);
        u.stages.add(stage);
        uniforms.set(d.name, u);
      } else if (stage === 'vertex' && (d.storage === 'attribute' || d.storage === 'in')) {
        const stream = BUILTIN_ATTRIBUTES[d.name] || d.name;
        attributes.set(d.name, { name: d.name, type: d.type, stream });
      } else if (d.storage === 'varying') {
        (stage === 'vertex' ? outs : ins).push(decl(stage === 'vertex' ? 'out' : 'in'));
      } else if (d.storage === 'out' && stage === 'fragment') {
        fragOuts.push(d.name);
        outs.push(decl('out'));
      } else if (d.storage === 'out') {
        outs.push(decl('out'));
      } else if (d.storage === 'in') {
        ins.push(decl('in'));
      } else {
        errors.push(`${where(d.line)}: ${d.storage} is not valid in the ${stage} shader`);
      }
    }

    // gl_VertexID / gl_InstanceID: meshes are merged into batches (and instances expanded), so
    // the vertex's index in its own geometry and its instance's number travel as streams
    if (stage === 'vertex') {
      for (const [id, stream] of [['gl_VertexID', 'tf_vertex_id'], ['gl_InstanceID', 'tf_instance_id']]) {
        if (!new RegExp(`\\b${id}\\b`).test(text)) continue;
        text = text.replace(new RegExp(`\\b${id}\\b`, 'g'), `int(${stream})`);
        attributes.set(stream, { name: stream, type: 'float', stream, forced: true });
      }
      // an instanced mesh (USE_INSTANCING, which normalize defines as Three.js does): each
      // instance's matrix is per vertex, four columns
      if ('USE_INSTANCING' in defines && /(?<![\w.])instanceMatrix\b/.test(text)) {
        for (let k = 0; k < 4; k++) attributes.set(`tf_instance_c${k}`, { name: `tf_instance_c${k}`, type: 'vec4', stream: `tf_instance_c${k}`, forced: true });
      }
    }
    // what a non-raw ShaderMaterial gets from Three.js without declaring it
    if (!m.raw && stage === 'vertex') {
      for (const [name, type] of Object.entries(IMPLICIT_ATTRIBUTES)) {
        if (!attributes.has(name) && new RegExp(`(?<![\\w.])${name}\\b`).test(text)) attributes.set(name, { name, type, stream: BUILTIN_ATTRIBUTES[name] || name });
      }
    }
    // Names are never rewritten in the author's code, so GLSL scoping still
    // holds (a parameter or local named like a uniform shadows it): a name
    // whose storage matches is a #define alias of its constant (a local of the
    // same name is renamed with all its uses, and still shadows); one that
    // needs unpacking is a global of its own type, filled at the top of main().
    const uses = (name) => new RegExp(`(?<![\\w.])${name}\\b`).test(text);
    const aliases = [], globals = [], inits = [], helpers = new Set();
    // full precision for globals: WebGL's fragment default may be mediump (Defold compiles to GLSL ES there)
    const prec = (type) => (/^b/.test(type) ? '' : 'highp ');
    const builtins = m.raw ? Object.keys(BUILTIN_UNIFORMS) : IMPLICIT_UNIFORMS[stage];
    // RawShaderMaterial authors declare the built-ins they use; both kinds map them the same way
    for (const [name, entry] of Object.entries(BUILTIN_UNIFORMS)) {
      if (!uses(name)) continue;
      const b = { ...entry, ...(entry[stage] || {}),
        ...(name === 'instanceMatrix' && 'USE_INSTANCING' in defines ? { init: 'mat4(tf_instance_c0, tf_instance_c1, tf_instance_c2, tf_instance_c3)' } : {}) };
      if (!builtins.includes(name) && !m.raw) warnings.push(`${where()}: ${name} is not provided to the ${stage} stage by Three.js; mapped anyway`);
      if (b.alias) aliases.push(`#define ${name} ${b.alias}`);
      else { globals.push(`${prec(b.global)}${b.global} ${name};`); inits.push(`${name} = ${b.init};`); }
      if (b.helper) helpers.add(HELPERS[b.helper]);
      for (const c of b.needs) constants[stage].add(c);
    }
    if (/\bgetBoneMatrix\b/.test(text)) constants[stage].add('bones');

    // attributes: aliases of their stream where the names differ
    if (stage === 'vertex') {
      for (const a of attributes.values()) {
        a.used = a.forced || uses(a.name);
        if (a.used && a.stream !== a.name) aliases.push(`#define ${a.name} ${a.stream}`);
      }
    }

    // user uniforms: packed constants
    for (const u of uniforms.values()) {
      if (!u.stages.has(stage)) continue;
      const [storage, read] = PACK[u.type];
      const member = `tf_u_${u.name}`;
      if (u.type === storage) { aliases.push(`#define ${u.name} ${member}`); continue; }
      if (u.count === undefined) { globals.push(`${prec(u.type)}${u.type} ${u.name};`); inits.push(`${u.name} = ${read(member)};`); continue; }
      globals.push(`${prec(u.type)}${u.type} ${u.name}[${u.count}];`);
      inits.push(`for (int tf_i = 0; tf_i < ${u.count}; tf_i++) ${u.name}[tf_i] = ${read(`${member}[tf_i]`)};`);
    }
    // Offset the raster position for edge coverage, but shade at the pixel
    // center, like MSAA. Leave flat, centroid and sample-qualified data alone.
    if (stage === 'fragment' && m.centerVaryings) {
      for (const d of decls) {
        if (!['varying', 'in'].includes(d.storage) || /flat|centroid|sample/.test(d.quals) ||
            d.count || !/^(float|vec[234])$/.test(d.type) || !uses(d.name)) continue;
        constants.fragment.add('tf_sample_offset');
        const v = d.name, centered = `tf_center_${v}`;
        globals.push(`highp ${d.type} ${centered};`);
        text = text.replace(new RegExp(`(?<![\\w.])${v}\\b`, 'g'), centered);
        inits.push(`${centered} = ${v} - dFdx(${v}) * tf_sample_offset.x - dFdy(${v}) * tf_sample_offset.y;`);
      }
    }
    if (inits.length) {
      const main = /\bvoid\s+main\s*\(\s*(?:void)?\s*\)\s*\{/.exec(text);
      if (!main) errors.push(`${where()}: no main() found to fill the uniforms in`);
      else text = text.slice(0, main.index) + 'void main() {\n' + inits.map((x) => `    ${x}\n`).join('') + text.slice(main.index + main[0].length);
    }

    // GLSL ES 1.00 forms
    text = text.replace(/\btexture2D\s*\(/g, 'texture(').replace(/\btextureCube\s*\(/g, 'texture(')
      .replace(/\btexture2DLod(?:EXT)?\s*\(/g, 'textureLod(').replace(/\btextureCubeLod(?:EXT)?\s*\(/g, 'textureLod(')
      .replace(/\bgl_FragDepthEXT\b/g, 'gl_FragDepth');
    // shadow samplers: every name declared sampler2DShadow (uniforms and function parameters)
    // is a depth texture read through tf_shadow()
    {
      const shadowNames = new Set([...samplers.values()].filter((x) => x.type === 'sampler2DShadow').map((x) => x.name));
      for (const mm of text.matchAll(/\bsampler2DShadow\s+(\w+)/g)) shadowNames.add(mm[1]);
      if (shadowNames.size) {
        for (const n of shadowNames) {
          const other = text.match(new RegExp(`\\b(textureProj|textureOffset|textureLod|textureGrad|textureLodOffset|textureGather)\\s*\\(\\s*${n}\\b`));
          if (other) errors.push(`${where()}: ${other[1]}() on the shadow sampler ${n} is not supported (texture() and textureSize() are)`);
          text = text.replace(new RegExp(`\\btexture\\s*\\(\\s*${n}\\s*,`, 'g'), `tf_shadow(${n},`);
        }
        text = text.replace(/\bsampler2DShadow\b/g, 'sampler2D');
        if (/\btf_shadow\(/.test(text)) helpers.add(HELPERS.tf_shadow);
      }
    }
    // texture arrays (stacked layers): texture() and textureLod() become a lookup in the stack
    for (const s of samplers.values()) {
      if (s.type !== 'sampler2DArray') continue;
      const other = text.match(new RegExp(`\\b(texelFetch|textureSize|textureGrad|textureOffset|textureLodOffset|textureProj)\\s*\\(\\s*${s.name}\\b`));
      if (other) errors.push(`${where()}: ${other[1]}() on the texture array ${s.name} is not supported (texture() and textureLod() are)`);
      text = text.replace(new RegExp(`\\btextureLod\\s*\\(\\s*${s.name}\\s*,`, 'g'), `tf_layers_lod_${s.name}(`)
        .replace(new RegExp(`\\btexture\\s*\\(\\s*${s.name}\\s*,`, 'g'), `tf_layers_tex_${s.name}(`);
    }
    if (stage === 'fragment') {
      if (/\bgl_FragData\b/.test(text)) errors.push(`${where()}: gl_FragData (multiple outputs) is not supported`);
      if (/\bgl_FragColor\b/.test(text) || /\bpc_fragColor\b/.test(text)) {
        text = text.replace(/\bgl_FragColor\b/g, 'tf_FragColor').replace(/\bpc_fragColor\b/g, 'tf_FragColor');
        // with other outputs at explicit locations (a multiple-target pass), gl_FragColor is the
        // first, as Three.js declares it (layout(location = 0) out pc_fragColor)
        outs.push(`${outs.some((o) => /layout\s*\(/.test(o)) ? 'layout(location = 0) ' : ''}out highp vec4 tf_FragColor;`);
      } else if (!fragOuts.length) {
        errors.push(`${where()}: writes no colour (neither gl_FragColor nor an out variable)`);
      }
      // sRGB-tagged textures arrive decoded in Three.js (sRGB texture formats)
      for (const s of samplers.values()) {
        if (!srgb.has(s.name)) continue;
        const re = new RegExp(`\\btexture(?:Lod|Offset|LodOffset|Grad|Proj)?\\s*\\(\\s*${s.name}\\b`, 'g');
        let res = '', at = 0, mm;
        while ((mm = re.exec(text))) {
          const open = text.indexOf('(', mm.index);
          const close = closing(text, open);
          if (close < 0) break;
          res += text.slice(at, mm.index) + `tf_srgb_decode(${text.slice(mm.index, close + 1)})`;
          at = close + 1; re.lastIndex = close + 1;
        }
        text = res + text.slice(at);
      }
    }

    // several fragment outputs (a pass drawing to several attachments): GLSL 1.40 has no
    // layout(location), and Defold numbers outputs in the order they are declared, so they are
    // declared in location order, without the qualifier
    if (stage === 'fragment') {
      const loc = (o) => { const m = /layout\s*\(\s*location\s*=\s*(\d+)\s*\)/.exec(o); return m ? Number(m[1]) : null; };
      const fo = outs.map((o, i) => ({ o, i, at: loc(o) }));
      if (fo.some((x) => x.at !== null)) {
        const seen = new Set();
        for (const x of fo) {
          if (x.at === null) errors.push(`${where()}: with several outputs, each needs layout(location = n): ${x.o}`);
          else if (seen.has(x.at)) errors.push(`${where()}: two outputs at location ${x.at}`);
          seen.add(x.at);
        }
        if (Math.max(...seen) !== seen.size - 1) errors.push(`${where()}: output locations must be 0..${seen.size - 1} without gaps`);
        fo.sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
        outs.length = 0;
        for (const x of fo) outs.push(x.o.replace(/layout\s*\(\s*location\s*=\s*\d+\s*\)\s*/, ''));
      }
    }

    // assemble
    const lines = ['#version 140', '// GENERATED by threefold compile from a Three.js ShaderMaterial (packages/compiler/glsl.mjs). Do not edit.', ''];
    for (const [k, v] of Object.entries(defines)) lines.push(`#define ${k} ${v === true ? '' : v}`.trimEnd());
    if (stage === 'vertex') for (const a of attributes.values()) if (a.used) lines.push(`in highp ${a.type} ${a.stream};`);
    lines.push(...ins, ...outs);
    const members = [];
    for (const c of constants[stage]) members.push(`    highp ${BUILTIN_CONSTANTS[c].glsl} ${c}${BUILTIN_CONSTANTS[c].count ? `[${BUILTIN_CONSTANTS[c].count}]` : ''};`);
    for (const u of uniforms.values()) {
      if (!u.stages.has(stage)) continue;
      members.push(`    highp ${PACK[u.type][0]} tf_u_${u.name}${u.count !== undefined ? `[${u.count}]` : ''};`);
    }
    if (members.length) lines.push(`uniform tf_${stage === 'vertex' ? 'vs' : 'fs'}_uniforms`, '{', ...members, '};');
    const layerHelpers = [];
    for (const s of samplers.values()) {
      const layered = s.type === 'sampler2DArray';
      if (!new RegExp(layered ? `\\btf_layers_(tex|lod)_${s.name}\\(` : `\\b${s.name}\\b`).test(text)) continue;
      lines.push(`uniform ${s.precision} ${layered || s.type === 'sampler2DShadow' ? 'sampler2D' : s.type} ${s.name};`); s.stages = (s.stages || new Set()).add(stage);
      if (!layered) continue;
      // layer = round(p.z) clamped, as GLSL picks it; the stack wraps (repeat) within a layer, and
      // the original coordinates' derivatives choose the mip level, so it doesn't jump at the wrap
      const n = `tf_layers_${s.name}`;
      const at = `vec2 tf_q = vec2(fract(p.x), (clamp(floor(p.z + 0.5), 0.0, ${n} - 1.0) + fract(p.y)) / ${n});`;
      layerHelpers.push(`vec4 tf_layers_lod_${s.name}(highp vec3 p, float lod) { ${at} return textureLod(${s.name}, tf_q, lod); }`);
      layerHelpers.push(stage === 'fragment'
        ? `vec4 tf_layers_tex_${s.name}(highp vec3 p) { ${at} vec2 tf_k = vec2(1.0, 1.0 / ${n}); return textureGrad(${s.name}, tf_q, dFdx(p.xy) * tf_k, dFdy(p.xy) * tf_k); }`
        : `vec4 tf_layers_tex_${s.name}(highp vec3 p) { return tf_layers_lod_${s.name}(p, 0.0); }`);
    }
    lines.push(...aliases, ...globals, ...helpers, ...layerHelpers);
    if (stage === 'fragment' && /tf_srgb_decode\(/.test(text)) {
      lines.push('vec4 tf_srgb_decode(vec4 c) { return vec4(mix(c.rgb / 12.92, pow((c.rgb + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c.rgb)), c.a); }');
    }
    lines.push('', text.replace(/\n{3,}/g, '\n\n').trim(), '');
    out[stage] = lines.join('\n');
  }

  return {
    vertex: out.vertex,
    fragment: out.fragment,
    uniforms: [...uniforms.values()].map((u) => ({ name: u.name, type: u.type, count: u.count, storage: PACK[u.type]?.[0], constant: `tf_u_${u.name}`, stages: [...u.stages], synthetic: u.synthetic })),
    samplers: [...samplers.values()].filter((s) => s.stages).map((s) => ({ name: s.name, type: s.type, srgb: srgb.has(s.name), layers: s.type === 'sampler2DArray' || undefined, shadow: s.type === 'sampler2DShadow' || undefined })),
    attributes: [...attributes.values()].filter((a) => a.used).map((a) => ({ name: a.name, type: a.type, stream: a.stream })),
    constants: { vertex: [...constants.vertex], fragment: [...constants.fragment] },
    errors, warnings,
  };
}

/**
 * A uniform's value as the runtime sets it: a list of vec4 (or, for
 * matrices, 16-number column-major lists), one per array element.
 * Three.js uploads Color uniforms as stored (linear), so they pass through.
 */
export function packValue(u, value) {
  const one = (v) => {
    if (v == null) return [0, 0, 0, 0];
    if (typeof v === 'number') return [v, 0, 0, 0];
    if (typeof v === 'boolean') return [v ? 1 : 0, 0, 0, 0];
    if (v.isColor) return [v.r, v.g, v.b, 0];
    if (v.isVector2) return [v.x, v.y, 0, 0];
    if (v.isVector3) return [v.x, v.y, v.z, 0];
    if (v.isVector4 || v.isQuaternion) return [v.x, v.y, v.z, v.w];
    if (v.isMatrix4) return [...v.elements];
    if (v.isMatrix3) { const e = v.elements; return [e[0], e[1], e[2], 0, e[3], e[4], e[5], 0, e[6], e[7], e[8], 0, 0, 0, 0, 1]; }
    if (Array.isArray(v) || ArrayBuffer.isView(v)) {
      const a = Array.from(v);
      if (u.storage === 'mat4') {
        if (a.length === 9) return [a[0], a[1], a[2], 0, a[3], a[4], a[5], 0, a[6], a[7], a[8], 0, 0, 0, 0, 1];
        if (a.length === 4) return [a[0], a[1], 0, 0, a[2], a[3], 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
        return a.concat(Array(16).fill(0)).slice(0, 16);
      }
      return a.concat([0, 0, 0, 0]).slice(0, 4);
    }
    return null;
  };
  if (u.storage === 'mat4' && u.type === 'mat2' && value?.length === 4 && u.count === undefined) return [one(value)];
  if (u.count !== undefined) {
    const list = Array.isArray(value) ? value : [];
    // a flat number array for float[N] / vecN[N] (Three.js accepts both)
    const size = { float: 1, int: 1, uint: 1, bool: 1, vec2: 2, ivec2: 2, vec3: 3, ivec3: 3, vec4: 4, ivec4: 4 }[u.type];
    const items = list.length && typeof list[0] === 'number' && size ? Array.from({ length: Math.floor(list.length / size) }, (_, i) => list.slice(i * size, i * size + size)) : list;
    const out = [];
    for (let i = 0; i < u.count; i++) out.push(i < items.length ? one(items[i]) ?? (u.storage === 'mat4' ? Array(16).fill(0) : [0, 0, 0, 0]) : (u.storage === 'mat4' ? Array(16).fill(0) : [0, 0, 0, 0]));
    return out;
  }
  const v = one(value);
  return [v ?? (u.storage === 'mat4' ? Array(16).fill(0) : [0, 0, 0, 0])];
}
