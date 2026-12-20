// The compiler and command line ship in one package. A game owns its pin.
// Never infer a global prefix from PATH, npm config or the current directory.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { SDK, nearestPackage } from '../installation.mjs';

const DOWNLOADS = 'https://threefold.build/downloads/';
const VERSION = /^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/;
const fileName = v => `threefold-${v}.tgz`;
const urlFor = v => DOWNLOADS + fileName(v);
const json = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const stat = file => fs.lstatSync(file, { throwIfNoEntry: false });
const digest = (bytes, algorithm, encoding) => createHash(algorithm).update(bytes).digest(encoding);

function versionOf(pin) {
  if (typeof pin !== 'string') return;
  const version = pin.slice((DOWNLOADS + 'threefold-').length, -4);
  if (VERSION.test(version) && pin === urlFor(version)) return version;
}

function newer(version, latest) {
  if (!VERSION.test(version)) return false;
  const a = version.split('.').map(Number), b = latest.split('.').map(Number);
  return (a[0] - b[0] || a[1] - b[1] || a[2] - b[2]) > 0;
}

async function download(fetcher, url, limit) {
  const response = await fetcher(url, { redirect: 'error', signal: AbortSignal.timeout(60000) })
    .catch(() => { throw Error(`Could not reach ${url}. Check your connection and try again.`); });
  if (!response.ok) throw Error(`Could not download ${url} (HTTP ${response.status}).`);
  const parts = [];
  let count = 0;
  for await (const chunk of response.body) {
    count += chunk.length;
    if (count > limit) throw Error(`Download exceeds expected size for ${url}.`);
    parts.push(chunk);
  }
  return Buffer.concat(parts);
}

async function latestRelease(fetcher) {
  const bytes = await download(fetcher, DOWNLOADS + 'threefold.json', 16384);
  let info;
  try { info = JSON.parse(bytes); }
  catch { throw Error('Invalid ThreeFold release metadata.'); }
  if (typeof info?.version !== 'string' || !VERSION.test(info.version) ||
      info.file !== fileName(info.version) || info.url !== urlFor(info.version) ||
      !Number.isSafeInteger(info.bytes) || info.bytes <= 0 || info.bytes > 128 * 1024 ** 2 ||
      typeof info.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(info.sha256)) {
    throw Error('Invalid ThreeFold release metadata.');
  }
  return info;
}

function projectAt(cwd) {
  const game = nearestPackage(cwd);
  if (!game) return;
  const {dir, file, text, pkg} = game;
  const fields = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']
    .filter(key => Object.hasOwn(pkg[key] ?? {}, 'threefold'));
  if (!fields.length) return;
  const field = fields[0], pin = pkg[field].threefold;
  const root = path.join(dir, 'node_modules', 'threefold');
  const lock = path.join(dir, 'package-lock.json');
  let skip;
  if (stat(path.dirname(root))?.isSymbolicLink() || stat(root)?.isSymbolicLink() ||
      /^(file:|link:|workspace:|portal:|\.{1,2}\/)/.test(pin)) {
    skip = 'This game links to a development SDK. Update the linked source directly.';
  } else if (!versionOf(pin) || fields.length !== 1 || !['dependencies','devDependencies'].includes(field)) {
    skip = 'This game uses a custom ThreeFold dependency. Keep using its existing install method.';
  } else if (pkg.workspaces || (pkg.packageManager && !pkg.packageManager.startsWith('npm@')) ||
             ['yarn.lock','pnpm-lock.yaml','bun.lock','bun.lockb','npm-shrinkwrap.json'].some(f => stat(path.join(dir, f)))) {
    skip = 'This project manages its dependencies separately. Use its package manager to change the ThreeFold pin.';
  }
  if (stat(lock) && !stat(lock).isFile()) throw Error('Expected a regular package-lock.json file.');
  const lockedText = stat(lock) && fs.readFileSync(lock, 'utf8');
  const locked = lockedText === undefined ? undefined : JSON.parse(lockedText);
  return { scope: 'project', dir, root, file, text, field, pin, lock, lockedText, locked, skip };
}

function globalInstall(sdk, pkg) {
  const target = {scope: 'global', root: sdk};
  if (stat(path.resolve(sdk, '..', '.threefold-cli'))) {
    return {...target, scope: 'editor', skip: 'ThreeFold Editor manages this copy. Update it through the editor.'};
  }
  if (!pkg.threefoldDistribution) {
    return {...target, scope: 'source', skip: 'This is an SDK source checkout. Update the checkout directly.'};
  }
  const windows = process.platform === 'win32';
  const prefix = path.resolve(sdk, windows ? '../..' : '../../..');
  const bin = path.join(prefix, windows ? 'threefold.cmd' : 'bin/threefold');
  const expected = path.join(prefix, windows ? '' : 'lib', 'node_modules', 'threefold');
  if (expected !== sdk || pkg.threefoldDistribution !== urlFor(pkg.version) || !fs.existsSync(bin) ||
      (windows ? !fs.readFileSync(bin, 'utf8').includes('node_modules\\threefold\\bin\\threefold')
               : fs.realpathSync(bin) !== path.join(sdk, 'bin/threefold'))) {
    return {...target, scope: 'local', skip: 'Run threefold update --global using the globally installed CLI.'};
  }
  return {...target, prefix};
}

function npm(args, cwd) {
  // npm compares --prefix to its real working directory when writing lock
  // keys. On macOS /var and /private/var otherwise yield different keys.
  cwd = fs.realpathSync(cwd);
  const bin = path.dirname(process.execPath);
  const cli = [path.resolve(bin, '../lib/node_modules/npm/bin/npm-cli.js'), path.join(bin, 'node_modules/npm/bin/npm-cli.js')].find(fs.existsSync);
  const options = [...args, ...(!args.includes('--global') ? ['--prefix', cwd] : []), '--ignore-scripts', '--no-fund', '--no-audit', '--no-update-notifier'];
  const result = spawnSync(cli ? process.execPath : 'npm', cli ? [cli, ...options] : options, {
    cwd, encoding: 'utf8', timeout: 300000, maxBuffer: 4 << 20,
  });
  if (result.status !== 0) {
    const code = result.error?.code ?? result.stderr?.match(/npm (?:ERR!|error) code ([A-Z0-9_]+)/)?.[1];
    throw Error(`npm install failed${code ? ' (' + code + ')' : ''}. Check npm, network access and write permissions.`);
  }
}

function installedPackage(root) {
  const file = path.join(root, 'package.json');
  return stat(file)?.isFile() ? json(file) : {};
}

function matches(root, info) {
  const pkg = installedPackage(root);
  return pkg.name === 'threefold' && pkg.version === info.version && pkg.threefoldDistribution === info.url &&
    fs.existsSync(path.join(root, 'bin/threefold'));
}

function matchesLock(lock, field, info, bytes) {
  const entry = lock?.packages?.['node_modules/threefold'];
  return lock?.packages?.['']?.[field]?.threefold === info.url &&
    entry?.version === info.version && entry.resolved === info.url &&
    /^sha512-[A-Za-z0-9+/]{86}==$/.test(entry.integrity) &&
    (!bytes || entry.integrity === 'sha512-' + digest(bytes, 'sha512', 'base64'));
}

// Resolve the new lock before touching the game. npm's integrity field must
// bind the pin to the exact archive that passed the release checksum.
function updateProject(target, info, bytes, stage, run) {
  const {dir, root, file, text, field, pin, lock, lockedText} = target;
  const updated = JSON.parse(text);
  updated[field].threefold = info.url;
  const next = text.replace(/("threefold"\s*:\s*)"([^"]*)"/g,
    (match, key, value) => value === pin ? key + JSON.stringify(info.url) : match);
  if (JSON.stringify(JSON.parse(next)) !== JSON.stringify(updated))
    throw Error('Cannot safely edit the ThreeFold dependency in package.json.');
  const stagedLock = path.join(stage, 'package-lock.json');
  fs.writeFileSync(path.join(stage, 'package.json'), next);
  if (lockedText !== undefined) fs.writeFileSync(stagedLock, lockedText);
  const args = ['install', '--global=false', '--include=dev', '--package-lock=true', '--workspaces=false'];
  run([...args, '--package-lock-only'], stage);
  const resolved = fs.readFileSync(stagedLock, 'utf8');
  if (!matchesLock(JSON.parse(resolved), field, info, bytes))
    throw Error('The npm lockfile does not match the verified ThreeFold release. No game files changed.');
  if (!stat(file)?.isFile() || fs.readFileSync(file,'utf8') !== text ||
      (stat(lock) ? fs.readFileSync(lock, 'utf8') : undefined) !== lockedText ||
      [lock, root, path.dirname(root)].some(f => stat(f)?.isSymbolicLink()))
    throw Error('The game changed during the update. Run threefold update again.');
  try {
    fs.writeFileSync(file, next);
    fs.writeFileSync(lock, resolved);
    run([...args, '--no-save'], dir);
    if (!matches(root, info)) throw Error('The installed SDK does not match the release.');
  } catch (err) {
    // Leave user edits alone, including a new lock another process wrote.
    if (stat(file)?.isFile() && fs.readFileSync(file, 'utf8') === next) fs.writeFileSync(file, text);
    if (stat(lock)?.isFile() && fs.readFileSync(lock, 'utf8') === resolved) {
      if (lockedText === undefined) fs.rmSync(lock);
      else fs.writeFileSync(lock, lockedText);
    }
    const restored = stat(file)?.isFile() && fs.readFileSync(file,'utf8') === text &&
      (stat(lock)?.isFile() ? fs.readFileSync(lock,'utf8') : undefined) === lockedText;
    throw Error(err.message + (restored ? ' Restored the original package files. Run npm install to restore dependencies.'
      : ' Detected other changes. Review package.json and package-lock.json before reinstalling dependencies.'));
  }
}

export async function updateSDK({cwd = process.cwd(), sdk = SDK, check = false, scope, fetcher = fetch, run = npm} = {}) {
  const cli = installedPackage(sdk);
  const game = scope === 'global' ? undefined : projectAt(cwd);
  if (!game && scope === 'project') throw Error('No ThreeFold dependency found. Run this inside a ThreeFold game.');
  const target = game || globalInstall(sdk, cli);
  const {root, skip} = target;
  const current = installedPackage(root).version;
  const pinned = game ? versionOf(game.pin) : undefined;
  const locked = game ? game.locked?.packages?.['node_modules/threefold']?.version : undefined;
  const result = {ok: true, scope: target.scope, path: game ? game.dir : root, cli: cli.version, installed: current,
    pinned, locked, changed: false};
  if (skip && !check) return {...result, status: 'skipped', message: skip};
  const info = await latestRelease(fetcher);
  result.latest = info.version;
  if (skip) return {...result, status: 'skipped', message: skip};
  if ([current, pinned, locked].some(v => newer(v, info.version)))
    return {...result, status: 'ahead', message: 'A newer version is already in use. No downgrade performed.'};
  if (matches(root, info) && (!game || (game.pin === info.url && matchesLock(game.locked, game.field, info))))
    return {...result, status: 'current', message: 'The CLI and SDK are up to date.'};
  if (check) return {...result, status: 'available', message: `Run threefold update --${target.scope} to sync the CLI and SDK.`};
  const bytes = await download(fetcher, info.url, info.bytes);
  if (bytes.length !== info.bytes || digest(bytes, 'sha256', 'hex') !== info.sha256)
    throw Error('ThreeFold archive size or SHA-256 mismatch. Nothing was installed.');
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'threefold-update-'));
  try {
    if (game) updateProject(game, info, bytes, stage, run);
    else {
      const archive = path.join(stage, info.file);
      fs.writeFileSync(archive, bytes);
      run(['install', '--global', '--prefix', target.prefix, archive], stage);
      if (!matches(root, info)) throw Error('npm did not update the global ThreeFold CLI.');
    }
  } finally {
    fs.rmSync(stage, {recursive:true, force:true});
  }
  return {...result, status: 'updated', previous: current, installed: info.version,
    pinned: game ? info.version : undefined, locked: game ? info.version : undefined,
    changed: true, message: `Updated the ${target.scope} CLI and SDK to ${info.version}.`};
}
