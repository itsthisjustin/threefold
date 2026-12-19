// `threefold doctor`: the toolchain check.
// Dispatched from packages/cli/threefold.mjs. Output (text and --json) is the
// same as the former Lua CLI's: JSON keys sorted, numbers to 6 significant
// digits, empty objects and arrays as [].
//
// Exit codes: 0 ok, 1 failed, 2 usage error, 4 environment.

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');

const PREVIEW = path.join(ROOT, 'preview');
const BOB = path.join(ROOT, 'tools/bob.jar');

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

const BOOLEAN_FLAGS = new Set(['json', 'help', 'keep', 'verbose', 'all']);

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

function findJava() {
  const env = process.env.JAVA;
  if (env && fs.existsSync(env)) return env;
  const base = '/Applications/Defold.app/Contents/Resources/packages';
  let jdks = [];
  try { jdks = fs.readdirSync(base).filter((d) => d.startsWith('jdk')).sort(); } catch { /* no Defold */ }
  for (const d of jdks) { const j = path.join(base, d, 'bin/java'); if (fs.existsSync(j)) return j; }
  const which = spawnSync('/bin/sh', ['-c', 'command -v java'], { encoding: 'utf8' }).stdout?.split('\n')[0];
  if (which) {
    // macOS ships a java stub that fails without a JDK installed
    const r = spawnSync(which, ['-version'], { encoding: 'utf8' });
    if (/version/.test((r.stdout || '') + (r.stderr || ''))) return which;
  }
  return null;
}

function chromiumInstalled() {
  const home = process.env.HOME || '';
  for (const d of [path.join(home, 'Library/Caches/ms-playwright'), path.join(home, '.cache/ms-playwright')]) {
    try { if (fs.readdirSync(d).some((f) => f.startsWith('chromium'))) return true; } catch { /* none */ }
  }
  return false;
}

// --- commands ------------------------------------------------------------------------------

const commands = {};

commands.doctor = async () => {
  const checks = [];
  const check = (name, ok, detail, fix) => checks.push({ name, ok: !!ok, detail, fix: ok ? undefined : fix });
  const java = findJava();
  check('java', java, java || 'not found', 'Install the Defold editor (it bundles a JDK) or set JAVA=/path/to/java');
  check('bob.jar', fs.existsSync(BOB), BOB, 'Run tools/fetch-bob.sh (downloads the pinned Defold version)');
  if (java && fs.existsSync(BOB)) {
    const v = capture(java, ['-jar', BOB, '--version']);
    const line = v && /bob\.jar version:[^\n]*/.exec(v)?.[0];
    check('bob version', line, line || 'unknown', 'bob.jar failed to run');
  }
  const node = spawnSync('/bin/sh', ['-c', 'command -v node'], { encoding: 'utf8' }).stdout?.split('\n')[0] || null;
  check('node', node, node || 'not found', 'Install Node.js (brew install node)');
  check('three.js', fs.existsSync(path.join(ROOT, 'node_modules/three/package.json')), path.join(ROOT, 'node_modules/three'),
    'npm install (in the repository root)');
  check('playwright-core', fs.existsSync(path.join(ROOT, 'node_modules/playwright-core/package.json')),
    path.join(ROOT, 'node_modules/playwright-core'), 'npm install (in the repository root)');
  check('headless chromium', chromiumInstalled(), 'playwright browser cache', 'npx playwright-core install chromium');
  check('preview project', fs.existsSync(path.join(PREVIEW, 'game.project')), path.join(PREVIEW, 'game.project'),
    'restore preview/ from version control');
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
