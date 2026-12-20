import test from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { inputMethod } from '../stdlib/input.ts';

test('native phones start with touch prompts, explicitly chosen prompts and real input take priority', (t) => {
  let platform = 'iPhone OS';
  const sys = { get_sys_info(options) {
    assert.deepEqual(options, { ignore_secure: true });
    return { system_name: platform };
  } };
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'sys');
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'sys', previous);
    else delete globalThis.sys;
  });
  globalThis.sys = sys;
  const method = inputMethod();
  assert.equal(method.read('keys'), 'keys');
  assert.equal(method.read(), 'touch');
  method.push({ gamepad: 0, pressed: true });
  assert.equal(method.read('touch'), 'controller');
  method.push({ pressed: true });
  assert.equal(method.read(), 'keys');
  for (platform of ['Android', 'iOS', 'iPadOS', 'Linux', 'Darwin', 'Windows', 'HTML5']) {
    method.reset();
    assert.equal(method.read(), ['Android', 'iOS', 'iPadOS'].includes(platform) ? 'touch' : 'keys', platform);
  }
});

test('HTML5 prompts follow the primary pointer once before play, including hybrid laptops', (t) => {
  const previous = ['sys', 'html5'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]);
  t.after(() => {
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  });
  globalThis.sys = { get_sys_info() { return { system_name: 'HTML5' }; } };
  for (const [pointer, maxTouchPoints, expected] of [
    ['coarse', 5, 'touch'], ['coarse', 0, 'touch'], ['fine', 5, 'keys'],
    ['fine', 0, 'keys'], ['none', 2, 'touch'], [null, 5, 'touch'], [null, 0, 'keys'],
  ]) {
    let queries = 0;
    const window = pointer ? { matchMedia: q => ({ matches: q === '(pointer: ' + pointer + ')' }) } : {};
    globalThis.html5 = { run(code) {
      queries++;
      return runInNewContext(code, { window, navigator: { maxTouchPoints } });
    } };
    const method = inputMethod();
    assert.equal(method.read('controller'), 'controller');
    assert.equal(queries, 0);
    for (let i = 0; i < 60; i++) assert.equal(method.read(), expected);
    assert.equal(queries, 1);
    method.push({ pressed: true });
    assert.equal(method.read(), 'keys');
    method.push({ touch: [{ id: 1 }] });
    assert.equal(method.read(), 'touch');
    assert.equal(queries, 1);
  }
});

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
