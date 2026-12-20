// `threefold doctor`: the toolchain check.
// Dispatched from packages/cli/threefold.mjs. Output (text and --json) is the
// same as the former Lua CLI's: JSON keys sorted, numbers to 6 significant
// digits, empty objects and arrays as [].
//
// Exit codes: 0 ok, 1 failed, 2 usage error, 4 environment.

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';

import { SDK as ROOT, dependency, installed, manifest } from '../installation.mjs';
import { DEFOLD_VERSION, builder, gameToolsPackages, installBuilder } from './bob.mjs';

const PREVIEW = path.join(ROOT, 'preview');

// --- output --------------------------------------------------------------------------

/** %.6g, as C's printf. */
function g6(v) {
  const [mant, e] = v.toExponential(5).split('e');
  const x = Number(e);
  const strip = (s) => (s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s);
  if (x < -4 || x >= 6) return `${strip(mant)}e${x < 0 ? '-' : '+'}${String(Math.abs(x)).padStart(2, '0')}`;
  return strip(v.toFixed(5 - x));
}

function num(v) {
  if (!Number.isFinite(v)) return 'null';
  if (Number.isInteger(v) && Math.abs(v) < 1e15) return String(v === 0 ? 0 : v);
  return g6(v);
}

const ESC = { '"': '\\"', '\\': '\\\\', '\n': '\\n', '\r': '\\r', '\t': '\\t' };
const str = (s) => '"' + s.replace(/[\x00-\x1f\x7f"\\]/g, (c) => ESC[c] || `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`) + '"';
const present = (v) => v !== undefined && v !== null && typeof v !== 'function';

/** JSON for reports: sorted keys, simple arrays on one line, empty tables as []. */
export function toJSON(v, level = 0) {
  if (!present(v)) return 'null';
  if (typeof v === 'boolean') return String(v);
  if (typeof v === 'number') return num(v);
  if (typeof v === 'string') return str(v);
  const pad = '  '.repeat(level + 1), close = '  '.repeat(level);
  if (Array.isArray(v)) {
    if (!v.length) return '[]';
    const parts = v.map((x) => toJSON(x, level + 1));
    if (v.every((x) => typeof x !== 'object' || x === null)) return `[${parts.join(', ')}]`;
    return `[\n${pad}${parts.join(`,\n${pad}`)}\n${close}]`;
  }
  const keys = Object.keys(v).filter((k) => present(v[k])).sort();
  if (!keys.length) return '[]';
  return `{\n${pad}${keys.map((k) => `${str(k)}: ${toJSON(v[k], level + 1)}`).join(`,\n${pad}`)}\n${close}}`;
}

let JSON_OUT = false;
const out = (s) => process.stdout.write(s + '\n');
/** Exit once everything written so far has been flushed. */
function exit(code) {
  process.stdout.write('', () => process.stderr.write('', () => process.exit(code)));
  return new Promise(() => {}); // never resolves: the process ends in the callback
}
function emit(obj, human) {
  if (JSON_OUT) out(toJSON(obj));
  else if (human) human();
}
class Exit extends Error { constructor(code) { super(`exit ${code}`); this.code = code; } }
function die(code, msg, extra) {
  if (JSON_OUT) out(toJSON({ ok: false, error: msg, ...extra }));
  else process.stderr.write(`threefold: ${msg}\n`);
  throw new Exit(code);
}

/** %-Ns: pad to N (UTF-8 bytes, like C). */
const padB = (s, n) => s + ' '.repeat(Math.max(0, n - Buffer.byteLength(s)));

// --- arguments -----------------------------------------------------------------------

const BOOLEAN_FLAGS = new Set(['json', 'help', 'keep', 'verbose', 'all', 'no-browser', 'check', 'global', 'project']);

function parseArgs(argv) {
  const pos = [], flags = {}, sets = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const eq = a.indexOf('=', 2);
      const name = eq > 2 ? a.slice(2, eq) : a.slice(2);
      let val = eq > 2 ? a.slice(eq + 1) : undefined;
      if (name === 'set') {
        if (val === undefined) { val = argv[i + 1]; if (val === undefined) die(2, '--set needs key=value'); i++; }
        const m = /^([A-Za-z0-9_]+)=(.*)$/s.exec(val);
        if (!m) die(2, `--set expects key=value, got '${val}'`);
        sets[m[1]] = m[2];
      } else if (BOOLEAN_FLAGS.has(name) && val === undefined) {
        flags[name] = true;
      } else {
        if (val === undefined) { i++; val = argv[i]; if (val === undefined) die(2, `--${name} needs a value`); }
        flags[name] = val;
      }
    } else pos.push(a);
  }
  return { pos, flags, sets };
}

// --- toolchain discovery ---------------------------------------------------------------

const capture = (cmd, args) => { try { return execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return null; } };

// Only inspect the per-user cache published by Game Tools. A checkout, an
// incomplete download or an unmarked sibling directory cannot supply Java.
function packagedJava(base) {
  try {
    for (const entry of fs.readdirSync(base, { withFileTypes: true })) {
      if (!entry.isDirectory() || !entry.name.startsWith('jdk')) continue;
      const java = path.join(base, entry.name, 'bin', 'java');
      if (!fs.lstatSync(java, { throwIfNoEntry: false })?.isFile()) continue;
      try { fs.accessSync(java, fs.constants.X_OK); return java; } catch { /* skip unusable JDKs */ }
    }
  } catch { /* missing or inaccessible packages */ }
  return null;
}

export function gameToolsJava(env = process.env) {
  const packages = gameToolsPackages(env);
  return packages && packagedJava(packages);
}

export const JAVA_HELP = 'Choose Help → Game Tools… in ThreeFold Editor on an Apple silicon Mac, or install JDK 25+ and set JAVA=/path/to/java.';

export function findJava() {
  if (process.env.JAVA) return process.env.JAVA;
  if (process.platform === 'darwin') {
    const managed = process.arch === 'arm64' && gameToolsJava();
    if (managed) return managed;
    const bundled = packagedJava('/Applications/Defold.app/Contents/Resources/packages');
    if (bundled) return bundled;
  }
  if (process.platform === 'win32') {
    return spawnSync('java', ['-version']).status === 0 ? 'java' : null;
  }
  const which = spawnSync('/bin/sh', ['-c', 'command -v java'], { encoding: 'utf8' }).stdout?.split('\n')[0];
  if (which) {
    // macOS ships a java stub that fails without a JDK installed
    const r = spawnSync(which, ['-version'], { encoding: 'utf8' });
    if (/version/.test((r.stdout || '') + (r.stderr || ''))) return which;
  }
  return null;
}

async function chromiumInstalled() {
  // Check the actual Playwright revision and browser used by render and tour.
  // A different cached Chromium version is not sufficient.
  try {
    const { chromium } = await import('playwright-core');
    const browser = await chromium.launch({headless: true, timeout: 15_000});
    await browser.close();
    return true;
  } catch { return false; }
}

// --- commands ------------------------------------------------------------------------------

const commands = {};

commands.version = async () => {
  emit({ ok: true, name: 'threefold', version: manifest.version }, () => out(manifest.version));
};

commands.update = async ({ flags, pos, sets }) => {
  if (pos.length || Object.keys(sets).length || (flags.global && flags.project) ||
      Object.keys(flags).some(k => !['json', 'check', 'global', 'project'].includes(k) || flags[k] !== true))
    die(2, 'Usage: threefold update [--check] [--project|--global] [--json]');
  const { updateSDK } = await import('./update.mjs');
  try {
    const result = await updateSDK({ cwd: process.env.THREEFOLD_CWD, check: flags.check,
      scope: flags.project ? 'project' : flags.global ? 'global' : undefined });
    emit(result, () => {
      out(`ThreeFold (${result.scope}): ${result.path}`);
      out(`Installed: ${result.installed || 'missing'}` +
        (result.pinned ? `  Pinned: ${result.pinned}  Locked: ${result.locked || 'missing'}` : '') +
        (result.latest ? `  Latest: ${result.latest}` : ''));
      if (result.scope === 'project' && result.cli !== result.installed && !result.changed)
        out(`Invoked CLI: ${result.cli}. Game commands prefer the local install.`);
      out(result.message);
    });
  } catch (error) { die(1, error.message); }
};

commands.setup = async ({ flags, pos }) => {
  if (pos.length || Object.keys(flags).some(k => !['json', 'no-browser'].includes(k))) die(2, 'Usage: threefold setup [--no-browser] [--json]');
  if (!JSON_OUT) out(`Checking Defold ${DEFOLD_VERSION} build tools…`);
  let bob;
  try { bob = await installBuilder(); }
  catch (e) { die(4, e.message + (e.cause?.message ? ' ' + e.cause.message : '')); }
  let chromium = 'skipped';
  if (!flags['no-browser']) {
    chromium = 'already installed';
    if (!await chromiumInstalled()) {
      const cli = path.join(dependency('playwright-core'), 'cli.js');
      const r = spawnSync(process.execPath, [cli, 'install', 'chromium'], {
        stdio: JSON_OUT ? 'pipe' : 'inherit', encoding: 'utf8', maxBuffer: 4 << 20,
      });
      if (r.status !== 0) die(4, 'Chromium install failed. ' + (r.error?.message || r.stderr?.slice(-800) || 'Run threefold setup to retry.'));
      chromium = 'installed';
    }
  }
  emit({ok: true, bob, chromium}, () => {
    out(`Defold ${DEFOLD_VERSION} builder: ${bob}. Chromium: ${chromium}.`);
    out('Run threefold doctor to check the toolchain.');
  });
};

commands.doctor = async () => {
  const checks = [];
  const check = (name, ok, detail, fix) => checks.push({ name, ok: !!ok, detail, fix: ok ? undefined : fix });
  const java = findJava();
  const runtime = java && spawnSync(java, ['-version'], { encoding: 'utf8' });
  const major = Number(/version "(\d+)/.exec((runtime?.stderr || '') + (runtime?.stdout || ''))?.[1]);
  check('java', runtime?.status === 0 && major >= 25, java || 'not found', JAVA_HELP);
  const bob = builder();
  check('bob.jar', fs.existsSync(bob.file), bob.file, 'Run threefold setup');
  if (java && fs.existsSync(bob.file)) {
    const v = capture(java, [...bob.args, '--version']);
    const line = v && /bob\.jar version:[^\n]*/.exec(v)?.[0];
    check('bob version', line?.split(/\s+/)[2] === DEFOLD_VERSION, line || 'unknown', 'Run threefold setup to install the pinned builder.');
  }
  const [majorNode, minorNode] = process.versions.node.split('.').map(Number);
  check('node', majorNode > 23 || majorNode === 23 && minorNode >= 6, process.execPath + ' ' + process.version, 'Install Node.js 23.6 or later.');
  for (const name of ['three', 'playwright-core', 'typescript', 'typescript-to-lua', '@ts-defold/types', '@napi-rs/canvas']) {
    const label = name === 'three' ? 'three.js' : name;
    try { check(label, true, dependency(name)); }
    catch (err) { check(label, false, 'missing', err.message); }
  }
  check('headless chromium', await chromiumInstalled(), 'Playwright headless browser', 'Run threefold setup');
  check('preview project', fs.existsSync(path.join(PREVIEW, 'game.project')), path.join(PREVIEW, 'game.project'),
    installed ? 'Reinstall the ThreeFold CLI' : 'restore preview/ from version control');
  check('screenshots', true, 'HTML5 bundle captured in headless Chromium (WebGL via SwiftShader); ' +
    'no display or screen-recording permission needed');
  const allOk = checks.every((c) => c.ok);
  emit({ ok: allOk, checks }, () => {
    for (const c of checks) {
      out(`${c.ok ? '[ok]  ' : '[FAIL]'} ${padB(c.name, 18)} ${c.detail}`);
      if (c.fix) out(`       fix: ${c.fix}`);
    }
    out(allOk ? '\nall checks passed' : '\nsome checks failed');
  });
  return allOk ? 0 : 4;
};


/** Run a toolchain command; returns a promise that ends the process. */
export async function runToolchainCommand(cmd, argv) {
  let code;
  try {
    const args = parseArgs(argv);
    JSON_OUT = !!args.flags.json;
    code = await commands[cmd](args);
  } catch (e) {
    if (!(e instanceof Exit)) throw e;
    code = e.code;
  }
  return exit(code ?? 0);
}

export const TOOLCHAIN_COMMANDS = new Set(Object.keys(commands));
