// Defold output for translated ShaderMaterials (roadmap R1, path A).
//
// Each translated material gets its own programs and .material:
//   main/shaders/tf_<material>.vp|.fp      from packages/compiler/glsl.mjs
//   main/materials/tf_<material>[_cast].material
// tagged by render state, so the render script draws it in the right pass:
//   tf_<opaque|blend|add>_<front|back|double>   + tf_cast when it casts sun shadows

import { BUILTIN_CONSTANTS } from '../glsl.mjs';

const WRAP = { repeat: 'WRAP_MODE_REPEAT', clamp: 'WRAP_MODE_CLAMP_TO_EDGE', mirror: 'WRAP_MODE_MIRRORED_REPEAT' };

/** Filter constants accepted by a Defold material sampler. */
export function samplerFilters(smp) {
  const texel = smp.min_filter === 'nearest' ? 'NEAREST' : 'LINEAR';
  const level = smp.mip_filter === 'nearest' ? 'NEAREST' : 'LINEAR';
  return {
    min: 'FILTER_MODE_MIN_' + texel + (smp.mipmaps === false ? '' : '_MIPMAP_' + level),
    mag: smp.filter === 'nearest' ? 'FILTER_MODE_MAG_NEAREST' : 'FILTER_MODE_MAG_LINEAR',
  };
}

/** The render-state tag the render script draws a shader material under (a customDepthMaterial: shadow passes only). */
export function shaderTag(state, depth, pass) {
  if (depth) return `tf_depth_${state.side}`;
  const blend = state.blending === 'additive' ? 'add' : state.blending === 'none' ? 'opaque' : 'blend';
  // a declared pass's materials: drawn only by that pass (render script: threefold passes)
  if (pass !== undefined && pass !== null) return `tfp${pass}_${blend}_${state.side}`;
  return `tf_${blend}_${state.side}`;
}

/** The safe base name of a material's generated files. */
export const shaderFileName = (matId) => `tf_${matId.replace(/[^A-Za-z0-9_]/g, '_')}`;

function constantBlock(kind, name, type, count) {
  let s = `${kind} {\n  name: ${JSON.stringify(name)}\n  type: ${type}\n`;
  if (type === 'CONSTANT_TYPE_USER') for (let i = 0; i < (count ?? 1); i++) s += '  value {\n    x: 0.0\n    y: 0.0\n    z: 0.0\n    w: 0.0\n  }\n';
  return s + '}\n';
}

/** The .material text for a translated shader (depth: as a customDepthMaterial, drawn in shadow passes only). */
export function shaderMaterialText(matId, shader, cast, depth) {
  const base = shaderFileName(matId);
  let s = `name: ${JSON.stringify(base + (depth ? '_depth' : cast ? '_cast' : ''))}\ntags: ${JSON.stringify(shaderTag(shader.state, depth, shader.pass))}\n`;
  if (cast && !depth) s += 'tags: "tf_cast"\n';
  s += `vertex_program: "/main/shaders/${base}.vp"\nfragment_program: "/main/shaders/${base}.fp"\nvertex_space: VERTEX_SPACE_LOCAL\n`;
  for (const [stage, kind] of [['vertex', 'vertex_constants'], ['fragment', 'fragment_constants']]) {
    for (const c of shader.constants[stage]) s += constantBlock(kind, c, BUILTIN_CONSTANTS[c].type, BUILTIN_CONSTANTS[c].count);
    for (const u of shader.uniforms) {
      if (!u.stages.includes(stage)) continue;
      s += constantBlock(kind, u.constant, u.storage === 'mat4' ? 'CONSTANT_TYPE_USER_MATRIX4' : 'CONSTANT_TYPE_USER', u.count);
    }
  }
  for (const smp of shader.samplers) {
    const { min, mag } = samplerFilters(smp);
    s += `samplers {\n  name: ${JSON.stringify(smp.name)}\n  wrap_u: ${WRAP[smp.wrap?.[0]] || WRAP.clamp}\n  wrap_v: ${WRAP[smp.wrap?.[1]] || WRAP.clamp}\n` +
      (smp.anisotropy > 1 ? `  max_anisotropy: ${smp.anisotropy}\n` : '') +
      `  filter_min: ${min}\n  filter_mag: ${mag}\n}\n`;
  }
  return s + 'max_page_count: 0\n';
}

/** Runtime data for one shader mesh: each uniform's constant and its packed initial value. */
export function shaderMeshData(shader) {
  return shader.uniforms.map((u) => ({
    name: u.name, type: u.type, constant: u.constant, matrix: u.storage === 'mat4' || undefined, array: u.count !== undefined || undefined,
    value: u.value,
  }));
}

/** Warnings for what a translated shader material can't do yet in this batch. */
export function shaderWarnings(matId, shader, b, quad) {
  const w = [];
  if (b.morph) w.push(`${matId}: a translated ShaderMaterial on a mesh with morph targets is drawn in its base shape`);
  if (b.viewmodel) w.push(`${matId}: translated ShaderMaterials in a viewmodel are drawn with the world`);
  if (quad) return w;              // a full-screen pass draws without depth, as Three.js's quads do
  if (!shader.state.depth_test) w.push(`${matId}: depthTest false is not supported; depth-tested`);
  if (!shader.state.depth_write && shader.state.blending === 'none') w.push(`${matId}: depthWrite false on an opaque material is not supported; it writes depth`);
  return w;
}
