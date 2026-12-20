import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stageBuild } from '../tools/stage-build.mjs';
import { stageArcade } from '../tools/build-arcade.mjs';
import { covers } from '../tools/starter-covers.mjs';
import { startPreviewServer } from '../packages/preview/browser/server.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = file => fs.readFileSync(file, 'utf8');

test('staging builds drops stale files and restores the previous directory after a failed replacement', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'threefold-stage-'));
  t.after(() => fs.rmSync(dir, {recursive:true,force:true}));
  const dest = path.join(dir,'output');
  await stageBuild(dest, d => fs.writeFileSync(path.join(d,'old'),'original'));
  await assert.rejects(stageBuild(dest, async () => { throw Error('broken input'); }), /broken input/);
  await assert.rejects(stageBuild(dest, d => fs.rmdirSync(d)), {code:'ENOENT'});
  assert.equal(read(path.join(dest,'old')), 'original');
  await stageBuild(dest, d => fs.writeFileSync(path.join(d,'new'),'ready'));
  assert.deepEqual(fs.readdirSync(dest),['new']);
  assert.deepEqual(fs.readdirSync(dir),['output']);
});

test('local Studio and the standalone Arcade ship their own artwork and fonts', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'threefold-launcher-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const id of Object.keys(covers)) {
    const bundle = path.join(dir, id, 'dist/html5');
    fs.mkdirSync(bundle, { recursive: true });
    fs.writeFileSync(path.join(bundle, 'index.html'), id);
  }
  const out = path.join(dir, 'arcade');
  stageArcade(dir, out);
  const games = JSON.parse(read(path.join(out, 'games.json')));
  assert.equal(games.length, Object.keys(covers).length);
  for (const { id, image, genre, keyboard, touch, controller, controls } of games) {
    assert.ok(keyboard && touch && controller && keyboard !== touch, id);
    assert.ok(controls.includes(keyboard) && controls.includes(touch), id);
    assert.ok(genre);
    assert.equal(read(path.join(out, id, 'index.html')), id);
    assert.equal(fs.readFileSync(path.join(out, 'images', image)).toString('ascii', 8, 12), 'WEBP');
  }
  const server = await startPreviewServer({ root, source: path.join(root, 'scenes/room.js'), studio: {} });
  t.after(() => server.close());
  for (const name of ['logo.webp', 'fonts/geist-latin.woff2', 'fonts/geist-mono-latin.woff2', 'fonts/OFL.txt']) {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/${name}`);
    assert.equal(res.status, 200, name);
    const local = fs.readFileSync(path.join(out, name === 'logo.webp' ? 'images/logo.webp' : name));
    assert.deepEqual(Buffer.from(await res.arrayBuffer()), local);
  }
});
