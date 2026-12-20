import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import * as THREE from 'three';
import { normalize } from '../packages/scene/index.mjs';
import { compile } from '../packages/compiler/compile.mjs';
import { writeDefold } from '../packages/compiler/backends/defold.mjs';
import { displayOverrides, writeProjectAssets } from '../packages/compiler/project-assets.mjs';
import freight from '../scenes/freight.js';

function prototype(capacity = 2) {
  const root = new THREE.Group();
  const item = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  item.userData.threefold = { id: 'crate', spawnable: { capacity }, collision: { type: 'bounds' } };
  root.add(item);
  return { root, item, meta: item.userData.threefold };
}

test('factory copies reuse mesh resources, kinematic solids, pick shapes and script relays', t => {
  const c = compile(normalize(freight()));
  assert.deepEqual(c.diagnostics.filter(d => d.level === 'error'), []);
  assert.equal(c.stats.factories, 1);
  assert.equal(c.stats.spawn_capacity, 2);
  assert.equal(c.stats.spawn_meshes, 6);
  assert.equal(c.stats.spawn_bodies, 4);
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'threefold-spawn-'));
  t.after(() => fs.rmSync(project, { recursive: true, force: true }));
  writeDefold(c, { project, views: { front: {} }, lighting: { point_lights: [] } });
  const read = f => fs.readFileSync(path.join(project, 'main', f), 'utf8');
  const go = read('render/spawn_0.go');
  const collection = read('preview.collection');
  assert.equal(go.match(/COLLISION_OBJECT_TYPE_KINEMATIC/g).length, 2);
  assert.match(go, /interact/);
  assert.match(go, /world/);
  assert.match(go, /threefold\/runtime\/relay.script/);
  const meshes = go.match(/\/main\/render\/\w+\.mesh/g);
  assert.equal(meshes.length, 3);
  for (const mesh of meshes) assert.ok(collection.includes(mesh));
  assert.match(read('render/spawn_0.factory'), /prototype: "\/main\/render\/spawn_0.go"/);
  assert.match(collection, /spawn_0.factory/);
  assert.match(read('generated/scene.lua'), /factories/);
});

test('invalid templates fail validation before emitting an incomplete prototype', () => {
  for (const capacity of [0, -1, 2.5, 2 ** 20]) {
    const c = compile(normalize(prototype(capacity).root));
    assert.ok(c.diagnostics.some(d => d.level === 'error' && /capacity/.test(d.message)));
  }
  for (const [change, reason] of [
    [({ meta }) => delete meta.id, /explicit/],
    [({ meta }) => { meta.motion = 'static'; }, /static/],
    [({ item }) => { item.scale.x = 2; }, /unit/],
    [({ item }) => item.add(new THREE.PointLight()), /lights/],
    [({ item }) => { const child = new THREE.Group(); child.userData.threefold = { id: 'lid', motion: 'independent' }; item.add(child); }, /single motion/],
    [({ item }) => item.add(new THREE.InstancedMesh(item.geometry, item.material, 5)), /instance sets/],
    [({ item }) => item.add(new THREE.Points(item.geometry)), /rigid/],
  ]) {
    const p = prototype();
    change(p);
    const c = compile(normalize(p.root));
    assert.ok(c.diagnostics.some(d => d.level === 'error' && reason.test(d.message)), JSON.stringify(c.diagnostics));
  }
});

test('a scriptless template reserves mesh, physics and collection slots including deferred deletion', () => {
  // A template supplied directly as the source gets an implicit world parent.
  const c = compile(normalize(prototype(600).item));
  assert.deepEqual(c.objects.crate.spawnable, { capacity: 600 });
  assert.equal(c.bodies[0].type, 'kinematic');
  const ini = displayOverrides(undefined, c.stats);
  assert.match(ini, /\[collection\]\nmax_instances = 1210/);
  assert.match(ini, /\[mesh\]\nmax_count = 1201/);
  assert.match(ini, /\[physics\]\nmax_collision_object_count = 1202/);
  assert.throws(() => writeProjectAssets('', { title: 'test', limits: { meshes: 600 } }, c.stats), /spawn capacity/);
});

test('the runtime guards copies, script dispatch, focus, cleanup, and same-frame id reuse', t => {
  const cmd = ['luajit', 'lua5.1', 'lua'].find(c => spawnSync(c, ['-v']).status === 0);
  if (!cmd) return t.skip('Requires a Lua interpreter. The freight tour also runs the host in Defold.');
  const input = `
    package.path = "preview/?.lua;" .. package.path
    unpack = unpack or table.unpack
    hash = function(s) return s end
    local function noop() end
    local function identity(s) return s end
    local function unit() return {x=1,y=1,z=1} end
    local next_id, deletes, updates, clean = 0, 0, 0, 0
    go = {get_id=identity, get_position=unit, get_rotation=unit, get_scale=unit, update_world_transform=noop,
      cancel_animations=noop, set_position=noop, set_rotation=noop, set_scale=noop, set_parent=noop,
      delete=function() deletes=deletes+1 end}
    factory = {create=function() next_id=next_id+1 return next_id end}
    msg = {url=noop,post=noop}
    vmath = {vector3=unit,quat=unit,length=function() return 1 end}
    package.loaded['threefold.runtime.animation'] = {take_events=noop}
    package.loaded['threefold.runtime.presentation'] = {}
    package.loaded['threefold.runtime.instances'] = {}
    package.loaded['threefold.runtime.audio'] = {}
    package.loaded['threefold.runtime.view'] = {}
    local host = require("threefold.runtime.interact")
    local api = require("threefold.runtime.api")
    local script = {
      init=function(o) o.state.fresh=true end, onInput=noop,
      onDestroy=function(o) clean=clean+1 end,
      update=function(o)
        if o.id=="a" then
          api.destroyObject("b")
          api.cloneObject(o, "b")
        elseif o.id=="b" then updates=updates+1 end
      end
    }
    local template = {id="crate",go="original",script="box",spawnable={capacity=2},props={x={1}},persistent=true}
    host.init({crate=template},nil,{box=script},{factories={crate="f"},meshes={}})
    local function fails(message, fn, ...)
      local ok,err=pcall(fn,...)
      assert(not ok and string.find(err,message,1,true), tostring(err))
    end
    fails("authored", api.destroyObject,"crate")
    fails("Invalid", api.spawnObject,"crate","bad name")
    fails("live object", api.spawnObject,"crate","a",{parent="missing"})
    local a=api.spawnObject("crate","a")
    a.props.x[1]=42
    a.state.fresh=false
    local b=api.cloneObject(a,"b",{parent="a"})
    assert(b.state.fresh and b.props.x[1]==42 and not b.meta.persistent)
    b.props.x[1]=11
    assert(a.props.x[1]==42 and template.props.x[1]==1)
    fails("Duplicate",api.cloneObject,b,"a")
    fails("capacity",api.spawnObject,"crate","extra")
    fails("cycle",api.reparentObject,"a","b")
    api.captureInput(b)
    host.update(0)
    assert(updates==0 and api.object("b")~=b and not api.inputFocus())
    fails("live object",api.destroyObject,b)
    fails("live object",api.setEnabled,b,true)
    api.reparentObject("b","a")
    api.destroyObject(a)
    assert(not api.object("a") and not api.object("b") and clean==3)
    api.spawnObject("crate","b")
    host.reset_all()
    assert(not api.object("b") and api.object("crate") and clean==4 and deletes==4)
    assert(#require("threefold.runtime.state").events==0)
  `;
  const r = spawnSync(cmd, ['-'], { cwd: new URL('../', import.meta.url), input, encoding: 'utf8', timeout: 4000 });
  assert.equal(r.status, 0, r.stderr + r.stdout);
});
