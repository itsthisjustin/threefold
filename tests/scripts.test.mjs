// Gameplay script tests: resolving script references, the TypeScript -> Lua
// bundle (standard library, user scripts, type errors), the require renaming
// Defold's build needs, and the mapping of the older behaviour metadata onto
// standard scripts. Native behaviour is proven by the tours (door, cabinet,
// room, circuit), not here.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildScripts, resolveScript, ROOT } from '../packages/scripts/build.mjs';
import { DebugLines } from '../packages/scripts/debug.mjs';
import { scriptFor } from '../packages/compiler/compile.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'threefold-scripts-'));

test('bundled script debug lines follow nested imports and count the generated header', async t => {
  const dir = tmp();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const root = path.join(dir, 'Game With Spaces');
  const folder = path.join(root, 'scenes/room');
  fs.mkdirSync(folder, { recursive: true });
  const file = path.join(folder, 'bell.ts');
  fs.writeFileSync(file, "import { ring } from './helper';\nexport default {\n  update() {\n    ring();\n  }\n};\n");
  fs.writeFileSync(path.join(folder, 'helper.ts'), 'export function ring() {\n  print("ringing");\n}\n');
  const debugLines = new DebugLines(root);
  const out = path.join(dir, 'scripts.lua');
  const result = await buildScripts([{ file, key: 'bell' }, resolveScript('threefold:hinge')], out, {
    cacheDir: path.join(dir, 'cache'), debugLines,
  });
  assert.ok(result.ok, JSON.stringify(result.diagnostics));
  const { files } = JSON.parse(JSON.stringify(debugLines));
  assert.deepEqual(files.map(f => f.source).sort(), ['scenes/room/bell.ts', 'scenes/room/helper.ts']);
  const lua = fs.readFileSync(out, 'utf8').split('\n');
  const row = lua.findIndex(line => line.includes('print("ringing")')) + 1;
  const helper = files.find(f => f.source.endsWith('/helper.ts'));
  assert.equal(helper.generated, 'main/generated/scripts.lua');
  assert.ok(row > 1 && helper.lines.some(([out, src]) => out === row && src === 2));
});

test('resolveScript: standard library, relative paths and errors', () => {
  assert.deepEqual(resolveScript('threefold:hinge'), { key: 'threefold:hinge', file: path.join(ROOT, 'stdlib/hinge.ts') });
  assert.match(resolveScript('threefold:nope').error, /no standard script/);
  assert.match(resolveScript('threefold:../x').error, /no standard script/);
  const r = resolveScript('./scripts/lamp.ts', path.join(ROOT, 'scenes/circuit.js'));
  assert.equal(r.key, 'scenes/scripts/lamp.ts');
  assert.match(resolveScript('./scripts/missing.ts', path.join(ROOT, 'scenes/circuit.js')).error, /not found/);
  assert.match(resolveScript('./scripts/lamp.js', path.join(ROOT, 'scenes/circuit.js')).error, /must be a \.ts file/);
});

test('the standard library compiles into one bundle Defold can scan', async () => {
  const names = ['hinge', 'slider', 'collectible', 'switch', 'button', 'inspectable'];
  const out = path.join(tmp(), 'scripts.lua');
  const r = await buildScripts(names.map((n) => resolveScript(`threefold:${n}`)), out);
  assert.equal(r.ok, true, JSON.stringify(r.diagnostics));
  const lua = fs.readFileSync(out, 'utf8');
  // the only literal require Defold's dependency scanner sees is the API module
  const literal = [...lua.matchAll(/\brequire\s*\(\s*"([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(literal)], ['threefold.runtime.api']);
  // the module returns the key -> script table
  assert.match(lua, /return ____entry\.default\s*$/);
  for (const n of names) assert.ok(lua.includes(`["threefold:${n}"]`), n);
  // vector operators compile to Lua operators; flat Defold constants resolve
  assert.match(lua, /____self\.base_pos \+ dir \* /);
  assert.ok(!lua.includes('go.EASING.'));
});

test('user scripts: flat Defold constants type-check, type errors are reported with a location', async () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'ok.ts'), `import { defineScript, emit } from 'threefold/runtime';
export default defineScript<{ to: number }, { up: boolean }>({
  init(self) { self.state.up = false; },
  onUse(self) {
    self.state.up = !self.state.up;
    go.animate(self.go, 'position.y', go.PLAYBACK_ONCE_FORWARD, self.props.to, go.EASING_INOUTSINE, 0.5);
    emit(self, 'moved');
    return 'moved';
  },
});
`);
  fs.writeFileSync(path.join(dir, 'bad.ts'), `import { defineScript } from 'threefold/runtime';
export default defineScript<{}, { up: boolean }>({
  init(self) { self.state.up = 3; },
});
`);
  const good = await buildScripts([{ key: 'ok', file: path.join(dir, 'ok.ts') }], path.join(dir, 'ok.lua'));
  assert.equal(good.ok, true, JSON.stringify(good.diagnostics));
  const lua = fs.readFileSync(path.join(dir, 'ok.lua'), 'utf8');
  assert.match(lua, /go\.PLAYBACK_ONCE_FORWARD/);
  assert.match(lua, /init = function\(____self\)/);   // no hidden self parameter
  const bad = await buildScripts([{ key: 'bad', file: path.join(dir, 'bad.ts') }], path.join(dir, 'bad.lua'));
  assert.equal(bad.ok, false);
  const e = bad.diagnostics.find((d) => d.level === 'error');
  assert.equal(path.basename(e.file), 'bad.ts');
  assert.equal(e.line, 3);
  assert.match(e.message, /not assignable to type 'boolean'/);
});

test('no scripts: an empty module', async () => {
  const out = path.join(tmp(), 'none.lua');
  const r = await buildScripts([], out);
  assert.equal(r.ok, true);
  assert.match(fs.readFileSync(out, 'utf8'), /return \{\}/);
});

test('older behaviour metadata maps onto standard scripts', () => {
  const lock = { key: 'brass_key' };
  assert.deepEqual(scriptFor({ script: './x.ts', props: { a: 1 } }), { script: './x.ts', props: { a: 1 } });
  assert.deepEqual(scriptFor({ interaction: { type: 'hinge', axis: [0, 1, 0], angle: 95, target: {}, prompt: 'Open' }, lock }),
    { script: 'threefold:hinge', props: { type: 'hinge', axis: [0, 1, 0], angle: 95, lock } });
  assert.equal(scriptFor({ interaction: { type: 'slider', axis: [0, 0, 1], distance: 0.3 } }).script, 'threefold:slider');
  assert.equal(scriptFor({ interaction: { type: 'switch', controls: 'lights' } }).script, 'threefold:switch');
  assert.deepEqual(scriptFor({ interaction: { type: 'button' } }), { script: 'threefold:button', props: { type: 'button', event: 'button' } });
  // collectible wins over interaction, interaction over inspectable (as the runtime always did)
  assert.equal(scriptFor({ collectible: { item: 'watch' }, interaction: { type: 'hinge' } }).script, 'threefold:collectible');
  assert.equal(scriptFor({ interaction: { type: 'hinge' }, inspectable: { title: 'x' } }).script, 'threefold:hinge');
  assert.deepEqual(scriptFor({ inspectable: { title: 'Radio', text: 't' } }), { script: 'threefold:inspectable', props: { title: 'Radio', text: 't' } });
  assert.deepEqual(scriptFor({ container: { capacity: 1 } }), {});
});

test('TypeScript loop control stays loadable on Defold HTML5 (Lua 5.1)', async () => {
  const dir = tmp(), file = path.join(dir, 'loop.ts'), out = path.join(dir, 'scripts.lua');
  fs.writeFileSync(file, `export default function count() {
    let total = 0;
    for (let i = 0; i < 10; i++) {
      if (i === 2) continue;
      if (i === 6) break;
      total += i;
    }
    return total;
  }`);
  const r = await buildScripts([{ key: 'loop', file }], out, { cacheDir: dir });
  assert.equal(r.ok, true, JSON.stringify(r.diagnostics));
  assert.ok(!/\bgoto\s+__continue|::__continue/.test(fs.readFileSync(out, 'utf8')), 'HTML5 cannot parse goto or labels');
});

test('scene scripts catch missing JavaScript globals and guard numeric fallbacks', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'threefold-compat-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'compat.ts');
  const run = () => buildScripts([{ key: 'compat', file }], path.join(dir, 'compat.lua'), {cacheDir: dir});
  fs.writeFileSync(file, 'export default function stamp() { return JSON.stringify(Date.now()) }');
  const result = await run();
  assert.equal(result.ok, false);
  assert.equal(fs.existsSync(path.join(dir, 'compat.lua')), false);
  for (const name of ['Date', 'JSON']) assert.ok(result.diagnostics.some(d =>
    d.level === 'error' && d.line === 1 && d.message.includes(name+' has no JavaScript runtime')));
  fs.writeFileSync(file, 'export default function fallback(volume: number) { return volume || 5 }');
  const fallback = await run();
  assert.equal(fallback.ok, true);
  assert.deepEqual(fallback.diagnostics, []);
  assert.match(fs.readFileSync(path.join(dir,'compat.lua'), 'utf8'), /~= 0/);
});

test('the TypeScript examples in the scripting guide compile together', async t => {
  const dir = tmp();
  t.after(() => fs.rmSync(dir, {recursive:true,force:true}));
  const guide = fs.readFileSync(path.join(ROOT, 'docs/scripting.md'), 'utf8');
  const blocks = [...guide.matchAll(/^```ts\n([\s\S]*?)^```$/gm)];
  assert.ok(blocks.length >= 4);
  const scripts = blocks.map(([, text], i) => {
    const key = 'example' + i;
    const file = path.join(dir, key + '.ts');
    fs.writeFileSync(file, text + (text.includes('export function tap(') ? '\nexport default tap;\n' : ''));
    return {key, file};
  });
  const result = await buildScripts(scripts, path.join(dir, 'examples.lua'), {cacheDir:dir});
  assert.ok(result.ok, JSON.stringify(result.diagnostics));
});

test('a scene reports unbound callbacks at their source, even through an aliased defineScript', async t => {
  const dir = tmp();
  t.after(() => fs.rmSync(dir, {recursive:true,force:true}));
  const file = path.join(dir,'controller.ts'), out = path.join(dir,'game.lua');
  const compile = () => buildScripts([{file,key:'train',attached:true}, resolveScript('threefold:flashlight')],out,{cacheDir:dir});
  fs.writeFileSync(file, [
    "import {defineScript as behavior} from 'threefold/runtime';",
    "const controller = {init(){},",
    "  on_input(){}, on_window(){},",
    "  on_message(){}, helper(){} };",
    "export default behavior(controller);",
  ].join('\n'));
  const r = await compile();
  assert.equal(r.ok,true,JSON.stringify(r.diagnostics));
  assert.deepEqual(r.diagnostics.map(d=>[d.level,d.line]),[['warning',3],['warning',3],['warning',4]]);
  assert.match(r.diagnostics[0].message,/on_input.*onInput/);
  assert.match(r.diagnostics[1].message,/on_window.*onWindow/);
  assert.match(r.diagnostics[2].message,/onMessage.*onDefoldMessage/);
  const valid = fs.readFileSync(out,'utf8');
  for (const [code, message] of [
    ['export default { init: 42 };', /init must be a function/],
    ['export default function run() {}', /object with callbacks/],
    ['export function init() {}', /default export/],
  ]) {
    fs.writeFileSync(file,code);
    const result = await compile();
    assert.equal(result.ok,false);
    assert.ok(result.diagnostics.some(d=>d.file===file && d.level==='error' && message.test(d.message)),JSON.stringify(result));
    assert.equal(fs.readFileSync(out,'utf8'),valid);
  }
});
