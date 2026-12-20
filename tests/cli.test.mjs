// CLI and file-format helpers (Node's built-in test runner): the --json
// report format and the RGBA PNG writer the Defold backend uses.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { findJava, gameToolsJava, toJSON } from '../packages/cli/doctor.mjs';
import { encodePNG, decodePNG } from '../packages/scene/textures.mjs';

test('report JSON: sorted keys, 6 significant digits, empty containers as []', () => {
  assert.equal(toJSON({ b: [1, 2.5, 1e-7, 1234567.5], a: {}, c: [{ x: 'q"\n' }], d: undefined }),
    '{\n  "a": [],\n  "b": [1, 2.5, 1e-07, 1.23457e+06],\n  "c": [\n    {\n      "x": "q\\"\\n"\n    }\n  ]\n}');
});

test('RGBA PNG writer: signature, size, decodes to the same pixels', () => {
  const width = 300, height = 7, data = new Uint8Array(width * height * 4);
  for (let i = 0; i < data.length; i++) data[i] = (i * 37) & 255;
  const bytes = encodePNG({ width, height, data });
  assert.deepEqual([...bytes.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.equal(bytes.readUInt32BE(16), width, 'IHDR width');
  const back = decodePNG(bytes);
  assert.equal(back.width, width); assert.equal(back.height, height);
  assert.deepEqual([...back.data], [...data]);
});

test('no tooling Lua remains referenced by the CLI', () => {
  const root = path.resolve(import.meta.dirname, '..');
  const bin = fs.readFileSync(path.join(root, 'bin/threefold'), 'utf8');
  assert.doesNotMatch(bin, /\blua\b/i);
});

test('Game Tools discovery respects the per-user cache and ignores incomplete installs', (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'threefold-user-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const base = path.join(home, 'Library/Application Support/ThreeFold Editor/Toolchains');
  const cache = path.join(base, 'defold-1.14.2-arm64-macos');
  const binary = path.join(cache, 'packages/jdk-25.0.4.1+1/bin/java');
  const marker = path.join(cache, '.threefold-game-tools');
  fs.mkdirSync(path.dirname(binary), { recursive: true });
  fs.writeFileSync(binary, 'fixture', { mode: 0o755 });
  assert.equal(gameToolsJava({ HOME: home }), null);
  fs.writeFileSync(marker, 'partial');
  assert.equal(gameToolsJava({ HOME: home }), null);
  fs.writeFileSync(marker, '429bbbf0906d92274707b842eabdc3379c6e47e4be79c12573f961a18236bf7f');
  assert.equal(gameToolsJava({ HOME: home }), binary);
  assert.equal(gameToolsJava({ THREEFOLD_EDITOR_TOOLS_DIR: base }), binary);
  assert.equal(gameToolsJava({ HOME: home, THREEFOLD_EDITOR_TOOLS_DIR: 'relative' }), null);
  assert.equal(gameToolsJava({ HOME: home, THREEFOLD_EDITOR_TOOLS_DIR: path.join(home, 'other') }), null);
  if (process.platform !== 'win32') {
    fs.chmodSync(binary, 0o600);
    assert.equal(gameToolsJava({ HOME: home }), null);
    fs.unlinkSync(binary);
    fs.symlinkSync(process.execPath, binary);
    assert.equal(gameToolsJava({ HOME: home }), null);
  }
});

test('a Java override wins over discovered tools', () => {
  const before = process.env.JAVA;
  try {
    process.env.JAVA = process.execPath;
    assert.equal(findJava(), process.execPath);
  } finally {
    if (before === undefined) delete process.env.JAVA;
    else process.env.JAVA = before;
  }
});
