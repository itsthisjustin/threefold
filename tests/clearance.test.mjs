import test from 'node:test';
import assert from 'node:assert/strict';
import { overlapsBox, pathClearance } from '../stdlib/clearance.ts';

test('offset footprint turns with its owner and rejects empty corners', () => {
  const box = { halfWidth: 1, halfDepth: 2, forward: 1 };
  const hit = (yaw, x, z) => overlapsBox(box, 0, 0, yaw, x, z, .1, .1);
  assert.ok(hit(0, 0, -3));
  assert.ok(!hit(0, 0, 1.2));
  assert.ok(hit(Math.PI / 2, 3, 0));
  assert.ok(!hit(Math.PI / 2, 0, -3));
  assert.ok(!hit(Math.PI / 4, 2.5, 0));
  assert.ok(hit(Math.PI / 4, 2, -2));
});

test('sampled path stops on the near side of the first contact', () => {
  const blocked = d => (d >= .62 && d < 1) || d > 2;
  assert.equal(pathClearance(.5, .25, blocked), undefined);
  assert.equal(pathClearance(0, .25, () => true), 0);
  for (const limit of [.62, 3]) {
    const d = pathClearance(limit, .25, blocked);
    assert.ok(d < .62 && d >= .619);
  }
  assert.throws(() => pathClearance(1, 0, blocked));
});
