import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
function cli(...args) {
  const result = spawnSync(path.join(root, 'bin/threefold'), [...args, '--json'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr + result.stdout);
  return JSON.parse(result.stdout);
}

test('standalone quickstarts load their own artwork, scripts and tours', async t => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'threefold-starters-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const { quickstarts } = cli('list', 'quickstarts');
  assert.deepEqual(quickstarts.map(x => x.id), ['bellwether', 'skate', 'sidescroller', 'wave_shooter', 'railway', 'room']);
  for (const { id, controls, controller } of quickstarts) {
    assert.ok(controls.length > 0);
    const dir = path.join(tmp, id);
    const result = cli('init', dir, ...(id === 'bellwether' ? [] : ['--quickstart', id]));
    assert.equal(result.quickstart, id);
    const modules = path.join(dir, 'node_modules');
    fs.mkdirSync(modules);
    fs.symlinkSync(root, path.join(modules, 'threefold'), 'junction');
    fs.symlinkSync(path.join(root, 'node_modules/three'), path.join(modules, 'three'), 'junction');
    const entry = path.join(dir, 'scenes/main.js');
    const scene = await import(pathToFileURL(entry));
    assert.ok(Object.keys(scene.tours).length);
    if (id !== 'room') {
      assert.ok(scene.bindings.touch);
      assert.ok(scene.bindings.gamepad && scene.tours.controller, id + ' needs a controller tour');
      assert.equal(scene.bindings.gamepad.DISCONNECTED,'unplug');
      assert.ok(typeof controller === 'string' && controller.length > 0);
      assert.ok(fs.readFileSync(path.join(dir, 'AGENTS.md'), 'utf8').includes(controller));
      const mobile = {skate:'fingerboard', railway:'landslide'}[id] ?? 'touch';
      assert.ok(scene.tours[mobile], id + ' has a touch tour');
    }
    const scripts = [];
    if (scene.player?.script) scripts.push(path.resolve(path.dirname(entry), scene.player.script));
    scene.default().traverse(node => {
      const script = node.userData.threefold?.script;
      if (script) scripts.push(path.resolve(path.dirname(entry), script));
    });
    assert.ok(scripts.length);
    const instructions = fs.readFileSync(path.join(dir, 'AGENTS.md'), 'utf8');
    assert.match(instructions, /Do not handwrite game Lua/);
    assert.equal(fs.readFileSync(path.join(dir, 'CLAUDE.md'), 'utf8').trim(), '@AGENTS.md');
    assert.equal(fs.readFileSync(path.join(dir, '.agents/skills/threefold/SKILL.md'), 'utf8'),
      fs.readFileSync(path.join(root, 'skills/threefold/SKILL.md'), 'utf8'));
    const validated = cli('validate', entry);
    assert.ok(validated.ok);
    for (const file of scripts) {
      assert.equal(path.extname(file), '.ts');
      assert.ok(validated.scripts.includes(path.relative(path.dirname(entry), file).split(path.sep).join('/')), file);
    }
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json')));
    assert.equal(pkg.scripts.play, 'threefold play scenes/main.js');
    assert.equal(pkg.scripts.build, 'threefold build');
    const config = await import(pathToFileURL(path.join(dir, 'threefold.config.ts')));
    assert.equal(config.default.scene, 'scenes/main.js');
    assert.ok(config.default.title);
    for (const view of pkg.scripts.render.split('--views ')[1].split(',')) assert.ok(scene.views[view]);
  }
});

test('project skill install refreshes an older copy without changing game instructions', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'threefold-skill-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  const skill = path.join(dir, '.agents/skills/threefold/SKILL.md');
  fs.mkdirSync(path.dirname(skill), {recursive: true});
  fs.writeFileSync(skill, 'older skill');
  const instructions = path.join(dir, 'AGENTS.md');
  fs.writeFileSync(instructions, 'Project-specific shipping instructions');
  const result = spawnSync(path.join(root, 'bin/threefold'), ['skill', 'install', '--project', '--json'],
    {cwd: dir, encoding: 'utf8'});
  assert.equal(result.status, 0, result.stderr + result.stdout);
  assert.equal(fs.realpathSync(JSON.parse(result.stdout).installed), fs.realpathSync(skill));
  assert.deepEqual(fs.readFileSync(skill), fs.readFileSync(path.join(root, 'skills/threefold/SKILL.md')));
  assert.equal(fs.readFileSync(instructions, 'utf8'), 'Project-specific shipping instructions');
});

test('generated saves stay attached to a level, independently of the visuals and scene id', () => {
  const railway = (...args) => cli('inspect','starter.railway','--set','seed=12',...args);
  const map = railway();
  assert.equal(map.saveKey,'orchard_v1_12');
  assert.equal(map.objects.engine.persistent,true);
  assert.ok(map.tours.includes('persistence'));
  assert.equal(railway('--set','season=harvest','--set','livery=teal').saveKey,map.saveKey);
  const next = cli('inspect','starter.railway','--set','seed=13');
  assert.equal(next.id,map.id);
  assert.notEqual(next.saveKey,map.saveKey);
  const board = cli('inspect','starter.skate','--set','seed=12');
  assert.ok(board.objects.deck.persistent && board.tours.includes('persistence'));
  assert.notEqual(board.saveKey,map.saveKey);
});

test('save keys accept names and reject paths, empty strings and non-string values', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'threefold-saves-'));
  t.after(() => fs.rmSync(dir, {recursive:true,force:true}));
  const source = path.join(dir,'example.mjs');
  const make = value => fs.writeFileSync(source, `import * as THREE from '${import.meta.resolve('three')}';
    export default function scene() {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshStandardMaterial());
      mesh.userData.threefold = { id: 'case', persistent: true, interaction: { type: 'switch' } };
      return mesh;
    }
    export const id = 'board';
    ${value === undefined ? '' : 'export const saveKey = '+value+';'}`);
  make();
  assert.equal(cli('inspect',source).saveKey,'board');
  make("'my_board-12'");
  assert.equal(cli('inspect',source).saveKey,'my_board-12');
  for (const value of ["'../other'", "''", "'a'.repeat(97)", "() => 123"]) {
    make(value);
    const r = spawnSync(path.join(root,'bin/threefold'),['validate',source,'--json'],{encoding:'utf8'});
    assert.equal(r.status,1,r.stderr || r.stdout);
    assert.ok(JSON.parse(r.stdout).errors.some(error=>error.code === 'saveKey'),r.stdout);
  }
});

test('unknown quickstarts fail before creating a project', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'threefold-invalid-'));
  try {
    const result = spawnSync(path.join(root, 'bin/threefold'), ['init', tmp, '--quickstart', 'unknown']);
    assert.equal(result.status, 2);
    assert.deepEqual(fs.readdirSync(tmp), []);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('Bellwether workbench exposes only one surface at each plank', async () => {
  const { Raycaster, Vector3 } = await import('three');
  const { default: depot } = await import('../starters/bellwether.js');
  const scene = depot();
  scene.updateMatrixWorld(true);
  // Sample the clear end of the bench, away from the vise and tools.
  const ray = new Raycaster(new Vector3(0, 1, 13.23), new Vector3(0, -1, 0), 0, 0.15);
  for (let i = 0; i < 6; i++) {
    ray.ray.origin.x = -3.91 + 0.092 + i * 0.182;
    const hits = ray.intersectObject(scene, true).filter(hit => Math.abs(hit.point.y - 0.89) < 0.001);
    assert.equal(new Set(hits.map(hit => hit.object)).size, 1, 'plank ' + i);
  }
});

test('evidence checks Bellwether batching and reads and writes the calling project’s artifacts', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'threefold-evidence-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const scene = path.join(root, 'starters/bellwether.js');
  const art = path.join(dir, 'artifacts/bellwether');
  fs.mkdirSync(path.join(art, 'tour-terminal-defold'), { recursive: true });
  fs.writeFileSync(path.join(art, 'tour-terminal-defold/tour.json'), '{"ok":true,"fingerprint":"old"}');
  const result = spawnSync(path.join(root, 'bin/threefold'), ['evidence', scene, '--json'], { cwd: dir, encoding: 'utf8' });
  assert.equal(result.status, 1, result.stderr); // stale tour and missing clean build
  const report = JSON.parse(fs.readFileSync(path.join(art, 'evidence.json'), 'utf8'));
  assert.equal(report.structural.status, 'passed', JSON.stringify(report.structural));
  assert.equal(report.tours.terminal.status, 'stale');
  assert.equal(report.cleanLaunch, 'missing');
});

test('moving a game preserves recording fingerprints and a single binary asset byte invalidates them', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'threefold-game-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'node_modules'));
  fs.symlinkSync(root, path.join(dir, 'node_modules/threefold'), 'junction');
  function fingerprint(folder, byte) {
    const cwd = path.join(dir, folder);
    fs.mkdirSync(cwd, {recursive:true});
    fs.writeFileSync(path.join(cwd, 'main.mjs'), `
      import { builder, sound } from 'threefold/authoring';
      export const id = 'portable_test';
      export default function scene() {
        const b = builder();
        b.add(sound(new URL('./door bell.wav', import.meta.url), {id:'bell'}));
        return b.root;
      }
    `);
    // Keep the length and lossy UTF-8 representation identical across these edits.
    fs.writeFileSync(path.join(cwd, 'door bell.wav'), Buffer.from([byte]));
    const result = spawnSync(path.join(root,'bin/threefold'), ['evidence','main.mjs','--json'], {cwd,encoding:'utf8'});
    const report = path.join(cwd,'artifacts/portable_test/evidence.json');
    assert.ok(fs.existsSync(report),result.stderr+result.stdout);
    return JSON.parse(fs.readFileSync(report,'utf8')).fingerprint;
  }
  const original = fingerprint('Local game', 0x80);
  assert.equal(fingerprint('Another folder', 0x80), original);
  assert.notEqual(fingerprint('Another folder', 0x81), original);
});

test('invalid scene flags produce useful JSON before any game files are created', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'threefold-options-'));
  t.after(() => fs.rmSync(dir, {recursive:true,force:true}));
  for (const [args,code,reason] of [
    [['init', dir, '--set', 'channels'],2,/key=value/],
    [['init', dir, '--set', '__proto__=3'],1,/unknown parameter/],
    [['init', dir, '--set', 'wear='],1,/number/],
    [['tour','starter.skate','--viewport','0x0'],2,/width and height/],
    [['tour','starter.skate','--viewport','390x844','--target','native'],2,/HTML5/],
    [['record','starter.skate','--viewport','390x844'],2,/record --drive/],
  ]) {
    const r = spawnSync(path.join(root,'bin/threefold'),[...args,'--json'],{encoding:'utf8'});
    assert.equal(r.status, code, r.stderr || r.stdout);
    assert.match(JSON.parse(r.stdout).error, reason);
  }
  assert.deepEqual(fs.readdirSync(dir), []);
});
