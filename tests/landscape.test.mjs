import test from 'node:test';
import assert from 'node:assert/strict';
import landscape, { landscapePlan, params } from 'threefold/generators/landscape';
import { normalize } from '../packages/scene/index.mjs';
import { compile } from '../packages/compiler/compile.mjs';

test('landform and seed control elevations independently of scenery', () => {
  const initial = landscapePlan();
  assert.deepEqual(initial.heights, landscapePlan({ cloud: 0, forest: 0, light: 'day', water: 3 }).heights);
  assert.notDeepEqual(initial.heights, landscapePlan({ seed: initial.seed + 1 }).heights);
  const forms = params.terrain.values.map((terrain) => landscapePlan({ terrain, relief: 1.6, seed: 999999 }));
  for (const { heights, divisions } of forms) {
    assert.equal(heights.length, (divisions + 1) ** 2);
    assert(heights.every(Number.isFinite));
    assert(heights.some((y) => y < -2) && heights.some((y) => y > 3));
  }
  assert.equal(new Set(forms.map((p) => JSON.stringify(p.heights))).size, forms.length);
  assert.throws(() => landscapePlan({ terrain: 'unknown' }), /terrain/);
  assert.throws(() => landscapePlan({ water: NaN }), /water/);
});

test('terrain vertices match the plan and the scene compiles with water and forest', () => {
  const { root, plan, views } = landscape();
  assert(root.getObjectByName('Forest'));
  assert.deepEqual(Object.keys(views), ['shoreline', 'overlook', 'aerial']);
  const pos = root.getObjectByName('Terrain').geometry.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    assert.equal(pos.getY(i), Math.fround(plan.heights[i]));
  }
  assert.equal(pos.getZ(0), -plan.size / 2);
  assert.equal(pos.getZ(pos.count - 1), plan.size / 2);
  const ir = normalize(root);
  assert.deepEqual(ir.diagnostics, []);
  const compiled = compile(ir);
  assert.deepEqual(compiled.diagnostics, []);
  assert(compiled.batches.length <= 6);
  const bare = landscape({ terrain: 'islands', forest: 0, water: -2 });
  assert.equal(bare.root.getObjectByName('Forest'), undefined);
  assert.equal(bare.root.children.find((m) => m.material?.envMap).position.y, -2);
});
