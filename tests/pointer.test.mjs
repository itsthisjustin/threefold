import test from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { mouseCapture, pointerInput } from '../stdlib/pointer.ts';

test('touch takes priority over a synthetic mouse action in either order', () => {
  const pointer = pointerInput();
  const mouse = {x:24, y:32, pressed:true};
  const contacts = [{...mouse,id:1}, {...mouse,x:67,id:8}];
  for (const actions of [[mouse,{touch:contacts}],[{touch:contacts},mouse]]) {
    for (const action of actions) pointer.push(action);
    assert.deepEqual(pointer.read(), {touch:true,contacts});
    assert.equal(pointer.read(), undefined);
  }
});

test('pointer state is per consumer and survives a fast tap without mouse events', () => {
  const a = pointerInput(), b = pointerInput();
  for (const edge of ['pressed','released']) {
    const point = {id:3,x:2,y:8,[edge]:true};
    a.push({touch:[point]});
    assert.equal(b.read(),undefined);
    assert.deepEqual(a.read()?.contacts,[point]);
  }
  a.push({x:0,y:0,pressed:true});
  b.push({x:1,y:1});
  b.clear();
  assert.equal(b.read(), undefined);
  assert.deepEqual(a.read(), {touch:false,contacts:[{id:0,x:0,y:0,dx:0,dy:0,pressed:true,released:false}]});
  a.push({touch:[]});
  a.push({value:1});
  assert.equal(a.read(),undefined);
});

function withMouse(t, platform) {
  let locks = [];
  for (const key of ['window', 'html5', 'sys']) {
    const saved = Object.getOwnPropertyDescriptor(globalThis, key);
    t.after(() => {
      if (saved) Object.defineProperty(globalThis, key, saved);
      else delete globalThis[key];
    });
  }
  globalThis.window = { set_mouse_lock: value => locks.push(value) };
  globalThis.sys = { get_sys_info: () => ({ system_name: platform }) };
  return locks;
}

test('native capture follows transitions and never grabs a phone cursor', t => {
  const locks = withMouse(t, 'Darwin');
  for (const platform of ['Darwin', 'Linux', 'Windows', 'Android', 'iPhone OS', 'iPadOS', 'iOS']) {
    locks.length = 0;
    globalThis.sys.get_sys_info = () => ({ system_name: platform });
    const capture = mouseCapture();
    assert.equal(capture.accept(true), false);
    for (let i = 0; i < 300; i++) capture.set(true);
    assert.ok(capture.accept());
    capture.set(false);
    assert.equal(capture.accept(), false);
    capture.set(false);
    const desktop = ['Darwin','Linux','Windows'].includes(platform);
    assert.deepEqual(locks, desktop ? [true, false] : [], platform);
  }
});

test('browser capture waits for a click, handles refusal, and respects Escape and other canvases', async t => {
  const locks = withMouse(t, 'HTML5');
  let requests = 0, calls = 0;
  const canvas = { requestPointerLock() {
    requests++;
    if (requests === 1) return Promise.reject(new Error('denied'));
    if (requests === 2) throw Error('denied');
    document.pointerLockElement = canvas;
  } };
  const document = {
    pointerLockElement: null,
    getElementById: id => id === 'canvas' ? canvas : undefined,
    exitPointerLock() { this.pointerLockElement = null; },
  };
  const navigator = { userActivation: { isActive: false } };
  globalThis.html5 = { run(code) { calls++; return runInNewContext(code, { document, navigator }); } };
  const capture = mouseCapture();
  for (let i = 0; i < 300; i++) capture.set(true);
  assert.equal(calls, 0);
  assert.equal(capture.accept(true), false);
  assert.equal(requests, 0);
  navigator.userActivation.isActive = true;
  for (let i = 1; i <= 3; i++) {
    assert.equal(capture.accept(), false);
    assert.equal(capture.accept(true), false);
    assert.equal(requests, i);
    await Promise.resolve();
  }
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(capture.accept());
  assert.ok(capture.accept(true));
  assert.equal(requests, 3);
  document.exitPointerLock();
  assert.equal(capture.accept(), false);
  assert.equal(requests, 3);
  capture.accept(true);
  assert.equal(requests, 4);
  capture.set(false);
  assert.equal(document.pointerLockElement, null);
  const other = {};
  document.pointerLockElement = other;
  capture.set(true);
  assert.equal(capture.accept(true), false);
  capture.set(false);
  assert.equal(document.pointerLockElement, other);
  assert.deepEqual(locks, []);
  delete canvas.requestPointerLock;
  document.pointerLockElement = null;
  capture.set(true);
  assert.ok(capture.accept(true), 'browsers without the API can still click');
});

test('a capture granted after leaving the game immediately releases the cursor', async t => {
  withMouse(t, 'HTML5');
  let grant, requests = 0;
  const canvas = { requestPointerLock() {
    requests++;
    return new Promise(resolve => {
      grant = () => { document.pointerLockElement = canvas; resolve(); };
    });
  } };
  const document = {
    pointerLockElement: null,
    getElementById: () => canvas,
    exitPointerLock() { this.pointerLockElement = null; },
  };
  globalThis.html5 = { run: code => runInNewContext(code, { document, navigator: {} }) };
  const capture = mouseCapture();
  capture.set(true);
  assert.equal(capture.accept(true), false);
  assert.equal(capture.accept(true), false);
  assert.equal(requests, 1);
  capture.set(false);
  grant();
  await Promise.resolve();
  assert.equal(document.pointerLockElement, null);
  capture.set(true);
  assert.equal(capture.accept(true), false);
  assert.equal(requests, 2);
  grant();
  await Promise.resolve();
  assert.ok(capture.accept());
  capture.set(false);
  assert.equal(document.pointerLockElement, null);
});
