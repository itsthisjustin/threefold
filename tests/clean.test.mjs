import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { clean } from '../packages/cli/clean.mjs';

function project(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'threefold-clean-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  function write(name) {
    const file = path.join(dir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, 'throw Error()');
    return file;
  }
  write('threefold.config.ts');
  return { dir, write };
}

test('clean previews and removes only game caches without loading game code', t => {
  const { dir, write } = project(t);
  const kept = ['.build/project/.threefold-project.json', '.build/project/game.project',
    '.threefold/checkpoints/latest/data', '.threefold/NEXT.md', 'dist/game', 'artifacts/test.png',
    'recordings/tour.json', 'generated/user.ts', 'node_modules/threefold/file'].map(write);
  const caches = ['.threefold/work/generated/demo/compile.json',
    '.threefold/work/.cache/scripts/1234567890abcdef/scripts.lua',
    '.threefold/work/preview/build/default/_BobBuildState_',
    '.build/project/build/default/_BobBuildState_'].map(write);
  const run = (...args) => spawnSync(path.resolve(import.meta.dirname, '../bin/threefold'),
    ['clean', '--json', ...args], { cwd: dir, encoding: 'utf8' });
  for (const arg of ['--dryrun', 'other-game']) assert.equal(run(arg).status, 2);
  const preview = JSON.parse(run('--dry-run').stdout);
  assert.equal(preview.dryRun, true);
  assert.equal(preview.bytes, caches.reduce((sum, file) => sum + fs.statSync(file).size, 0));
  const result = JSON.parse(run().stdout);
  assert.deepEqual(result, { ...preview, dryRun: false });
  assert.ok(caches.every(file => !fs.existsSync(file)));
  assert.ok(kept.every(file => fs.existsSync(file)));
  assert.equal(clean(dir, true).bytes, 0);
});

test('clean preflights every target and refuses unknown files and links', t => {
  const { dir, write } = project(t);
  const cache = write('.threefold/work/generated/demo/compile.json');
  const unknown = write('.threefold/work/.cache/scripts/notes.txt');
  assert.throws(() => clean(dir, false), /Unexpected file/);
  assert.ok(fs.existsSync(cache));
  fs.unlinkSync(unknown);
  fs.symlinkSync(dir, path.join(dir, '.threefold/work/preview'), 'junction');
  assert.throws(() => clean(dir, false), /real directory/);
  assert.ok(fs.existsSync(cache));
});

test('clean skips unmarked projects and refuses unrelated directories', t => {
  const { dir, write } = project(t);
  const file = write('.build/project/build/default/_BobBuildState_');
  assert.equal(clean(dir, false).bytes, 0);
  assert.ok(fs.existsSync(file));
  assert.throws(() => clean(path.dirname(file), false), /threefold.config.ts/);
});
