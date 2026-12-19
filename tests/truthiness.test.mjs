import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import ts from 'typescript';
import { buildScripts } from '../packages/scripts/build.mjs';
import { buildComponents } from 'threefold/components';

// Run identical source through JS, the scene bundler, and the per-component
// pipeline. Encoding before crossing the process boundary preserves empty
// strings and distinguishes 0, undefined and NaN from false.
const source = `
type Value = string | boolean | number | undefined;
function tag(v: Value) {
  if (v === undefined) return 'none';
  if (v !== v) return 'nan';
  return typeof v + ':' + String(v);
}
export default function run(value: Value) {
  let calls = 0, index = 0, count = 0;
  function fallback(){ return ++calls; }
  const values = [value,value,value];
  const disjunction = value || fallback();
  const conjunction = value && fallback();
  const ordinary = value ?? fallback();
  const a = values[index++] ||= fallback();
  const b = values[index++] &&= fallback();
  const c = values[index++] ??= fallback();
  let copy = value;
  copy ||= fallback();
  if (value) count++;
  if (!value) count += 5;
  const keep = Boolean;
  const chosen = [0, '', false, value, 'end'].filter(Boolean);
  let i = 3;
  while (i && fallback()) { if (i < 0) break; --i; }
  let j = 2;
  do { if (j < 0) break; --j; } while (j);
  let k = 1;
  for (; k; k--) if (k < 0) break;
  const gate = value || (fallback() && fallback());
  return [
    tag(disjunction),tag(conjunction),tag(ordinary),tag(a),tag(b),tag(c),tag(copy),
    tag(values[0]),tag(values[1]),tag(values[2]),tag(gate),tag(index),tag(calls),tag(count),
    tag(i),tag(j),tag(k),tag(!!value),tag(Boolean(value)),tag(keep(value)),tag(chosen.length),
    tag(value ? 'yes' : 'no'),
  ].join('|');
}`;

function workspace(t, code) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'threefold-logic-'));
  t.after(() => fs.rmSync(dir, {recursive:true,force:true}));
  const src = path.join(dir, 'game');
  fs.mkdirSync(src);
  const file = path.join(src, 'main.ts');
  fs.writeFileSync(file, code);
  const scene = path.join(dir,'scene.lua'), project = path.join(dir,'components');
  return {
    bundle: () => buildScripts([{file,key:'probe'}], scene, {cacheDir:path.join(dir,'cache')}),
    components: onWarning => buildComponents({source:src, project, entries:{}, onWarning}),
    scene, component: path.join(project,'main.lua'),
  };
}

test('conditions, lazy operands and logical assignments have the same results in both Lua paths and JS', async t => {
  const build = workspace(t, source);
  const script = await build.bundle();
  assert.ok(script.ok, JSON.stringify(script.diagnostics));
  assert.deepEqual(script.diagnostics, []);
  build.components(message => assert.fail(message));
  for (const file of [build.scene,build.component]) {
    const lua = fs.readFileSync(file,'utf8');
    assert.match(lua, /~= 0/);
    assert.match(lua, /~= ""/);
    assert.doesNotMatch(lua, /\bBoolean\b/);
  }

  const runtime = ['luajit','lua5.1','lua'].find(cmd => spawnSync(cmd,['-v']).status === 0);
  if (!runtime) return t.diagnostic('Compiled both paths. Install LuaJIT to compare runtime results with JS.');
  const js = ts.transpileModule(source, {compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
  const { default: run } = await import('data:text/javascript,'+encodeURIComponent(js));
  const pairs = [[0,'0'],[-7,'-7'],[5,'5'],['','""'],['0','"0"'],['abc','"abc"'],
    [false,'false'],[true,'true'],[undefined,'nil'],[NaN,'0/0']];
  const expected = pairs.map(([value])=>run(value));
  for (const [module,key] of [[build.scene,'probe'],[build.component,'default']]) {
    const input = "local run = dofile(os.getenv('PROBE'))."+key+"\n"+
      pairs.map(([,literal])=>'print(run('+literal+'))').join('\n');
    const result = spawnSync(runtime,['-'],{encoding:'utf8',env:{...process.env,PROBE:module},input,timeout:4000});
    assert.equal(result.status,0,result.stderr || result.error?.message);
    assert.deepEqual(result.stdout.trim().split(/\r?\n/),expected);
  }
});

test('a TypeScriptToLua warning cannot produce an empty scene or component', async t => {
  const build = workspace(t, `
    export default function probe(value: object) {
      if (value) return 'real module';
      return 'missing';
    }`);
  const result = await build.bundle();
  assert.ok(result.ok);
  assert.ok(result.diagnostics.some(d=>d.level==='warning'));
  const warnings = [];
  build.components(message=>warnings.push(message));
  assert.match(warnings[0],/TS100037/);
  for (const file of [build.scene,build.component]) assert.match(fs.readFileSync(file,'utf8'),/real module/);
});

test('numeric indices from untyped state stay zero-based on typed arrays only', async t => {
  const build = workspace(t, `
    export default function probe() {
      const route: readonly number[][] = [[41, 2], [79, 3]];
      const state: any = { current: 0 };
      const numbers: number[] = [1, 2, 3];
      const keyed: Record<number, number> = { 0: 6, 1: 7 };
      const pair: [number, number] = [5, 8];
      let calls = 0;
      function step(): any { calls++; return state.current++; }
      const start = route[state.current][0];
      const x = route[step()][1];
      numbers[state.current] = 9;
      const mark = pair[state.current];
      const end = route[step()][0];
      const named: any = "note";
      numbers[named] = 4;
      return [start, x, calls, mark, end, numbers[0], numbers[1], keyed[state.current-1],
        keyed[0 as any], numbers[named], route[0][1]].join("|");
    }`);
  const result = await build.bundle();
  assert.ok(result.ok, JSON.stringify(result.diagnostics));
  build.components(message => assert.fail(message));
  const runtime = ['luajit','lua5.1','lua'].find(cmd => spawnSync(cmd,['-v']).status === 0);
  if (!runtime) return t.diagnostic('Compiled both paths. Install LuaJIT to run the generated scripts.');
  for (const [module,key] of [[build.scene,'probe'],[build.component,'default']]) {
    const input = "print(dofile(os.getenv('PROBE'))."+key+"())";
    const run = spawnSync(runtime,['-'],{encoding:'utf8',env:{...process.env,PROBE:module},input,timeout:4000});
    assert.equal(run.status,0,run.stderr);
    assert.equal(run.stdout.trim(),'41|2|2|8|79|1|9|7|6|4|2');
  }
});
