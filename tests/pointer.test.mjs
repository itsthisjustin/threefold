import test from 'node:test';
import assert from 'node:assert/strict';
import { pointerInput } from '../stdlib/pointer.ts';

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
