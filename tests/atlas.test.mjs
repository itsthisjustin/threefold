import { test } from 'node:test';
import assert from 'node:assert/strict';
import { atlasFrame, clipFrame } from 'threefold/stdlib/atlas';

test('a sprite clip wraps at either end or holds its final pose', () => {
  const clip = { first: 11, count: 6 };
  assert.deepEqual(
    [-0.4, 0, 0.5, 0.99, 1, 2].map((x) => clipFrame(clip, x)),
    [11, 11, 14, 16, 16, 16]
  );
  assert.deepEqual(
    [-0.1, 0.5, 1, 5.5].map((x) => clipFrame(clip, x, true)),
    [16, 14, 11, 14]
  );
  for (const n of [NaN, Infinity, -Infinity]) assert.throws(() => clipFrame(clip, n));
  for (const n of [NaN, Infinity, -1, 1.3]) {
    assert.throws(() => clipFrame({ ...clip, first: n }, 0));
    assert.throws(() => clipFrame({ ...clip, count: n }, 0));
  }
  assert.throws(() => clipFrame({ first: 0, count: 0 }, 0));
});

test('first sprite is at top left and the last is at bottom right', () => {
  assert.deepEqual(atlasFrame(4, 2, 0), { scaleX: 0.25, scaleY: 0.5, u: 0, v: 0.5 });
  assert.deepEqual(atlasFrame(4, 2, 7), { scaleX: 0.25, scaleY: 0.5, u: 0.75, v: 0 });
  for (const index of [-1, NaN, 1.1, 8]) {
    assert.throws(() => atlasFrame(4, 2, index));
    assert.throws(() => atlasFrame(4, 2, 0, index));
  }
  for (const n of [0, 1.1, -1, NaN, Infinity]) {
    assert.throws(() => atlasFrame(n, 2, 0));
    assert.throws(() => atlasFrame(4, n, 0));
  }
});

test('a baked tile and a live offset agree with selecting any tile directly', () => {
  for (let base = 0; base < 21; base++)
    for (let i = 0; i < 21; i++) {
      const a = atlasFrame(7, 3, base);
      const b = atlasFrame(7, 3, i, base);
      const d = atlasFrame(7, 3, i);
      assert.ok(
        Math.abs(a.scaleX * b.scaleX - d.scaleX) +
          Math.abs(a.scaleY * b.scaleY - d.scaleY) +
          Math.abs(a.u * b.scaleX + b.u - d.u) +
          Math.abs(a.v * b.scaleY + b.v - d.v) <
          1e-8
      );
    }
});

test('an atlas can leave transparent padding on the right and bottom', () => {
  const cell = { u: 160 / 2048, v: 80 / 2048 };
  const frame = (index, baked) => atlasFrame(12, 16, index, baked, cell);
  const first = frame(0),
    last = frame(191),
    delta = frame(191, 0);
  assert.equal(first.v + first.scaleY, 1);
  assert.equal(last.v, 1 - 1280 / 2048);
  assert.equal(last.u + last.scaleX, 1920 / 2048);
  assert.equal(first.u + delta.u, last.u);
  assert.equal(first.v + delta.v, last.v);
  for (const n of [0, NaN, -0.1, 0.1, Infinity]) {
    assert.throws(() => atlasFrame(12, 16, 0, 0, { ...cell, u: n }));
    assert.throws(() => atlasFrame(12, 16, 0, 0, { ...cell, v: n }));
  }
});
