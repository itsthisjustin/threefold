import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT } from '../packages/scripts/build.mjs';
import { displayOverrides, writeProjectAssets } from '../packages/compiler/project-assets.mjs';

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'threefold-project-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  function write(file, data) {
    const dest = path.join(root, file);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, data);
    return dest;
  }
  return { root, write, read: (file) => fs.readFileSync(path.join(root, file), 'utf8') };
}

test('HUD, fonts, images, sound, bindings and project settings share a generated collection', (t) => {
  const { root, write, read } = fixture(t);
  write('game.project', '[project]\ntitle = old\n[mesh]\nmax_count = 64\n');
  write('threefold.texture_profiles', 'path_settings { path: "**" profile: "ThreeFold" }\n');
  writeProjectAssets(root, {
    title: 'Station',
    display: { html5ScaleMode:'stretch', highDpi:true, maxPixelRatio:2 },
    main: 'main.ts',
    bundleId: 'games.station',
    limits: { meshes: 1024 },
    hud: {
      script: 'hud.ts',
      fonts: { meter: { file: write('sample.ttf', 'font data'), size: 18, extraCharacters: 'ñ°' } },
      atlases: { map: { marker: Buffer.from('png data') } },
    },
    effects: { bloom: 0.2 },
    bindings: { keys: { F: 'light' } },
    data: { items: ['key'] },
    sounds: { rain: { file: write('rain.ogg', 'sample'), loop: true } },
  });
  assert.equal(read('game.project').match(/\[mesh\]/g).length, 1);
  assert.match(read('game.project'), /max_count = 1024/);
  assert.match(read('game.project'), /high_dpi = 1/);
  assert.match(read('game.project'), /scale_mode = stretch/);
  assert.match(read('game.project'), /max_pixel_ratio = 2/);
  assert.match(read('game.project'), /main_collection = \/boot.collectionc/);
  assert.match(read('boot.collection'), /hud.go[\s\S]*preview.collection[\s\S]*screen.go/);
  assert.match(read('hud.go'), /gui[\s\S]*rain.sound/);
  assert.match(read('hud.gui'), /meter.font[\s\S]*map.atlas/);
  assert.match(read('type/meter.font'), /size: 18/);
  assert.match(read('type/meter.font'), /extra_characters: "ñ°"/);
  assert.match(read('threefold.texture_profiles'), /^path_settings .*map.atlas/);
  assert.equal(read('images/map/marker.png'), 'png data');
  assert.match(read('audio/rain.sound'), /looping: 1/);
  assert.match(read('items.lua'), /"key"/);
  assert.match(read('input/game.input_binding'), /KEY_F/);
  assert.throws(
    () => writeProjectAssets(root, { title: 'Test', data: { '../escape': 1 } }),
    /Invalid resource id/,
  );
});

// Run the real CLI, compiler and resource writer. Substitute only the last
// Java process so these tests can exercise a failed Bob invocation portably.
test(
  'project CLI isolates builds, refreshes the scene cache and preserves a good bundle on failure',
  { skip: process.platform === 'win32' },
  (t) => {
    const { root, write, read } = fixture(t);
    fs.mkdirSync(path.join(root, 'node_modules'));
    fs.symlinkSync(path.join(ROOT, 'node_modules/three'), path.join(root, 'node_modules/three'), 'dir');
    write('package.json', '{"type":"module"}');
    write(
      'threefold.config.ts',
      `export default {
    title: 'Demo', scene:'scene.ts', main:'start.ts', sceneInputs:['scene.ts'],
    effects:{sky:true, shafts:[{light:'porch', spread:0.38}]},
    hud:{script:'hud.ts'}, debug:{main:'test.ts',hud:'checkHud.ts',fixtures:{driver:'driver.lua'}}
  }`,
    );
    write(
      'scene.ts',
      `import * as THREE from 'three'
    export const stage = false
    export default () => {
      const porch = new THREE.PointLight(0xffcc88, 12, 8)
      porch.userData.threefold = { id: 'porch' }
      return new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshStandardMaterial()).add(porch)
    }`,
    );
    write('game/start.ts', 'export function init() { print("release") }');
    write('game/test.ts', 'export function init() { require("driver") }');
    write('game/hud.ts', 'export function update() {}');
    write('game/checkHud.ts', 'export { update } from "./hud"');
    write('driver.lua', 'return {}');
    const java = write(
      'bob-stub',
      `#!/bin/sh
while [ "$1" != "--bundle-output" ]; do shift; done
echo "$BUILD_TEST" > "$2/bundle"
test "$BUILD_TEST" != fail
`,
    );
    fs.chmodSync(java, 0o755);
    function build(label, ...args) {
      const result = spawnSync(
        path.join(ROOT, 'bin/threefold'),
        ['build', '--target', 'html5', '--json', ...args],
        { cwd: root, env: { ...process.env, JAVA: java, BUILD_TEST: label }, encoding: 'utf8' },
      );
      const report = JSON.parse(result.stdout);
      assert.equal(report.ok, label !== 'fail', result.stdout + result.stderr);
      return report;
    }
    const debug = build('debug', '--variant', 'debug');
    assert.equal(debug.cached, false);
    assert.ok(!('lightIds' in debug));
    assert.match(read('.build/project/main/preview.script'), /require\("test"\)/);
    assert.match(read('.build/project/hud.gui_script'), /require\("checkHud"\)/);
    const finish = read('.build/project/stdlib/postfx/finish.fp');
    assert.match(finish, /linkedShaft\(ray,farT,ivec2\(0,0\)/);
    assert.equal(read('.build/project/driver.lua'), 'return {}');
    assert.equal(build('release').cached, true);
    assert.equal(read('.build/project/stdlib/postfx/finish.fp'), finish);
    assert.match(read('.build/project/main/preview.script'), /require\("start"\)/);
    assert.match(read('.build/project/hud.gui_script'), /require\("hud"\)/);
    // The compiler stages every TS module. Defold bundles the modules
    // reachable from the selected entry, checked in Bellwether's release.
    assert.doesNotMatch(read('.build/project/hud.gui_script'), /checkHud/);
    assert.ok(!fs.existsSync(path.join(root, '.build/project/driver.lua')));
    write('.build/project/main/generated/scene.lua', 'truncated');
    assert.equal(build('repair').cached, false);
    assert.match(build('fail').error, /Defold build failed/);
    assert.equal(read('dist/html5/bundle'), 'repair\n');
    assert.match(build('fail', '--output', 'game').error, /unmanaged/);
    assert.match(read('game/start.ts'), /release/);
  },
);

test('preview display settings accept only supported scale and DPI controls', () => {
  assert.equal(displayOverrides(), '');
  assert.equal(displayOverrides({html5ScaleMode:'stretch', highDpi:true, maxPixelRatio:2}),
    '[display]\nhigh_dpi = 1\n\n[html5]\nscale_mode = stretch\nmax_pixel_ratio = 2\n');
  for (const options of [{highDpi:1},{scaleMode:'fit'},{html5ScaleMode:'fit\nfoo = 2'},
                         {maxPixelRatio:Infinity},{maxPixelRatio:0},[],null])
    assert.throws(() => displayOverrides(options), /display/);
});

test('all lit mesh variants disable water and normal flow by default', () => {
  const materials = path.join(ROOT, 'main/materials');
  const variants = fs.readdirSync(materials).filter((name) => name.endsWith('.material'))
    .map((name) => [name, fs.readFileSync(path.join(materials, name), 'utf8')])
    .filter(([, source]) => source.includes('fragment_program: "/main/shaders/threefold.fp"'));
  assert.ok(variants.some(([name]) => name === 'threefold_noshadow.material'));
  for (const [name, source] of variants) {
    for (const uniform of ['normal_flow', 'water_field']) {
      const block = source.split('fragment_constants {').find(part => part.trimStart().startsWith(`name: "${uniform}"`));
      assert.ok(block, `${name} missing ${uniform}`);
      assert.match(block, /^\s*name: "\w+"\s*type: CONSTANT_TYPE_USER\s*value\s*\{\s*x: 0.0 y: 0.0 z: 0.0 w: 0.0\s*\}/);
    }
  }
});

test('camera exposure and flashlight changes reach every lit draw without per-mesh updates', t => {
  // Execute the real message producer and receiver with a minimal Defold test
  // double. The portable test suite does not require an external Lua binary.
  const result = spawnSync('lua', ['-'], {cwd: ROOT, encoding: 'utf8', input: `
    package.loaded['main.generated.passes'] = {}
    package.loaded['main.generated.scene'] = {lighting={background={.3,.4,.5}}}
    package.loaded['threefold.runtime.state'] = {}
    sys = {get_config_int=function(_,n) return n end}
    graphics = {}
    vmath = {vector4=function(x,y,z,w) return {x=x,y=y,z=z,w=w} end,
             normalize=function(v) return v end}
    hash = function(s) return s end
    go = {set=function() error('frame state written on an individual mesh') end}
    local c = {}
    local renderer = {main_constants=c}
    dofile('preview/main/renderer/preview.render_script')
    msg = {post=function(address, id, value)
        assert(address == '@render:')
        on_message(renderer, id, value)
    end}
    local P = dofile('preview/threefold/runtime/presentation.lua')
    local frame = {urls={'first', 'second'}}
    local eye = {x=1,y=2,z=3}
    local dir = {x=0,y=0,z=-1}
    P.send_camera(frame, eye, dir, 1, {exposure=1.25})
    assert(c.camera_pos.x==1 and c.camera_pos.y==2 and c.camera_pos.z==3 and c.camera_pos.w==.25)
    P.send_camera(frame, eye, dir, 1)
    assert(c.camera_pos.w==0)
    local light = {position=eye,direction=dir,range=11,angle=30,intensity=17,
                   shadow=true,penumbra=.5,bounce=.4,softRadius=.2}
    P.apply_spotlight(frame, light)
    assert(c.spot_pos.z==3 and c.spot_pos.w==11 and c.spot_color.w==17)
    assert(c.spot_dir.z==-1 and c.spot_dir.w==math.cos(math.rad(30)))
    assert(c.spot_params.x==math.cos(math.rad(15)) and c.spot_params.y==1)
    assert(c.spot_params.z==.2 and c.spot_params.w==.4 and renderer.beam.range==11)
    light.shadow, light.bounce, light.range = false, nil, 3
    P.apply_spotlight(frame, light)
    assert(not renderer.beam and c.spot_params.y==0 and c.spot_pos.w==3)
    P.apply_spotlight(frame, nil)
    assert(c.spot_pos.w==0)
  `});
  if (result.error?.code === 'ENOENT') return t.skip('Lua unavailable');
  assert.equal(result.status, 0, result.stderr);
});
