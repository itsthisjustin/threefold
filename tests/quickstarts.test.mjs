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
  assert.deepEqual(quickstarts.map(x => x.id), ['bellwether', 'skate', 'sidescroller', 'wave_shooter', 'room']);
  for (const { id } of quickstarts) {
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
    const scripts = [];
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
  const { default: depot } = await import('../scenes/quickstart_bellwether.js');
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
  const scene = path.join(root, 'scenes/quickstart_bellwether.js');
  const art = path.join(dir, 'artifacts/quickstart_bellwether');
  fs.mkdirSync(path.join(art, 'tour-terminal-defold'), { recursive: true });
  fs.writeFileSync(path.join(art, 'tour-terminal-defold/tour.json'), '{"ok":true,"fingerprint":"old"}');
  const result = spawnSync(path.join(root, 'bin/threefold'), ['evidence', scene, '--json'], { cwd: dir, encoding: 'utf8' });
  assert.equal(result.status, 1, result.stderr); // stale tour and missing clean build
  const report = JSON.parse(fs.readFileSync(path.join(art, 'evidence.json'), 'utf8'));
  assert.equal(report.structural.status, 'passed', JSON.stringify(report.structural));
  assert.equal(report.tours.terminal.status, 'stale');
  assert.equal(report.cleanLaunch, 'missing');
});
