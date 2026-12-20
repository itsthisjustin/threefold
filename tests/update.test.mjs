// Offline release feed and npm harness. Every write goes to a new temporary home.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { updateSDK } from '../packages/cli/update.mjs';
import { gameCLI, SDK } from '../packages/installation.mjs';

const base = 'https://threefold.build/downloads/';
const url = v => base + 'threefold-' + v + '.tgz';
const bytes = Buffer.from('the verified archive');
const release = {
  version:'0.10.0', file:'threefold-0.10.0.tgz', url:url('0.10.0'), bytes:bytes.length,
  sha256:createHash('sha256').update(bytes).digest('hex'),
};
const integrity = 'sha512-' + createHash('sha512').update(bytes).digest('base64');
const read = file => fs.readFileSync(file,'utf8');
const write = (file,obj) => fs.writeFileSync(file,JSON.stringify(obj,null,2) + '\n');
const unused = () => assert.fail('unexpected access');

function install(root, version) {
  fs.mkdirSync(path.join(root,'bin'), {recursive:true});
  fs.writeFileSync(path.join(root,'bin/threefold'), '');
  write(path.join(root,'package.json'), {name:'threefold', version, threefoldDistribution:url(version)});
}

function fixture(t, field = 'dependencies') {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'threefold update ')));
  t.after(() => fs.rmSync(home,{recursive:true,force:true}));
  const windows = process.platform === 'win32';
  const prefix = path.join(home, 'global');
  const sdk = path.join(prefix, windows ? '' : 'lib', 'node_modules/threefold');
  install(sdk,'0.9.9');
  fs.mkdirSync(path.join(prefix,'bin'));
  if (windows) fs.writeFileSync(path.join(prefix,'threefold.cmd'), 'node "%dp0%\\node_modules\\threefold\\bin\\threefold"');
  else fs.symlinkSync(path.join(sdk,'bin/threefold'),path.join(prefix,'bin/threefold'));
  const game = path.join(home, 'my game'), cwd = path.join(game,'scenes');
  const root = path.join(game,'node_modules/threefold');
  fs.mkdirSync(cwd,{recursive:true});
  install(root,'0.9.8');
  const file = path.join(game,'package.json'), lock = path.join(game,'package-lock.json');
  const pkg = {name:'game', version:'0.2.0', scripts:{preinstall:'exit 2'}, [field]:{three:'0.187.0',threefold:url('0.9.8')}};
  write(file, pkg);
  const makeLock = v => ({lockfileVersion:3, packages:{
    '':{[field]:{...pkg[field], threefold:url(v)}},
    'node_modules/threefold':{version:v, resolved:url(v), integrity}
  }});
  write(lock, makeLock('0.9.8'));
  const files = () => [read(file),read(lock),read(path.join(root,'package.json')),read(path.join(sdk,'package.json'))];
  const before = files();
  const calls = [];
  const fetcher = async (where, options) => {
    calls.push(where);
    assert.equal(options.redirect,'error');
    if (where === base + 'threefold.json') return Response.json(release);
    assert.equal(where,release.url);
    return new Response(bytes);
  };
  function run(args, dir) {
    if (args.includes('--global')) {
      assert.equal(args[args.indexOf('--prefix')+1],prefix);
      assert.deepEqual(fs.readFileSync(args.at(-1)),bytes);
      assert.notEqual(dir,game);
      install(sdk,release.version);
    } else {
      assert.deepEqual(JSON.parse(read(path.join(dir,'package.json'))), {...pkg,[field]:{...pkg[field],threefold:release.url}});
      if (args.includes('--package-lock-only')) {
        assert.notEqual(dir,game);
        write(path.join(dir,'package-lock.json'),makeLock(release.version));
      } else {
        assert.equal(dir,game);
        assert.deepEqual(JSON.parse(read(lock)), makeLock(release.version));
        install(root,release.version);
      }
    }
  }
  return {opts:{sdk, cwd, fetcher, run}, home, prefix, root, game, file, lock, files, before, calls, pkg, makeLock};
}

test('check reads only the release metadata, shows project drift and never runs npm', async t => {
  const f = fixture(t);
  const r = await updateSDK({...f.opts,check:true,run:unused});
  assert.equal(r.scope,'project');
  assert.equal(r.status,'available');
  assert.equal(r.changed,false);
  assert.equal(r.cli,'0.9.9');
  assert.equal(r.installed,'0.9.8');
  assert.equal(r.latest,'0.10.0');
  assert.equal(r.pinned,r.locked);
  assert.deepEqual(f.calls,[base+'threefold.json']);
  assert.deepEqual(f.files(),f.before);
});

for (const field of ['dependencies','devDependencies']) test('syncs ' + field + ', install and lock together without changing global', async t => {
  const f = fixture(t,field);
  const r = await updateSDK(f.opts);
  assert.equal(r.previous, '0.9.8');
  assert.equal(r.installed, release.version);
  assert.equal(r.pinned,r.locked);
  assert.equal(r.status,'updated');
  assert.equal(f.files()[3],f.before[3]);
  assert.equal((await updateSDK({...f.opts,run:unused})).status,'current');
  fs.rmSync(f.root,{recursive:true});
  assert.equal((await updateSDK({...f.opts,check:true})).status,'available');
  assert.equal((await updateSDK(f.opts)).installed, release.version);
  fs.unlinkSync(f.lock);
  assert.equal((await updateSDK(f.opts)).changed, true);
  assert.equal((await updateSDK({...f.opts,check:true})).status,'current');
});

test('global update uses only the calling npm prefix, even in a game', async t => {
  const f = fixture(t);
  const r = await updateSDK({...f.opts,scope:'global'});
  assert.equal(r.previous,'0.9.9');
  assert.equal(r.scope,'global');
  assert.deepEqual(f.files().slice(0,3),f.before.slice(0,3));
  assert.equal((await updateSDK({...f.opts,cwd:f.home,run:unused})).status,'current');
  await assert.rejects(updateSDK({...f.opts,cwd:f.home,scope:'project',fetcher:unused}), /inside a ThreeFold game/);
  assert.equal((await updateSDK({...f.opts,scope:'global',sdk:f.root,fetcher:unused})).status,'skipped');
});

test('development links, custom pins, external package managers and editor installs stay intact', async t => {
  const f = fixture(t);
  const skip = async opts => assert.equal((await updateSDK({...f.opts,fetcher:unused,run:unused,...opts})).status,'skipped');
  for (const pin of ['file:../code3d-sdk','git+ssh://example.invalid/game','workspace:*','link:local','https://example.invalid/custom.tgz','^1']) {
    write(f.file, {dependencies:{threefold:pin}});
    await skip();
  }
  write(f.file, {...f.pkg, packageManager:'pnpm@10.0.0'});
  await skip();
  write(f.file, f.pkg);
  fs.renameSync(f.root, path.join(f.home,'linked'));
  fs.symlinkSync(path.join(f.home,'linked'),f.root,process.platform === 'win32' ? 'junction' : 'dir');
  await skip();
  fs.writeFileSync(path.resolve(f.opts.sdk,'../.threefold-cli'),'managed');
  await skip({scope:'global'});
  await skip({scope:'global',sdk:SDK});
  assert.deepEqual(f.files(),f.before);
});

test('never downgrades a newer project pin, lock or installed SDK', async t => {
  const f = fixture(t);
  const ahead = async () => assert.equal((await updateSDK({...f.opts,run:unused})).status,'ahead');
  write(f.file, {dependencies:{threefold:url('1.0.0')}});
  await ahead();
  write(f.file, f.pkg);
  write(f.lock, f.makeLock('0.10.1'));
  await ahead();
  write(f.lock, f.makeLock('0.9.8'));
  install(f.root,'0.11.0');
  await ahead();
});

test('rejects redirected, malformed or corrupted releases before invoking npm', async t => {
  const f = fixture(t);
  for (const patch of [{version:'main'}, {url:'https://example.invalid/threefold.tgz'}, {file:'../release.tgz'},
    {bytes:0}, {bytes:2**30}, {sha256:'unverified'}]) {
    await assert.rejects(updateSDK({...f.opts,fetcher:async () => Response.json({...release,...patch}),run:unused}), /metadata/);
  }
  for (const bad of [Buffer.alloc(bytes.length), bytes.subarray(1), Buffer.alloc(bytes.length + 1)]) {
    await assert.rejects(updateSDK({...f.opts,run:unused,fetcher:async u =>
      u === release.url ? new Response(bad) : Response.json(release)}),/SHA-256|exceeds expected/);
  }
  await assert.rejects(updateSDK({...f.opts,fetcher:async () => new Response(null,{status:503}),run:unused}),/HTTP 503/);
  assert.deepEqual(f.files(),f.before);
});

test('unverified npm lock, failed install and missing lock rollback preserve original files', async t => {
  const f = fixture(t);
  await assert.rejects(updateSDK({...f.opts,run:() => {}}),/lockfile does not match/);
  assert.deepEqual(f.files(),f.before);
  const fail = (args,dir) => {
    if (dir === f.game) throw Error('simulated failure');
    f.opts.run(args,dir);
  };
  await assert.rejects(updateSDK({...f.opts,run:fail}),/Restored/);
  assert.deepEqual(f.files(),f.before);
  fs.unlinkSync(f.lock);
  await assert.rejects(updateSDK({...f.opts,run:fail}),/Restored/);
  assert.equal(fs.existsSync(f.lock),false);
  assert.equal(read(f.file),f.before[0]);
});

test('a concurrent edit while npm resolves the lock survives', async t => {
  const f = fixture(t);
  const changed = {...f.pkg,description:'new work'};
  const run = (args,dir) => { f.opts.run(args,dir); write(f.file,changed); };
  await assert.rejects(updateSDK({...f.opts, run}), /game changed/);
  assert.deepEqual(JSON.parse(read(f.file)),changed);
  assert.equal(read(f.lock),f.before[1]);
});

test('game commands prefer local code, while setup and release checks never load it', t => {
  const f = fixture(t);
  for (const cmd of ['validate','build','play','tour']) assert.equal(gameCLI(f.opts.cwd,[cmd]), path.join(f.root,'bin/threefold'));
  for (const args of [['update'],['--version'],['init'],['setup'],['doctor'],['build','--help']])
    assert.equal(gameCLI(f.opts.cwd,args),undefined);
  assert.equal(gameCLI(f.home,['build']),undefined);
  install(f.root, '0.9.9');
  assert.throws(() => gameCLI(f.opts.cwd,['build']),/npm install/);
  assert.equal(gameCLI(f.opts.cwd,['update']),undefined);
});

test('incompatible scopes and accidental arguments fail with a JSON usage error', () => {
  for (const args of [['--global','--project'],['--check=false'],['--set','url=other'],['other']]) {
    const r = spawnSync(process.execPath,[path.join(SDK,'bin/threefold'),'update','--json',...args], {encoding:'utf8'});
    assert.equal(r.status,2,r.stderr);
    assert.match(JSON.parse(r.stdout).error,/Usage/);
  }
});

test('real offline npm repairs an install through a symlinked temp directory without running scripts', {
  skip: process.platform === 'win32' && 'POSIX symlink test'
}, t => {
  const f = fixture(t), {home, game, root} = f;
  const temp = path.join(home,'linked temp');
  fs.symlinkSync(home, temp, 'dir');
  const env = {...process.env, HOME:home, TMPDIR:temp, npm_config_offline:'true', npm_config_cache:path.join(home,'cache'),
    npm_config_userconfig:path.join(home,'empty.npmrc'), npm_config_update_notifier:'false', npm_config_audit:'false'};
  const run = (cwd, cmd, ...args) => {
    const result = spawnSync(cmd, args, {cwd, env, encoding:'utf8'});
    assert.equal(result.status,0, result.stderr);
  };
  const src = path.join(home,'source');
  install(src, release.version);
  const metadata = JSON.parse(read(path.join(src,'package.json')));
  write(path.join(src,'package.json'), {...metadata,bin:{threefold:'bin/threefold'},scripts:{postinstall:'exit 42'}});
  run(src, 'npm','pack','--ignore-scripts','--offline');
  const tar = path.join(src, release.file);
  run(src, 'npm','cache','add','--ignore-scripts','--offline',tar);
  const data = fs.readFileSync(tar), deps = {threefold:release.url};
  write(f.file, {name:'test-game', scripts:{preinstall:'exit 43'},dependencies:deps});
  write(f.lock,{lockfileVersion:3, packages:{
    '':{name:'test-game',dependencies:deps},
    'node_modules/threefold':{version:release.version,resolved:release.url,bin:{threefold:'bin/threefold'},
      integrity:'sha512-' + createHash('sha512').update(data).digest('base64')},
  }});
  fs.rmSync(root,{recursive:true});
  const info = {...release, bytes:data.length,sha256:createHash('sha256').update(data).digest('hex')};
  const updater = new URL('../packages/cli/update.mjs', import.meta.url);
  run(game, process.execPath, '--input-type=module','-e',`
    import fs from 'node:fs';
    import {updateSDK} from ${JSON.stringify(updater.href)};
    const info = ${JSON.stringify(info)};
    const fetcher = async u => u === info.url ? new Response(fs.readFileSync(${JSON.stringify(tar)})) : Response.json(info);
    const r = await updateSDK({fetcher, scope:'project'});
    if (!r.changed) throw Error(r.message);
  `);
  assert.equal(JSON.parse(read(path.join(root,'package.json'))).version,release.version);
  assert.equal(JSON.parse(read(f.lock)).packages['node_modules/threefold'].resolved,release.url);
  assert.equal(fs.realpathSync(path.join(game,'node_modules/.bin/threefold')),path.join(root,'bin/threefold'));
  assert.deepEqual(fs.readdirSync(home).filter(f => f.startsWith('threefold-update-')),[]);
});
