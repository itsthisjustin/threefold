// CLI and file-format helpers (Node's built-in test runner): the --json
// report format and the RGBA PNG writer the Defold backend uses.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { toJSON } from '../packages/cli/doctor.mjs';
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
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const bin = fs.readFileSync(path.join(root, 'bin/threefold'), 'utf8');
  assert.doesNotMatch(bin, /\blua\b/i);
});
