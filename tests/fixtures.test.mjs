import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { normalize } from '../packages/scene/index.mjs';
import { compile } from '../packages/compiler/compile.mjs';

for (const name of ['ao', 'point_light_calibration', 'shadow_depth', 'texture_export', 'thin', 'white_box']) {
  test('compile calibration fixture ' + name, async () => {
    const { default: build, id } = await import('./fixtures/' + name + '.js');
    const result = compile(normalize(build(), { id }));
    assert.deepEqual(result.diagnostics.filter(d => d.level === 'error'), []);
    assert.ok(result.batches.length > 0);
  });
}

test('absolute morph targets preserve both active and idle weights', () => {
  const geometry = new THREE.BoxGeometry();
  geometry.morphAttributes.position = [geometry.clone().translate(0, 1, 0).attributes.position];
  const active = new THREE.Mesh(geometry);
  active.morphTargetInfluences[0] = 0.5;
  const root = new THREE.Group().add(active, new THREE.Mesh(geometry));
  const ir = normalize(root);
  assert.deepEqual(ir.nodes.filter(n => n.morph).map(n => n.morph.weights), [[0.5], [0]]);
  assert.deepEqual(compile(ir).diagnostics.filter(d => d.level === 'error'), []);
});
