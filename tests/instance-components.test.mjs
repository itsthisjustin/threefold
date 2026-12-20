import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import * as THREE from 'three';
import { bakeColorBuffer, colorBufferGLB, withInstancePasses } from 'threefold/components';
import { splitGLB } from '../packages/scene/glb.mjs';

test('custom collections can share color-buffer geometry without merging UV seams or material flags', () => {
  const atlas = new THREE.Texture();
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshStandardMaterial({ map: atlas, opacity: 0.52 }));
  const { streams } = bakeColorBuffer(mesh, { atlas });
  const encode = () => splitGLB(colorBufferGLB(streams));
  const { json, bin } = encode();
  const primitive = json.meshes[0].primitives[0];
  const attr = key => json.accessors[primitive.attributes[key]];
  const read = (key, n) => bin.readFloatLE(json.bufferViews[attr(key).bufferView].byteOffset + n * 4);
  assert.equal(json.materials[primitive.material].name, 'surface');
  assert.equal(attr('POSITION').count, 4);
  assert.equal(json.accessors[primitive.indices].count, 6);
  assert.equal(read('COLOR_0', 3), Math.fround(0.52));
  assert.equal(read('TEXCOORD_0', 1), 1 - streams[3].data[1]);
  streams[3].data[6] = 0.25;
  assert.equal(encode().json.accessors[0].count, 5);
  streams[2].data[4 * 5 + 3] = 0.71;
  assert.equal(encode().json.accessors[0].count, 6);
});

test('custom Model streams reject malformed input and preserve author-controlled RGB scale', () => {
  const { streams } = bakeColorBuffer(new THREE.Mesh(new THREE.BoxGeometry()));
  const [p, n, c] = streams;
  c.data[0] = 1.125;
  assert.throws(() => colorBufferGLB(streams), /RGB scaling/);
  const { json, bin } = splitGLB(colorBufferGLB(streams, { rgbScale: 2 }));
  const color = json.meshes[0].primitives[0].attributes.COLOR_0;
  const offset = json.bufferViews[json.accessors[color].bufferView].byteOffset;
  assert.equal(bin.readFloatLE(offset), 1.125 / 2);
  assert.equal(bin.readFloatLE(offset + 12), 1);
  assert.equal(c.data[0], 1.125);
  assert.throws(() => colorBufferGLB([n, c]), /Expected position/);
  assert.throws(() => colorBufferGLB([p, n, n]), /Invalid Model stream/);
  assert.throws(() => colorBufferGLB(streams, { rgbScale: 0 }), /positive/);
  c.data[0] = 1;
  n.data.fill(0, 0, 3);
  assert.throws(() => colorBufferGLB(streams), /Zero-length/);
  p.data[0] = NaN;
  assert.throws(() => colorBufferGLB(streams), /Non-finite/);
  p.data.pop();
  assert.throws(() => colorBufferGLB(streams), /matching triangle/);
});

test('custom render passes reject ambiguous tags and invalid Lua identifiers', () => {
  const script = 'function init(self) end';
  assert.throws(() => withInstancePasses(script, { instanceTag: 'model' }), /distinct/);
  assert.throws(() => withInstancePasses(script, { overrides: { sun: 'oops"\n' } }), /Invalid/);
  assert.throws(() => withInstancePasses(script, { tag: '' }), /Invalid/);
});

test('custom renderer pairs only its own Model draws, preserving the frustum and restoring each override', t => {
  const lua = ['luajit', 'lua5.1', 'lua'].find(cmd => spawnSync(cmd, ['-v']).status === 0);
  if (!lua) return t.skip('Lua runtime unavailable');
  const source = `
    local opts = {frustum = {}, constants = {}}
    local main, hud = render.predicate({"model"}), render.predicate({"gui"})
    render.draw(main, opts)
    render.enable_material(hash("sun"))
    render.draw(main, opts)
    render.draw(hud, opts)
    render.disable_material()
    render.enable_material("skip")
    render.draw(main, opts)
    render.disable_material()
    render.enable_material("unmapped")
    assert(not pcall(render.draw, main, opts))
    assert(render.other == 5)
  `;
  const result = spawnSync(lua, ['-'], { encoding: 'utf8', input: `
    local previous, active, original = nil, nil, {}
    function hash(name) return '#' .. name end
    render = original
    original.other = 5
    original.predicate = function(tags) return tags end
    original.enable_material = function(name) active = name end
    original.disable_material = function() active = nil end
    original.draw = function(predicate, options)
      assert(options.frustum and options.constants and (not previous or previous == options))
      previous = options
      print(predicate[1], active or "-")
    end
    do
      ${withInstancePasses(source, { overrides: { sun: 'sun_instances', skip: false } })}
    end
    assert(render == original)
  ` });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.stdout.trim().split(/\s+/), [
    'model', '-', 'model_instances', '-', 'model', '#sun', 'model_instances', 'sun_instances',
    'gui', '#sun', 'model', 'skip', 'model', 'unmapped',
  ]);
});
