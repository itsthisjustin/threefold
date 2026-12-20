import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as THREE from 'three';
import { normalize } from '../packages/scene/index.mjs';
import { compile } from '../packages/compiler/compile.mjs';
import { writeDefold } from '../packages/compiler/backends/defold.mjs';
import { checkBatchEquivalence, checkBuffers } from '../packages/compiler/equivalence.mjs';
import pines from '../scenes/pines.js';
import field from '../scenes/instance_field.js';

function row(count = 4) {
  const root = new THREE.Group();
  root.userData.threefold = { autoInstance: true };
  const mat = new THREE.MeshStandardMaterial();
  for (let i = 0; i < count; ++i) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(.6, 1, .3), mat);
    mesh.position.set(i * 1.2, 0, 0);
    mesh.rotation.y = .27 * i;
    mesh.scale.y = 1 + i / 5;
    mesh.userData.threefold = { id: 'post_' + i, collision: { type: 'bounds' } };
    root.add(mesh);
  }
  return root;
}

test('plain meshes can share one indexed Model while retaining collision and source ids', t => {
  const root = row();
  const parent = new THREE.Group();
  parent.add(root);
  root.position.set(8, .9, 1);
  root.rotation.y = -.24;
  const ir = normalize(parent);
  assert.equal(Object.keys(ir.geometries).length, 4);
  const c = compile(ir);
  assert.equal(c.stats.model_instances, 4);
  assert.equal(c.stats.vertices, 24);
  assert.equal(c.batches[0].dynamic, false);
  const ids = ['post_0', 'post_1', 'post_2', 'post_3'];
  assert.deepEqual(c.batches[0].sources, ids);
  assert.equal(c.instancing[0].source, 'meshes');
  assert.equal(c.instancing[0].savedVertices, 120);
  assert.equal(checkBatchEquivalence(c).ok, true);
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'threefold-repeated-'));
  t.after(() => fs.rmSync(project, { recursive: true, force: true }));
  const out = writeDefold(c, { project, views: { front: {} }, lighting: { point_lights: [] } });
  assert.deepEqual(out.sources.batches.inst_0.sources, ids);
  assert.equal(out.models, 4);
  assert.equal(checkBuffers(c, project).ok, true);
  root.userData.threefold.autoInstance = false;
  const baked = compile(normalize(parent));
  assert.equal(baked.stats.model_instances, 0);
  assert.equal(baked.stats.vertices, 144);
  assert.deepEqual(c.bodies, baked.bodies);
  assert.equal(c.stats.collision_shapes, 4);
  c.ir.geometries.g2.attributes.uv.array[0] += .001;
  assert.equal(checkBatchEquivalence(c).ok, false);
});

test('automatic sharing has a size threshold, preserves draw count, and requires a whole static batch', () => {
  const shared = compile(normalize(pines()));
  const baked = compile(normalize(pines({ merged: true })));
  assert.equal(shared.instancing.length, 2);
  assert.equal(shared.stats.draw_calls, baked.stats.draw_calls);
  assert.equal(shared.stats.triangles, baked.stats.triangles);
  assert.ok(shared.stats.vertices < baked.stats.vertices / 10);
  assert.equal(checkBatchEquivalence(shared).ok, true);
  const tiny = row();
  delete tiny.userData.threefold.autoInstance;
  assert.equal(compile(normalize(tiny)).stats.model_instances, 0);
  const { root } = field({ count: 360, meshes: true });
  const columns = root.children[0];
  assert.equal(compile(normalize(root)).stats.model_instances, 360);
  columns.add(new THREE.Mesh(new THREE.BoxGeometry(), columns.children[0].material));
  const mixed = compile(normalize(root));
  assert.equal(mixed.stats.model_instances, 0);
  assert.match(mixed.instancing[0].reason, /split/);
  columns.userData.threefold.autoInstance = true;
  const separate = compile(normalize(root));
  assert.equal(separate.stats.model_instances, 360);
  assert.equal(separate.stats.batches, 2);
  assert.equal(checkBatchEquivalence(separate).ok, true);
});

test('equal positions alone do not imply the same geometry, shadow, material or zone', () => {
  for (const change of [
    mesh => { mesh.geometry.attributes.normal.array[0] += .004; },
    mesh => { mesh.geometry.attributes.uv.array[0] += .1; },
    mesh => { mesh.geometry.index.array.reverse(); },
    mesh => { mesh.geometry.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(72), 3)); },
    mesh => { mesh.userData.threefold.shadow = false; },
    mesh => { mesh.userData.threefold.zone = 'barn'; },
    mesh => { mesh.userData.threefold.autoInstance = false; },
    mesh => { mesh.material = mesh.material.clone(); },
    mesh => { mesh.userData.threefold.motion = 'independent'; },
    mesh => { mesh.customDepthMaterial = new THREE.MeshDepthMaterial(); },
  ]) {
    const root = row();
    change(root.children[3]);
    const c = compile(normalize(root));
    assert.equal(c.stats.model_instances, 3, String(change));
    assert.equal(c.stats.batches, 2);
    assert.ok(checkBatchEquivalence(c).ok, String(change));
  }
});

test('incompatible ordinary sets stay merged with an explanation and cannot bypass factory or AO requirements', () => {
  for (const [change, reason, options] of [
    [root => { root.children[1].scale.z = -1; }, /reflection/],
    [root => { root.children[1].material.transparent = true; }, /transparent/],
    [root => { root.children[1].customDistanceMaterial = new THREE.MeshDistanceMaterial(); }, /custom depth/],
    [root => { for (const mesh of root.children) mesh.geometry.setDrawRange(0, 3); }, /partial/],
    [root => { root.userData.threefold = { id: 'post', autoInstance: true, spawnable: { capacity: 2 } }; }, /factory/],
    [() => {}, /occlusion/, { bakedAO: true }],
    [() => {}, /occlusion/, { bakedAO: { volumes: [{ position: [1, 0, 0], size: [2, 2, 2] }] } }],
  ]) {
    const root = row();
    change(root);
    const c = compile(normalize(root), options);
    assert.equal(c.stats.model_instances, 0, String(change));
    assert.match(c.instancing[0].reason, reason);
    assert.equal(checkBatchEquivalence(c).ok, true);
  }
});

test('ordinary sets in two moving groups keep their own local transforms and explicit instance sets stay separate', () => {
  const root = new THREE.Group();
  for (const id of ['a', 'b']) {
    const group = row();
    group.position.set(id === 'a' ? 2 : -1, .2, 5);
    group.rotation.y = .42;
    group.userData.threefold = { autoInstance: true, id, motion: 'independent' };
    for (const child of group.children) child.userData.threefold.id += '_' + id;
    root.add(group);
  }
  const reference = root.children[0].children[0];
  root.add(new THREE.InstancedMesh(reference.geometry, reference.material, 3));
  const c = compile(normalize(root));
  assert.equal(c.stats.model_batches, 3);
  assert.equal(c.stats.model_instances, 11);
  assert.ok(checkBatchEquivalence(c).ok);
  c.batches.find(b => b.repeated).sources.reverse();
  assert.equal(checkBatchEquivalence(c).ok, false);
});
