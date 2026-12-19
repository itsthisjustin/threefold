import test from 'node:test';
import assert from 'node:assert/strict';
import { inputMethod } from '../stdlib/input.ts';

test('input hints track meaningful input per player, including slot zero and both stick directions', () => {
  const a = inputMethod(), b = inputMethod(.2);
  assert.equal(a.read('touch'), 'touch');
  assert.equal(a.read(), 'keys');
  a.push({gamepad:0, pressed:true});
  b.push({gamepad:1, value:.19});
  assert.equal(a.read(), 'controller');
  assert.equal(b.read(), 'keys');
  a.push({dx:1,dy:2});
  a.push({released:true});
  assert.equal(a.read(), 'controller');
  a.push({pressed:true});
  a.push({gamepad:0, value:.06});
  assert.equal(a.read(), 'keys');
  a.push({gamepad:0, value:-.2});
  assert.equal(a.read(), 'controller');
  b.push({gamepad:3, value:.9});
  assert.equal(b.read(), 'controller');
  a.reset();
  assert.equal(a.read('touch'), 'touch');
  for (const value of [-.3,1,NaN]) assert.throws(() => inputMethod(value));
});

test('touch wins over a mirrored click on either side of the MULTI action', () => {
  const click = {pressed:true,x:32,y:57}, fingers = {touch:[{...click,id:1}]};
  for (const events of [[click,fingers], [fingers,click]]) {
    const method = inputMethod();
    events.forEach(e=>method.push(e));
    assert.equal(method.read(),'touch');
    method.push({touch:[]});
    assert.equal(method.read(),'touch');
    method.push(click);
    assert.equal(method.read(),'keys');
  }
});
