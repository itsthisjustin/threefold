// One indexed glTF primitive per shared shape. Defold binds Model materials
// by the glTF material name. Textures belong to the Model, not the GLB.
import { packGLB } from '../../scene/glb.mjs';

export function instanceGLB(batch) {
  const parts = [], bufferViews = [], accessors = [];
  let offset = 0;
  function stream(array, type, size) {
    const index = type === 'SCALAR';
    const bytes = Buffer.from(array.buffer, array.byteOffset, array.byteLength);
    const accessor = { bufferView: bufferViews.length, componentType: index ? 5123 : 5126,
      count: array.length / size, type };
    bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: bytes.length, target: index ? 34963 : 34962 });
    parts.push(bytes);
    offset += bytes.length;
    return accessors.push(accessor) - 1;
  }
  const p = batch.positions;
  // Defold's glTF importer changes top-left UVs to bottom-left. The mesh
  // backend already uses bottom-left UVs, including the authored transform.
  const gltfUV = uv => uv.map((value, i) => i % 2 ? 1 - value : value);
  const attributes = {
    POSITION: stream(p, 'VEC3', 3),
    NORMAL: stream(batch.normals, 'VEC3', 3),
    TEXCOORD_0: stream(gltfUV(batch.uvs), 'VEC2', 2),
    COLOR_0: stream(batch.colors, 'VEC4', 4),
  };
  if (batch.uv1) attributes.TEXCOORD_1 = stream(gltfUV(batch.uv1), 'VEC2', 2);
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i++) {
    min[i % 3] = Math.min(min[i % 3], p[i]);
    max[i % 3] = Math.max(max[i % 3], p[i]);
  }
  Object.assign(accessors[0], { min, max });
  const indices = stream(batch.indices, 'SCALAR', 1);
  return packGLB({
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes, indices, material: 0 }] }],
    materials: [{ name: 'surface' }], buffers: [{ byteLength: offset }], bufferViews, accessors,
  }, Buffer.concat(parts));
}

// Store immutable parameters once in the shared material. Setting ten
// overrides on every Model also allocates ten render constants per copy.
// These values mirror the Mesh path in runtime/presentation.lua.
export function litModelMaterial(template, tag, mat, light = {}) {
  const vec = (v, w) => [v[0], v[1], v[2], w];
  const values = new Map(Object.entries({
    base_color: vec(mat.base_color, mat.alpha),
    emissive: vec(mat.emissive, 0),
    params: [mat.roughness, mat.metallic, 0, 0],
    fog_color: vec(light.background ?? [0, 0, 0], light.fog_density ?? 0),
    tex_params: mat.tex_params, tex_params2: mat.tex_params2, tex_params3: mat.tex_params3,
    light_dir: vec(light.sun_dir ?? [0, 1, 0], light.sun_intensity ?? 0),
    light_color: vec(light.sun_color ?? [1, 1, 1], 1),
    ambient: vec(light.ambient_color ?? [1, 1, 1], light.ambient_intensity ?? 0),
  }));
  const source = instanceMaterial(template, tag).replace(
    /(fragment_constants\s*\{\s*name: "([\w]+)"\s*type: CONSTANT_TYPE_USER\s*value\s*)\{[^}]*\}/g,
    (block, header, name) => {
      if (!values.has(name)) return block;
      const v = values.get(name);
      if (v.length !== 4 || !v.every(Number.isFinite)) throw Error('Invalid Model constant ' + name);
      values.delete(name);
      return header + '{ ' + v.map((n, i) => 'xyzw'[i] + ': ' + n).join(' ') + ' }';
    });
  if (values.size) throw Error('Missing Model material constants: ' + [...values.keys()].join(', '));
  // Use distinct names so the shared lighting constants never override a
  // game's individual Mesh uniforms (e.g. an inspection light).
  return source.replace('"/main/shaders/threefold.fp"', '"/main/shaders/threefold_instanced.fp"')
    .replace(/name: "(light_dir|light_color|ambient|fog_color)"/g, 'name: "instance_$1"');
}

// Keep all sampler and lighting declarations in the lit and depth templates.
// The instance transform is an attribute rather than a per-draw constant.
export function instanceMaterial(template, tag, depth = false) {
  const name = depth ? 'threefold_instanced_shadow' : 'threefold_instanced';
  const world = /vertex_constants\s*\{\s*name: "mtx_world"[^}]*\}/;
  if (!world.test(template)) throw Error('Missing world constant in material template');
  return template.replace(/^name: "[^"]+"/, 'name: "' + name + '"')
    .replace(/^tags: "[^"]+"/m, 'tags: "' + tag + '"')
    .replace(/^vertex_program: "[^"]+"/m, 'vertex_program: "/main/shaders/' + name + '.vp"')
    .replace(world, depth ? '' : `attributes {
  name: "instance_color"
  semantic_type: SEMANTIC_TYPE_NONE
  vector_type: VECTOR_TYPE_VEC4
  data_type: TYPE_FLOAT
  step_function: VERTEX_STEP_FUNCTION_INSTANCE
  double_values { v: 1 v: 1 v: 1 v: 1 }
}`);
}
