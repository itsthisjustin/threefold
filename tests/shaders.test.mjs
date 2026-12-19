// Translated ShaderMaterials (roadmap R1, path A): the GLSL translator, the
// IR, batching in object space, and the generated Defold material.
// The rendered result is checked by `bin/threefold compare scenes/shaders.js`.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { translate, packValue } from '../packages/compiler/glsl.mjs';
import { normalize } from '../packages/scene/index.mjs';
import { compile, subtreeBounds } from '../packages/compiler/compile.mjs';
import { passesData } from '../packages/compiler/backends/defold.mjs';
import { shaderMaterialText, shaderTag } from '../packages/compiler/backends/defold_shader.mjs';

const VS = 'varying vec2 vUv;\nvoid main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';

test('built-in matrices, attributes and GLSL ES 1.00 forms map onto Defold', () => {
  const r = translate({
    vertexShader: VS,
    fragmentShader: 'uniform sampler2D map;\nvarying vec2 vUv;\nvoid main() { gl_FragColor = texture2D(map, vUv) * float(isOrthographic) + vec4(cameraPosition, 1.0); }',
  });
  assert.deepEqual(r.errors, []);
  assert.match(r.vertex, /^#version 140/);
  assert.match(r.vertex, /#define projectionMatrix mtx_proj\n#define uv texcoord0\nhighp mat4 modelViewMatrix;/);
  assert.match(r.vertex, /void main\(\) \{\n {4}modelViewMatrix = mtx_view \* mtx_world;\n vUv = uv; gl_Position = projectionMatrix \* modelViewMatrix \* vec4\(position, 1\.0\);/);
  assert.match(r.vertex, /in highp vec2 texcoord0;/);
  assert.match(r.vertex, /out highp vec2 vUv;/);
  assert.match(r.fragment, /in highp vec2 vUv;/);
  assert.match(r.fragment, /tf_FragColor = texture\(map, vUv\) \* float\(isOrthographic\) \+ vec4\(cameraPosition, 1\.0\)/);
  assert.match(r.fragment, /cameraPosition = tf_camera\.xyz;\n {4}isOrthographic = tf_camera\.w > 0\.5;/);
  assert.deepEqual(r.constants, { vertex: ['mtx_proj', 'mtx_view', 'mtx_world'], fragment: ['tf_camera'] });
  assert.deepEqual(r.samplers.map((s) => s.name), ['map']);
});

test('user uniforms are packed into vec4 / mat4 constants and unpacked at every use', () => {
  const r = translate({
    vertexShader: VS,
    fragmentShader: `uniform float a; uniform vec3 c; uniform int n; uniform bool on; uniform mat3 m; uniform vec4 list[COUNT];
      void main() { vec3 x = m * c * a; for (int i = 0; i < 4; i++) if (i < n && on) x += list[i].rgb; gl_FragColor = vec4(x, 1.0); }`,
    defines: { COUNT: 4 },
  });
  assert.deepEqual(r.errors, []);
  assert.match(r.fragment, /highp vec4 tf_u_a;/);
  assert.match(r.fragment, /highp mat4 tf_u_m;/);
  assert.match(r.fragment, /highp vec4 tf_u_list\[4\];/);
  // the author's code is untouched; main() unpacks into globals of the declared types
  assert.match(r.fragment, /vec3 x = m \* c \* a;/);
  assert.match(r.fragment, /^highp float a;\nhighp vec3 c;\nhighp int n;\nbool on;\nhighp mat3 m;$/m);
  assert.match(r.fragment, /void main\(\) \{\n {4}a = tf_u_a\.x;\n {4}c = tf_u_c\.xyz;\n {4}n = int\(tf_u_n\.x\);\n {4}on = \(tf_u_on\.x != 0\.0\);\n {4}m = mat3\(tf_u_m\);/);
  assert.match(r.fragment, /#define list tf_u_list/);
  assert.match(r.fragment, /#define COUNT 4/);
  const list = r.uniforms.find((u) => u.name === 'list');
  assert.deepEqual(packValue(list, [new THREE.Vector4(1, 2, 3, 4)]), [[1, 2, 3, 4], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]]);
  assert.deepEqual(packValue(r.uniforms.find((u) => u.name === 'c'), new THREE.Color(0.5, 0.25, 1)), [[0.5, 0.25, 1, 0]]);
  assert.deepEqual(packValue(r.uniforms.find((u) => u.name === 'on'), true), [[1, 0, 0, 0]]);
  assert.equal(packValue(r.uniforms.find((u) => u.name === 'm'), new THREE.Matrix3())[0].length, 16);
});

test('several declarations on one line, GLSL3 outputs and RawShaderMaterial built-ins', () => {
  const r = translate({
    raw: true,
    vertexShader: 'precision highp float; uniform mat4 modelMatrix; uniform mat4 viewMatrix, projectionMatrix; in vec3 position; out vec3 vP; out float vD;\nvoid main() { vP = position; vD = 1.0; gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0); }',
    fragmentShader: 'precision highp float; in vec3 vP; in float vD; out vec4 color;\nvoid main() { color = vec4(vP * vD, 1.0); }',
  });
  assert.deepEqual(r.errors, []);
  assert.doesNotMatch(r.vertex, /uniform mat4 modelMatrix/);
  assert.match(r.vertex, /#define modelMatrix mtx_world\n#define viewMatrix mtx_view\n#define projectionMatrix mtx_proj/);
  assert.match(r.vertex, /out highp vec3 vP;\nout highp float vD;/);
  assert.match(r.fragment, /out highp vec4 color;/);
  assert.doesNotMatch(r.fragment, /tf_FragColor/);
});

test('sRGB-tagged textures are decoded in the shader, as Three.js decodes them in hardware', () => {
  const r = translate({ vertexShader: VS, fragmentShader: 'uniform sampler2D a, b; varying vec2 vUv;\nvoid main() { gl_FragColor = texture2D(a, vUv) + texture2D(b, vUv * vec2(2.0, (1.0))); }', srgbSamplers: ['b'] });
  assert.match(r.fragment, /texture\(a, vUv\) \+ tf_srgb_decode\(texture\(b, vUv \* vec2\(2\.0, \(1\.0\)\)\)\)/);
  assert.match(r.fragment, /vec4 tf_srgb_decode\(vec4 c\)/);
});

test('what needs Three.js itself is refused with the line and a way out', () => {
  const r = translate({ vertexShader: VS, fragmentShader: 'uniform vec4 l[2];\n#include <lights_pars_begin>\nstruct S { float a; };\nuniform S s;\nvoid main() { gl_FragColor = vec4(1.0); }' });
  assert.ok(r.errors.some((e) => /fragment shader line 2: Three\.js shader chunk <lights_pars_begin>/.test(e)), r.errors.join('\n'));
  assert.ok(r.errors.some((e) => /uniform s of type S is not supported/.test(e)), r.errors.join('\n'));
});

function shaderScene() {
  const root = new THREE.Group();
  root.name = 'root';
  const mat = new THREE.ShaderMaterial({
    name: 'wobble',
    vertexShader: 'attribute float heat; varying float vH; void main() { vH = heat; gl_Position = projectionMatrix * modelViewMatrix * vec4(position + normal * sin(position.y), 1.0); }',
    fragmentShader: 'uniform vec3 tint; varying float vH; void main() { gl_FragColor = vec4(tint * vH, 1.0); }',
    uniforms: { tint: { value: new THREE.Color(1, 0.5, 0) } },
  });
  const geo = new THREE.BoxGeometry(1, 1, 1);
  geo.setAttribute('heat', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count).fill(0.25), 1));
  const holder = new THREE.Group();
  holder.name = 'holder';
  holder.userData.threefold = { id: 'holder', script: 'threefold:button' };
  holder.position.set(3, 0, 0);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'box';
  mesh.position.set(0, 2, 0);
  holder.add(mesh);
  root.add(holder);
  // a material that opts into merging: its meshes batch in their group's space
  const world = new THREE.ShaderMaterial({ name: 'flat', vertexShader: VS, fragmentShader: 'void main() { gl_FragColor = vec4(1.0); }' });
  world.userData.threefold = { space: 'world' };
  for (const x of [-2, -3]) { const m = new THREE.Mesh(new THREE.BoxGeometry(), world); m.position.x = x; root.add(m); }
  return root;
}

test('a shader mesh keeps its object space; its parent still owns its bounds', () => {
  const ir = normalize(shaderScene(), { id: 't' });
  assert.deepEqual(ir.diagnostics.filter((d) => d.level === 'error'), []);
  const m = ir.materials.wobble;
  assert.equal(m.shader.uniforms[0].constant, 'tf_u_tint');
  assert.deepEqual(m.shader.uniforms[0].value, [[1, 0.5, 0, 0]]);
  const box = ir.nodes.find((n) => n.name === 'box');
  assert.equal(box.group, box.id, 'own game object');
  assert.equal(box.object_space, true);
  const b = subtreeBounds(ir, 'holder');
  assert.ok(!b.isEmpty() && Math.abs(b.max.y - 2.5) < 1e-6, 'the holder\'s bounds include the shader mesh');
  const c = compile(ir);
  const wobble = c.batches.find((x) => x.material === 'wobble');
  assert.equal(wobble.positions[1], 0.5, 'vertices stay in the mesh\'s own space');
  assert.equal(wobble.custom.heat.size, 1);
  assert.equal(wobble.custom.heat.data[0], 0.25);
  const flat = c.batches.filter((x) => x.material === 'flat');
  assert.equal(flat.length, 1, 'space: world merges');
  assert.equal(flat[0].triangles, 24);
});

test('the generated Defold material carries the constants, samplers and render-state tags', () => {
  const ir = normalize(shaderScene(), { id: 't' });
  const sh = ir.materials.wobble.shader;
  const text = shaderMaterialText('wobble', sh, true);
  assert.match(text, /tags: "tf_opaque_front"\ntags: "tf_cast"/);
  assert.match(text, /vertex_space: VERTEX_SPACE_LOCAL/);
  assert.match(text, /fragment_constants \{\n {2}name: "tf_u_tint"\n {2}type: CONSTANT_TYPE_USER/);
  assert.equal(shaderTag({ blending: 'additive', side: 'double' }), 'tf_add_double');
  assert.equal(shaderTag({ blending: 'normal', side: 'back' }), 'tf_blend_back');
});

test('uniform and attribute names reused as locals and parameters keep GLSL scoping', () => {
  const r = translate({
    vertexShader: `uniform float time;
      float wave(float time) { return sin(time); }           // a parameter named like the uniform
      void main() { vec2 uv = uv * 2.0; float k = wave(time) + uv.x; gl_Position = modelViewMatrix * vec4(position * k, 1.0); }`,
    fragmentShader: `uniform vec3 tint; uniform vec4 l[2];
      vec3 shade(vec3 tint) { return tint * 0.5; }
      void main() { vec4 copy[2] = l; gl_FragColor = vec4(shade(tint) + copy[1].rgb, 1.0); }`,
  });
  assert.deepEqual(r.errors, []);
  // the parameter stays a declaration; main fills the global from the packed constant
  assert.match(r.vertex, /float wave\(float time\) \{ return sin\(time\); \}/);
  assert.match(r.vertex, /^highp float time;$/m);
  assert.match(r.vertex, /void main\(\) \{\n {4}modelViewMatrix = mtx_view \* mtx_world;\n {4}time = tf_u_time\.x;/);
  assert.match(r.vertex, /vec2 uv = uv \* 2\.0;/);                 // shadowing, through #define uv texcoord0
  assert.match(r.vertex, /#define uv texcoord0/);
  assert.match(r.fragment, /vec3 shade\(vec3 tint\) \{ return tint \* 0\.5; \}/);
  assert.match(r.fragment, /#define l tf_u_l/);                     // vec4 arrays alias the constant
  assert.match(r.fragment, /vec4 copy\[2\] = l;/);
});

test('a customDepthMaterial casts the shadow in place of the mesh', () => {
  const root = new THREE.Group();
  const vs = 'uniform float k; void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position * k, 1.0); }';
  const uniforms = { k: { value: 2 } };
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.ShaderMaterial({ name: 'look', vertexShader: vs, fragmentShader: 'void main() { gl_FragColor = vec4(1.0); }', uniforms }));
  mesh.customDepthMaterial = new THREE.ShaderMaterial({ name: 'cast', vertexShader: vs, fragmentShader: 'void main() { gl_FragColor = vec4(1.0); }', uniforms });
  root.add(mesh);
  const c = compile(normalize(root, { id: 't' }));
  const look = c.batches.find((b) => b.material === 'look'), cast = c.batches.find((b) => b.material === 'cast');
  assert.equal(look.cast_shadow, false, 'the mesh itself no longer casts through the generic depth material');
  assert.equal(cast.depth, true);
  assert.equal(cast.triangles, look.triangles);
  assert.match(shaderMaterialText('cast', c.ir.materials.cast.shader, true, true), /^name: "tf_cast_depth"\ntags: "tf_depth_front"\nvertex_program/);
});

test('pure chunks are included; the skinning chunks skin with ThreeFold\'s bones on a SkinnedMesh', () => {
  const vs = '#include <common>\nuniform float k;\n#include <skinning_pars_vertex>\nvoid main() {\n#include <beginnormal_vertex>\n#include <skinbase_vertex>\n#include <skinnormal_vertex>\n#include <begin_vertex>\n#include <skinning_vertex>\ntransformed *= k;\n#include <project_vertex>\n}';
  const fs = 'void main() { gl_FragColor = vec4(saturate(1.5)); }';     // saturate() from <common>... in the fragment stage it is not included
  const plain = translate({ vertexShader: vs, fragmentShader: fs.replace('saturate(1.5)', '1.0') });
  assert.deepEqual(plain.errors, []);
  assert.ok(!plain.constants.vertex.includes('bones') && !/getBoneMatrix\(/.test(plain.vertex.split('void main')[1]), 'without USE_SKINNING the chunks are empty');
  const skinned = translate({ vertexShader: vs, fragmentShader: fs.replace('saturate(1.5)', '1.0'), skinned: true });
  assert.deepEqual(skinned.errors, []);
  assert.ok(skinned.constants.vertex.includes('bones'));
  assert.match(skinned.vertex, /highp vec4 bones\[192\];/);
  assert.match(skinned.vertex, /^#define PI 3\.14/m, 'a chunk\'s #defines stay on their own lines');
  assert.match(skinned.vertex, /bindMatrixInverse = tf_inverse_affine\(mtx_world\);/);
  assert.ok(!/\binverse\(/.test(skinned.vertex), 'no inverse(): GLSL ES 1.00 lacks it');
  assert.ok(skinned.attributes.some((a) => a.name === 'skinIndex' && a.stream === 'skin_index'));
  // messages give the author's line, past the chunks
  const bad = translate({ vertexShader: '#include <common>\nuniform S s;\nvoid main() { gl_Position = vec4(0.0); }', fragmentShader: fs.replace('saturate(1.5)', '1.0') });
  assert.ok(bad.errors.some((e) => /^vertex shader line 2: uniform s/.test(e)), bad.errors.join('\n'));
});

test('a SkinnedMesh with a ShaderMaterial: skinned variant, bones from the runtime, a skinned shadow', () => {
  const geo = new THREE.CylinderGeometry(0.1, 0.1, 1, 8, 4); geo.translate(0, 0.5, 0);
  const n = geo.attributes.position.count;
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(n * 4).map((_, i) => (i % 4 === 0 && geo.attributes.position.getY(i / 4) > 0.5 ? 1 : 0)), 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(new Float32Array(n * 4).map((_, i) => (i % 4 === 0 ? 1 : 0)), 4));
  const a = new THREE.Bone(), b = new THREE.Bone(); b.position.y = 0.5; a.add(b);
  const vs = '#include <skinning_pars_vertex>\nvoid main() {\n#include <skinbase_vertex>\n#include <begin_vertex>\n#include <skinning_vertex>\n#include <project_vertex>\n}';
  const mat = new THREE.ShaderMaterial({ name: 'skin', vertexShader: vs, fragmentShader: 'void main() { gl_FragColor = vec4(1.0); }' });
  const mesh = new THREE.SkinnedMesh(geo, mat); mesh.add(a); mesh.bind(new THREE.Skeleton([a, b]));
  const still = new THREE.Mesh(geo, mat); still.position.x = 1;     // the same material on a plain mesh: unskinned
  const root = new THREE.Group(); root.add(mesh, still); root.updateMatrixWorld(true);
  const ir = normalize(root, { id: 't' });
  assert.deepEqual(ir.diagnostics.filter((d) => d.level === 'error'), []);
  assert.ok(ir.materials.skin_skinned?.shader.constants.vertex.includes('bones'));
  assert.ok(!ir.materials.skin.shader.constants.vertex.includes('bones'));
  const c = compile(ir);
  const sk = c.batches.find((x) => x.material === 'skin_skinned');
  assert.ok(sk.skin && sk.skin_index?.length, 'the skinned batch carries skin streams');
  assert.equal(sk.cast_shadow, false);
  const depth = c.batches.find((x) => x.depth);
  assert.equal(depth?.material, 'skinned_depth_front_skinned', 'Three.js casts a skinned mesh skinned: a translated depth material');
  assert.ok(depth.skin_index?.length);
});

test('cameraPosition in the vertex stage comes from the view matrix (Defold gives a user constant to one stage only)', () => {
  const r = translate({ vertexShader: 'varying vec3 e; void main() { e = cameraPosition - position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying vec3 e; void main() { gl_FragColor = vec4(normalize(e) + cameraPosition * 0.0, 1.0); }' });
  assert.deepEqual(r.errors, []);
  assert.match(r.vertex, /cameraPosition = -vec3\(dot\(mtx_view\[0\]\.xyz, mtx_view\[3\]\.xyz\)/);
  assert.ok(!r.constants.vertex.includes('tf_camera'));
  assert.match(r.fragment, /cameraPosition = tf_camera\.xyz;/);
});

test('shader samplers preserve independent mip filters and anisotropy on shared pixels', () => {
  const pixels = new Uint8Array(4 * 4 * 4);
  const cases = [
    [THREE.NearestFilter, 'NEAREST'],
    [THREE.LinearFilter, 'LINEAR'],
    [THREE.NearestMipmapNearestFilter, 'NEAREST_MIPMAP_NEAREST'],
    [THREE.LinearMipmapNearestFilter, 'LINEAR_MIPMAP_NEAREST'],
    [THREE.NearestMipmapLinearFilter, 'NEAREST_MIPMAP_LINEAR', 2],
    [THREE.LinearMipmapLinearFilter, 'LINEAR_MIPMAP_LINEAR', 4],
    [THREE.LinearMipmapLinearFilter, 'LINEAR_MIPMAP_LINEAR', undefined, { magFilter: THREE.NearestFilter }],
    [THREE.LinearMipmapLinearFilter, 'LINEAR', undefined, { generateMipmaps: false }],
    [THREE.LinearMipmapLinearFilter, 'LINEAR_MIPMAP_LINEAR', undefined, { anisotropy: 1 }],
  ];
  const uniforms = {}, declarations = [], samples = [];
  cases.forEach(([minFilter, , max, overrides], i) => {
    const map = new THREE.DataTexture(pixels, 4, 4);
    Object.assign(map, { minFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, anisotropy: max ?? 8 }, overrides);
    uniforms['tex' + i] = { value: map };
    declarations.push('uniform sampler2D tex' + i + ';');
    samples.push('texture2D(tex' + i + ', vUv)');
  });
  const mat = new THREE.ShaderMaterial({ uniforms, vertexShader: VS,
    fragmentShader: declarations.join('\n') + '\nvarying vec2 vUv; void main() { gl_FragColor = ' + samples.join(' + ') + '; }' });
  const ir = normalize(new THREE.Mesh(new THREE.PlaneGeometry(), mat));
  assert.deepEqual(ir.diagnostics.filter(d => d.level === 'error'), []);
  const { shader } = Object.values(ir.materials).find(m => m.shader);
  assert.equal(new Set(shader.samplers.map(s => s.texture)).size, 1);
  const blocks = shaderMaterialText('filters', shader).split('samplers {').slice(1);
  cases.forEach(([, mode, max], i) => {
    const block = blocks.find(s => s.includes('name: "tex' + i + '"'));
    assert.equal(block.match(/filter_min: FILTER_MODE_MIN_(\w+)/)[1], mode);
    assert.equal(block.match(/max_anisotropy: (\S+)/)?.[1], max?.toString());
  });
});

test('a texture array becomes its stacked layers, sampled by round(layer) with the derivatives of the original coordinates', () => {
  const r = translate({ vertexShader: 'varying vec2 v; void main() { v = uv; gl_Position = vec4(position, 1.0); }',
    fragmentShader: 'uniform highp sampler2DArray weave; varying vec2 v; void main() { gl_FragColor = texture(weave, vec3(v * 3.0, 2.0)); }', glslVersion: '300 es' });
  assert.deepEqual(r.errors, []);
  assert.match(r.fragment, /uniform highp sampler2D weave;/);
  assert.match(r.fragment, /tf_layers_tex_weave\(\s*vec3\(v \* 3\.0, 2\.0\)\)/);
  assert.match(r.fragment, /textureGrad\(weave, tf_q, dFdx\(p\.xy\) \* tf_k/);
  assert.ok(r.uniforms.some((u) => u.name === 'tf_layers_weave' && u.synthetic));
  assert.equal(r.samplers[0].layers, true);
  // in the compiler: the layer count and the stacked texture
  const data = new Uint8Array(2 * 2 * 3 * 4).map((_, i) => i);
  const arr = new THREE.DataArrayTexture(data, 2, 2, 3); arr.needsUpdate = true;
  arr.generateMipmaps = true;
  arr.minFilter = THREE.LinearMipmapLinearFilter;
  arr.magFilter = THREE.LinearFilter;
  arr.anisotropy = 4;
  const mat = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: { weave: { value: arr } },
    vertexShader: 'out vec2 v; void main() { v = uv; gl_Position = vec4(position, 1.0); }',
    fragmentShader: 'uniform highp sampler2DArray weave; in vec2 v; out vec4 c; void main() { c = texture(weave, vec3(v, 1.0)); }' });
  const root = new THREE.Group(); root.add(new THREE.Mesh(new THREE.PlaneGeometry(), mat));
  const ir = normalize(root, { id: 't' });
  assert.deepEqual(ir.diagnostics.filter((d) => d.level === 'error'), []);
  const m = Object.values(ir.materials).find((x) => x.shader);
  assert.deepEqual(m.shader.uniforms.find((u) => u.name === 'tf_layers_weave').value[0].slice(0, 1), [3]);
  const tex = ir.textures[m.shader.samplers[0].texture];
  assert.deepEqual([tex.width, tex.height], [2, 6]);
  assert.match(shaderMaterialText('weave', m.shader), /max_anisotropy: 4\b/);
});

test('an InstancedMesh under a ShaderMaterial keeps its instances for the shader: instanceMatrix, instanceColor, instanced attributes, gl_VertexID', () => {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3));
  geo.setAttribute('specimen', new THREE.InstancedBufferAttribute(new Float32Array([5, 7]), 1));
  const mat = new THREE.ShaderMaterial({
    vertexShader: 'attribute float specimen; varying vec3 vTint; void main() { vec3 p = position + vec3(float(gl_VertexID), specimen, 0.0);\n#ifdef USE_INSTANCING_COLOR\nvTint = instanceColor;\n#endif\n#ifdef USE_INSTANCING\ngl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(p, 1.0);\n#endif\n}',
    fragmentShader: 'varying vec3 vTint; void main() { gl_FragColor = vec4(vTint, 1.0); }',
  });
  const mesh = new THREE.InstancedMesh(geo, mat, 2);
  mesh.setMatrixAt(0, new THREE.Matrix4().makeTranslation(10, 0, 0));
  mesh.setMatrixAt(1, new THREE.Matrix4().makeTranslation(0, 0, -3));
  mesh.setColorAt(0, new THREE.Color(1, 0, 0)); mesh.setColorAt(1, new THREE.Color(0, 0, 1));
  const root = new THREE.Group(); root.add(mesh);
  const ir = normalize(root, { id: 't' });
  assert.deepEqual(ir.diagnostics.filter((d) => d.level === 'error'), []);
  const m = Object.values(ir.materials).find((x) => x.shader);
  assert.match(m.id, /instanced_colour/);
  assert.match(m.shader.vertex, /instanceMatrix = mat4\(tf_instance_c0, tf_instance_c1, tf_instance_c2, tf_instance_c3\);/);
  assert.match(m.shader.vertex, /int\(tf_vertex_id\)/);
  assert.match(m.shader.vertex, /vTint = instanceColor;/);
  assert.deepEqual(m.shader.attributes.map((a) => a.stream).sort(), ['instanceColor', 'position', 'specimen', 'tf_instance_c0', 'tf_instance_c1', 'tf_instance_c2', 'tf_instance_c3', 'tf_vertex_id'].sort());
  const node = ir.nodes.find((n) => n.mesh?.materials.includes(m.id));
  const g = ir.geometries[node.mesh.geometry];
  const A = (name) => Array.from(g.attributes[name].array);
  assert.deepEqual(A('custom_tf_vertex_id'), [0, 1, 2, 0, 1, 2]);
  assert.deepEqual(A('custom_specimen'), [5, 5, 5, 7, 7, 7]);
  assert.deepEqual(A('custom_tf_instance_c3').slice(0, 4), [10, 0, 0, 1]);
  assert.deepEqual(A('custom_tf_instance_c3').slice(12, 16), [0, 0, -3, 1]);
  assert.deepEqual(A('custom_instanceColor').slice(9, 12), [0, 0, 1]);
  assert.deepEqual(A('position').slice(9, 12), [0, 0, 0]);   // local: the shader places it
});

test('half-float attributes reach the shader as their values, not their 16-bit patterns', () => {
  const geo = new THREE.PlaneGeometry();
  const h = (x) => THREE.DataUtils.toHalfFloat(x);
  geo.setAttribute('surface', new THREE.Float16BufferAttribute(new Uint16Array([h(1), h(2.5), h(-3), h(0.25)]), 1));
  const mat = new THREE.ShaderMaterial({ vertexShader: 'attribute float surface; varying float s; void main() { s = surface; gl_Position = vec4(position, 1.0); }',
    fragmentShader: 'varying float s; void main() { gl_FragColor = vec4(s); }' });
  const root = new THREE.Group(); root.add(new THREE.Mesh(geo, mat));
  const ir = normalize(root, { id: 't' });
  const g = Object.values(ir.geometries)[0];
  assert.deepEqual(Array.from(g.attributes.custom_surface.array), [1, 2.5, -3, 0.25]);
});

test('shadow samplers compare through tf_shadow, parameters included; a second output keeps gl_FragColor at location 0', () => {
  const r = translate({ glslVersion: '300 es', vertexShader: 'void main() { gl_Position = vec4(position, 1.0); }',
    fragmentShader: [
      'uniform highp sampler2DShadow sun, moon;',
      'float pcf(highp sampler2DShadow m, vec3 p) { vec2 r = 1.0 / vec2(textureSize(m, 0)); return texture(m, p + vec3(r, 0.0)); }',
      'layout(location = 1) out vec4 extra;',
      'void main() { gl_FragColor = vec4(pcf(sun, vec3(0.5)) * texture(moon, vec3(0.2))); extra = vec4(1.0); }',
    ].join('\n') });
  assert.deepEqual(r.errors, []);
  assert.match(r.fragment, /uniform highp sampler2D sun;/);
  assert.match(r.fragment, /float pcf\(highp sampler2D m, vec3 p\)/);
  assert.match(r.fragment, /return tf_shadow\(m,/);
  assert.match(r.fragment, /tf_shadow\(moon,/);
  assert.match(r.fragment, /float tf_shadow\(highp sampler2D s, highp vec3 p\)/);
  // GLSL 1.40: outputs in location order, without layout qualifiers (Defold numbers them in order)
  assert.doesNotMatch(r.fragment, /layout\s*\(/);
  assert.ok(r.fragment.indexOf('out highp vec4 tf_FragColor;') < r.fragment.indexOf('vec4 extra;'));
  assert.ok(r.samplers.find((x) => x.name === 'sun').shadow);
});

test('declared passes: targets, pass scenes with their own camera and tags, depth materials, quads reading targets', async () => {
  const sun = new THREE.OrthographicCamera(-2, 2, 2, -2, 0.5, 10);
  sun.position.set(0, 5, 0); sun.lookAt(0, 0, 0); sun.updateMatrixWorld();
  const shadow = new THREE.WebGLRenderTarget(512, 256, { samples: 4 });
  shadow.depthTexture = new THREE.DepthTexture(512, 256, THREE.UnsignedShortType);
  shadow.depthTexture.compareFunction = THREE.LessEqualCompare;
  const hdr = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  hdr.userData = { threefold: { size: { share: 0.5, round: 'ceil' } } };
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: { sunMap: { value: shadow.depthTexture } }, vertexShader: VS,
    fragmentShader: 'uniform highp sampler2DShadow sunMap;\nvarying vec2 vUv;\nvoid main() { gl_FragColor = vec4(texture(sunMap, vec3(vUv, 0.5))); }',
  }));
  const casters = new THREE.Scene();
  casters.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshDepthMaterial({ colorWrite: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2 })));
  const finish = new THREE.ShaderMaterial({ uniforms: { film: { value: hdr.texture }, grain: { value: null } }, vertexShader: VS,
    fragmentShader: 'uniform sampler2D film, grain;\nvarying vec2 vUv;\nvoid main() { gl_FragColor = texture2D(film, vUv) + texture2D(grain, vUv); }' });
  const root = new THREE.Group(); root.add(floor);
  const ir = normalize(root, { id: 'p', passes: [
    { name: 'sun', scene: casters, camera: sun, target: shadow, once: true },
    { name: 'world', scene: 'main', target: hdr, clear: { color: [0, 0, 0, 1] } },
    { name: 'finish', material: finish, target: null, clear: { depth: false } },
  ] });
  assert.deepEqual(ir.diagnostics.filter((d) => d.level === 'error'), []);
  assert.ok(ir.diagnostics.some((d) => /sampler grain is null/.test(d.message)), 'a null sampler reads as Three.js empty texture');
  // the shadow map keeps depth only (nothing reads its colour); the HDR target is half the window, half float
  assert.deepEqual(ir.targets[0].color, []);
  assert.deepEqual(ir.targets.map(t => t.samples), [1, 4]);
  assert.ok(ir.diagnostics.some(d => d.level === 'warning' && /target 0: .*sampled depth texture/.test(d.message)));
  assert.deepEqual(ir.targets[0].size, { fixed: [512, 256] });
  assert.equal(ir.targets[0].depth.type, 16);
  assert.deepEqual(ir.targets[1].size, { share: [0.5, 0.5], round: ['ceil', 'ceil'] });
  assert.equal(ir.targets[1].color[0].pixel, 'rgba16f');
  assert.deepEqual(ir.passes.map((p) => [p.name, p.scene, p.target, p.once]), [['sun', 'own', 0, true], ['world', 'main', 1, false], ['finish', 'own', null, false]]);
  assert.equal(ir.passes[0].camera.view.length, 16);
  assert.equal(ir.passes[2].camera, 'quad');
  // the floor samples the shadow map's depth unfiltered; the depth material is a translated shader of pass 0 with its offset
  const floorMat = Object.values(ir.materials).find((m) => m.shader?.samplers.some((s) => s.name === 'sunMap'));
  const smp = floorMat.shader.samplers.find((s) => s.name === 'sunMap');
  assert.deepEqual(smp.target, { target: 0, attachment: 'depth' });
  assert.equal(smp.filter, 'nearest');
  assert.ok(smp.shadow);
  const depth = Object.values(ir.materials).find((m) => m.shader?.pass === 0);
  assert.deepEqual(depth.shader.state.polygon_offset, [1, 2]);
  assert.equal(depth.shader.state.color_write, false);
  assert.equal(shaderTag(depth.shader.state, false, 0), 'tfp0_opaque_front');
  const quad = Object.values(ir.materials).find((m) => m.shader?.pass === 2);
  assert.deepEqual(quad.shader.samplers.find((s) => s.name === 'film').target, { target: 1, attachment: 0 });
  // pass geometry stays out of the scene's bounds (lighting, framing)
  const c = compile(ir);
  assert.deepEqual(passesData(ir, c.batches, []).passes.map(p => p.opaque_quad_side), [undefined, undefined, 'front']);
  quad.shader.state.blending = 'additive';
  assert.equal(passesData(ir, c.batches, []).passes[2].opaque_quad_side, undefined);
  assert.ok(c.batches.some((b) => b.pass === 0) && c.batches.some((b) => b.pass === 2));
});

test('invalid sample counts fail before Defold creates the render target', () => {
  const target = new THREE.WebGLRenderTarget(32, 32);
  const passes = [{ scene: 'main', target }, { scene: 'main', target: null }];
  for (const samples of [-1, 1.5, Infinity, 2 ** 32]) {
    target.samples = samples;
    const ir = normalize(new THREE.Group(), { passes });
    assert.ok(ir.diagnostics.some(d => d.level === 'error' && /samples must/.test(d.message)));
  }
  target.samples = 0;
  assert.equal(normalize(new THREE.Group(), { passes }).targets[0].samples, 1);
});

test('a 4x world pass resolves HDR color and leaves one sampled depth for the finish pass', () => {
  const hdr = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  hdr.userData = { threefold: { size: { share: 1 } } };
  hdr.depthTexture = new THREE.DepthTexture(1, 1);
  const originalDepth = hdr.depthTexture;
  const wall = new THREE.ShaderMaterial({ vertexShader: VS,
    fragmentShader: 'varying vec2 vUv; void main() { gl_FragColor = vec4(vUv, 0., 1.); }' });
  wall.name = 'wall';
  const root = new THREE.Mesh(new THREE.PlaneGeometry(), wall);
  const finish = new THREE.ShaderMaterial({ vertexShader: VS,
    uniforms: { film: { value: hdr.texture }, depths: { value: hdr.depthTexture } },
    fragmentShader: 'uniform sampler2D film, depths; varying vec2 vUv; void main(){ gl_FragColor = texture2D(film,vUv) * texture2D(depths,vUv).r; }' });
  const world = { name: 'world', scene: 'main', target: hdr, clear: { color: [0,0,0,1] }, once: true };
  const passes = [world, { name: 'finish', material: finish, target: null }];
  const ir = normalize(root, { passes });
  assert.deepEqual(ir.diagnostics.filter(d => d.level === 'error' || d.code === 'pass'), []);
  assert.equal(ir.passes.length, 6);
  assert.ok(ir.passes.slice(0,5).every(p => p.once));
  assert.equal(ir.targets.length, 5);
  assert.ok(ir.targets.every(t => t.samples === 1 && t.color[0].pixel === 'rgba16f' && t.size.share[0] === 1));
  for (const tap of ir.targets.slice(0, 4)) {
    assert.deepEqual(tap.depth, { sampled: true, type: 24 });
  }
  assert.equal(ir.targets[4].depth, null);
  for (const axis of [0,1]) {
    const offsets = ir.passes.slice(0,4).map(p => p.sampleOffset[axis]);
    assert.deepEqual(offsets.sort((a,b)=>a-b), [-.375,-.125,.125,.375]);
  }
  const shaders = Object.values(ir.materials).map(m => m.shader).filter(Boolean);
  assert.match(shaders.find(s => s.pass === undefined).fragment, /dFdx\(vUv\) \* tf_sample_offset.x/);
  assert.deepEqual(shaders.find(s => s.pass === 4).samplers.map(s => s.target.target), [0,1,2,3]);
  const output = shaders.find(s => s.pass === 5);
  assert.deepEqual(output.samplers.map(s => s.target), [{target:4,attachment:0}, {target:0,attachment:'depth'}]);
  assert.doesNotMatch(output.fragment, /tf_sample_offset/);
  assert.equal(hdr.samples, 4);
  assert.equal(hdr.depthTexture, originalDepth);
  assert.equal(passes.length, 2);
  const single = normalize(root, { passes: [{ ...world, clear: { depth: false } }, passes[1]] });
  assert.equal(single.passes.length, 2);
  assert.ok(single.diagnostics.some(d => /sampled depth texture/.test(d.message)));
});
