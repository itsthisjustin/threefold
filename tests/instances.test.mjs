import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { normalize } from '../packages/scene/index.mjs';
import { compile } from '../packages/compiler/compile.mjs';
import { checkBatchEquivalence } from '../packages/compiler/equivalence.mjs';
import palette from '../scenes/instances.js';

test('setColorAt preserves distinct colors in one shared standard material batch', () => {
  const ir = normalize(palette());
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
