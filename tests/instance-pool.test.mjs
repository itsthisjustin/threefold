import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import * as THREE from 'three';
import { normalize } from '../packages/scene/index.mjs';
import { compile } from '../packages/compiler/compile.mjs';

test('a pool requires a named Model and accepts one slot', () => {
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial(), 1);
  mesh.userData.threefold = { instances: 'pool' };
  assert.ok(normalize(mesh).diagnostics.some(d => d.level === 'error' && /explicit id/.test(d.message)));
  mesh.userData.threefold.id = 'pool';
  const compiled = compile(normalize(mesh));
  assert.equal(compiled.batches[0].pool, true);
  assert.equal(compiled.stats.model_instances, 1);
  assert.equal(compiled.instancing[0].requested, 'pool');
  mesh.material.transparent = true;
  assert.ok(compile(normalize(mesh)).diagnostics.some(d => d.level === 'error' && /transparent/.test(d.message)));
});

test('a released or reset handle cannot edit the next occupant, including slot zero', t => {
  const cmd = ['luajit', 'lua5.1', 'lua'].find(c => spawnSync(c, ['-v']).status === 0);
  if (!cmd) return t.skip('Requires Lua. Run the instance_pool tour in Defold.');
  const input = `
    local visible, positions, tints = {}, {}, {}
    local function noop() end
    go = {
      get_id=function(s) return s end,
      get_position=function(id) return positions[id] or {x=5,y=0,z=0} end,
      get_rotation=noop, get_scale=noop, set_rotation=noop, set_scale=noop,
      set_position=function(v,id) positions[id]=v end,
      set=function(id,field,v) tints[id]=v end
    }
    msg = {url=function(_,path) return path end, post=function(id,m) visible[id]=m=="enable" end}
    vmath = {vector4=function(r,g,b) return {x=r,y=g,z=b} end}
    package.loaded['main.generated.scene'] = {instances={
      {id="items",prefix="item",owner="ship",count=2,dynamic=true,pool=true,material={id="base"},colors="0.5 0.7 0.6 0.9 1 1"},
      {id="regular",prefix="regular",owner="other",count=1,dynamic=true,material={id="base"}},
    }}
    local m = dofile("preview/threefold/runtime/instances.lua")
    m.init()
    assert(visible.item0==false and visible.item1==false)
    assert(not pcall(m.acquireInstance,"regular"))
    assert(not pcall(m.setInstanceVisible,"items",0,true))
    assert(not pcall(m.acquireInstance,"items",{scale={x=-1,y=0,z=0}}))
    local a = m.acquireInstance("items",{position={x=12,y=0,z=0}})
    assert(a.index==0 and visible.item0 and positions.item0.x==12)
    local b = m.acquireInstance("items")
    assert(b.index==1 and not m.acquireInstance("items"))
    assert(not pcall(m.updateInstance,a,{position={x=7,y=0,z=0},color={2,0,0}}))
    assert(positions.item0.x==12)
    m.updateInstance(a,{color={1,.5,0}})
    assert(tints.item0.x==1)
    m.releaseInstance(a)
    assert(not visible.item0 and positions.item0.x==5 and tints.item0.x==.5)
    m.enable_owner("ship",false)
    local c = m.acquireInstance("items")
    assert(c.index==0 and not visible.item0 and not visible.item1)
    assert(not pcall(m.releaseInstance,a))
    assert(not pcall(m.updateInstance,a,{}))
    assert(not pcall(m.releaseInstance,{id="items",index=0}))
    m.enable_owner("ship",true)
    assert(visible.item0 and visible.item1)
    m.reset()
    assert(not visible.item0 and not visible.item1)
    local d = m.acquireInstance("items")
    assert(d.index==0 and not pcall(m.releaseInstance,c) and visible.item0)
    m.releaseInstance(d)
    assert(not visible.item0)
  `;
  const r = spawnSync(cmd, ['-'], { cwd: new URL('../', import.meta.url), input, encoding: 'utf8', timeout: 4000 });
  assert.equal(r.status, 0, r.stderr + r.stdout);
});
