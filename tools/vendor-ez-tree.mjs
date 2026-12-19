// npm pack --ignore-scripts @dgreenheck/ez-tree@1.1.0
// node tools/vendor-ez-tree.mjs dgreenheck-ez-tree-1.1.0.tgz
// The browser bundle creates DOM images during import. Keep the upstream tree
// generator and original assets, with plain ES modules and lazy texture IO.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const archive = fs.readFileSync(process.argv[2]);
const expected = '4147b49d22b01f09c9d7f3c3c34f788ad37841103a758da25e399af3cbce2f98';
if (createHash('sha256').update(archive).digest('hex') !== expected)
  throw new Error('Expected the published @dgreenheck/ez-tree@1.1.0 tarball');
const out = fileURLToPath(new URL('../packages/generators/vendor/ez-tree/', import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ez-tree-'));
try {
  execFileSync('tar', ['-xzf', '-', '-C', tmp, 'package/src/lib', 'package/LICENSE'], { input: archive });
  const src = path.join(tmp, 'package/src/lib');
  fs.mkdirSync(out, { recursive: true });
  fs.copyFileSync(path.join(tmp, 'package/LICENSE'), path.join(out, 'LICENSE.txt'));
  fs.cpSync(path.join(src, 'assets'), path.join(out, 'assets'), { recursive: true });
  const read = (name) => fs.readFileSync(path.join(src, name), 'utf8');
  const write = (name, text) =>
    fs.writeFileSync(path.join(out, name + '.mjs'), text.replace(/[ \t]+$/gm, '').trimEnd() + '\n');

  for (const mod of ['branch', 'enums', 'options', 'rng', 'tree', 'trellis']) {
    write(
      mod,
      read(mod + '.js')
        .replace("from './textures'", "from '../../tree-maps.mjs'")
        .replace("from './presets/index'", "from './presets'")
        .replace(/from '\.\/(\w+)'/g, "from './$1.mjs'")
        // Large crowns can exceed the 16-bit index range. Let Three.js select the width.
        .replace(
          /new THREE\.BufferAttribute\(new Uint16Array\(this\.(\w+)\.indices\), 1\)/g,
          'this.$1.indices',
        ),
    );
  }
  write(
    'presets',
    read('presets/index.js')
      .replace("from '../options'", "from './options.mjs'")
      .replace(
        /import (\w+) from '\.\/(\w+\.json)';/g,
        (_, id, file) => 'const ' + id + ' = ' + JSON.stringify(JSON.parse(read('presets/' + file))) + ';',
      ),
  );
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
