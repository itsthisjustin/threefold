import test from 'node:test';
import assert from 'node:assert/strict';
import { radialGain, stickInput } from '../stdlib/stick.ts';

test('radial dead zone preserves shallow diagonals and clamps keyboard corners', () => {
  assert.equal(radialGain(0, 0, 0, 1), 0);
  assert.equal(radialGain(.08, .08, .15, .8), 0);
  assert.ok(radialGain(.2, .02, .15, .8) > 0);
  assert.ok(Math.abs(radialGain(1, 1, .15, .8) * Math.SQRT2 - 1) < 1e-9);
  assert.equal(radialGain(.5, 0, 0, 1), 1);
  assert.equal(radialGain(.3, -.4, .1, 1), radialGain(.5, 0, .1, 1));
});

test('directional actions preserve analog motion and expire after one update', () => {
  const stick=stickInput('l','r','d','u');
  assert.equal(stick.push('unknown',1),false);
  assert.equal(stick.push(undefined,1),false);
  assert.ok(stick.push('l',.3));
  assert.ok(stick.push('u',.4));
  assert.deepEqual(stick.read(0), {x:-.3,y:.4});
  assert.deepEqual(stick.read(), {x:0,y:0});
  stick.push('l',1);
  stick.push('r',1);
  stick.push('d',.015);
  assert.deepEqual(stick.read(), {x:0,y:-0});
  stick.push('r',1);
  stick.clear();
  assert.deepEqual(stick.read(), {x:0,y:0});
  const horizontal = stickInput(0,1);
  assert.equal(horizontal.push(undefined,1),false);
  assert.ok(horizontal.push(0,1));
  assert.deepEqual(horizontal.read(), {x:-1,y:0});
});
