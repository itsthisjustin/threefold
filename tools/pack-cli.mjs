// Produce the npm-compatible, versioned download without publishing to a
// registry. The regular checkout may contain compiled games and caches.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import ts from 'typescript';
import { SDK, manifest } from '../packages/installation.mjs';

const dest = path.resolve(process.argv[2] || path.join(SDK, '.cache/cli-release'));
// CI can allocate a patch without editing or committing the source manifests.
const version = process.argv[3] ?? manifest.version;
if (!/^(?:0|[1-9]\d{0,8})(?:\.(?:0|[1-9]\d{0,8})){2}$/.test(version) || process.argv.length > 4)
  throw Error('Usage: node tools/pack-cli.mjs [output-directory] [x.y.z]');
const file = `threefold-${version}.tgz`;
const url = `https://threefold.build/downloads/${file}`;
const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'threefold-pack-'));
try {
  const paths = execFileSync('git', ['ls-files', '-z', '--', 'LICENSE', 'README.md', 'THIRD_PARTY_NOTICES.md',
    'assets', 'bin/threefold', 'main', 'packages', 'preview', 'scenes', 'starters', 'skills/threefold', 'stdlib'],
    { cwd: SDK, encoding: 'utf8' }).split('\0').filter(Boolean);
  // Keep local installation tests useful while new runtime files are
  // unstaged. Explicit paths only, so a scratch scene or generated game
  // can never be picked up by scanning the working tree.
  const inputs = [
    'packages/installation.mjs', 'packages/cli/bob.mjs', 'packages/cli/update.mjs',
    'main/shaders/threefold_color.glsl', 'preview/threefold/runtime/spawn.lua',
    'scenes/freight.js', 'scenes/instance_pool.js', 'scenes/pines.js',
    'scenes/scripts/parcel.ts', 'scenes/scripts/pool.ts', 'scenes/scripts/wagon.ts',
  ];
  for (const name of inputs) {
    if (!fs.existsSync(path.join(SDK, name))) throw Error(`Missing CLI input ${name}`);
    if (!paths.includes(name)) paths.push(name);
  }
  paths.sort();
  for (const name of paths) {
    const src = path.join(SDK, name);
    if (!fs.lstatSync(src).isFile() || /(^|\/)(\.|node_modules\/)|\.(jar|exe|dmg|zip|tgz)$/i.test(name))
      throw Error(`Unexpected file in CLI package: ${name}`);
    fs.mkdirSync(path.dirname(path.join(stage, name)), {recursive:true});
    fs.copyFileSync(src, path.join(stage, name));
  }
  for (const required of ['preview/game.project',
    'main/render.render', 'stdlib/player.ts', 'starters/bellwether.js', 'skills/threefold/SKILL.md']) {
    if (!paths.includes(required)) throw Error(`Missing tracked file ${required}`);
  }
  // Include npm's integrity-pinned dependency graph. All generator dependencies
  // come from their upstreams and no install script runs ThreeFold setup.
  const { scripts, ...pkg } = manifest;
  // Node refuses to strip types below node_modules. Scene code loads JS
  // while the game compiler and language services still receive the TS.
  for (const [key, source] of Object.entries(pkg.exports)) {
    if (!key.startsWith('./stdlib/') || typeof source !== 'string' || !source.endsWith('.ts')) continue;
    const js = source.slice(0, -3) + '.mjs';
    const { outputText } = ts.transpileModule(fs.readFileSync(path.join(stage, source), 'utf8'), {
      fileName: source, compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
    });
    fs.writeFileSync(path.join(stage, js), outputText, { flag: 'wx' });
    paths.push(js.slice(2));
    pkg.exports[key] = { types: source, default: js };
  }
  const lock = JSON.parse(fs.readFileSync(path.join(SDK, 'package-lock.json'), 'utf8'));
  if (pkg.version !== lock.version || pkg.version !== lock.packages[''].version || JSON.stringify(pkg.dependencies) !== JSON.stringify(lock.packages[''].dependencies) ||
      Object.entries(lock.packages).some(([k, v]) => k && (!v.integrity || !v.resolved?.startsWith('https://'))))
    throw Error('Refresh the SDK lockfile before packing.');
  pkg.version = lock.version = lock.packages[''].version = version;
  fs.writeFileSync(path.join(stage, 'package.json'), JSON.stringify({ ...pkg, threefoldDistribution: url }, null, 2) + '\n');
  fs.writeFileSync(path.join(stage, 'npm-shrinkwrap.json'), JSON.stringify(lock, null, 2) + '\n');
  fs.mkdirSync(dest, {recursive:true});
  const [info] = JSON.parse(execFileSync('npm', ['pack', '--json', '--ignore-scripts', '--pack-destination', dest],
    { cwd: stage, encoding: 'utf8' }));
  const expected = new Set([...paths, 'package.json', 'npm-shrinkwrap.json']);
  if (info.filename !== file || info.files.some(f => !expected.delete(f.path)) || expected.size)
    throw Error(`Unexpected npm contents. Missing ${[...expected].join(', ')}`);
  const bytes = fs.readFileSync(path.join(dest, file));
  const result = { version: pkg.version, file, url, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
  fs.writeFileSync(path.join(dest, 'cli.json'), JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result));
} finally {
  fs.rmSync(stage, { recursive: true, force: true });
}
