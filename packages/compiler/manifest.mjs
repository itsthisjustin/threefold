// Resource integrity: a versioned manifest of every
// generated resource (path, bytes, SHA-256, format), the toolchain that made
// it, and the source fingerprint; and a verifier that reports missing,
// truncated, corrupted, mismatched and stale (unlisted) files.

import fs from 'node:fs';
import { SDK, dependency, work } from '../installation.mjs';
import { builder } from '../cli/bob.mjs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

export const MANIFEST_VERSION = 1;

export const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

const FORMATS = { '.buffer': 'defold-buffer', '.mesh': 'defold-mesh', '.collection': 'defold-collection', '.go': 'defold-gameobject', '.lua': 'lua',
  '.glb': 'gltf-binary', '.model': 'defold-model', '.factory': 'defold-factory',
  '.json': 'json', '.bin': 'binary', '.png': 'png', '.material': 'defold-material', '.vp': 'glsl', '.fp': 'glsl', '.wasm': 'wasm', '.js': 'javascript', '.html': 'html', '.arcd': 'defold-archive', '.arci': 'defold-archive-index', '.dmanifest': 'defold-manifest', '.projectc': 'defold-project' };

/** Files under `dir` (relative to `root`), recursively, sorted. */
export function listFiles(root, dir) {
  const abs = path.join(root, dir);
  if (!fs.existsSync(abs)) return [];
  if (fs.statSync(abs).isFile()) return [dir];
  return fs.readdirSync(abs, { recursive: true }).map((f) => path.join(dir, f))
    .filter((f) => fs.statSync(path.join(root, f)).isFile() && !path.basename(f).startsWith('.') && path.basename(f) !== 'manifest.json').sort();
}

let toolchainCache;
/** Versions of everything that shapes the output (pinned; part of cache keys). */
export function toolchain(root) {
  root = path.resolve(root);
  if (toolchainCache?.root === root) return toolchainCache.versions;
  const ours = root === work || root === SDK;
  const bob = ours ? builder().file : path.join(root, 'tools/bob.jar');
  const pkg = p => {
    try {
      const base = ours ? dependency(p) : path.join(root, 'node_modules', p);
      return JSON.parse(fs.readFileSync(path.join(base, 'package.json'), 'utf8')).version;
    } catch { return null; }
  };
  let engine = null, engineSha1 = null;
  try {
    // the version bob builds for is a constant in its EngineVersion class
    const cls = execFileSync('unzip', ['-p', bob, 'com/dynamo/bob/archive/EngineVersion.class'], { stdio: 'pipe' });
    const strs = cls.toString('latin1').match(/[\x20-\x7e]{5,}/g) || [];
    engine = strs.find((s) => /^\d+\.\d+\.\d+$/.test(s.replace(/^\W+/, '')))?.replace(/^\W+/, '') || null;
    engineSha1 = strs.find((s) => /[0-9a-f]{40}/.test(s))?.match(/[0-9a-f]{40}/)[0] || null;
  } catch { /* no bob.jar */ }
  let revision = null, dirty = null;
  try {
    // An unpacked project can have no repository or no commits yet.
    const git = args => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: 'pipe' }).trim();
    revision = git(['rev-parse', 'HEAD']);
    dirty = git(['status', '--porcelain']).length > 0;
  } catch { /* not a git checkout */ }
  const versions = {
    node: process.version, three: pkg('three'), 'playwright-core': pkg('playwright-core'),
    defold: engine, defold_sha1: engineSha1, bob_sha256: fs.existsSync(bob) ? sha256(fs.readFileSync(bob)) : null,
    platform: `${process.platform}-${process.arch}`, revision, dirty,
  };
  toolchainCache = { root, versions };
  return versions;
}

/**
 * Build a manifest of `dirs` (paths relative to root). `meta` adds fields
 * (scene, fingerprint, compiler version, ...).
 */
export function buildManifest(root, dirs, meta = {}) {
  const resources = [];
  for (const d of dirs) for (const f of listFiles(root, d)) {
    const buf = fs.readFileSync(path.join(root, f));
    resources.push({ path: f, bytes: buf.length, sha256: sha256(buf), format: FORMATS[path.extname(f)] || 'other' });
  }
  return { manifest_version: MANIFEST_VERSION, created: new Date().toISOString(), ...meta, toolchain: toolchain(root), owned: dirs, resources };
}

/**
 * Check every listed resource; also report unlisted files inside owned
 * directories (stale output). Returns { ok, problems: [{ path, problem, ... }] }.
 */
export function verifyManifest(root, manifest) {
  const problems = [];
  if (manifest.manifest_version !== MANIFEST_VERSION) problems.push({ path: '(manifest)', problem: 'version', detail: `manifest version ${manifest.manifest_version}, expected ${MANIFEST_VERSION}` });
  const listed = new Set();
  for (const r of manifest.resources) {
    listed.add(r.path);
    const abs = path.join(root, r.path);
    if (!fs.existsSync(abs)) { problems.push({ path: r.path, problem: 'missing' }); continue; }
    const buf = fs.readFileSync(abs);
    if (buf.length < r.bytes) problems.push({ path: r.path, problem: 'truncated', detail: `${buf.length} of ${r.bytes} bytes` });
    else if (buf.length !== r.bytes) problems.push({ path: r.path, problem: 'mismatched', detail: `${buf.length} bytes, expected ${r.bytes}` });
    else if (sha256(buf) !== r.sha256) problems.push({ path: r.path, problem: 'corrupted', detail: 'SHA-256 differs' });
  }
  for (const d of manifest.owned || []) for (const f of listFiles(root, d)) if (!listed.has(f)) problems.push({ path: f, problem: 'unlisted', detail: 'not in the manifest (stale or foreign output)' });
  return { ok: problems.length === 0, problems };
}
