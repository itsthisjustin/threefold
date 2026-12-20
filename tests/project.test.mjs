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

test('standalone texture limits preserve shader data and keep the default profile for non-surface files', t => {
  const { root, write, read } = fixture(t);
  write('game.project', '[project]\ntitle = old\n');
  write('threefold.texture_profiles', fs.readFileSync(path.join(ROOT, 'preview/threefold.texture_profiles')));
  const config = { title: 'Field', main: 'main.ts', limits: { textureSize: 256 } };
  writeProjectAssets(root, config, undefined, ['tex_1f15d45a']);
  const profiles = read('threefold.texture_profiles');
  assert.match(profiles, /tex_1f15d45a\.png" profile: "ThreeFold"[\s\S]*tex_\*\.png" profile: "Surface"[\s\S]*path: "\*\*"/);
  assert.match(profiles, /name: "Surface"[\s\S]*max_texture_size: 256/);
  for (const textureSize of [-1, 0, 300, 1.5, '512'])
    assert.throws(() => writeProjectAssets(root, { ...config, limits: { textureSize } }), /textureSize/);
});

test('HUD, fonts, images, sound, bindings and project settings share a generated collection', (t) => {
  const { root, write, read } = fixture(t);
  write('game.project', '[project]\ntitle = old\n[mesh]\nmax_count = 64\n');
  write('threefold.texture_profiles', 'path_settings { path: "**" profile: "ThreeFold" }\n');
  writeProjectAssets(root, {
    title: 'Station',
    display: { html5ScaleMode:'stretch', highDpi:true, maxPixelRatio:2, fitCamera:true },
    shadowSize: 1024,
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
  assert.match(read('game.project'), /\[threefold\]\nfit_camera = 1\nshadow_size = 1024/);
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
    assert.equal(debug.entry, 'debug');
    assert.equal(debug.projectOnly, false);
    assert.equal(debug.cached, false);
    assert.ok(!('lightIds' in debug));
    assert.match(read('.build/project/main/preview.script'), /require\("test"\)/);
    assert.match(read('.build/project/hud.gui_script'), /require\("checkHud"\)/);
    const lines = JSON.parse(read('.build/project/.threefold-debug.json'));
    assert.equal(lines.version, 1);
    assert.ok(!JSON.stringify(lines).includes(root));
    const entry = lines.files.find(f => f.source === 'game/test.ts');
    assert.equal(entry.generated, 'test.lua');
    const lua = read('.build/project/test.lua').split('\n');
    const driver = lua.findIndex(line => line.includes('require("driver")')) + 1;
    assert.ok(driver > 1 && entry.lines.some(([out, src]) => out === driver && src === 1));
    assert.ok(!fs.existsSync(path.join(root, '.build/project/test.lua.map')));
    assert.ok(!fs.existsSync(path.join(root, 'dist/html5/.threefold-debug.json')));
    const finish = read('.build/project/stdlib/postfx/finish.fp');
    assert.match(finish, /linkedShaft\(ray,farT,ivec2\(0,0\)/);
    assert.equal(read('.build/project/driver.lua'), 'return {}');
    assert.equal(build('release').cached, true);
    assert.ok(!fs.existsSync(path.join(root, '.build/project/.threefold-debug.json')));
    assert.equal(read('.build/project/stdlib/postfx/finish.fp'), finish);
    assert.match(read('.build/project/main/preview.script'), /require\("start"\)/);
    assert.match(read('.build/project/hud.gui_script'), /require\("hud"\)/);
    // The compiler stages every TS module. Defold bundles the modules
    // reachable from the selected entry, checked in Bellwether's release.
    assert.doesNotMatch(read('.build/project/hud.gui_script'), /checkHud/);
    assert.ok(!fs.existsSync(path.join(root, '.build/project/driver.lua')));
    // The editor needs debug symbols on the regular game entry. It also runs
    // its own platform-specific Bob pass, so it can skip the desktop bundle.
    const game = build('play', '--target', 'native', '--variant', 'debug', '--entry', 'game', '--project-only');
    assert.equal(game.cached, true);
    assert.equal(game.entry, 'game');
    assert.equal(game.platform, 'defold');
    assert.equal(game.projectOnly, true);
    assert.equal(game.dist, null);
    assert.equal(fs.realpathSync(game.project), fs.realpathSync(path.join(root, '.build/project')));
    assert.match(read('.build/project/main/preview.script'), /require\("start"\)/);
    assert.match(read('.build/project/hud.gui_script'), /require\("hud"\)/);
    assert.ok(!fs.existsSync(path.join(root, '.build/project/driver.lua')));
    assert.ok(JSON.parse(read('.build/project/.threefold-debug.json')).files.some(f => f.source === 'game/start.ts'));
    assert.equal(read('dist/html5/bundle'), 'release\n');
    assert.ok(!fs.existsSync(path.join(root, 'dist/current')));
    assert.match(build('fail', '--entry', 'debug').error, /requires --variant debug/);
    assert.match(build('fail', '--entry', 'anything').error, /--entry game or debug/);
    assert.match(build('fail', '--project-only').error, /HTML5/);
    assert.match(build('fail', 'scene.ts', '--project-only').error, /standalone/);
    const next = (...args) =>
      build('play', '--target', 'native', '--variant', 'debug', '--entry', 'game', '--project-only', ...args);
    // A normal script edit can reuse Bob's cache. The next export must still
    // compile the edit and refresh the TypeScript mapping.
    const state = '.build/project/build/default/_BobBuildState_';
    write(state, 'initial');
    write('game/start.ts', '\nexport function init() { print("new-game") }');
    assert.equal(next().reusedBuild, true);
    assert.equal(read(state), 'initial');
    assert.match(read('.build/project/start.lua'), /new-game/);
    assert.ok(JSON.parse(read('.build/project/.threefold-debug.json')).files
      .find(f => f.source === 'game/start.ts').lines.some(([, src]) => src === 2));
    // Do not carry forward a linked build resource, a different debug host,
    // or a previous clean-build cache.
    fs.symlinkSync(path.join(root, 'game/start.ts'), path.join(root, '.build/project/build/default/linked'));
    assert.equal(next().reusedBuild, false);
    assert.ok(!fs.existsSync(path.join(root, state)));
    assert.match(read('game/start.ts'), /new-game/);
    write(state, 'initial');
    assert.equal(next('--entry', 'debug').reusedBuild, false);
    assert.ok(!fs.existsSync(path.join(root, state)));
    assert.match(read('.build/project/main/preview.script'), /require\("test"\)/);
    write(state, 'initial');
    assert.equal(next('--entry', 'debug', '--force').reusedBuild, false);
    assert.ok(!fs.existsSync(path.join(root, state)));
    write('game/start.ts', 'export function init() { print("release") }');
    write('.build/project/main/generated/scene.lua', 'truncated');
    assert.equal(build('repair').cached, false);
    assert.match(build('fail').error, /Defold build failed/);
    assert.equal(read('dist/html5/bundle'), 'repair\n');
    assert.match(build('fail', '--output', 'game').error, /unmanaged/);
    assert.match(read('game/start.ts'), /release/);
  },
);

test('preview display settings accept only supported camera, scale and DPI controls', () => {
  assert.equal(displayOverrides(), '');
  assert.equal(displayOverrides({fitCamera:false}), '[threefold]\nfit_camera = 0\n');
  assert.equal(displayOverrides({html5ScaleMode:'stretch', highDpi:true, maxPixelRatio:2}),
    '[display]\nhigh_dpi = 1\n\n[html5]\nscale_mode = stretch\nmax_pixel_ratio = 2\n');
  for (const options of [{highDpi:1},{scaleMode:'fit'},{html5ScaleMode:'fit\nfoo = 2'},
                         {maxPixelRatio:Infinity},{maxPixelRatio:0},{fitCamera:'yes'},[],null])
    assert.throws(() => displayOverrides(options), /display/);
});

test('fitCamera keeps mouse, touch, controls and the rendered game in the same coordinates after resize', t => {
  const result = spawnSync('lua', ['-'], {cwd: ROOT, encoding: 'utf8', input: `
    local enabled = false
    sys = {get_config_int=function(key, fallback)
        if key == 'threefold.fit_camera' then return enabled and 1 or 0 end
        return fallback
    end}
    local function load() return dofile('preview/threefold/runtime/viewport.lua') end
    local default = load()
    local plain = {x=100,y=50}
    default.input(plain)
    assert(plain.x==100 and default.projection({m11=2},500,600).m11==2)
    enabled = true
    local fit = load()
    local function close(a,b) assert(math.abs(a-b) < 1e-6, a .. ' ~= ' .. b) end
    for _,size in ipairs({{1280,720},{2622,1206},{2420,1668},{402,874},{765,430}}) do
        local w,h = size[1], size[2]
        window = {get_size=function() return w,h end}
        -- Project points with the adjusted matrix, then feed their window
        -- positions through the same mapping as live Defold input.
        local proj = fit.projection({m00=h/w,m11=1,m22=-2,m23=-1},w,h)
        assert(proj.m22==-2 and proj.m23==-1)
        close(proj.m00*w,proj.m11*h)
        assert(proj.m11<=1 and proj.m00<=9/16+1e-6)
        local function point(x,y)
            return {x=640+(x-640)*proj.m00*16/9, y=360+(y-360)*proj.m11,
                    dx=5*proj.m00*16/9, dy=-3*proj.m11, screen_x=42, screen_dy=2}
        end
        local a = point(858,657)
        a.touch = {point(154,139),point(1152,92)}
        fit.input(a)
        close(a.x,858); close(a.y,657); close(a.dx,5); close(a.dy,-3)
        close(a.touch[1].x,154); close(a.touch[1].y,139); close(a.touch[1].dx,5)
        close(a.touch[2].x,1152); close(a.touch[2].y,92); close(a.touch[2].dy,-3)
        assert(a.screen_x==42 and a.screen_dy==2 and a.touch[1].screen_x==42)
    end
    window.get_size = function() return 0,0 end
    fit.input(plain)
    assert(plain.x==100 and plain.y==50)
  `});
  if (result.error?.code === 'ENOENT') return t.skip('Lua unavailable');
  assert.equal(result.status, 0, result.stderr);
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
    package.path = 'preview/?.lua;' .. package.path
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
