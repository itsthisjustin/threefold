import test from 'node:test';
import assert from 'node:assert/strict';
import { overlapsBox, pathClearance, segmentBox, separateCircle, boxDetour } from '../stdlib/clearance.ts';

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

test('oriented cover stops sight lines at the nearest face in either direction', () => {
  const c = { x: 3, z: -1, halfX: 2, halfZ: .7, cos: 0, sin: 1 };
  assert.equal(segmentBox(c, 3, -5, 3, 3), .25);
  assert.equal(segmentBox(c, 3, 3, 3, -5), .25);
  assert.equal(segmentBox(c, 3, -1, 3, -1), 0);
  assert.equal(segmentBox(c, 3.8, -4, 3.8, 1), undefined);
  assert.equal(segmentBox(c, 3.8, -4, 3.8, 1, .5), .1);
  assert.equal(segmentBox(c, 3, -5, 3, -3), 1);
  assert.equal(segmentBox(c, 3, -5, 3, -4), undefined);
});

test('disc separation follows the box yaw and clears embedded centers and corners', () => {
  const c = { x: 0, z: 0, halfX: 2, halfZ: 1, cos: 1, sin: 0 };
  assert.deepEqual(separateCircle(c, 0, 0, .5), { x: 0, z: 1.5 });
  assert.equal(separateCircle(c, 0, 1.5, .5), undefined);
  assert.equal(separateCircle(c, 2.4, 1.4, .5), undefined);
  for (let i = 0; i < 50; i++) {
    c.cos = Math.cos(i); c.sin = Math.sin(i);
    const x = 2.1*c.cos + 1.2*c.sin, z = 1.2*c.cos - 2.1*c.sin;
    const push = separateCircle(c, x, z, .5);
    assert.ok(Math.abs(Math.hypot(push.x, push.z) - (.5 - Math.sqrt(.05))) < 1e-8);
    assert.equal(separateCircle(c, x + push.x, z + push.z, .4999), undefined);
  }
});

test('a pursuer walks around a rotated vehicle without sticking or crossing its footprint', () => {
  for (const angle of [0, .17, -.7, 1.4, Math.PI]) {
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const c = { x: 3, z: -1, halfX: 2, halfZ: 1, cos, sin };
    const point = (u, v) => ({ x: c.x + u*cos + v*sin, z: c.z + v*cos - u*sin });
    for (const [u, v] of [[0, -2], [1.8, -1.3], [-2.23, -1.23], [3.2, 0], [-3, 0]]) {
      let p = point(u, v);
      const q = point(-u, -v);
      let detoured = false;
      for (let step = 0; step < 240; step++) {
        const target = boxDetour(c, p.x, p.z, q.x, q.z, .3) ?? q;
        if (target !== q) detoured = true;
        const d = Math.hypot(target.x - p.x, target.z - p.z);
        if (d < 1e-5) break;
        const k = Math.min(1, .065 / d);
        p.x += (target.x - p.x) * k;
        p.z += (target.z - p.z) * k;
        const push = separateCircle(c, p.x, p.z, .3);
        if (push) { p.x += push.x; p.z += push.z; }
        assert.ok(!separateCircle(c, p.x, p.z, .2999));
      }
      assert.ok(detoured);
      assert.ok(Math.hypot(p.x - q.x, p.z - q.z) < 1e-5, JSON.stringify({ angle, u, v, p, q }));
    }
  }
});
