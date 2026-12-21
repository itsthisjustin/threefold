// Exercise the release archive in an npm-style layout. All dependencies
// are already available locally. No registry or builder download is needed.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {SDK, dependency, manifest} from '../packages/installation.mjs';
import {installBuilder} from '../packages/cli/bob.mjs';

function temporary(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'threefold install '));
  t.after(() => fs.rmSync(dir, {recursive:true, force:true}));
  return dir;
}

test('a failed builder download leaves the previous file intact and removes temporary files', async t => {
  const dir = temporary(t);
  const file = path.join(dir, 'bob.jar');
  fs.writeFileSync(file, 'keep');
  const unused = () => assert.fail('The managed builder should not use the network');
  assert.equal(await installBuilder({file, managed:true}, unused), 'Game Tools');
  const target = {file, managed:false};
  await assert.rejects(installBuilder(target, async () => new Response('bad')), /SHA-256 mismatch/);
  await assert.rejects(installBuilder(target, async () => new Response(null, {status:503})), /HTTP 503/);
  assert.equal(fs.readFileSync(file, 'utf8'), 'keep');
  assert.deepEqual(fs.readdirSync(dir), ['bob.jar']);
});

test('the published layout compiles the Bellwether starter including TypeScript in node_modules', {
  skip: !fs.existsSync(path.join(SDK,'.git')) && 'the release packer needs a Git checkout'
}, t => {
  const dir = temporary(t);
  const env = {...process.env, npm_config_offline:'true', npm_config_update_notifier:'false'};
  for (const key of ['NODE_PATH','THREEFOLD_ROOT','THREEFOLD_CWD','THREEFOLD_ASSETS']) delete env[key];
  const run = (cwd, ...args) => execFileSync(process.execPath, args, {cwd, env, encoding:'utf8'});
  run(SDK, 'tools/pack-cli.mjs', dir);
  const info = JSON.parse(fs.readFileSync(path.join(dir, 'cli.json')));
  const tar = path.join(dir, info.file);
  assert.equal(info.version, manifest.version);
  assert.equal(info.url, 'https://threefold.build/downloads/threefold-' + info.version + '.tgz');
  assert.equal(fs.statSync(tar).size, info.bytes);
  assert.equal(createHash('sha256').update(fs.readFileSync(tar)).digest('hex'), info.sha256);
  const modules = path.join(dir,'node_modules');
  const sdk = path.join(modules,'threefold');
  fs.mkdirSync(sdk,{recursive:true});
  execFileSync('tar',['-xzf',tar,'-C',sdk,'--strip-components','1']);
  const pkg = JSON.parse(fs.readFileSync(path.join(sdk,'package.json')));
  assert.equal(pkg.threefoldDistribution, info.url);
  assert.equal(pkg.scripts, undefined);
  assert.ok(fs.statSync(path.join(sdk,'npm-shrinkwrap.json')).isFile());
  for (const name of Object.keys(pkg.dependencies)) {
    const dest = path.join(modules, name);
    fs.mkdirSync(path.dirname(dest),{recursive:true});
    fs.symlinkSync(dependency(name),dest,process.platform === 'win32' ? 'junction' : 'dir');
  }
  const cli = path.join(sdk,'bin/threefold');
  assert.equal(JSON.parse(run(dir,cli,'--version','--json')).version, info.version);
  run(dir,cli,'init','My Game');
  const game = path.join(dir,'My Game');
  assert.equal(JSON.parse(fs.readFileSync(path.join(game,'package.json'))).dependencies.threefold, info.url);
  const generated = 'preview/main/generated/scripts.lua';
  assert.equal(fs.existsSync(path.join(sdk,generated)), false);
  run(game,cli,'compile','scenes/main.js');
  const lua = fs.readFileSync(path.join(game,'.threefold/work',generated),'utf8');
  assert.match(lua, /\["lua_modules\.threefold\.stdlib\.atlas"\]\s*=\s*function/);
  assert.equal(fs.existsSync(path.join(sdk,generated)), false);
  const preview = JSON.parse(run(game,cli,'clean','--dry-run','--json'));
  assert.ok(preview.bytes > 0);
  assert.deepEqual(JSON.parse(run(game,cli,'clean','--json')), { ...preview, dryRun: false });
  assert.equal(JSON.parse(run(game,cli,'clean','--dry-run','--json')).bytes, 0);
  run(game,cli,'compile','scenes/main.js');
  assert.equal(fs.readFileSync(path.join(game,'.threefold/work',generated),'utf8'), lua);
  // The production package must resolve the same shared colors and runtime
  // modules as the source checkout, including examples with TS behaviors.
  for (const file of ['main/shaders/threefold_color.glsl', 'preview/threefold/runtime/spawn.lua',
    'scenes/scripts/parcel.ts', 'scenes/scripts/pool.ts', 'scenes/scripts/wagon.ts']) {
    assert.ok(fs.statSync(path.join(sdk,file)).isFile(), file);
  }
  for (const scene of ['freight', 'instance_pool', 'pines']) {
    run(game,cli,'compile',path.join(sdk,'scenes',scene + '.js'));
  }
  assert.equal(fs.existsSync(path.join(sdk,'generated')), false);
});
