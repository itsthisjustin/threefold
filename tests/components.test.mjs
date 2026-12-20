import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildComponents, dataModule, inputBindings, installPerspective } from 'threefold/components';
import { ROOT } from '../packages/scripts/build.mjs';

function fixture(t) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'threefold-components-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const source = path.join(tmp, 'game');
  const project = path.join(tmp, 'project');
  fs.mkdirSync(source);
  return {
    source, project,
    write: (name, code) => fs.writeFileSync(path.join(source, name), code),
    read: name => fs.readFileSync(path.join(project, name), 'utf8'),
  };
}

test('TypeScript game and GUI share one module and expose only actual callbacks', t => {
  const { source, project, write, read } = fixture(t);
  write('state.ts', 'export const model = { score: 0 }');
  write('game.ts', `
    import { model } from './state';
    export function init() { model.score = 42 }
    export function on_input() { model.score++ }
    export const noise = "function ____exports.final(";
    export const update = 1;
  `);
  write('hud.ts', `
    import { model } from './state';
    export function update() {
      const label = gui.get_node("score");
      gui.set_pivot(label, gui.PIVOT_CENTER);
      gui.set_text(label, tostring(model.score));
    }
  `);
  const entries = { 'main/game.script': 'game.ts', 'hud.gui_script': 'hud.ts' };
  const declarations = path.join(project, 'defold.d.ts');
  buildComponents({ source, project, entries, declarations });
  assert.equal(fs.existsSync(path.join(project,'threefold/stdlib/bodycam.lua')), false);
  assert.equal(fs.existsSync(path.join(project,'threefold/stdlib/grid.lua')), false);
  assert.equal(fs.existsSync(path.join(project,'threefold/stdlib/picking.lua')), false);
  assert.match(read('defold.d.ts'), /WINDOW_EVENT_FOCUS_LOST/);
  for (const name of ['game', 'hud']) assert.match(read(name + '.lua'), /require\("state"\)/);
  assert.match(read('main/game.script'), /on_input = component.on_input/);
  assert.doesNotMatch(read('main/game.script'), /update|final|noise/);
  assert.match(read('hud.gui_script'), /update = component.update/);
  assert.match(read('hud.lua'), /gui\.PIVOT_CENTER/);
  assert.throws(() => buildComponents({ source, project, entries: { 'bad.script': 'state.ts' } }), /No exported/);
  assert.throws(() => buildComponents({ source, project, entries: { '../bad.script': 'game.ts' } }), /Invalid component/);
  const lastGood = read('game.lua');
  write('game.ts', 'export function init() { const x: number = "bad"; }');
  assert.throws(() => buildComponents({ source, project, entries }), /game.ts.*TS2322/);
  assert.equal(read('game.lua'), lastGood);
});

test('native data handles Lua keywords, control characters and one-based lists', () => {
  assert.match(dataModule({ end: ['a\nb', true, 0.00000001234567] }), /\["end"\]=\{"a\\010b",true,1.234567e-8\}/);
  assert.throws(() => dataModule({ bad: NaN }), /finite/);
  assert.equal(inputBindings({ keys: { LSHIFT: 'run' }, mouse: { LEFT: 'use' } }),
    'key_trigger { input: KEY_LSHIFT action: "run" }\nmouse_trigger { input: MOUSE_BUTTON_LEFT action: "use" }\n');
  assert.throws(() => inputBindings({ keys: { W: 'bad"' } }), /Invalid/);
});

test('outdoor shafts can follow the packed light on any texture row', t => {
  const { project, read } = fixture(t);
  fs.cpSync(path.join(ROOT, 'preview/main/renderer'), path.join(project, 'main/renderer'), { recursive: true });
  const lightIds = Array.from({length: 66}, (_, i) => 'lamp' + i);
  const linked = { light: 'lamp65', spread: .38, offset: [0, .14, 0] };
  const stage = (item, ids = lightIds) => installPerspective({
    project, lightIds: ids, effects: { sky: true, shafts: [[-3, 6, 9, .4], item] },
  });
  assert.throws(() => stage({ ...linked, light: 'absent' }), /Unknown shaft light/);
  assert.throws(() => stage(linked, [...lightIds, linked.light]), /Ambiguous shaft light/);
  for (const bad of [{ spread: 0 }, { offset: [0, NaN, 1] }, { offset: [1] }])
    assert.throws(() => stage({ ...linked, ...bad }), /positive spread/);
  stage(linked);
  const shader = read('stdlib/postfx/finish.fp');
  assert.ok(shader.includes('shaft(ray,farT,vec3(-3.0,6.0,9.0),0.4)'));
  assert.ok(shader.includes('linkedShaft(ray,farT,ivec2(4,1),vec3(0.0,0.14,0.0),0.38)'));
  assert.doesNotMatch(shader, /abs\(viewer\.x/);
  assert.match(read('stdlib/postfx/finish.material'), /name: "light_data"/);
  assert.match(read('main/renderer/preview.render_script'), /fx\.finish\(.*self\.light_tex\)/);
});

test('perspective effects are staged in the game with the meter before the final pass', t => {
  const { project, read } = fixture(t);
  fs.cpSync(path.join(ROOT, 'preview/main/renderer'), path.join(project, 'main/renderer'), { recursive: true });
  installPerspective({ project, passes: { skinned: false, morph: false }, effects: { scale: 1.125, bodycam: true, sky: true, ao: 1, bloom: .19 } });
  const render = read('main/renderer/preview.render_script');
  assert.match(render, /scale=1\.125/);
  assert.match(render, /meter\(self\)\s+fx\.finish/);
  assert.match(read('stdlib/postfx/finish.fp'), /sensorColor\(rgb,uv\)/);
  assert.doesNotMatch(read('stdlib/postfx/finish.material'), /name: "light_data"/);
  assert.match(read('stdlib/postfx/meter.material'), /\/stdlib\/postfx\/meter.fp/);
  const materials = read('main/renderer/preview.render');
  assert.throws(() => installPerspective({ project }), /already installed/);
  assert.equal(read('main/renderer/preview.render'), materials);
  assert.throws(() => installPerspective({ project, effects: { missing: 2 } }), /Invalid effect/);
});

test('sun shadows can focus on gameplay without cropping a large scene', async () => {
  const { deriveLighting, sunFrame } = await import('../packages/compiler/lighting.mjs');
  const { normalize } = await import('threefold/scene');
  const { compile } = await import('threefold/compiler');
  const THREE = await import('three');
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(300, 10, 250), new THREE.MeshStandardMaterial());
  mesh.add(new THREE.DirectionalLight());
  const scene = compile(normalize(mesh, { id: 'shadow_bounds' }));
  const automatic = deriveLighting(scene);
  assert.ok(automatic.lighting.shadows.radius > 150);
  const shadows = { center: [1, 2, -3], radius: 16 };
  const result = deriveLighting(scene, { lighting: { shadows } });
  assert.deepEqual(result.lighting.shadows, shadows);
  assert.deepEqual(result.bounds, automatic.bounds);
  assert.deepEqual(sunFrame(result.bounds, shadows), shadows);
  assert.equal(deriveLighting(scene, { shadows: false, lighting: { shadows } }).lighting.shadows, undefined);
  assert.equal(deriveLighting(scene, { lighting: { shadows: false } }).lighting.shadows, undefined);
  for (const bad of [null, true, {}, { ...shadows, center: [1, 2] }, { ...shadows, center: [1, NaN, 3] },
    { ...shadows, radius: 0 }, { ...shadows, radius: Infinity }]) {
    const messages = [];
    const invalid = deriveLighting(scene, { lighting: { shadows: bad } }, (...args) => messages.push(args));
    assert.equal(invalid.lighting.shadows, undefined);
    assert.ok(messages.some(([level, code]) => level === 'error' && code === 'shadow-frame'));
  }
});

test('chest lamps compile without a viewmodel and reject conflicting light sources', async () => {
  const { deriveLighting } = await import('../packages/compiler/lighting.mjs');
  const { normalize } = await import('threefold/scene');
  const { compile } = await import('threefold/compiler');
  const THREE = await import('three');
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  const scene = compile(normalize(mesh, { id: 'mounted_light' }));
  const flashlight = { mount: 'chest', shadow: true, bounce: .34, softRadius: 1.24, angle: 34, range: 14 };
  const { lighting } = deriveLighting(scene, { player: { flashlight } });
  assert.equal(lighting.flashlight.mount, 'chest');
  assert.equal(lighting.flashlight.shadow, true);
  assert.equal(lighting.flashlight.soft_radius, 1.24);
  assert.equal(lighting.flashlight.bounce, .34);
  for (const invalid of [{bounce: -1}, {bounce: 1.5}, {bounce: NaN}, {shadow: false}]) {
    const problems = [];
    deriveLighting(scene, { player: { flashlight: {...flashlight,...invalid} } }, (...args) => problems.push(args));
    assert.equal(problems[0][1], 'flashlight-bounce');
  }
  const errors = [];
  const invalid = { ...flashlight, light: 'held_spot' };
  deriveLighting(scene, { player: { flashlight: invalid } }, (...args) => errors.push(args));
  assert.deepEqual(errors[0].slice(0, 2), ['error', 'flashlight-mount']);
  const legacy = deriveLighting(scene, { player: { flashlight: { intensity: 17 } } });
  assert.equal(legacy.lighting.flashlight.mount, undefined);
});

test('camera harness is compiled into a standalone game only when imported', t => {
  const { source, project, write, read } = fixture(t);
  write('entry.ts', `
    import { updateHarness, type Motion } from 'threefold/stdlib/bodycam';
    const motion: Motion = {};
    export function update(self: unknown, dt: number) {
      return updateHarness(motion, { x: 0, z: 0, eye: 1.5, yaw: 0 }, dt, true, true)
    }
  `);
  buildComponents({ source, project, entries: { 'game.script': 'entry.ts' } });
  assert.match(read('entry.lua'), /require\("threefold.stdlib.bodycam"\)/);
  assert.match(read('threefold/stdlib/bodycam.lua'), /function ____exports.updateHarness/);
});

test('interior AO shades static contacts and excludes moving or distant geometry', async () => {
  const { bakeInteriorAO } = await import('threefold/compiler');
  const floor = [0,0,0, 0,0,.12, .12,0,0];
  const receiver = { group: 'room', positions: [...floor, ...floor.map((v,i)=> i%3===0 ? v+20 : v)],
    normals: Array(6).fill([0,1,0]).flat() };
  // A small downward-facing slab immediately over the first triangle.
  const slab = { group: 'door', positions: [-.3,.04,-.3, .7,.04,-.3, -.3,.04,.7],
    normals: Array(3).fill([0,-1,0]).flat() };
  const scene = { ir: { nodes: [{ id: 'room' }] }, batches: [receiver,slab] };
  const volumes = [{ position: [0,0,0], size: [2,2,2] }];
  assert.equal(bakeInteriorAO(scene, volumes).shaded, 0);
  assert.equal(slab.ao, undefined);
  slab.group = 'room';
  assert.ok(bakeInteriorAO(scene, volumes).shaded >= 3);
  assert.ok(receiver.ao[0] < .6);
  assert.deepEqual([...receiver.ao.slice(3)], [1,1,1]);
  assert.throws(() => bakeInteriorAO(scene, [{position:[0,0,0],size:[0,1,1]}]), /volume/);
});

test('component compatibility checks resolve symbols, including shadowed names', t => {
  const {source, project, write, read} = fixture(t);
  const warnings = [];
  const build = () => buildComponents({source, project, entries: {'boot.script':'main.ts'},
    onWarning: message => warnings.push(message)});
  write('main.ts', 'export function init(){ print(Date.now()) }');
  assert.throws(build, /main.ts\(1,.*TS99001.*Date/);
  assert.equal(fs.existsSync(path.join(project,'main.lua')), false);
  write('main.ts', `
    const JSON = { encode: (v: string) => v }
    export function init() {
      const data = { Date: "today", value: "" }
      print(JSON.encode(data.Date), data.value || "unset", data.value ?? "untouched")
    }`);
  build();
  assert.match(read('main.lua'), /today/);
  assert.deepEqual(warnings, []);
  assert.match(read('main.lua'), /~= ""/);
});

test('perspective supersampling stages a coverage resolve before optical effects', t => {
  const { project, read } = fixture(t);
  fs.cpSync(path.join(ROOT, 'preview/main/renderer'), path.join(project, 'main/renderer'), { recursive: true });
  for (const effects of [{scale:0}, {antialias:1}, {antialias:true,scale:2.5}, {supersampleLimit:1.1},
    {supersampleLimit:0}, {bodycamGrain:-1}, {bodycamFringe:2}]) {
    assert.throws(() => installPerspective({project,effects}), /Expected|Invalid/);
  }
  installPerspective({project,effects:{sky:true,bodycam:true,scale:2,supersampleLimit:3686400,
    antialias:true,bodycamGrain:.25,bodycamFringe:0}});
  const fp = read('stdlib/postfx/finish.fp');
  assert.match(fp, /#define THREEFOLD_RESOLVE_SKY/);
  assert.match(fp, /#define BODYCAM_FRINGE 0\.0/);
  assert.match(fp, /#define BODYCAM_GRAIN 0\.25/);
  assert.match(fp, /shutter\(uv,z,pixel\.rgb\)/);
  assert.match(fp, /resolveScene\(sampleUV,z,skyWeight\)/);
  assert.match(fp, /mix\(c,atmosphere\(sampleUV\),skyWeight\)/);
  assert.match(read('main/renderer/preview.render_script'), /scale=2,.*supersampleLimit=3686400/);
});

test('post-processing only registers the selected effects and their samplers', t => {
  for (const effects of [{grade:.5}, {bloom:.1}, {ao:1}, {sky:true}, {bodycam:true}, {scale:1.5, antialias:true}]) {
    const { project, read } = fixture(t);
    fs.cpSync(path.join(ROOT, 'preview/main/renderer'), path.join(project, 'main/renderer'), { recursive: true });
    installPerspective({ project, effects });
    const shader = read('stdlib/postfx/finish.fp');
    const finish = read('stdlib/postfx/finish.material');
    const resources = read('main/renderer/preview.render');
    for (const [pass, flag] of [['ambient','ao'], ['glow','bloom'], ['meter','bodycam']]) {
      const enabled = !!effects[flag];
      assert.equal(resources.includes('/' + pass + '.material'), enabled);
      assert.equal(fs.existsSync(path.join(project, 'stdlib/postfx', pass + '.fp')), enabled);
      assert.equal(shader.includes(pass + '_tex'), enabled);
      assert.equal(finish.includes(pass + '_tex'), enabled);
    }
    assert.equal(shader.includes('sensorColor('), !!effects.bodycam);
    assert.equal(shader.includes('atmosphere('), !!effects.sky);
    assert.equal(read('main/renderer/preview.render_script').includes('meter(self)'), !!effects.bodycam);
  }
});

test('custom game components can drive the camera and a spotlight without the first-person library', t => {
  const { source, project, write, read } = fixture(t);
  write('main.ts', `
    import {setCamera, setSpotlight} from 'threefold/runtime'
    export function update() {
      const eye = vmath.vector3(2, 1, 2)
      setCamera({eye, target:vmath.vector3(0,0,0), exposure:1.2, ortho:6})
      setSpotlight({position:eye, direction:vmath.vector3(0,-1,0), shadow:true, bounce:.3})
    }`);
  buildComponents({source, project, entries:{'main.script':'main.ts'}});
  const code = read('main.lua');
  assert.match(code, /require\("threefold.runtime.view"\)/);
  assert.match(code, /setSpotlight\(\{/);
  assert.doesNotMatch(code, /bodycam|inventory|flashlight/);
});

test('optional picking and grid libraries compile on demand for lifecycle scripts', t => {
  const {source,project,write,read}=fixture(t);
  write('game.ts', `
    import { pickingFrame, screenRay, projectPoint } from 'threefold/stdlib/picking'
    import { walkGrid } from 'threefold/stdlib/grid'
    export function init() {
      const lens = pickingFrame({eye:vmath.vector3(0,5,0),target:vmath.vector3(0,0,0)}, 16/9)
      const {origin:p,direction:d}=screenRay(lens,.5,.5)
      walkGrid(p.x,p.y,p.z,d.x,d.y,d.z,10,(x,y,z)=>y===1)
      return projectPoint(lens, p)
    }
  `);
  buildComponents({source,project,entries:{'game.script':'game.ts'}});
  assert.match(read('threefold/stdlib/grid.lua'), /function ____exports.walkGrid/);
  assert.match(read('threefold/stdlib/picking.lua'), /function ____exports.screenRay/);
  assert.equal(fs.existsSync(path.join(project,'threefold/stdlib/bodycam.lua')), false);
});

test('nested components resolve the same optional math modules as script bundles', t => {
  const {source,project,write,read}=fixture(t);
  fs.mkdirSync(path.join(source,'gameplay'));
  write('gameplay/cab.ts', `
    import { gridRay } from 'threefold/stdlib/grid-ray'
    import { radialGain } from 'threefold/stdlib/stick'
    import { arcLength } from 'threefold/stdlib/arc-length'
    import { pathClearance } from 'threefold/stdlib/clearance'
    export function init() { return {gridRay, radialGain, arcLength, pathClearance} }
  `);
  buildComponents({source,project,entries:{'cab.script':'gameplay/cab.ts'}});
  for (const name of ['grid-ray','stick','arc-length','clearance']) {
    assert.ok(read('gameplay/cab.lua').includes('require("threefold.stdlib.'+name+'")'));
    assert.ok(read('threefold/stdlib/'+name+'.lua').length>0);
  }
});

test('outdoor renderer stages exactly the deformation shadow passes in use', t => {
  for (const skinned of [true,false]) for (const morph of [true,false]) {
    const { project, read } = fixture(t);
    fs.cpSync(path.join(ROOT,'preview/main/renderer'), path.join(project,'main/renderer'), {recursive:true});
    const passes = {skinned,morph};
    installPerspective({project, passes, effects:{bodycam:true}});
    const script = read('main/renderer/preview.render_script');
    const render = read('main/renderer/preview.render');
    for (const [kind,enabled] of Object.entries(passes)) {
      const name = 'threefold_' + kind + '_shadow';
      assert.equal(render.includes(name), enabled);
      assert.equal(script.includes(name), enabled);
      if (enabled) assert.ok(script.includes('"' + name + '", self.' + kind + '_pred, self.' + kind + '_double_pred)'));
    }
    assert.match(script,/render\.draw\(front,[^]*disable_state\(graphics.STATE_CULL_FACE\)[^]*render\.draw\(double,[^]*enable_state\(graphics.STATE_CULL_FACE\)/);
  }
});

test('check input names before handing the binding file to Bob', () => {
  const mapping = inputBindings({
    keys:{BACKSPACE:'erase', KP_9:'nine', F12:'open'},
    mouse:{LEFT:'pick', WHEEL_UP:'in', WHEEL_DOWN:'out'},
    gamepad:{RSHOULDER:'aim', LPAD_RIGHT:'choose', RSTICK_UP:'up'},
  });
  assert.match(mapping,/KEY_KP_9/);
  assert.match(mapping,/MOUSE_BUTTON_LEFT/);
  assert.match(mapping,/MOUSE_WHEEL_UP/);
  assert.doesNotMatch(mapping,/MOUSE_BUTTON_WHEEL/);
  for (const [group, code] of [['keys','RETURN'],['keys','F13'],['keys','KeyA'],
    ['mouse','WHEEL_LEFT'],['mouse','9'],['gamepad','RIGHT_TRIGGER'],['gamepad','LPAD_CLICK']])
    assert.throws(() => inputBindings({[group]:{[code]:'test'}}),new RegExp(code));
});

test('component entries warn on scene hook names without touching helper modules', t => {
  const {source, project, write, read} = fixture(t);
  write('game.ts', [
    'export function init() {}',
    'export function onInput() {}',
    'export function onWindow() {}',
    'export function onAnimation() {}',
    'export function fixedUpdate() {}',
  ].join('\n'));
  write('helper.ts', 'export function onMessage() {}');
  const warnings = [];
  buildComponents({source, project, entries:{'game.script':'game.ts'}, onWarning:w=>warnings.push(w)});
  assert.equal(warnings.length,4);
  assert.match(warnings[0], /game.ts\(2,.*TS99004.*on_input/);
  assert.match(warnings[1], /window.set_listener/);
  assert.match(warnings[2], /onAnimation/);
  assert.match(warnings[3], /fixed_update/);
  assert.match(read('game.script'),/init = component.init/);
  assert.doesNotMatch(read('game.script'),/onInput|onWindow|onAnimation|fixedUpdate/);
});
