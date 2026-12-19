import { test } from 'node:test';
import assert from 'node:assert/strict';
import { atlasFrame } from 'threefold/stdlib/atlas';

test('first sprite is at top left and the last is at bottom right', () => {
  assert.deepEqual(atlasFrame(4, 2, 0), { scaleX: .25, scaleY: .5, u: 0, v: .5 });
  assert.deepEqual(atlasFrame(4, 2, 7), { scaleX: .25, scaleY: .5, u: .75, v: 0 });
  for (const index of [-1, NaN, 1.1, 8]) {
    assert.throws(() => atlasFrame(4,2,index));
    assert.throws(() => atlasFrame(4,2,0,index));
  }
  for (const n of [0, 1.1, -1, NaN, Infinity]) {
    assert.throws(() => atlasFrame(n,2,0));
    assert.throws(() => atlasFrame(4,n,0));
  }
});

test('a baked tile and a live offset agree with selecting any tile directly', () => {
  for (let base = 0; base < 21; base++) for (let i = 0; i < 21; i++) {
    const a = atlasFrame(7, 3, base);
    const b = atlasFrame(7, 3, i, base);
    const d = atlasFrame(7, 3, i);
    assert.ok(Math.abs(a.scaleX*b.scaleX - d.scaleX) + Math.abs(a.scaleY*b.scaleY - d.scaleY) +
      Math.abs(a.u*b.scaleX + b.u - d.u) + Math.abs(a.v*b.scaleY + b.v - d.v) < 1e-8);
  }
});
