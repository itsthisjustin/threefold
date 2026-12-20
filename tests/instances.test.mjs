import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as THREE from 'three';
import { normalize } from '../packages/scene/index.mjs';
import { compile } from '../packages/compiler/compile.mjs';
import { writeDefold } from '../packages/compiler/backends/defold.mjs';
import { displayOverrides } from '../packages/compiler/project-assets.mjs';
import { installPerspective } from 'threefold/components';
import { validateTour } from '../packages/preview/tours/run.mjs';
import panels from '../scenes/instance_materials.js';
import { bakeBatchesAO, bakeInteriorAO } from '../packages/compiler/ao.mjs';
import { checkBatchEquivalence, checkBuffers, trianglesFromBatches, trianglesFromIR } from '../packages/compiler/equivalence.mjs';
import palette from '../scenes/instances.js';

test('setColorAt preserves distinct colors in one shared standard material batch', () => {
  const root = palette();
  root.getObjectByName('bars').userData.threefold = { instances: 'expanded' };
  const ir = normalize(root);
  assert.equal(ir.diagnostics.some(d => d.code === 'instance-color'), false);
  const compiled = compile(ir);
  assert.equal(compiled.batches.length, 1);
  const batch = compiled.batches[0];
  assert.equal(batch.triangles, 60);
  assert.equal(new THREE.Color().fromArray(batch.colors).getHex(THREE.LinearSRGBColorSpace), 0xee5048);
  assert.equal(new THREE.Color().fromArray(batch.colors, 4 * 36).getHex(THREE.LinearSRGBColorSpace), 0xffad37);
  assert.equal(checkBatchEquivalence(compiled).ok, true);
  batch.colors[0] = 0;
  assert.equal(checkBatchEquivalence(compiled).ok, false);
});

test('instance tints multiply enabled vertex colors in linear space and preserve alpha', () => {
  const geo = new THREE.PlaneGeometry();
  geo.setAttribute('color', new THREE.Float32BufferAttribute(Array(4).fill([0.25, 0.5, 1, 0.7]).flat(), 4));
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true });
  const mesh = new THREE.InstancedMesh(geo, mat, 1);
  mesh.setColorAt(0, new THREE.Color(0.5, 0.25, 0.125));
  for (const enabled of [true, false]) {
    mat.vertexColors = enabled;
    const compiled = compile(normalize(mesh));
    const colors = compiled.batches[0].colors;
    const linear = new THREE.Color().fromArray(colors).convertSRGBToLinear().toArray();
    const expected = enabled ? [0.125, 0.125, 0.125] : [0.5, 0.25, 0.125];
    linear.forEach((c, i) => assert.ok(Math.abs(c - expected[i]) < 0.0001));
    assert.ok(Math.abs(colors[3] - (enabled ? 0.7 : 1)) < 0.0001);
    assert.equal(checkBatchEquivalence(compiled).ok, true);
  }
});

function shared({ count = 5, mode = 'auto', geo = new THREE.BoxGeometry(), mat = new THREE.MeshStandardMaterial() } = {}) {
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.userData.threefold = { id: 'tiles', instances: mode };
  for (let i = 0; i < count; i++) {
    mesh.setMatrixAt(i, new THREE.Matrix4().makeRotationY(i / 3)
      .scale(new THREE.Vector3(1.5, 1, 0.7)).setPosition(i * 2, i / 2, 0));
    mesh.setColorAt(i, new THREE.Color().setHSL(i / count, 1, 0.55));
  }
  return mesh;
}

test('a Model shares one indexed shape with individual colors, correct world poses and bounds', () => {
  const root = new THREE.Group(), parent = new THREE.Group(), mesh = shared();
  parent.userData.threefold = { motion: 'independent', id: 'deck' };
  parent.rotation.y = 0.7;
  mesh.position.set(-3, 5, 2);
  mesh.rotation.x = 0.5;
  mesh.scale.setScalar(1.5);
  parent.add(mesh);
  root.add(parent);
  const c = compile(normalize(root));
  assert.equal(c.stats.model_instances, 5);
  assert.equal(c.stats.vertices, 24);
  assert.equal(c.batches[0].indices.length, 36);
  assert.equal(c.batches[0].triangles, 60);
  assert.equal(c.instancing[0].representation, 'model');
  assert.equal(c.instancing[0].requested, 'auto');
  assert.deepEqual(checkBatchEquivalence(c), { ok: true, triangles: 60, problems: [] });
  const src = trianglesFromIR(c.ir), dst = trianglesFromBatches(c.batches, c.groups);
  assert.equal(dst.length, 60);
  for (const [t, tri] of src.entries()) {
    tri.corners.flat().forEach((v, i) => assert.ok(Math.abs(v - dst[t].corners.flat()[i]) < 0.0001));
  }
  mesh.userData.threefold.instances = 'expanded';
  const baked = compile(normalize(root));
  assert.equal(baked.stats.vertices, 180);
  for (const key of ['min', 'max']) c.batches[0].bounds[key].forEach((v, i) =>
    assert.ok(Math.abs(v - baked.batches[0].bounds[key][i]) < 0.0001));
});

test('equivalence catches modified shared data, missing copies and gameplay index swaps', () => {
  for (const mutate of [
    b => b.instances[1].color[0] += 0.1, b => b.instances[4].position[2] += 1, b => b.instances.reverse(),
    b => b.instances.pop(), b => b.base.position[0]++, b => b.indices[0]++, b => b.positions[2]++,
    b => b.colors[0] = 0, b => b.normals[0] = NaN, b => b.uvs[0]++, b => b.cast_shadow = false,
  ]) {
    const c = compile(normalize(shared()));
    mutate(c.batches[0]);
    assert.equal(checkBatchEquivalence(c).ok, false, String(mutate));
  }
});

test('automatic fallbacks are explained, while a requested dynamic set must be editable', () => {
  for (const [reason, change, options] of [
    [/explicit/, m => { m.userData.threefold.instances = 'expanded'; }],
    [/transparent/, m => { m.material.transparent = true; }],
    [/multiple material/, m => { m.material = [m.material, m.material.clone()]; }],
    [/single/, m => { m.count = 1; }],
    [/empty/, m => { m.count = 0; }],
    [/unsupported material/, m => { m.material = new THREE.MeshBasicMaterial(); }],
    [/shear/, m => m.setMatrixAt(0, new THREE.Matrix4().makeShear(1, 0, 0, 0, 0, 0))],
    [/reflection/, m => m.setMatrixAt(1, new THREE.Matrix4().makeScale(-1, 1, 1))],
    [/zero scale/, m => m.setMatrixAt(2, new THREE.Matrix4().makeScale(0, 1, 1))],
    [/nonuniform/, m => { m.scale.x = 2; }],
    [/depth/, m => { m.customDepthMaterial = new THREE.MeshDepthMaterial(); }],
    [/draw range/, m => m.geometry.setDrawRange(0, 6)],
    [/occlusion/, () => {}, { bakedAO: true }],
  ]) {
    const m = shared();
    change(m);
    const c = compile(normalize(m), options);
    assert.match(c.instancing[0].reason, reason);
    assert.equal(c.instancing[0].representation, 'expanded-static');
    assert.equal(c.stats.model_instances, 0);
    if (m.userData.threefold.instances === 'expanded' || m.count === 1) continue;
    m.userData.threefold.instances = 'dynamic';
    const d = compile(normalize(m), options);
    assert.ok(d.diagnostics.some(e => e.level === 'error' && e.code === 'instancing' && reason.test(e.message)), reason.source);
  }
  const one = compile(normalize(shared({ mode: 'dynamic', count: 1 })));
  assert.equal(one.instancing[0].dynamic, true);
  assert.throws(() => bakeBatchesAO(one.batches), /bakedAO/);
});

test('an interior AO bake preserves exterior sets but includes occluders just outside the room', () => {
  const room = { position: [0, 0, 0], size: [2, 2, 2] };
  const options = { volumes: [room], radius: 0.4, samples: 4 };
  const root = new THREE.Group(), mesh = shared({ count: 2 });
  mesh.position.x = -2;
  mesh.setMatrixAt(0, new THREE.Matrix4().makeTranslation(-2, 0, 0));
  mesh.setMatrixAt(1, new THREE.Matrix4().makeTranslation(4, 0, 0));
  root.add(mesh, new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()));
  const build = bakedAO => compile(normalize(root), { bakedAO });
  const c = build(options);
  assert.equal(c.stats.model_instances, 2);
  const result = bakeInteriorAO(c, [room], options);
  assert.equal(result.vertices, 36);
  const reference = build(true);
  assert.deepEqual(result, bakeInteriorAO(reference, [room], options));
  assert.throws(() => bakeInteriorAO(c, [room], { radius: 1 }), /bakedAO/);
  assert.throws(() => bakeInteriorAO(c, []), /nonempty array/);
  mesh.position.x = -2.2; // right copy starts at x = 1.3, within the radius
  const near = build(options);
  assert.match(near.instancing[0].reason, /occlusion/);
  assert.doesNotThrow(() => bakeInteriorAO(near, [room], options));
  mesh.userData.threefold.motion = 'independent';
  const moving = build(options);
  assert.equal(moving.stats.model_instances, 2);
  assert.deepEqual(bakeInteriorAO(moving, [room], options), result);
  assert.equal(build({ samples: 4 }).stats.model_instances, 0);
});

test('expanded copies respect indexed and unindexed draw ranges, empty ranges and displacement maps', () => {
  for (const indexed of [true, false]) {
    const geo = indexed ? new THREE.BoxGeometry() : new THREE.BoxGeometry().toNonIndexed();
    const mesh = shared({ geo, count: 2 });
    geo.setDrawRange(3, 8);
    const c = compile(normalize(mesh));
    assert.match(c.instancing[0].reason, /draw range/);
    assert.equal(c.stats.triangles, 4);
    assert.equal(checkBatchEquivalence(c).ok, true);
    mesh.material = [mesh.material, mesh.material.clone()];
    assert.deepEqual(compile(normalize(mesh)).batches.map(b => b.triangles), [2, 2]);
    geo.setDrawRange(99, Infinity);
    assert.equal(compile(normalize(mesh)).stats.triangles, 0);
  }
  const height = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  const mat = new THREE.MeshStandardMaterial({ displacementMap: height, displacementScale: 0.25 });
  const d = compile(normalize(shared({ count: 2, geo: new THREE.PlaneGeometry(), mat })));
  assert.match(d.instancing[0].reason, /displacement/);
  assert.ok(Math.abs(d.batches[0].positions[2] - 0.25 * 0.7) < 0.00001);
  assert.equal(checkBatchEquivalence(d).ok, true);
});

test('translated depth draws preserve per-instance matrices and cannot connect incomplete triangles', () => {
  const mesh = shared({ count: 3, mat: new THREE.MeshDepthMaterial() });
  mesh.geometry.setDrawRange(1, 5);
  const c = compile(normalize(mesh));
  assert.equal(c.instancing[0].representation, 'expanded-shader');
  assert.equal(c.stats.triangles, 3);
  assert.ok(Object.keys(c.batches[0].custom).some(name => /instance/i.test(name)));
  mesh.geometry.setDrawRange(100, Infinity);
  assert.equal(compile(normalize(mesh)).stats.triangles, 0);
});

test('GLB validation keeps bright vertex colors intact and normalizes non-unit directions', () => {
  const mesh = shared();
  const g = mesh.geometry;
  const rgba = new THREE.Float32BufferAttribute(new Float32Array(4 * g.attributes.position.count).fill(1), 4);
  g.setAttribute('color', rgba);
  rgba.setX(0, 1.069);
  mesh.material.vertexColors = true;
  const bright = compile(normalize(mesh));
  assert.match(bright.instancing[0].reason, /glTF range/);
  assert.equal(checkBatchEquivalence(bright).ok, true);
  mesh.material.vertexColors = false;
  g.attributes.normal.setXYZ(0, 2, 0, 0);
  const unit = compile(normalize(mesh));
  assert.equal(unit.stats.model_instances, 5);
  assert.equal(unit.batches[0].normals[0], 1);
  assert.equal(checkBatchEquivalence(unit).ok, true);
  g.attributes.normal.setXYZ(0, 0, 0, 0);
  assert.match(compile(normalize(mesh)).instancing[0].reason, /zero-length normal/);
});

test('bad metadata, count, transform or tint are rejected before export', () => {
  for (const change of [
    m => { delete m.userData.threefold.id; }, m => { m.userData.threefold.instances = 'bad'; },
    m => { m.count = Infinity; }, m => { m.count++; }, m => { m.count = -1; },
    m => { m.instanceMatrix.array[0] = NaN; }, m => { m.instanceColor.array[2] = NaN; },
  ]) {
    const m = shared({ mode: 'dynamic' });
    change(m);
    assert.ok(normalize(m).diagnostics.some(e => e.level === 'error'), String(change));
  }
  const wrong = new THREE.Group();
  wrong.userData.threefold = { instances: 'auto' };
  assert.ok(normalize(wrong).diagnostics.some(e => e.code === 'instancing'));
});

test('the backend shares a GLB across sets, keeps separate materials and verifies binary streams', t => {
  const root = new THREE.Group(), a = shared(), b = shared({ mode: 'dynamic' });
  b.userData.threefold = { id: 'row', instances: 'dynamic', shadow: false };
  b.material.side = THREE.DoubleSide;
  b.position.z = 3;
  root.add(a, b);
  const c = compile(normalize(root));
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'threefold-instances-'));
  t.after(() => fs.rmSync(project, { recursive: true, force: true }));
  const { sources, models } = writeDefold(c, { project, views: { front: {} }, lighting: { point_lights: [] } });
  assert.equal(models, 10);
  assert.equal(sources.batches.inst_0.glb, sources.batches.inst_1.glb);
  const files = fs.readdirSync(path.join(project, 'main/render'));
  assert.equal(files.filter(f => f.endsWith('.glb')).length, 1);
  assert.equal(files.filter(f => f.endsWith('.model')).length, 2);
  assert.ok(!files.some(f => f.endsWith('.buffer')));
  const read = f => fs.readFileSync(path.join(project, 'main', f), 'utf8');
  assert.equal(read('preview.collection').match(/prototype: .*inst_\d\.go/g).length, 10);
  assert.match(read('render/inst_1.model'), /threefold_instanced_double_noshadow/);
  assert.match(read(/material: "\/main\/([^"]+)"/.exec(read('render/inst_0.model'))[1]), /VERTEX_STEP_FUNCTION_INSTANCE/);
  assert.match(read('shaders/threefold_instanced_shadow.vp'), /#define THREEFOLD_INSTANCED/);
  assert.deepEqual(checkBuffers(c, project), { ok: true, buffers: 0, models: 1, problems: [] });
  const file = path.join(project, sources.batches.inst_0.glb);
  const data = fs.readFileSync(file);
  data[data.length - 1] ^= 1;
  fs.writeFileSync(file, data);
  assert.match(checkBuffers(c, project).problems[0], /indices/);
  fs.truncateSync(file, 20);
  assert.match(checkBuffers(c, project).problems[0], /truncated/);
});

test('preview and project settings grow with the number of model components and game objects', () => {
  const stats = { model_instances: 10000, model_batches: 2, motion_groups: 5, zones: 4 };
  const text = displayOverrides({ highDpi: true }, stats);
  assert.match(text, /high_dpi = 1/);
  assert.match(text, /\[collection\]\nmax_instances = 100\d\d/);
  assert.match(text, /\[model\]\nmax_count = 10000/);
  assert.equal(displayOverrides(undefined, { ...stats, model_instances: 5 }), '');
});

test('transformed UVs, secondary coordinates, vertex color and uncolored noncasters round trip', t => {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'threefold-uv-'));
  t.after(() => fs.rmSync(project, { recursive: true, force: true }));
  const scene = compile(normalize(panels()));
  const [a, b] = scene.batches.filter(b => b.instances);
  assert.equal(a.uv1.length, 8);
  assert.ok(a.colors[0] < 1);
  assert.ok(Math.abs(a.uvs[1] - 0.89) < 1e-5);
  assert.ok(a.instances[0].color);
  assert.equal(b.instances[0].color, undefined);
  assert.equal(b.cast_shadow, false);
  assert.equal(checkBatchEquivalence(scene).ok, true);
  writeDefold(scene, { project, views: { front: {} }, lighting: { point_lights: [] } });
  assert.equal(checkBuffers(scene, project).ok, true);
  a.uv1[0] = 0;
  assert.equal(checkBatchEquivalence(scene).ok, false);
  assert.match(checkBuffers(scene, project).problems[0], /TEXCOORD_1/);
});

test('an indexed or unindexed set keeps collision bounds, zone and owner on either path', () => {
  const root = new THREE.Group();
  const m = shared({ geo: new THREE.BoxGeometry().toNonIndexed() });
  Object.assign(m.userData.threefold, { zone: 'upper', collision: { type: 'bounds' } });
  root.add(m);
  const c = compile(normalize(root));
  const [b] = c.batches;
  assert.equal(b.zone, 'upper');
  assert.equal(b.indices.length, 36);
  m.userData.threefold.instances = 'expanded';
  assert.deepEqual(c.bodies, compile(normalize(root)).bodies);
  assert.equal(c.bodies.length, 1);
});

test('instance tour assertions keep zero-based indices and reject invalid fields and shapes', () => {
  const check = instances => validateTour([{ assert: { instances } }]);
  check({ tiles: { 0: { position: [1, 0, 2], visible: false }, 79: { color: [1, 1, 1] } } });
  for (const value of [{}, { tiles: {} }, { tiles: { '-1': { visible: true } } },
    ...[{ color: 1 }, { visible: 1 }, { visibile: true }, { rotation: [1, 2, 3] }, { scale: [1, NaN, 1] }]
      .map(value => ({ tiles: { 0: value } }))]) assert.throws(() => check(value), /instance/i);
});

test('a transformed InstancedMesh source keeps the world first and its own local origin', () => {
  const m = shared();
  m.position.set(4, 5, -4);
  m.rotation.y = 1.1;
  m.scale.setScalar(2);
  const c = compile(normalize(m));
  assert.equal(c.ir.nodes[0].parent, null);
  const b = c.batches[0];
  assert.equal(b.group, c.ir.nodes[0].id);
  assert.deepEqual(b.base.position, [4, 5, -4]);
  assert.ok(b.base.scale.every(v => Math.abs(v - 2) < 1e-6));
  assert.deepEqual(b.instances[0].position, [0, 0, 0]);
  assert.ok(checkBatchEquivalence(c).ok);
});

test('frame bounds ignore unused vertices and a complete finite draw range can share geometry', () => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([0,0,0, 1,0,0, 1,1,0, 900,900,900], 3));
  g.setIndex([0,1,2]);
  g.setDrawRange(0, 3);
  const m = shared({ geo: g });
  const c = compile(normalize(m));
  assert.equal(c.stats.model_instances, m.count);
  assert.ok(c.batches[0].bounds.max[0] < 12);
  assert.equal(c.batches[0].normals[10], 1);
  assert.ok(checkBatchEquivalence(c).ok);
  m.userData.threefold.instances = 'expanded';
  const other = compile(normalize(m));
  for (const key of ['min', 'max']) c.batches[0].bounds[key].forEach((v, i) =>
    assert.ok(Math.abs(v - other.batches[0].bounds[key][i]) < 0.0001));
});

test('translated instance attributes and viewmodels keep their existing render paths', () => {
  const mat = new THREE.ShaderMaterial({
    vertexShader: 'void main(){ gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position,1.0); }',
    fragmentShader: 'void main(){ gl_FragColor = vec4(1.0); }',
  });
  const shader = shared({ mat });
  const baked = compile(normalize(shader));
  assert.equal(baked.instancing[0].representation, 'expanded-shader');
  assert.match(baked.instancing[0].reason, /translated shader/);
  assert.equal(baked.stats.model_batches, 0);
  shader.userData.threefold.instances = 'dynamic';
  assert.ok(compile(normalize(shader)).diagnostics.some(d => d.level === 'error' && d.code === 'instancing'));
  const root = new THREE.Group(), hand = new THREE.Group();
  hand.userData.threefold = { id: 'hand', viewmodel: { fov: 50 } };
  hand.add(shared());
  root.add(hand);
  const c = compile(normalize(root));
  assert.equal(c.stats.model_batches, 0);
  assert.equal(c.batches[0].viewmodel, 'hand');
  assert.equal(c.batches[0].cast_shadow, false);
});

test('perspective effects retain the instanced shadow override only when it is needed', t => {
  for (const instanced of [false, true]) {
    const project = fs.mkdtempSync(path.join(os.tmpdir(), 'threefold-effects-'));
    t.after(() => fs.rmSync(project, { recursive: true, force: true }));
    const dest = path.join(project, 'main/renderer');
    fs.cpSync(path.join(import.meta.dirname, '../preview/main/renderer'), dest, { recursive: true });
    installPerspective({ project, passes: { instanced, morph: false, skinned: false }, effects: { bloom: 0.1 } });
    for (const file of ['preview.render', 'preview.render_script']) {
      const code = fs.readFileSync(path.join(dest, file), 'utf8');
      assert.equal(code.includes('threefold_instanced_shadow'), instanced);
    }
  }
});
