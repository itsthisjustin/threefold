import test from 'node:test';
import assert from 'node:assert/strict';
import { radialGain } from '../stdlib/stick.ts';

test('radial dead zone preserves shallow diagonals and clamps keyboard corners', () => {
  assert.equal(radialGain(0, 0, 0, 1), 0);
  assert.equal(radialGain(.08, .08, .15, .8), 0);
  assert.ok(radialGain(.2, .02, .15, .8) > 0);
  assert.ok(Math.abs(radialGain(1, 1, .15, .8) * Math.SQRT2 - 1) < 1e-9);
  assert.equal(radialGain(.5, 0, 0, 1), 1);
  assert.equal(radialGain(.3, -.4, .1, 1), radialGain(.5, 0, .1, 1));
});
