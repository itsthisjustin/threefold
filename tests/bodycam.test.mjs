import test from 'node:test';
import assert from 'node:assert/strict';
import { updateHarness } from 'threefold/stdlib/bodycam';

// TypeScriptToLua uses $multi for functions returning several values.
test('bodycam settles at different refresh rates and clears motion at cuts', t => {
  globalThis.$multi = (...values) => values;
  t.after(() => { delete globalThis.$multi; });
  const roll = [];
  for (const fps of [30, 60, 120]) {
    const state = {};
    const pose = { x: 0, z: 0, yaw: Math.PI-.01, eye: 1.65 };
    const update = (tracking=true) => updateHarness(state, pose, 1/fps, true, tracking);
    assert.deepEqual(update(), [true,0,0,0,0]);
    for (let i=0; i<fps; i++) {
      pose.yaw = (pose.yaw+1/fps+Math.PI)%(2*Math.PI)-Math.PI;
      const [,lean,sway,,exposure] = update();
      assert.ok(lean < 0 && sway < 0 && exposure === .01);
    }
    roll.push(state.roll);
    pose.eye -= .53;
    assert.ok(update()[3] > 0);
    for (let i=0; i<fps; i++) update();
    assert.ok(Math.abs(state.roll)+Math.abs(state.lift)+Math.abs(state.sway)<.00001);
    pose.x += 20;
    assert.deepEqual(update(), [true,0,0,0,0]);
    pose.x += .03;
    assert.deepEqual(update(false), [true,0,0,0,0]);
    assert.deepEqual(updateHarness(state,pose,0,false,true), [false,0,0,0,0]);
  }
  assert.ok(Math.max(...roll)-Math.min(...roll)<1e-6);
});
