#!/usr/bin/env node
// ThreeFold CLI (bin/threefold sends every command here). Scenes and assets
// (Three.js sources) are handled in this file; the toolchain check (doctor) is
// in packages/cli/doctor.mjs.
//
// Exit codes: 0 ok, 1 invalid/failed, 2 usage, 3 build or capture failed, 4 environment.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { execFileSync, spawnSync } from 'node:child_process';
import * as THREE from 'three';
import { normalize, serialize } from '../scene/index.mjs';
import { compile, COMPILER_VERSION } from '../compiler/compile.mjs';
import { deriveLighting, autoViews } from '../compiler/lighting.mjs';
import { writeDefold } from '../compiler/backends/defold.mjs';
import { buildScripts, resolveScript, scriptInputs } from '../scripts/build.mjs';
import { inputBindings } from '../scripts/resources.mjs';
import { displayOverrides } from '../compiler/project-assets.mjs';
import { findNativeBinary } from '../preview/automation/native.mjs';
import { launch, open, serve, findIndex, BRIDGE_SHIM } from '../preview/automation/session.mjs';
import { setStandardPad } from '../preview/tours/gamepad.mjs';
import { INPUT_SHIM, TRACE_EVERY, RECORDING_FORMAT, RECORDING_VERSION, validateRecording, compareReplay, frameTiming } from '../playtest/input.mjs';
import os from 'node:os';
import { runTour, tourCoverage, validateTour } from '../preview/tours/run.mjs';
import { writeReport } from '../preview/comparisons/report.mjs';
import { quickstarts, builtInSource, studioEntries } from './starters.mjs';
import { generators } from '../generators/catalog.mjs';
import { parseParameters } from '../authoring/params.mjs';
import { startPreviewServer } from '../preview/browser/server.mjs';
import { stage, needsStage } from '../authoring/stage.mjs';
import { listAssets, findAsset } from '../authoring/registry.mjs';
import { setVisualMode, visualMode } from '../authoring/functional.mjs';
import { behaviourOf, diffBehaviour, POS_TOLERANCE } from '../playtest/behavior.mjs';
import { buildManifest, verifyManifest, toolchain } from '../compiler/manifest.mjs';
import { checkBatchEquivalence, checkBuffers } from '../compiler/equivalence.mjs';
import { bakeBatchesAO, bakeInteriorAO } from '../compiler/ao.mjs';
import { findJava, JAVA_HELP, runToolchainCommand, TOOLCHAIN_COMMANDS } from './doctor.mjs';

import { SDK, copyPreview, installed, manifest, work as ROOT } from '../installation.mjs';
import { builder } from './bob.mjs';

const PREVIEW = path.join(ROOT, 'preview');
const CWD = process.env.THREEFOLD_CWD || process.cwd();
const EXT_RE = /\.(m?js|ts|mts)$/;

// --- output ------------------------------------------------------------------
let JSON_OUT = false;
function emit(obj, human) { if (JSON_OUT) console.log(JSON.stringify(obj, null, 2)); else human(); }
function die(code, message, extra = {}) {
  if (JSON_OUT) console.log(JSON.stringify({ ok: false, error: message, ...extra }, null, 2));
  else console.error(`threefold: ${message}`);
  process.exit(code);
}

function parseArgs(argv) {
  const pos = [], flags = Object.create(null), sets = Object.create(null);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--set') {
      const pair = argv[++i];
      if (!pair || pair.indexOf('=') <= 0) die(2, '--set takes key=value');
      const [k, ...v] = pair.split('=');
      sets[k] = v.join('=');
    }
    else if (a.startsWith('--')) {
      const [k, v] = a.slice(2).split('=');
      if (v !== undefined) flags[k] = v;
      else if (['json', 'force', 'no-build', 'all', 'keep-state', 'behavior', 'behaviour', 'keep', 'unverified', 'video', 'claude', 'project', 'project-only'].includes(k)) flags[k] = true;
      else flags[k] = argv[++i];
    } else pos.push(a);
  }
  return { pos, flags, sets };
}

// --- loading sources ------------------------------------------------------------
function typedParams(schema, sets) {
  try { return parseParameters(schema, sets); }
  catch (err) { die(1, err.message); }
}

/** Local import graph of a source file (for cache keys). */
function dependencies(file, seen = new Set()) {
  if (seen.has(file) || !fs.existsSync(file)) return seen;
  seen.add(file);
  const text = fs.readFileSync(file, 'utf8');
  for (const m of text.matchAll(/(?:import|export)[^'"]*?from\s*['"](\.{1,2}\/[^'"]+)['"]|import\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*\)/g)) {
    dependencies(path.resolve(path.dirname(file), m[1] || m[2]), seen);
  }
  return seen;
}

export async function loadSource(src, sets = {}) {
  let file = builtInSource(src) || path.resolve(CWD, src);
  if (!fs.existsSync(file)) {
    // a registered asset id (furniture.cabinet)
    const a = /^[A-Za-z0-9_]+(\.[A-Za-z0-9_]+)+$/.test(src) && !EXT_RE.test(src) ? await findAsset(SDK, src) : null;
    if (!a) die(2, `${src}: no such file or asset id (threefold list assets)`);
    file = a.file;
  }
  let mod;
  try {
    mod = await import(pathToFileURL(file).href + `?v=${Date.now()}`);
  } catch (e) {
    die(1, `${src}: ${e.stack || e}`);
  }
  const fn = mod.default;
  if (!fn) die(1, `${src}: must export default a function (params) => THREE.Object3D, or an Object3D`);
  const params = typedParams(mod.params, sets);
  let result;
  try { result = typeof fn === 'function' ? await fn(params) : fn; } catch (e) { die(1, `${src}: ${e.stack || e}`); }
  let root = result, extra = {};
  if (result && !result.isObject3D && (result.root || result.scene)) { root = result.root || result.scene; extra = result; }
  if (!root || !root.isObject3D) die(1, `${src}: the default export must return a THREE.Object3D (Scene, Group, Mesh)`);
  const id = (extra.id || mod.id || root.name || path.basename(file).replace(/\.[^.]+$/, '')).replace(/[^A-Za-z0-9_-]/g, '_');
  // assets (no lights of their own) are put on a ground under a default sky
  const staged = (extra.stage ?? mod.stage) !== false && needsStage(root);
  const frame = staged ? stage(root, typeof (extra.stage ?? mod.stage) === 'object' ? (extra.stage ?? mod.stage) : {}) : null;
  return {
    file, id, params, root, module: mod, visual: visualMode(),
    views: extra.views || mod.views || {},
    player: extra.player || mod.player || null,
    bindings: extra.bindings ?? mod.bindings,
    display: extra.display ?? mod.display,
    saveKey: extra.saveKey ?? mod.saveKey,
    lighting: extra.lighting || mod.lighting || {},
    // Tours can follow a generated layout. Resolve before caching, inspecting
    // or recording so every consumer sees ordinary, serializable steps.
    tours: Object.fromEntries(Object.entries(extra.tours || mod.tours || {}).map(([name, build]) => {
      try {
        const steps = typeof build === 'function' ? build(params) : build;
        validateTour(steps);
        return [name, steps];
      } catch (error) { die(1, 'Invalid tour ' + name + ' — ' + error.message); }
    })),
    shadows: extra.shadows ?? mod.shadows,
    ao: extra.ao ?? mod.ao,
    animations: extra.animations || mod.animations,
    autoplay: extra.autoplay ?? mod.autoplay,
    passes: extra.passes || mod.passes || null,
    frame, staged,
    deps: [...dependencies(file)],
  };
}

const portable = file => file.split(path.sep).join('/');
function inside(root, file) {
  const rel = path.relative(root, file);
  return !path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep);
}

function cacheKey(spec) {
  const h = crypto.createHash('sha256');
  h.update(COMPILER_VERSION);
  h.update(JSON.stringify(spec.params));
  // A runtime change invalidates both a cached game and earlier tour evidence.
  const inputs = new Map();
  const sdkFile = file => inputs.set('sdk/' + portable(file), path.join(SDK, file));
  for (const file of ['preview/input/game.input_binding', 'preview/game.project', 'preview/main/preview.script',
      'preview/threefold.texture_profiles', 'stdlib/flashlight.mjs', 'stdlib/player-bridge.lua']) sdkFile(file);
  h.update(`visual:${spec.visual}`);
  h.update(`ao:${JSON.stringify(spec.ao ?? null)}:${process.env.THREEFOLD_NO_AO ? 0 : 1}`);
  // Use the same input names and order after moving a game or its SDK.
  // Binary assets must contribute their exact bytes, even for invalid UTF-8.
  const source = path.dirname(spec.file);
  for (const file of [...spec.deps, ...scriptInputs([spec.file]), ...(globalThis.__threefold_files || [])]) {
    if (!fs.existsSync(file)) continue;
    if (inside(path.join(SDK, 'stdlib'), file)) sdkFile(path.relative(SDK, file));
    else inputs.set('scene/' + portable(path.relative(source, file)), file);
  }
  for (const dir of ['packages/scene', 'packages/compiler', 'packages/authoring', 'packages/astrobotany', 'packages/generators', 'packages/scripts', 'main/shaders', 'main/materials',
      'preview/main/renderer', 'preview/threefold/runtime']) {
    for (const f of fs.readdirSync(path.join(SDK, dir), { recursive: true }).sort()) {
      const p = path.join(SDK, dir, f);
      if (fs.statSync(p).isFile()) sdkFile(path.join(dir, f));
    }
  }
  for (const name of [...inputs.keys()].sort()) {
    const bytes = fs.readFileSync(inputs.get(name));
    h.update(JSON.stringify([name, bytes.length])).update(bytes);
  }
  return h.digest('hex').slice(0, 16);
}

// --- compile -------------------------------------------------------------------
export function compileSpec(spec) {
  const t0 = performance.now();
  const ir = normalize(spec.root, { id: spec.id, source: spec.file, params: spec.params, views: spec.views, animations: spec.animations, autoplay: spec.autoplay, passes: spec.passes });
  const t1 = performance.now();
  const compiled = compile(ir, { bakedAO: process.env.THREEFOLD_NO_AO ? false : spec.ao });
  const diag = (level, code, node, message) => compiled.diagnostics.push({ level, code, node, message });
  const { lighting, bounds } = deriveLighting(compiled, { player: spec.player ?? (spec.flashlight && { flashlight: spec.flashlight }), lighting: spec.lighting, shadows: spec.shadows, frame: spec.frame }, diag);
  const views = { ...autoViews(bounds), ...ir.views };
  compiled.lighting = lighting;
  compiled.views = views;
  if (spec.ao && !process.env.THREEFOLD_NO_AO) {
    if (spec.ao.volumes !== undefined) {
      try { compiled.ao = bakeInteriorAO(compiled, spec.ao.volumes, spec.ao); }
      catch (err) { diag('error', 'ao', spec.id, err.message); }
    } else compiled.ao = bakeBatchesAO(compiled.batches, spec.ao === true ? {} : spec.ao);
  }
  // the first-person player is an ordinary script object (stdlib/player.ts, or the
  // scene's own: player.script); it holds the inventory, saved when anything else is persistent
  if (spec.player) {
    const P = spec.player;
    compiled.objects.player = {
      script: P.script || 'threefold:player', go: '/player',
      props: { spawn: P.spawn || {}, ...(P.props || {}) },
      persistent: Object.values(compiled.objects).some((o) => o.persistent) || undefined,
    };
  }
  if (spec.saveKey !== undefined) {
    try {
      const key = typeof spec.saveKey === 'function' ? spec.saveKey(spec.params) : spec.saveKey;
      if (typeof key !== 'string' || !/^[A-Za-z0-9_-]{1,96}$/.test(key))
        throw Error('saveKey must contain 1–96 letters (A–Z, a–z), digits, underscores or hyphens');
      compiled.saveKey = key;
    } catch (e) { diag('error', 'saveKey', spec.id, e.message); }
  }
  if (spec.display !== undefined || compiled.stats.model_instances || compiled.stats.factories) {
    try { compiled.displayOverrides = displayOverrides(spec.display, compiled.stats); }
    catch (e) { diag('error', 'display', spec.id, e.message); }
  }
  if (spec.bindings !== undefined) {
    try {
      compiled.bindings = inputBindings(spec.bindings);
      compiled.gamepadDisconnect = spec.bindings.gamepad?.DISCONNECTED;
    } catch (e) { diag('error', 'bindings', spec.id, e.message); }
  }
  compiled.timing = { normalize_ms: Math.round(t1 - t0), compile_ms: Math.round(performance.now() - t1) };
  return compiled;
}

// Resolve the scripts the compiled objects name (object.script becomes the
// bundle key) and compile them to one Lua module at `out`. Problems become
// diagnostics on the compiled scene (errors fail validate and compile).
async function compileScripts(spec, compiled, out, debugLines) {
  const diag = (level, code, node, message) => compiled.diagnostics.push({ level, code, node, message });
  const wanted = [];
  if (spec.player && compiled.lighting.flashlight) wanted.push(resolveScript('threefold:flashlight', spec.file));
  for (const [id, o] of Object.entries(compiled.objects)) {
    if (!o.script) continue;
    const r = resolveScript(o.script, spec.file);
    if (r.error) { diag('error', 'script', id, r.error); continue; }
    o.script = r.key;
    wanted.push({ ...r, attached:true });
  }
  if (compiled.diagnostics.some((d) => d.code === 'script' && d.level === 'error')) return null;
  const t = performance.now();
  const res = await buildScripts(wanted, out, { debugLines });
  for (const d of res.diagnostics) {
    const where = d.file ? `${path.relative(process.env.THREEFOLD_CWD || ROOT, d.file)}${d.line ? `:${d.line}:${d.col}` : ''}` : undefined;
    compiled.diagnostics.push({ level: d.level, code: 'script', node: where, message: d.message });
  }
  compiled.scripts = { keys: res.keys, lua_bytes: res.lua_bytes, ms: Math.round(performance.now() - t) };
  compiled.stats.scripts = res.keys.length;
  return res.ok ? res : null;
}

function report(compiled) {
  const errors = compiled.diagnostics.filter((d) => d.level === 'error');
  const warnings = compiled.diagnostics.filter((d) => d.level === 'warning');
  return { errors, warnings };
}

function printDiagnostics(compiled) {
  for (const d of compiled.diagnostics) console.log(`${d.level}: [${d.code}] ${d.node || ''}${d.material ? ` (material ${d.material})` : ''}: ${d.message}`);
}

function writeGenerated(spec, compiled, key) {
  const dir = path.join(ROOT, 'generated', spec.id);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const { json, bin } = serialize(compiled.ir);
  fs.writeFileSync(path.join(dir, 'scene.ir.json'), json);
  fs.writeFileSync(path.join(dir, 'scene.ir.bin'), bin);
  const summary = {
    format: 'threefold.compiled', version: 1, compiler: COMPILER_VERSION, key, source: path.relative(ROOT, spec.file), params: spec.params,
    stats: compiled.stats, timing: compiled.timing, instancing: compiled.instancing,
    batches: compiled.batches.map((b) => ({ id: b.id, group: b.group, zone: b.zone, material: b.material, triangles: b.triangles, sources: b.sources, bounds: b.bounds })),
    motion_groups: [...compiled.groups.values()].map((g) => ({ id: g.id, parent: g.parent, zone: g.zone, position: g.position, rotation: g.rotation })),
    collision: compiled.bodies.map((b) => ({ group: b.group, type: b.type, collision_group: b.collision_group, shapes: b.shapes, sources: b.sources })),
    objects: compiled.objects, lighting: compiled.lighting, views: compiled.views, diagnostics: compiled.diagnostics,
  };
  fs.writeFileSync(path.join(dir, 'compile.json'), JSON.stringify(summary, null, 1));
  return dir;
}

function addPlayer(project, player) {
  // the player prototype goes into the collection when the scene has one
  if (player) {
    const s = player.spawn?.position || [0, 0, 0];
    fs.appendFileSync(path.join(project, 'main/preview.collection'), `instances {\n  id: "player"\n  prototype: "/threefold/runtime/player.go"\n  position { x: ${s[0]} y: ${s[1]} z: ${s[2]} }\n}\n`);
  }
}

async function compileToDefold(spec, flags) {
  const key = cacheKey(spec);
  const stamp = path.join(PREVIEW, 'main/generated/.key');
  const genDir = path.join(ROOT, 'generated', spec.id);
  if (!flags.force && fs.existsSync(stamp) && fs.readFileSync(stamp, 'utf8') === key && fs.existsSync(path.join(genDir, 'compile.json'))) {
    const summary = JSON.parse(fs.readFileSync(path.join(genDir, 'compile.json'), 'utf8'));
    return { cached: true, key, summary, dir: genDir, warnings: summary.diagnostics.filter((d) => d.level === 'warning') };
  }
  const compiled = compileSpec(spec);
  const scriptsLua = path.join(ROOT, '.cache/scripts', `${spec.id}.lua`);
  if (!report(compiled).errors.length) await compileScripts(spec, compiled, scriptsLua);
  const { errors, warnings } = report(compiled);
  if (errors.length) {
    if (!JSON_OUT) printDiagnostics(compiled);
    die(1, `${spec.id}: ${errors.length} error(s); nothing was written`, { diagnostics: compiled.diagnostics });
  }
  // Each installed project owns its generated preview. The npm package may
  // be read-only and other projects may be building with it concurrently.
  if (installed) copyPreview(PREVIEW);
  const dir = writeGenerated(spec, compiled, key);
  const t = performance.now();
  const out = writeDefold(compiled, {
    project: PREVIEW, views: compiled.views, lighting: compiled.lighting, defaultView: Object.keys(spec.views)[0] || 'three_quarter',
    player: spec.player ? { spawn: spec.player.spawn, fov: spec.player.fov } : null,
  });
  // Bob reads the scene overrides without changing the checked-in project.
  if (compiled.displayOverrides)
    fs.writeFileSync(path.join(PREVIEW, 'main/generated/display.project'), compiled.displayOverrides);
  // gameplay scripts: one Lua module the runtime requires (main.generated.scripts)
  fs.copyFileSync(scriptsLua, path.join(PREVIEW, 'main/generated/scripts.lua'));
  addPlayer(PREVIEW, spec.player);
  for (const w of out.warnings) warnings.push({ level: 'warning', code: 'backend', message: w });
  compiled.timing.backend_ms = Math.round(performance.now() - t);
  fs.writeFileSync(stamp, key);
  const summary = JSON.parse(fs.readFileSync(path.join(dir, 'compile.json'), 'utf8'));
  summary.diagnostics.push(...out.warnings.map((w) => ({ level: 'warning', code: 'backend', message: w })));
  summary.timing = compiled.timing;
  summary.defold = { meshes: out.meshes, game_objects: out.gameObjects };
  fs.writeFileSync(path.join(dir, 'compile.json'), JSON.stringify(summary, null, 1));
  // resource manifest (last: it covers everything written above)
  fs.writeFileSync(path.join(PREVIEW, 'main/generated/current.json'), JSON.stringify({ scene: spec.id, fingerprint: key }));
  const owned = [path.join('generated', spec.id), 'preview/main/render', 'preview/main/generated', 'preview/main/textures', 'preview/main/materials', 'preview/main/shaders', 'preview/main/sounds', 'preview/main/preview.collection'];
  const manifest = buildManifest(ROOT, owned, { scene: spec.id, source: path.relative(ROOT, spec.file), fingerprint: key, compiler: COMPILER_VERSION, visual: spec.visual, params: spec.params });
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 1));
  const check = verifyManifest(ROOT, manifest);
  if (!check.ok) die(3, `${spec.id}: generated resources failed verification right after writing:\n${check.problems.map((p) => `  ${p.path}: ${p.problem}`).join('\n')}`);
  return { cached: false, key, summary, dir, warnings };
}

function buildJava() {
  if (!fs.existsSync(builder().file)) die(4, 'Defold builder missing. Run threefold setup.');
  return findJava() ?? die(4, JAVA_HELP);
}

/** With --no-build: the existing bundle must have been built from these compiled resources. */
// native desktop bundles: the host's own platform (bob names)
export const NATIVE_PLATFORM = { 'darwin-arm64': 'arm64-macos', 'darwin-x64': 'x86_64-macos', 'linux-x64': 'x86_64-linux', 'linux-arm64': 'arm64-linux', 'win32-x64': 'x86_64-win32' }[`${process.platform}-${process.arch}`];
const distFor = (platform) => path.join(PREVIEW, platform === 'wasm-web' ? 'dist' : `dist-${platform}`);

function checkStaleBuild(key, platform = 'wasm-web') {
  let bm = null;
  const dist = distFor(platform);
  try { bm = JSON.parse(fs.readFileSync(path.join(dist, 'manifest.json'), 'utf8')); } catch { /* none */ }
  if (!bm) die(3, `--no-build: there is no build yet (${path.relative(ROOT, dist)}); run without --no-build`);
  if (bm.fingerprint !== key) die(3, `--no-build: the existing build is of ${bm.scene} (${bm.fingerprint}), not of the resources just compiled (${key}); run without --no-build`);
}

function bobBundle(platform = 'wasm-web') {
  if (!platform) die(4, `native builds: no Defold platform for ${process.platform}-${process.arch}`);
  const dist = distFor(platform);
  fs.rmSync(dist, { recursive: true, force: true });
  fs.mkdirSync(path.join(PREVIEW, 'build'), { recursive: true });
  const log = path.join(PREVIEW, 'build/bob.log');
  const t = performance.now();
  const settings = 'main/generated/display.project';
  const overrides = fs.existsSync(path.join(PREVIEW, settings)) ? ['--settings', settings] : [];
  const r = spawnSync(buildJava(), [...builder().args, ...overrides, '--platform', platform, '--architectures', platform, '--variant', 'debug', '--bundle-output', dist, 'resolve', 'build', 'bundle'], { cwd: PREVIEW, encoding: 'utf8', maxBuffer: 64 << 20 });
  fs.writeFileSync(log, (r.stdout || '') + (r.stderr || ''));
  if (r.status !== 0) {
    const lines = ((r.stdout || '') + (r.stderr || '')).split('\n').filter((l) => /ERROR|Exception|error/.test(l)).slice(0, 20);
    die(3, `bob build failed (log: ${log})\n${lines.join('\n')}`, { log });
  }
  // build manifest: what was built, from what, with which toolchain
  let current = {};
  try { current = JSON.parse(fs.readFileSync(path.join(PREVIEW, 'main/generated/current.json'), 'utf8')); } catch { /* none */ }
  const bm = buildManifest(ROOT, [path.relative(ROOT, dist)], { kind: 'build', scene: current.scene, fingerprint: current.fingerprint, platform, variant: 'debug',
    command: `java ${builder().managed ? '-cp <Game Tools> com.dynamo.bob.Bob' : installed ? '-jar <ThreeFold>/bob.jar' : '-jar tools/bob.jar'} ${overrides.length ? overrides.join(' ') + ' ' : ''}--platform ${platform} --architectures ${platform} --variant debug --bundle-output ${path.relative(ROOT, dist)} resolve build bundle`, ms: Math.round(performance.now() - t) });
  fs.writeFileSync(path.join(dist, 'manifest.json'), JSON.stringify(bm, null, 1));
  const mdir = path.join(ROOT, '.threefold/manifests');
  fs.mkdirSync(mdir, { recursive: true });
  const builds = (() => { try { return JSON.parse(fs.readFileSync(path.join(mdir, 'builds.json'), 'utf8')); } catch { return { builds: [] }; } })();
  builds.builds = [{ created: bm.created, scene: bm.scene, fingerprint: bm.fingerprint, platform: bm.platform, toolchain: bm.toolchain, files: bm.resources.length, bytes: bm.resources.reduce((a, r) => a + r.bytes, 0), manifest: path.relative(ROOT, path.join(dist, 'manifest.json')) }, ...builds.builds].slice(0, 20);
  fs.writeFileSync(path.join(mdir, 'builds.json'), JSON.stringify(builds, null, 1));
  return { dist, ms: Math.round(performance.now() - t) };
}

const STANDARD_VIEWS = ['three_quarter', 'front', 'back', 'left', 'right', 'top'];
const isAuto = (k) => STANDARD_VIEWS.includes(k) || /^orbit_\d$/.test(k);
function viewList(arg, views) {
  if (!arg) return [Object.keys(views).find((k) => !isAuto(k)) || 'three_quarter'];
  if (arg === 'all') return [...STANDARD_VIEWS, ...Object.keys(views).filter((k) => !isAuto(k))];
  if (arg === 'orbit') return Object.keys(views).filter((k) => /^orbit_\d$/.test(k));
  const list = arg.split(',').map((s) => s.trim()).filter(Boolean);
  for (const v of list) if (!views[v]) die(2, `unknown view '${v}'. Available: ${Object.keys(views).sort().join(', ')}`);
  return list;
}

// --- capture ---------------------------------------------------------------------
async function withTarget(target, spec, fn, { dist, offline = false } = {}) {
  // native: no browser; the session launches the desktop binary itself
  if (target === 'native') return fn(null, findNativeBinary(dist || distFor(NATIVE_PLATFORM)));
  dist = dist || path.join(PREVIEW, 'dist');
  const browser = await launch({ offline });
  let server;
  try {
    let base;
    if (target === 'defold') {
      server = await serve([['/', findIndex(dist)]]);
      base = `http://127.0.0.1:${server.address().port}/index.html`;
    } else {
      server = await startPreviewServer({ root: SDK, source: spec.file, sets: spec.params, visual: spec.visual });
      base = `http://127.0.0.1:${server.address().port}/`;
    }
    return await fn(browser, base);
  } finally {
    await browser.close();
    server?.close();
  }
}

async function captureViews(target, spec, views, outDir) {
  // --output x.png with one view writes exactly that file
  const single = /\.png$/i.test(outDir) && views.length === 1;
  if (/\.png$/i.test(outDir) && views.length > 1) die(2, `--output ${outDir} is a file, but ${views.length} views were requested; pass a directory`);
  return withTarget(target, spec, async (browser, base) => {
    const files = [];
    for (const v of views) {
      const sep = base.includes('?') ? '&' : '?';
      const s = await open(browser, `${base}${sep}view=${encodeURIComponent(v)}`, { target });
      const f = await s.screenshot(single ? outDir : path.join(outDir, `${v}.png`));
      const st = target === 'browser' ? await s.run({ cmd: 'stats' }).catch(() => null) : null;
      files.push({ view: v, file: f, stats: st });
      await s.close();
    }
    return files;
  });
}

function outputDir(flags, spec, sub) {
  const v = flags.visual ? (sub ? `${sub}-${flags.visual}` : flags.visual) : sub;
  let out = flags.output || path.join('artifacts', spec.id, v);
  return path.isAbsolute(out) ? out : path.resolve(CWD, out);
}

// --- commands ----------------------------------------------------------------------
const commands = {};

commands.validate = async ({ pos, sets }) => {
  const spec = await loadSource(pos[0] || die(2, 'usage: threefold validate <scene.js|ts>'), sets);
  const compiled = compileSpec(spec);
  if (!report(compiled).errors.length) await compileScripts(spec, compiled, path.join(ROOT, '.cache/scripts', `validate-${spec.id}.lua`));
  const { errors, warnings } = report(compiled);
  const scripts = compiled.scripts?.keys.map(key => key.startsWith('threefold:') ? key
    : path.relative(path.dirname(spec.file), path.resolve(SDK, key)).split(path.sep).join('/'));
  emit({ ok: !errors.length, id: spec.id, errors, warnings, stats: compiled.stats, instancing: compiled.instancing, scripts }, () => {
    if (scripts) console.log('Gameplay entries:', scripts.join(', ') || 'none');
    printDiagnostics(compiled);
    console.log(`${errors.length ? 'INVALID' : 'valid'}: ${spec.id} (${errors.length} errors, ${warnings.length} warnings; ${compiled.stats.triangles} triangles, ${compiled.stats.batches} batches)`);
  });
  process.exit(errors.length ? 1 : 0);
};

commands.inspect = async ({ pos, sets }) => {
  const spec = await loadSource(pos[0] || die(2, 'usage: threefold inspect <scene>'), sets);
  const c = compileSpec(spec);
  const out = {
    id: spec.id, source: spec.file, params: spec.params, stats: c.stats, timing: c.timing,
    saveKey: Object.values(c.objects).some(o => o.persistent) ? c.saveKey ?? spec.id : undefined,
    instancing: c.instancing,
    zones: c.ir.zones, materials: Object.values(c.ir.materials).map((m) => ({ id: m.id, source: m.source })),
    motion_groups: [...c.groups.values()].map((g) => ({ id: g.id, parent: g.parent, zone: g.zone })),
    batches: c.batches.map((b) => ({ id: b.id, group: b.group, zone: b.zone, material: b.material, triangles: b.triangles, sources: b.sources.length })),
    collision: c.bodies.map((b) => ({ group: b.group, type: b.type, collision_group: b.collision_group, shapes: b.shapes.length, sources: b.sources })),
    objects: c.objects, lights: c.ir.lights, lighting: c.lighting, views: Object.keys(c.views), tours: Object.keys(spec.tours), diagnostics: c.diagnostics,
  };
  emit(out, () => {
    const s = c.stats;
    console.log(`${spec.id}: ${s.triangles} triangles, ${s.meshes} meshes -> ${s.batches} batches${s.unlit_batches ? ` + ${s.unlit_batches} unlit (points, lines, sprites)` : ''}, ${s.draw_calls} estimated draws per pass, ${s.motion_groups} motion groups, ${s.collision_shapes} collision shapes in ${s.collision_bodies} bodies, ${s.materials} materials, ${s.lights} lights, ${s.zones} zones`);
    if (s.factories) console.log(`  ${s.factories} factories, capacity for ${s.spawn_capacity} copies with ${s.spawn_meshes} meshes and ${s.spawn_bodies} bodies`);
    for (const inst of out.instancing) console.log(`  ${inst.id}: ${inst.count} ${inst.source === 'meshes' ? 'repeated meshes' : 'instances'} (${inst.representation}${inst.colors ? ', per-instance colors' : ''})${inst.reason ? ' — ' + inst.reason : ''}${inst.savedVertices ? ', ' + inst.savedVertices + ' fewer vertices' : ''}`);
    if (out.saveKey) console.log('Save key:', out.saveKey);
    console.log('zones:', Object.keys(c.ir.zones).join(', ') || '(none)');
    console.log('motion groups:'); for (const g of out.motion_groups) console.log(`  ${g.id}${g.parent ? ` (in ${g.parent})` : ''}`);
    console.log('batches:'); for (const b of out.batches) console.log(`  ${b.id}  group=${b.group} zone=${b.zone || '-'} ${b.triangles} tris from ${b.sources} objects`);
    console.log('collision:'); for (const b of out.collision) console.log(`  ${b.group} ${b.type} [${b.collision_group}] ${b.shapes} shapes`);
    console.log('objects:'); for (const [id, o] of Object.entries(c.objects)) console.log(`  ${id}: ${Object.keys(o).filter((k) => !['id', 'zone'].includes(k)).join(', ')}`);
    console.log('views:', out.views.join(', ')); console.log('tours:', out.tours.join(', ') || '(none)');
    printDiagnostics(c);
  });
};

commands.compile = async ({ pos, flags, sets }) => {
  const spec = await loadSource(pos[0] || die(2, 'usage: threefold compile <scene> [--target defold] [--force]'), sets);
  const target = flags.target || 'defold';
  if (target !== 'defold') die(2, `unknown target '${target}' (defold)`);
  const r = await compileToDefold(spec, flags);
  emit({ ok: true, id: spec.id, cached: r.cached, key: r.key, generated: r.dir, stats: r.summary.stats, instancing: r.summary.instancing, timing: r.summary.timing, warnings: r.warnings }, () => {
    for (const w of r.warnings) console.log(`warning: ${w.node ? w.node + ': ' : ''}${w.message}`);
    const s = r.summary.stats;
    console.log(`${r.cached ? 'up to date' : 'compiled'}: ${spec.id} -> ${path.relative(CWD, r.dir)} and preview/ (${s.batches} batches, ${s.triangles} triangles, ${s.motion_groups} motion groups, ${s.collision_shapes} collision shapes)`);
  });
};

commands.build = async ({ pos, flags, sets }) => {
  if (!pos.length) {
    const { buildProject } = await import('./project.mjs');
    if (Object.keys(sets).length) die(2, '--set requires an explicit scene file');
    const result = await buildProject(CWD, flags, {
      loadSource, compileSpec, compileScripts, addPlayer, java: flags['project-only'] ? undefined : buildJava(), nativePlatform: NATIVE_PLATFORM,
    }).catch(error => die(error.exitCode ?? 1, error.message));
    emit(result, () => {
      for (const warning of result.warnings) console.warn(warning);
      console.log(`Built ${result.title} (${result.platform}, ${result.variant}) -> ${result.dist ?? result.project}`);
    });
    return;
  }
  if ('entry' in flags || 'project-only' in flags)
    die(2, '--entry and --project-only require a standalone threefold.config.ts project, without a scene argument');
  const spec = await loadSource(pos[0], sets);
  const r = await compileToDefold(spec, flags);
  const b = bobBundle();
  emit({ ok: true, id: spec.id, dist: b.dist, bob_ms: b.ms, cached: r.cached, instancing: r.summary.instancing }, () => console.log(`bundled ${spec.id} -> ${b.dist} (${(b.ms / 1000).toFixed(1)} s)`));
};

commands.render = async ({ pos, flags, sets }) => {
  const spec = await loadSource(pos[0] || die(2, 'usage: threefold render <scene> --target defold|browser [--views a,b|all]'), sets);
  const target = flags.target || 'defold';
  let views;
  const outDir = outputDir(flags, spec, target);
  if (target === 'defold') {
    const r = await compileToDefold(spec, flags);
    views = viewList(flags.views || flags.camera, r.summary.views);
    if (!flags['no-build']) bobBundle(); else checkStaleBuild(cacheKey(spec));
    for (const w of r.warnings) if (!JSON_OUT) console.log(`warning: ${w.node ? w.node + ': ' : ''}${w.message}`);
  } else if (target === 'browser') {
    const c = compileSpec(spec);
    views = viewList(flags.views || flags.camera, c.views);
  } else die(2, `unknown target '${target}' (defold, browser)`);
  let files;
  try { files = await captureViews(target, spec, views, outDir); } catch (e) { die(3, `capture failed: ${e.message}\n${(e.log || []).slice(-15).join('\n')}`); }
  emit({ ok: true, id: spec.id, target, files }, () => { for (const f of files) console.log(`wrote ${path.relative(CWD, f.file)}`); });
};

/** Run named tours (each in a fresh game); returns [{ tour, ok, steps, ... }]. */
async function runTours(spec, names, flags, { quiet = false, dist, offline, prebuilt = false } = {}) {
  const target = flags.target || 'defold';
  if (!['defold', 'browser', 'native'].includes(target)) die(2, `--target must be defold, native or browser (got ${target})`);
  const platform = target === 'native' ? NATIVE_PLATFORM : 'wasm-web';
  if (target !== 'browser' && !prebuilt) { await compileToDefold(spec, flags); if (!flags['no-build']) bobBundle(platform); else checkStaleBuild(cacheKey(spec), platform); }
  const nativeBindings = target === 'native' && flags['native-input'] === 'actions'
    ? fs.readFileSync(path.join(PREVIEW, 'main/generated/game.input_binding'), 'utf8') : undefined;
  const say = JSON_OUT || quiet ? () => {} : (s) => console.log(s);
  const results = [];
  for (const name of names) {
    const sub = `tour-${name}-${target}${flags.viewport ? '-' + flags.viewport : ''}${flags.fps ? `-${flags.fps}fps` : ''}`;
    // verify-build sends both engines to the same report directory. Even a
    // single selected tour needs separate HTML5 and native evidence.
    const baseDir = outputDir(flags, spec, sub);
    const outDir = flags.output && (names.length > 1 || prebuilt) ? path.join(baseDir, sub) : baseDir;
    if (names.length > 1) say(`tour ${name}:`);
    let result;
    try {
      // each tour runs in a fresh page (and browser context): a fresh game
      result = await withTarget(target, spec, (browser, base) => runTour(browser, base, spec.tours[name], { target, outDir, nativeBindings, viewport: flags.viewportSize, fps: flags.fps ? Number(flags.fps) : undefined, log: say }), { dist, offline });
    } catch (e) { die(3, `tour ${name} failed to run: ${e.message}\n${(e.log || []).slice(-15).join('\n')}`); }
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, 'tour.json'), JSON.stringify({ tour: name, scene: spec.id, viewport: flags.viewportSize, visual: spec.visual, fingerprint: target !== 'browser' ? cacheKey(spec) : undefined, created: new Date().toISOString(), ...result }, null, 1));
    results.push({ tour: name, viewport: flags.viewportSize, visual: spec.visual, ...result, output: outDir });
    const verdict = result.ok === null ? 'UNVERIFIED' : result.ok ? 'PASSED' : 'FAILED';
    const notes = result.unverified?.length ? `; unverified: ${result.unverified.length}` : '';
    if (!JSON_OUT && !quiet) console.log(`${verdict}: tour ${name} on ${target}${spec.visual ? ` (${spec.visual} visuals)` : ''}, ${result.steps.length} steps, ${result.failures.length} failures${notes} -> ${path.relative(CWD, outDir)}`);
  }
  return results;
}

function tourNames(spec, flag) {
  const all = Object.keys(spec.tours);
  const names = flag === 'all' ? all : [flag || (all.includes('default') ? 'default' : all[0])];
  for (const n of names) if (!spec.tours[n]) die(2, `no tour '${n}'. Tours: ${all.join(', ') || '(none: export const tours = { default: [...] })'}`);
  return names;
}

function checkNativeInput(flags, verify = false) {
  if (!Object.hasOwn(flags, 'native-input')) return;
  if (flags['native-input'] !== 'actions') die(2, '--native-input takes actions');
  if (verify ? flags.native === 'none' : flags.target !== 'native')
    die(2, verify ? 'Remove --native none to test native actions' : '--native-input actions requires --target native');
}

commands.tour = async ({ pos, flags, sets }) => {
  checkNativeInput(flags);
  const spec = await loadSource(pos[0] || die(2, 'usage: threefold tour <scene> [--target defold|browser|native] [--native-input actions] [--tour name|all] [--visual graybox|final] [--fps n] [--viewport WxH]'), sets);
  const names = tourNames(spec, flags.tour);
  const results = await runTours(spec, names, flags);
  // an unverified tour (ok: null) is neither passed nor failed: it is reported
  const ok = results.every((r) => r.ok !== false);
  const unv = results.filter((r) => r.ok === null).map((r) => r.tour);
  if (JSON_OUT) console.log(JSON.stringify(names.length > 1 ? { ok, tours: results } : results[0], null, 1));
  else if (names.length > 1) console.log(`${ok ? 'PASSED' : 'FAILED'}: ${results.filter((r) => r.ok).length}/${results.length} tours (${results.filter((r) => r.ok === false).map((r) => r.tour).join(', ') || 'none failed'}${unv.length ? `; unverified: ${unv.join(', ')}` : ''})`);
  process.exit(ok ? 0 : 1);
};

// --- behaviour comparison: the same tours with graybox and final visuals (packages/playtest/behavior.mjs) ---

async function compareBehaviour({ pos, flags, sets }) {
  const src = pos[0] || die(2, 'usage: threefold compare <scene> --behavior [--tour name|all]');
  const runs = {};
  for (const mode of ['graybox', 'final']) {
    setVisualMode(mode);
    const spec = await loadSource(src, sets);
    if (!JSON_OUT) console.log(`${mode} visuals:`);
    runs[mode] = { spec, results: await runTours(spec, tourNames(spec, flags.tour || 'all'), { ...flags, visual: mode }, { quiet: true }) };
    if (!JSON_OUT) for (const r of runs[mode].results) console.log(`  ${r.ok ? 'passed' : 'FAILED'}  ${r.tour}${r.ok ? '' : ': ' + r.failures.map((f) => `${f.step} ${f.kind}: ${f.error}`).join('; ')}`);
  }
  const tours = runs.graybox.results.map((g, i) => {
    const f = runs.final.results[i];
    const diffs = diffBehaviour(behaviourOf(g), behaviourOf(f));
    return { tour: g.tour, graybox: g.ok ? 'passed' : 'failed', final: f.ok ? 'passed' : 'failed', equivalent: diffs.length === 0, differences: diffs, evidence: { graybox: g.output, final: f.output } };
  });
  const ok = tours.every((t) => t.graybox === 'passed' && t.final === 'passed' && t.equivalent);
  const report = { scene: runs.final.spec.id, ok, tolerance_m: POS_TOLERANCE, tours };
  const file = path.join(outputDir({ ...flags, visual: undefined }, runs.final.spec, ''), 'behavior.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(report, null, 1));
  emit(report, () => {
    for (const t of tours) console.log(`${t.equivalent && t.graybox === 'passed' && t.final === 'passed' ? 'EQUIVALENT' : 'DIFFERENT '} ${t.tour}${t.differences.length ? '\n    ' + t.differences.join('\n    ') : ''}`);
    console.log(`${ok ? 'PASSED' : 'FAILED'}: art substitution, ${tours.filter((t) => t.equivalent).length}/${tours.length} tours behave the same -> ${path.relative(CWD, file)}`);
  });
  process.exit(ok ? 0 : 1);
}

// --max: mean difference; --max-changed: share of pixels off by more than 10%
// (a small wrong region moves the latter long before the mean). Both make compare a check.
function compareLimits(flags) {
  const num = (k) => { if (flags[k] === undefined) return null; const v = Number(flags[k]); if (!Number.isFinite(v) || v < 0 || v > 1) die(2, `--${k} is a fraction between 0 and 1 (0.05 = 5%), got ${flags[k]}`); return v; };
  const max = num('max'), maxChanged = num('max-changed');
  return { max, maxChanged, bad: (x) => (max !== null && x.mean > max) || (maxChanged !== null && x.changed > maxChanged) };
}

commands.compare = async ({ pos, flags, sets }) => {
  if (flags.behavior || flags.behaviour) return compareBehaviour({ pos, flags, sets });
  const spec = await loadSource(pos[0] || die(2, 'usage: threefold compare <scene> [--views a,b|all | --tour name] [--max 0.08] [--max-changed 0.01]'), sets);
  if (flags.tour) {
    // a tour on both targets; screenshots with the same name are compared (poses
    // held by animation steps, skinned surfaces, anything a view cannot reach)
    const name = flags.tour;
    if (!spec.tours[name]) die(2, `${spec.id} has no tour '${name}' (tours: ${Object.keys(spec.tours).join(', ') || 'none'})`);
    const [b] = await runTours(spec, [name], { ...flags, target: 'browser' }, { quiet: true });
    const [d] = await runTours(spec, [name], { ...flags, target: 'defold' }, { quiet: true });
    const shots = (r) => fs.readdirSync(r.output).filter((f) => f.endsWith('.png')).map((f) => ({ view: f.replace(/\.png$/, ''), file: path.join(r.output, f) }));
    const base = outputDir(flags, spec, `compare-${name}`);
    const out = await writeReport({ dir: base, title: `${spec.id}: tour ${name}, browser vs Defold`, left: { label: 'Browser (Three.js)', files: shots(b) }, right: { label: 'Defold (native renderer)', files: shots(d) } });
    const { max, bad } = compareLimits(flags);
    const over = out.diffs.filter(bad);
    emit({ ok: !over.length, report: out.html, diffs: out.diffs, max }, () => {
      for (const x of out.diffs) console.log(`  ${x.view}: mean difference ${(x.mean * 100).toFixed(1)}%, ${(x.changed * 100).toFixed(2)}% of pixels differ by more than 10%${bad(x) ? '  OVER the limit' : ''}`);
      console.log(`wrote ${path.relative(CWD, out.html)}`);
    });
    if (over.length) process.exitCode = 1;
    return;
  }
  const r = await compileToDefold(spec, flags);
  let views = viewList(flags.views || 'all', r.summary.views);
  if (!flags.views && views.some((v) => !isAuto(v))) views = views.filter((v) => !isAuto(v)); // a scene's named views
  if (!flags['no-build']) bobBundle(); else checkStaleBuild(cacheKey(spec));
  const base = outputDir(flags, spec, '');
  const browserFiles = await captureViews('browser', spec, views, path.join(base, 'browser'));
  const defoldFiles = await captureViews('defold', spec, views, path.join(base, 'defold'));
  const out = await writeReport({ dir: base, title: `${spec.id}: browser vs Defold`, left: { label: 'Browser (Three.js)', files: browserFiles }, right: { label: 'Defold (native renderer)', files: defoldFiles }, summary: r.summary });
  const { max, bad } = compareLimits(flags);
  const over = out.diffs.filter(bad);
  emit({ ok: !over.length, report: out.html, diffs: out.diffs, max }, () => {
    for (const d of out.diffs) console.log(`  ${d.view}: mean difference ${(d.mean * 100).toFixed(1)}%, ${(d.changed * 100).toFixed(1)}% of pixels differ by more than 10%${bad(d) ? '  OVER the limit' : ''}`);
    console.log(`wrote ${path.relative(CWD, out.html)}`);
  });
  if (over.length) process.exitCode = 1;
};

// --- input recording and replay (packages/playtest/input.mjs) ---

/** Serve the built game with the bridge and the input layer (record | replay) injected. */
function servePlaytest(mode, { host, port, onRecording, dist = path.join(PREVIEW, 'dist') } = {}) {
  const dir = findIndex(dist);
  const shim = `<script>(${BRIDGE_SHIM})();(${INPUT_SHIM})(${JSON.stringify(mode)}, ${setStandardPad});` +
    (mode === 'record' ? `window.threefold_recording_sink = (r) => fetch('/__threefold/recording', { method: 'POST', body: JSON.stringify(r) }).then(() => { document.title = 'recorded'; });` : '') + `</script>`;
  return serve([['/', dir]], async (req, res) => {
    const p = new URL(req.url, 'http://x').pathname;
    if (req.method === 'GET' && (p === '/' || p === '/index.html')) {
      const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8').replace(/<head>/i, `<head>${shim}`);
      res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' }); res.end(html); return true;
    }
    if (req.method === 'POST' && p === '/__threefold/recording') {
      let body = ''; for await (const c of req) body += c;
      res.writeHead(200); res.end('ok');
      onRecording?.(JSON.parse(body));
      return true;
    }
    return false;
  }, { host, port });
}

const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '-');

commands.record = async ({ pos, flags, sets }) => {
  const spec = await loadSource(pos[0] || die(2, 'usage: threefold record <scene> [--drive tour] [--viewport WxH] [--fixed 60] [--host 0.0.0.0 --port 8080] [--output file.json]'), sets);
  const rate = Number(flags.fixed || 60);
  if (!(rate > 0 && Number.isFinite(rate))) die(2, '--fixed requires a positive frame rate');
  const r = await compileToDefold(spec, flags);
  if (!flags['no-build']) bobBundle(); else checkStaleBuild(r.key);
  let resolveRec; const got = new Promise((ok) => { resolveRec = ok; });
  const server = await servePlaytest('record', { host: flags.host, port: Number(flags.port || 0), onRecording: (x) => resolveRec(x) });
  const url = `http://${flags.host && flags.host !== '0.0.0.0' ? flags.host : '127.0.0.1'}:${server.address().port}/index.html?fixed=${rate}`;
  let browser;
  if (flags.drive) {
    // automated recording: a tour made only of real input (keys, mouse, waits)
    const steps = spec.tours[flags.drive] || die(2, `no tour '${flags.drive}'`);
    const bad = steps.filter((st) => !['input', 'wait', 'until', 'screenshot', 'assert'].some((k) => k in st));
    if (bad.length) die(2, `--drive: a recording is made of real input only; tour '${flags.drive}' also uses ${[...new Set(bad.map((b) => Object.keys(b)[0]))].join(', ')} (bridge steps are not input)`);
    browser = await launch();
    const outDir = outputDir(flags.output ? {} : flags, spec, `record-${flags.drive}${flags.viewport ? '-' + flags.viewport : ''}`);
    const t = await runTour(browser, url, steps, { target: 'defold', outDir, viewport: flags.viewportSize, log: JSON_OUT ? () => {} : (x) => console.log(x), beforeClose: async (s) => { await s.page.evaluate(() => window.threefold_stop_recording()); } });
    if (!t.ok) die(1, `the driving tour failed: ${t.failures.map((f) => f.error).join('; ')}`);
  } else if (!JSON_OUT) {
    console.log(`Recording ${spec.id} (fixed ${rate} steps/s). Open ${url}${flags.host === '0.0.0.0' ? ' (on this machine\'s address)' : ''},\nplay the game, then press F9 to stop and save. Ctrl-C aborts.`);
  }
  const rec = await got;
  await browser?.close();
  server.close();
  const project = !inside(ROOT, spec.file) || (CWD !== ROOT && inside(CWD, spec.file) && !inside(CWD, ROOT));
  const out = {
    format: RECORDING_FORMAT, version: RECORDING_VERSION, created: new Date().toISOString(),
    scene: spec.id, source: portable(path.relative(project ? CWD : ROOT, spec.file)), source_base: project ? 'project' : 'sdk',
    params: spec.params, visual: spec.visual, fingerprint: r.key,
    toolchain: toolchain(ROOT), fixed_rate: rate, bindings: 'preview/main/generated/game.input_binding', trace_every: TRACE_EVERY,
    driven_by: flags.drive ? `tour ${flags.drive}` : 'person', ...rec,
  };
  const file = flags.output ? path.resolve(CWD, flags.output) : path.join(CWD, 'recordings', `${spec.id}-${flags.drive || 'live'}-${stamp()}.json`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(out, null, 1));
  emit({ ok: true, recording: file, frames: out.frames, events: out.events.length }, () => console.log(`recorded ${out.events.length} input events over ${out.frames} frames (${(out.frames / rate).toFixed(1)} s) -> ${path.relative(CWD, file)}`));
  process.exit(0);
};

async function replayOnce(rec, { dist, offline, video } = {}) {
  const server = await servePlaytest('replay', { dist });
  const browser = await launch({ offline });
  try {
    const [w, h] = rec.viewport || [1280, 720];
    const s = await open(browser, `http://127.0.0.1:${server.address().port}/index.html?fixed=${rec.fixed_rate}`, {
      target: 'defold', width: w, height: h, video: video && path.dirname(video),
      replay: { events:rec.events, frames:rec.frames },
    });
    const res = await s.page.evaluate(() => window.threefold_result);
    if (s.errors.length) throw Object.assign(new Error(s.errors.join('\n')), { log:s.log });
    let videoFile;
    if (video) { const v = s.page.video(); await s.close(); fs.renameSync(await v.path(), video); videoFile = video; }
    return { ...res, video: videoFile };
  } finally { await browser.close(); server.close(); }
}

function readRecording(file) {
  const rec = JSON.parse(fs.readFileSync(file, 'utf8'));
  const problems = validateRecording(rec);
  if (problems.length) die(1, `${path.relative(CWD, file)}: not a usable recording:\n  ${problems.join('\n  ')}`);
  return rec;
}

/** Replay a recording against a built game (dist) and compare with what was recorded. */
async function replayAgainst(rec, { dist, offline, repeat = 1, fingerprint, video } = {}) {
  const notes = [];
  if (fingerprint && fingerprint !== rec.fingerprint) notes.push(`the content changed since the recording (fingerprint ${rec.fingerprint} -> ${fingerprint}); differences may be real changes`);
  const runs = [];
  for (let i = 0; i < repeat; i++) {
    const x = await replayOnce(rec, { dist, offline, video: i === 0 ? video : undefined });
    runs.push({ run: i + 1, frames: x.frames, dispatched: x.dispatched, ...compareReplay(rec,x), final_player: x.final_state.player?.position, late: x.late, timing: frameTiming(x.times || []), video: x.video && path.relative(ROOT, x.video), trace: x.trace });
  }
  return { ok: runs.every((x) => x.equivalent), scene: rec.scene, fixed_rate: rec.fixed_rate, events: rec.events.length, frames: rec.frames, notes, runs };
}

function printReplay(report, rec) {
  for (const n of report.notes) console.log(`note: ${n}`);
  for (const x of report.runs) {
    const end = x.final_player ? `; player ends at [${x.final_player.map((v) => v.toFixed(3)).join(', ')}]` : '';
    console.log(`${x.equivalent ? 'MATCHES ' : 'DIVERGES'} replay ${x.run}: ${x.dispatched}/${rec.events.length} events over ${x.frames} frames${end}`);
    if (x.audio.commands) console.log(`    compared ${x.audio.commands} frame-locked sound commands`);
    if (!x.audio.same_events) console.log('    mixer events differed in wall time or order (see audio in replay.json)');
    if (x.timing) console.log(`    frame time (presented, headless SwiftShader): median ${x.timing.median_ms} ms, p95 ${x.timing.p95_ms}, p99 ${x.timing.p99_ms}, max ${x.timing.max_ms}; ${x.timing.average_fps} fps; ${x.timing.hitches.length} hitches`);
    if (x.video) console.log(`    uncut take: ${x.video}`);
    if (x.late) console.log(`    ${x.late} events were due before the replay could start (the game started late); they were sent at once`);
    if (x.first_divergence) console.log(`    first divergence at frame ${x.first_divergence.frame}: ${x.first_divergence.differences.join('; ')}`);
    for (const d of x.differences) console.log(`    ${d}`);
  }
}

async function specOfRecording(rec) {
  setVisualMode(rec.visual || 'final');
  return loadSource(path.resolve(rec.source_base === 'project' ? CWD : ROOT, rec.source), Object.fromEntries(Object.entries(rec.params || {}).map(([k, v]) => [k, String(v)])));
}

commands.replay = async ({ pos, flags }) => {
  const file = path.resolve(CWD, pos[0] || die(2, 'usage: threefold replay <recording.json> [--repeat n]'));
  const rec = readRecording(file);
  const spec = await specOfRecording(rec);
  const r = await compileToDefold(spec, flags);
  if (!flags['no-build']) bobBundle(); else checkStaleBuild(r.key);
  const outFile = path.join(outputDir({}, spec, `replay-${path.basename(file, '.json')}`), 'replay.json');
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  // --video: an uncut take of the first replay (webm), as the game drew it
  const video = flags.video ? path.join(path.dirname(outFile), 'take.webm') : undefined;
  const report = { recording: path.relative(ROOT, file), created: new Date().toISOString(), ...(await replayAgainst(rec, { repeat: Number(flags.repeat || 1), fingerprint: r.key, video })) };
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, JSON.stringify(report, null, 1));
  emit(report, () => { printReplay(report, rec); console.log(`${report.ok ? 'PASSED' : 'FAILED'}: replay of ${path.relative(CWD, file)} -> ${path.relative(CWD, outFile)}`); });
  process.exit(report.ok ? 0 : 1);
};

// --- clean packaged-build verification ---

function copyDir(from, to) { fs.cpSync(from, to, { recursive: true }); }

/** Scan a bundle for paths into the developer workspace (dev-only dependencies). */
function workspaceLeaks(dir) {
  const needles = [ROOT, os.homedir()].filter((x) => x && x.length > 4);
  const out = [];
  for (const f of fs.readdirSync(dir, { recursive: true })) {
    const full = path.join(dir, f);
    if (!fs.statSync(full).isFile() || fs.statSync(full).size > 64 * 1024 * 1024) continue;
    const text = fs.readFileSync(full).toString('latin1');
    for (const n of needles) if (text.includes(n)) out.push(`${f} mentions ${n === ROOT ? 'the workspace path' : 'the home directory'}`);
  }
  return out;
}

function recordingsFor(id) {
  const dir = path.join(CWD, 'recordings');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort().map(f => path.join(dir, f)).filter(file => {
    try { return JSON.parse(fs.readFileSync(file, 'utf8')).scene === id; } catch { return false; }
  });
}

commands['verify-build'] = async ({ pos, flags, sets }) => {
  checkNativeInput(flags, true);
  const spec = await loadSource(pos[0] || die(2, 'usage: threefold verify-build <scene> [--tour all|name] [--recording file|none] [--native none|--native-input actions] [--keep]'), sets);
  const r = await compileToDefold(spec, flags);
  if (!flags['no-build']) bobBundle(); else checkStaleBuild(r.key);
  const bm = JSON.parse(fs.readFileSync(path.join(PREVIEW, 'dist/manifest.json'), 'utf8'));
  const say = JSON_OUT ? () => {} : (x) => console.log(x);
  const checks = [], unverified = [];
  const check = (name, ok, detail) => { checks.push({ check: name, status: ok ? 'passed' : 'failed', detail }); say(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`); };

  // 1. the delivered files, copied to a clean directory outside the workspace
  const clean = fs.mkdtempSync(path.join(os.tmpdir(), `threefold-clean-${spec.id}-`));
  copyDir(path.join(PREVIEW, 'dist'), path.join(clean, 'preview/dist'));
  const dist = path.join(clean, 'preview/dist');
  const integ = verifyManifest(clean, bm);
  check('resources intact in the clean copy', integ.ok, integ.ok ? `${bm.resources.length} files, SHA-256 verified` : integ.problems.slice(0, 5).map((x) => `${x.problem} ${x.path}`).join('; '));
  const leaks = workspaceLeaks(dist);
  check('no references to the developer workspace', leaks.length === 0, leaks.slice(0, 5).join('; ') || undefined);
  // 2. launched the way it is delivered: a static web server, no injected code
  //    except the test bridge, network limited to that server (offline)
  const launchCmd = `npx http-server ${path.relative(ROOT, dist) || '.'} (any static web server), then open index.html`;
  // 3. the gameplay proofs, against the clean copy
  const names = flags.tour === 'none' ? [] : tourNames(spec, flags.tour || 'all');
  const tours = names.length ? await runTours(spec, names, { ...flags, target: 'defold', output: path.join(outputDir({}, spec, 'verify-build')) }, { quiet: true, dist, offline: true, prebuilt: true }) : [];
  for (const t of tours) check(`tour ${t.tour} (offline, clean copy)`, t.ok, t.ok ? `${t.steps.length} steps` : t.failures.map((f) => f.error).join('; '));
  if (!tours.length) unverified.push('no tours ran');
  const recFiles = flags.recording === 'none' ? [] : flags.recording ? [path.resolve(CWD, flags.recording)] : recordingsFor(spec.id);
  const replays = [];
  for (const f of recFiles) {
    const rec = readRecording(f);
    if ((rec.visual || 'final') !== (spec.visual || 'final')) { unverified.push(`${path.relative(ROOT, f)}: recorded with ${rec.visual} visuals`); continue; }
    const rep = await replayAgainst(rec, { dist, offline: true, fingerprint: r.key });
    replays.push({ recording: path.relative(ROOT, f), ...rep });
    check(`replay ${path.basename(f)} (offline, clean copy)`, rep.ok, rep.ok ? `${rec.events.length} input events, ${rec.frames} frames` : rep.runs.flatMap((x) => [...x.differences, ...(x.first_divergence ? [`first divergence at frame ${x.first_divergence.frame}`] : [])]).slice(0, 4).join('; '));
  }
  if (!replays.length) unverified.push('no input recording replayed for this scene (threefold record)');
  const coverage = tourCoverage(spec.tours, tours);
  if (!coverage.persistence) unverified.push('persistence: no successful assertion after a reload in the selected tours');

  // 4. the native desktop bundle, the same way: clean copy, integrity, tours
  let native = null;
  if (flags.native === 'none' || !NATIVE_PLATFORM) unverified.push(`native desktop bundle (${NATIVE_PLATFORM ? 'skipped: --native none' : `no Defold platform for ${process.platform}-${process.arch}`})`);
  else {
    if (!flags['no-build']) bobBundle(NATIVE_PLATFORM); else checkStaleBuild(r.key, NATIVE_PLATFORM);
    const nbm = JSON.parse(fs.readFileSync(path.join(distFor(NATIVE_PLATFORM), 'manifest.json'), 'utf8'));
    const ndist = path.join(clean, path.relative(ROOT, distFor(NATIVE_PLATFORM)));
    copyDir(distFor(NATIVE_PLATFORM), ndist);
    const ninteg = verifyManifest(clean, nbm);
    check(`native ${NATIVE_PLATFORM}: resources intact in the clean copy`, ninteg.ok, ninteg.ok ? `${nbm.resources.length} files, SHA-256 verified` : ninteg.problems.slice(0, 5).map((x) => `${x.problem} ${x.path}`).join('; '));
    const nleaks = workspaceLeaks(ndist);
    check(`native ${NATIVE_PLATFORM}: no references to the developer workspace`, nleaks.length === 0, nleaks.slice(0, 5).join('; ') || undefined);
    const ntours = names.length ? await runTours(spec, names, { ...flags, target: 'native', output: path.join(outputDir({}, spec, 'verify-build')) }, { quiet: true, dist: ndist, prebuilt: true }) : [];
    for (const t of ntours) {
      if (t.ok === null) { unverified.push(`native tour ${t.tour}: ${t.unverified.join('; ')}`); continue; }
      check(`native tour ${t.tour} (clean copy)`, t.ok, t.ok ? `${t.steps.length} steps` : t.failures.map((f) => f.error).join('; '));
      if (t.unverified?.length) unverified.push(...t.unverified.map((u) => `native tour ${t.tour}: ${u}`));
    }
    if (replays.length) unverified.push('native replays: recordings run through the HTML5 event listeners only');
    unverified.push('native: the network is not blocked for the native process (the HTML5 runs are offline)');
    native = { platform: NATIVE_PLATFORM, command: nbm.command, files: nbm.resources.length, bytes: nbm.resources.reduce((a, x) => a + x.bytes, 0), launch: `open the .app in ${path.relative(ROOT, distFor(NATIVE_PLATFORM))}`, tours: ntours.map((t) => ({ tour: t.tour, ok: t.ok, unverified: t.unverified, output: path.relative(ROOT, t.output) })) };
  }
  unverified.push('console bundles (need Defold\'s licensed console SDKs)', 'text legibility and font rendering on target devices');
  // sound (sound() in threefold/authoring): verified only by tours that assert what plays or what the mixer produced
  let sounds = 0;
  try { sounds = (JSON.parse(fs.readFileSync(path.join(ROOT, 'generated', spec.id, 'scene.ir.json'), 'utf8')).audio || []).length; } catch { /* no IR: nothing to say */ }
  if (sounds && !coverage.audio) unverified.push(`audio: the scene has ${sounds} sound(s) but no selected tour successfully asserts \`sounds\` or \`audio\` levels`);
  if (!flags.keep) fs.rmSync(clean, { recursive: true, force: true });
  const ok = checks.every((c) => c.status === 'passed');
  const report = { ok, created: new Date().toISOString(), scene: spec.id, fingerprint: r.key, build: { platform: bm.platform, variant: bm.variant, command: bm.command, files: bm.resources.length, bytes: bm.resources.reduce((a, x) => a + x.bytes, 0) }, toolchain: bm.toolchain, launch: launchCmd, clean_dir: flags.keep ? clean : '(removed)', offline: true, checks, tours: tours.map((t) => ({ tour: t.tour, ok: t.ok, output: path.relative(ROOT, t.output) })), replays, native, unverified };
  const outFile = path.join(outputDir({}, spec, 'verify-build'), 'verify-build.json');
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, JSON.stringify(report, null, 1));
  emit(report, () => { for (const u of unverified) console.log(`not verified: ${u}`); console.log(`${ok ? 'PASSED' : 'FAILED'}: clean build of ${spec.id} -> ${path.relative(CWD, outFile)}`); });
  process.exit(ok ? 0 : 1);
};

// --- unified evidence report: assembled from evidence on disk;
//     missing or stale evidence is reported as such, never as a pass ---

const readJSON = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };

function tourClass(name) {
  for (const [k, re] of [['intended', /intended|default|collect_once/], ['alternative', /alternative|walk_past|repeated|input_only/], ['failure', /failure|closed|blocked|swept/], ['recovery', /recovery|reverse/], ['reset', /reset/], ['persistence', /persist/]]) if (re.test(name)) return k;
  return 'other';
}

async function evidenceFor(spec) {
  const art = outputDir({}, spec, '');
  const fp = cacheKey(spec);
  const stale = (x) => x && x.fingerprint !== fp;   // no fingerprint: freshness unknown, so stale
  const out = { revision: toolchain(ROOT).revision, dirty: toolchain(ROOT).dirty, scene: spec.id, source: path.relative(ROOT, spec.file), fingerprint: fp, created: new Date().toISOString(), toolchain: toolchain(ROOT), device: { platform: `${os.platform()}-${os.arch()}`, cpu: os.cpus()[0]?.model, renderer: 'headless Chromium, SwiftShader (software WebGL)' } };
  // structural: run now (fast, no browser)
  const compiled = compileSpec(spec);
  const eq = checkBatchEquivalence(compiled);
  const errors = compiled.diagnostics.filter((d) => d.level === 'error');
  out.structural = { status: errors.length || !eq.ok ? 'failed' : 'passed', errors: errors.length, warnings: compiled.diagnostics.filter((d) => d.level === 'warning').length, batching: eq.ok ? 'lossless' : eq.problems.slice(0, 3) };
  const cm = readJSON(path.join(ROOT, 'generated', spec.id, 'manifest.json'));
  out.resources = !cm ? 'missing' : stale(cm) ? 'stale' : verifyManifest(ROOT, cm).ok ? 'verified' : 'failed';
  // visual
  const shots = (t) => (fs.existsSync(path.join(art, t)) ? fs.readdirSync(path.join(art, t)).filter((f) => f.endsWith('.png')).map((f) => path.relative(CWD, path.join(art, t, f))) : []);
  const cmpFile = path.join(art, 'comparison.html');
  out.visual = { browser: shots('browser').length ? 'captured' : 'missing', native: shots('defold').length ? 'captured' : 'missing', comparison: fs.existsSync(cmpFile) ? path.relative(CWD, cmpFile) : 'missing', review: readJSON(path.join(art, 'review.json'))?.status || 'pending', screenshots: { browser: shots('browser'), native: shots('defold') } };
  // behaviour: latest tour results per tour (final visuals, native, default rate)
  out.behavior = {}; out.tours = {};
  for (const name of Object.keys(spec.tours)) {
    const t = readJSON(path.join(art, `tour-${name}-defold`, 'tour.json'));
    const status = !t ? 'missing' : stale(t) ? 'stale' : t.ok ? 'passed' : 'failed';
    out.tours[name] = { status, created: t?.created, evidence: t ? path.relative(CWD, path.join(art, `tour-${name}-defold`)) : undefined };
    const k = tourClass(name);
    const rank = { failed: 4, stale: 3, missing: 2, passed: 1 };
    if (!out.behavior[k] || rank[status] > rank[out.behavior[k]]) out.behavior[k] = status;
  }
  const bh = readJSON(path.join(art, 'behavior.json'));
  out.behavior.artSubstitution = !bh ? 'missing' : bh.ok ? 'passed' : 'failed';
  if (bh) out.behavior.artSubstitutionEvidence = path.relative(CWD, path.join(art, 'behavior.json'));
  // replays and performance
  const reps = fs.existsSync(art) ? fs.readdirSync(art).filter((d) => d.startsWith('replay-')).map((d) => ({ dir: d, r: readJSON(path.join(art, d, 'replay.json')) })).filter((x) => x.r) : [];
  out.replays = reps.map(({ dir, r }) => ({ recording: r.recording, status: r.ok ? 'passed' : 'failed', created: r.created, notes: r.notes, evidence: path.relative(CWD, path.join(art, dir)) }));
  const timing = reps.map(({ r }) => r.runs?.[0]?.timing).filter(Boolean)[0];
  out.performance = timing ? { medianMs: timing.median_ms, p95Ms: timing.p95_ms, p99Ms: timing.p99_ms, maxMs: timing.max_ms, averageFps: timing.average_fps, mode: 'fixed-step replay, presented frames', note: 'headless software rendering; not a performance claim for real hardware' } : 'missing';
  const vb = readJSON(path.join(art, 'verify-build', 'verify-build.json'));
  out.cleanLaunch = !vb ? 'missing' : stale(vb) ? 'stale' : vb.ok ? 'passed' : 'failed';
  if (vb) out.cleanLaunchEvidence = path.relative(CWD, path.join(art, 'verify-build', 'verify-build.json'));
  out.knownDefects = readJSON(path.join(ROOT, '.threefold', 'defects.json'))?.[spec.id] || [];
  out.unverified = [...(vb?.unverified || []), ...Object.entries(out.tours).filter(([, t]) => t.status !== 'passed').map(([n, t]) => `tour ${n}: ${t.status}`), ...(out.visual.review === 'pending' ? ['visual review: pending (look at the screenshots, then threefold evidence --reviewed)'] : []), ...(out.performance === 'missing' ? ['performance: no replay timing'] : []), ...(out.cleanLaunch !== 'passed' ? [`clean launch: ${out.cleanLaunch}`] : [])];
  return out;
}

commands.evidence = async ({ pos, flags, sets }) => {
  const spec = await loadSource(pos[0] || die(2, 'usage: threefold evidence <scene> [--reviewed "note"]'), sets);
  const art = outputDir({}, spec, '');
  if (flags.reviewed) { fs.mkdirSync(art, { recursive: true }); fs.writeFileSync(path.join(art, 'review.json'), JSON.stringify({ status: 'reviewed', note: flags.reviewed === true ? '' : String(flags.reviewed), at: new Date().toISOString() }, null, 1)); }
  const ev = await evidenceFor(spec);
  const outFile = path.join(art, 'evidence.json');
  fs.mkdirSync(art, { recursive: true });
  fs.writeFileSync(outFile, JSON.stringify(ev, null, 1));
  emit(ev, () => {
    console.log(`structural: ${ev.structural.status}; resources: ${ev.resources}; visual: browser ${ev.visual.browser}, native ${ev.visual.native}, review ${ev.visual.review}`);
    console.log(`behavior: ${Object.entries(ev.behavior).filter(([k]) => !k.endsWith('Evidence')).map(([k, v]) => `${k} ${v}`).join(', ')}`);
    console.log(`performance: ${typeof ev.performance === 'string' ? ev.performance : `median ${ev.performance.medianMs} ms, p95 ${ev.performance.p95Ms} ms, max ${ev.performance.maxMs} ms (${ev.performance.note})`}; clean launch: ${ev.cleanLaunch}`);
    for (const u of ev.unverified) console.log(`not verified: ${u}`);
    console.log(`wrote ${path.relative(CWD, outFile)}`);
  });
  const allPass = ev.structural.status === 'passed' && !Object.entries(ev.behavior).some(([k, v]) => !k.endsWith('Evidence') && v !== 'passed') && ev.cleanLaunch === 'passed';
  process.exit(allPass ? 0 : 1);
};

// --- recoverable checkpoints ---

const CHECKPOINTS = path.join(ROOT, '.threefold', 'checkpoints');
const SOURCE_DIRS = ['packages', 'starters', 'scenes', 'assets', 'tests', 'preview/threefold', 'preview/main', 'preview/input', 'main', 'bin', 'docs', 'recordings'];

function git(args, opts = {}) { const r = spawnSync('git', args, { cwd: ROOT, encoding: opts.encoding ?? 'utf8', maxBuffer: 256 * 1024 * 1024 }); return r.status === 0 ? r.stdout : null; }

/** The exact source state: revision + working-tree patch + untracked source files. */
function snapshotSource(dir) {
  const rev = git(['rev-parse', 'HEAD'])?.trim() || null;
  const patch = git(['diff', 'HEAD', '--binary'], { encoding: 'buffer' });
  if (patch?.length) fs.writeFileSync(path.join(dir, 'worktree.patch'), patch);
  const untracked = (git(['ls-files', '--others', '--exclude-standard']) || '').split('\n').filter((f) => f && SOURCE_DIRS.some((d) => f === d || f.startsWith(d + '/')) || ['AGENTS.md', 'package.json', 'package-lock.json'].includes(f));
  for (const f of untracked) { const to = path.join(dir, 'untracked', f); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(path.join(ROOT, f), to); }
  return { revision: rev, dirty: !!patch?.length || untracked.length > 0, patch: patch?.length ? 'worktree.patch' : null, untracked, diffstat: (git(['diff', 'HEAD', '--shortstat']) || '').trim() };
}

function nextMd(cp, prevNext) {
  const ev = cp.evidence, L = [];
  const ok = (v) => v === 'passed';
  const passedTours = Object.entries(ev.tours || {}).filter(([, t]) => ok(t.status));
  L.push(`# NEXT`, '', `Written by \`threefold checkpoint save\` at ${cp.created}. Regenerated on every save; edit the`, `experiment with \`--next\` and \`--accept\`, not here.`, '');
  L.push(`## State`, '');
  L.push(`- **Revision:** ${cp.source.revision}${cp.source.dirty ? ` plus uncommitted changes (${cp.source.diffstat || 'untracked files only'}); the checkpoint keeps the patch and untracked files` : ''}`);
  L.push(`- **Scene:** \`${cp.scene}\` (\`${cp.source_file}\`)${cp.description ? `: ${cp.description}` : ''}`);
  L.push(`- **Content fingerprint:** \`${cp.fingerprint}\`, ${cp.visual || 'final'} visuals`);
  L.push(`- **Last working build:** \`.threefold/checkpoints/latest/preview/dist\` (${cp.build.platform}, ${cp.build.files} files, verified by SHA-256); the one before is in \`previous/\``);
  L.push(`- **Verified launch:** \`${cp.launch}\``);
  L.push(`- **Controls:** WASD or arrows to move, mouse to look, E or click to use, F flashlight, Shift to run`);
  L.push('', `## Evidence`, '');
  L.push(`- **Structural:** ${ev.structural.status} (${ev.structural.errors} errors, ${ev.structural.warnings} warnings; batching ${typeof ev.structural.batching === 'string' ? ev.structural.batching : 'NOT lossless'})`);
  L.push(`- **Tours passed:** ${passedTours.map(([n]) => n).join(', ') || 'none'}`);
  for (const [n, t] of Object.entries(ev.tours || {})) if (!ok(t.status)) L.push(`- **Tour ${n}:** ${t.status}`);
  L.push(`- **Art substitution:** ${ev.behavior.artSubstitution}; **clean launch:** ${ev.cleanLaunch}; **visual review:** ${ev.visual.review}`);
  if (typeof ev.performance === 'object') L.push(`- **Frame time:** median ${ev.performance.medianMs} ms, p95 ${ev.performance.p95Ms} ms, max ${ev.performance.maxMs} ms (${ev.performance.note})`);
  L.push(`- **Evidence:** \`.threefold/checkpoints/latest/evidence.json\`, screenshots and tour results under \`.threefold/checkpoints/latest/evidence/\``);
  if (ev.knownDefects.length) { L.push('', '## Known defects', ''); for (const d of ev.knownDefects) L.push(`- ${typeof d === 'string' ? d : JSON.stringify(d)}`); }
  L.push('', '## Not verified', ''); for (const u of ev.unverified) L.push(`- ${u}`); if (!ev.unverified.length) L.push('- (nothing listed)');
  L.push('', '## Before changing anything', '', 'Repeat the shortest meaningful test against this checkpoint:', '', '```bash', 'bin/threefold checkpoint verify', '```');
  const next = cp.next || prevNext;
  L.push('', '## Next experiment', '', next?.experiment ? `- **Experiment:** ${next.experiment}` : '- **Experiment:** (not set: `threefold checkpoint save <scene> --next "..." --accept "..."`)');
  if (next?.accept) L.push(`- **Acceptance:** ${next.accept}`);
  return L.join('\n') + '\n';
}

commands.checkpoint = async ({ pos, flags, sets }) => {
  const sub = pos[0];
  const usage = 'usage: threefold checkpoint save <scene> [--next "experiment" --accept "criteria"] [--unverified] | verify [latest|previous] | compare | restore [latest|previous] [--to dir]';
  const cpDir = (name) => { const d = path.join(CHECKPOINTS, name || 'latest'); if (!['latest', 'previous'].includes(name || 'latest') || !fs.existsSync(path.join(d, 'checkpoint.json'))) die(1, `no checkpoint '${name || 'latest'}' in .threefold/checkpoints`); return d; };
  if (sub === 'save') {
    const spec = await loadSource(pos[1] || die(2, usage), sets);
    const fp = cacheKey(spec);
    const bm = readJSON(path.join(PREVIEW, 'dist/manifest.json'));
    if (!bm || bm.scene !== spec.id || bm.fingerprint !== fp) die(1, `the build in preview/dist is not of ${spec.id} as it is now; run threefold verify-build ${pos[1]} first`);
    const integ = verifyManifest(ROOT, bm);
    if (!integ.ok) die(1, `the build in preview/dist is damaged: ${integ.problems.slice(0, 3).map((x) => `${x.problem} ${x.path}`).join('; ')}`);
    const ev = await evidenceFor(spec);
    if (ev.cleanLaunch !== 'passed' && !flags.unverified) die(1, `no passing clean-build verification for this build (clean launch: ${ev.cleanLaunch}); run threefold verify-build ${pos[1]}, or pass --unverified to keep an unverified checkpoint`);
    const prev = readJSON(path.join(CHECKPOINTS, 'latest', 'checkpoint.json'));
    const tmp = path.join(CHECKPOINTS, `.new-${process.pid}`);
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.mkdirSync(path.join(tmp, 'evidence'), { recursive: true });
    copyDir(path.join(PREVIEW, 'dist'), path.join(tmp, 'preview/dist'));
    const source = snapshotSource(tmp);
    const recs = recordingsFor(spec.id);
    for (const f of recs) { fs.mkdirSync(path.join(tmp, 'recordings'), { recursive: true }); fs.copyFileSync(f, path.join(tmp, 'recordings', path.basename(f))); }
    const art = outputDir({}, spec, '');
    for (const [n, t] of Object.entries(ev.tours)) if (t.evidence) copyDir(path.join(CWD, t.evidence), path.join(tmp, 'evidence', `tour-${n}`));
    if (fs.existsSync(path.join(art, 'defold'))) copyDir(path.join(art, 'defold'), path.join(tmp, 'evidence', 'screenshots'));
    for (const f of ['behavior.json', 'verify-build/verify-build.json', 'comparison.html']) if (fs.existsSync(path.join(art, f))) fs.copyFileSync(path.join(art, f), path.join(tmp, 'evidence', path.basename(f)));
    const cp = {
      checkpoint_version: 1, created: new Date().toISOString(), scene: spec.id, source_file: path.relative(ROOT, spec.file), description: spec.description, params: spec.params, visual: spec.visual || 'final', fingerprint: fp,
      verified: ev.cleanLaunch === 'passed', source, toolchain: bm.toolchain,
      build: { platform: bm.platform, variant: bm.variant, command: bm.command, files: bm.resources.length, bytes: bm.resources.reduce((a, x) => a + x.bytes, 0), manifest: 'preview/dist/manifest.json' },
      launch: 'bin/threefold checkpoint restore latest   # then serve the restored build/ with any static web server and open index.html',
      tours: spec.tours, recordings: recs.map((f) => `recordings/${path.basename(f)}`), evidence: ev,
      next: flags.next ? { experiment: String(flags.next), accept: flags.accept ? String(flags.accept) : undefined } : prev?.next,
    };
    fs.writeFileSync(path.join(tmp, 'checkpoint.json'), JSON.stringify(cp, null, 1));
    fs.writeFileSync(path.join(tmp, 'evidence.json'), JSON.stringify(ev, null, 1));
    // promote atomically: latest -> previous, new -> latest
    fs.rmSync(path.join(CHECKPOINTS, 'previous'), { recursive: true, force: true });
    if (fs.existsSync(path.join(CHECKPOINTS, 'latest'))) fs.renameSync(path.join(CHECKPOINTS, 'latest'), path.join(CHECKPOINTS, 'previous'));
    fs.renameSync(tmp, path.join(CHECKPOINTS, 'latest'));
    fs.writeFileSync(path.join(ROOT, '.threefold', 'NEXT.md'), nextMd(cp, prev?.next));
    emit({ ok: true, checkpoint: '.threefold/checkpoints/latest', verified: cp.verified, scene: spec.id }, () => console.log(`saved checkpoint of ${spec.id} (${cp.verified ? 'verified' : 'UNVERIFIED'} build, revision ${(source.revision || '?').slice(0, 10)}${source.dirty ? ' + uncommitted changes' : ''}) -> .threefold/checkpoints/latest; wrote .threefold/NEXT.md${prev ? '; the previous checkpoint is now previous/' : ''}`));
    process.exit(0);
  }
  if (sub === 'verify') {
    // the shortest meaningful test, against the checkpoint's own build
    const dir = cpDir(pos[1]);
    const cp = readJSON(path.join(dir, 'checkpoint.json'));
    const bm = readJSON(path.join(dir, 'preview/dist/manifest.json'));
    const integ = verifyManifest(dir, bm);
    const say = JSON_OUT ? () => {} : (x) => console.log(x);
    say(`${integ.ok ? 'ok  ' : 'FAIL'} build intact (${bm.resources.length} files)${integ.ok ? '' : ': ' + integ.problems.slice(0, 3).map((x) => `${x.problem} ${x.path}`).join('; ')}`);
    const results = { build: integ.ok };
    const dist = path.join(dir, 'preview/dist');
    if (integ.ok && cp.recordings.length) {
      const rec = readRecording(path.join(dir, cp.recordings[0]));
      const rep = await replayAgainst(rec, { dist, offline: true });
      results.replay = rep.ok;
      say(`${rep.ok ? 'ok  ' : 'FAIL'} replay ${path.basename(cp.recordings[0])} (${rec.events.length} input events)`);
      if (!JSON_OUT && !rep.ok) printReplay(rep, rec);
    } else if (integ.ok) {
      const [name] = Object.entries(cp.tours || {}).filter(([, st]) => st.some((x) => 'assert' in x)).sort((a, b) => a[1].length - b[1].length)[0] || [];
      if (!name) say('no recording or asserting tour in the checkpoint: nothing to repeat');
      else {
        const t = await withTarget('defold', null, (browser, base) => runTour(browser, base, cp.tours[name], { target: 'defold', outDir: path.join(ROOT, 'artifacts', cp.scene, `checkpoint-verify-${name}`) }), { dist, offline: true });
        results.tour = t.ok;
        say(`${t.ok ? 'ok  ' : 'FAIL'} tour ${name} (${t.steps.length} steps)${t.ok ? '' : ': ' + t.failures.map((f) => f.error).join('; ')}`);
      }
    }
    const ok = Object.values(results).every(Boolean);
    emit({ ok, checkpoint: path.relative(ROOT, dir), ...results }, () => console.log(`${ok ? 'PASSED' : 'FAILED'}: checkpoint ${path.basename(dir)} of ${cp.scene} (${cp.created})`));
    process.exit(ok ? 0 : 1);
  }
  if (sub === 'compare') {
    const a = readJSON(path.join(cpDir('previous'), 'checkpoint.json')), b = readJSON(path.join(cpDir('latest'), 'checkpoint.json'));
    const diffs = [];
    const cmp = (label, x, y) => { if (JSON.stringify(x) !== JSON.stringify(y)) diffs.push({ what: label, previous: x, latest: y }); };
    cmp('scene', a.scene, b.scene); cmp('revision', a.source.revision, b.source.revision); cmp('uncommitted changes', a.source.diffstat, b.source.diffstat);
    cmp('fingerprint', a.fingerprint, b.fingerprint); cmp('verified', a.verified, b.verified);
    for (const k of new Set([...Object.keys(a.toolchain || {}), ...Object.keys(b.toolchain || {})])) if (!['revision', 'dirty'].includes(k)) cmp(`toolchain.${k}`, a.toolchain?.[k], b.toolchain?.[k]);
    cmp('build bytes', a.build.bytes, b.build.bytes);
    for (const k of new Set([...Object.keys(a.evidence.behavior), ...Object.keys(b.evidence.behavior)])) if (!k.endsWith('Evidence')) cmp(`behavior.${k}`, a.evidence.behavior[k], b.evidence.behavior[k]);
    for (const k of new Set([...Object.keys(a.evidence.tours), ...Object.keys(b.evidence.tours)])) cmp(`tour ${k}`, a.evidence.tours[k]?.status, b.evidence.tours[k]?.status);
    cmp('clean launch', a.evidence.cleanLaunch, b.evidence.cleanLaunch);
    const pa = a.evidence.performance, pb = b.evidence.performance;
    if (typeof pa === 'object' && typeof pb === 'object') cmp('frame time median/p95 ms', [pa.medianMs, pa.p95Ms], [pb.medianMs, pb.p95Ms]);
    emit({ previous: a.created, latest: b.created, differences: diffs }, () => {
      console.log(`previous ${a.created} (${a.scene}) -> latest ${b.created} (${b.scene})`);
      for (const d of diffs) console.log(`  ${d.what}: ${JSON.stringify(d.previous)} -> ${JSON.stringify(d.latest)}`);
      if (!diffs.length) console.log('  no differences');
    });
    process.exit(0);
  }
  if (sub === 'restore') {
    // non-destructive: never touches the working tree or preview/
    const dir = cpDir(pos[1]);
    const cp = readJSON(path.join(dir, 'checkpoint.json'));
    const to = flags.to ? path.resolve(CWD, flags.to) : path.join(ROOT, '.threefold', 'restored', `${path.basename(dir)}-${cp.scene}-${stamp()}`);
    if (fs.existsSync(to) && fs.readdirSync(to).length) die(1, `${to} exists and is not empty; restore never overwrites`);
    fs.mkdirSync(to, { recursive: true });
    copyDir(path.join(dir, 'preview/dist'), path.join(to, 'build'));
    for (const f of ['worktree.patch', 'checkpoint.json']) if (fs.existsSync(path.join(dir, f))) fs.copyFileSync(path.join(dir, f), path.join(to, f));
    if (fs.existsSync(path.join(dir, 'untracked'))) copyDir(path.join(dir, 'untracked'), path.join(to, 'untracked'));
    if (fs.existsSync(path.join(dir, 'recordings'))) copyDir(path.join(dir, 'recordings'), path.join(to, 'recordings'));
    const rel = path.relative(ROOT, to);
    const steps = [
      `The build: serve ${rel}/build with any static web server and open index.html (or: bin/threefold checkpoint verify ${path.basename(dir)}).`,
      `The source, in a separate worktree (your working tree is untouched):`,
      `  git worktree add ../threefold-${path.basename(dir)} ${cp.source.revision}`,
      cp.source.patch ? `  git -C ../threefold-${path.basename(dir)} apply --binary ${path.join(to, 'worktree.patch')}` : null,
      cp.source.untracked.length ? `  cp -R ${path.join(to, 'untracked')}/. ../threefold-${path.basename(dir)}/` : null,
    ].filter(Boolean);
    fs.writeFileSync(path.join(to, 'RESTORE.md'), `# Restored checkpoint: ${cp.scene}, ${cp.created}\n\n${steps.join('\n')}\n`);
    emit({ ok: true, restored: to, steps }, () => { console.log(`restored ${path.basename(dir)} -> ${path.relative(CWD, to)}`); for (const x of steps) console.log(x); });
    process.exit(0);
  }
  die(2, usage);
};

commands['verify-geometry'] = async ({ pos, flags, sets }) => {
  // batching is lossless: an independent oracle compares world-space triangle
  // corners (position, normal, UV, colour, material, winding) before and after,
  // then checks the Defold .buffer files decode back to the batches
  const spec = await loadSource(pos[0] || die(2, 'usage: threefold verify-geometry <source>'), sets);
  const compiled = compileSpec(spec);
  const eq = checkBatchEquivalence(compiled);
  const r = await compileToDefold(spec, flags);
  const written = JSON.parse(fs.readFileSync(path.join(PREVIEW, 'main/generated/sources.json'), 'utf8')).batches;
  const buf = checkBuffers(compiled, PREVIEW, (b) => !!written[b.id]?.uv_swap);
  const ok = eq.ok && buf.ok;
  emit({ ok, scene: spec.id, batches: compiled.batches.length, triangles: eq.triangles, equivalence: eq, buffers: buf, cached: r.cached }, () => {
    console.log(`${eq.ok ? 'ok    ' : 'FAILED'} batching: ${eq.triangles} triangles in ${compiled.batches.length} batches match the source`);
    for (const p of eq.problems) console.log(`         ${p}`);
    console.log(`${buf.ok ? 'ok    ' : 'FAILED'} buffers: ${buf.buffers} .buffer and ${buf.models} shared .glb files decode to the batches`);
    for (const p of buf.problems.slice(0, 10)) console.log(`         ${p}`);
  });
  process.exit(ok ? 0 : 1);
};

commands['verify-resources'] = async ({ pos, flags, sets }) => {
  // the compiled resources of a scene (default: the one compiled last), and the last build
  let file;
  if (pos[0]) { const spec = await loadSource(pos[0], sets); file = path.join(ROOT, 'generated', spec.id, 'manifest.json'); }
  else { let cur = {}; try { cur = JSON.parse(fs.readFileSync(path.join(PREVIEW, 'main/generated/current.json'), 'utf8')); } catch { die(1, 'nothing compiled yet'); } file = path.join(ROOT, 'generated', cur.scene, 'manifest.json'); }
  const checks = [];
  for (const f of [file, ...(flags.build !== 'false' ? [path.join(PREVIEW, 'dist/manifest.json')] : [])]) {
    if (!fs.existsSync(f)) { checks.push({ manifest: path.relative(ROOT, f), ok: false, problems: [{ path: path.relative(ROOT, f), problem: 'missing', detail: 'no manifest (compile/build first)' }] }); continue; }
    const m = JSON.parse(fs.readFileSync(f, 'utf8'));
    const v = verifyManifest(ROOT, m);
    checks.push({ manifest: path.relative(ROOT, f), scene: m.scene, kind: m.kind || 'compile', fingerprint: m.fingerprint, resources: m.resources.length, ...v });
  }
  // the build must be of the compiled resources it claims
  const [c, b] = checks;
  if (b && c.fingerprint && b.fingerprint && c.fingerprint !== b.fingerprint) { b.ok = false; b.problems.push({ path: 'preview/dist', problem: 'mismatched', detail: `built from ${b.fingerprint}, compiled resources are ${c.fingerprint} (rebuild)` }); }
  const ok = checks.every((x) => x.ok);
  emit({ ok, checks }, () => {
    for (const x of checks) {
      console.log(`${x.ok ? 'ok    ' : 'FAILED'} ${x.manifest}${x.resources !== undefined ? ` (${x.resources} resources, ${x.kind} of ${x.scene})` : ''}`);
      for (const p of x.problems.slice(0, 20)) console.log(`         ${p.problem.padEnd(10)} ${p.path}${p.detail ? `  ${p.detail}` : ''}`);
      if (x.problems.length > 20) console.log(`         ... ${x.problems.length - 20} more`);
    }
  });
  process.exit(ok ? 0 : 1);
};

commands.normalize = async ({ pos, flags }) => {
  // glTF/GLB input: validate a model file and write a normalised
  // copy (uniform scale + pivot) without touching the original.
  const file = pos[0] || die(2, 'usage: threefold normalize <file.glb|file.gltf> [--width meters] [--pivot origin|center|bottom-center|top-center] [--out file]');
  const abs = path.resolve(CWD, file);
  if (!fs.existsSync(abs)) die(2, `${file}: no such file`);
  if (!/\.(glb|gltf)$/i.test(abs)) die(2, `${file}: normalize accepts .glb or .gltf (scenes and sources go through validate/compile)`);
  const { loadGLTF } = await import('../authoring/gltf.mjs');
  const { splitGLB, packGLB, analyzeGLB, normalizeGLB } = await import('../scene/glb.mjs');
  const buf = fs.readFileSync(abs);
  let json, bin;
  try {
    if (/\.gltf$/i.test(abs)) {
      const { gltfToGlb } = await import('../authoring/gltf.mjs');
      const packed = gltfToGlb(buf, path.dirname(abs), fs);
      ({ json, bin } = splitGLB(packed));
    } else ({ json, bin } = splitGLB(buf));
  } catch (e) { die(1, e.message); }
  let gltf;
  try { gltf = await loadGLTF(new URL(`file://${abs}`)); } catch (e) { die(1, e.message); }
  const report = analyzeGLB(json, gltf.scene);
  const out = { file: path.relative(CWD, abs), sha256: crypto.createHash('sha256').update(buf).digest('hex'), ...report };
  const width = flags.width !== undefined ? Number(flags.width) : undefined;
  if (flags.width !== undefined && !(width > 0)) die(2, `--width must be positive, got ${flags.width}`);
  if (width !== undefined || (flags.pivot && flags.pivot !== 'origin')) {
    try {
      const r = normalizeGLB(json, bin, { width, pivot: flags.pivot || 'bottom-center' }, report.bounds);
      const outFile = flags.out ? path.resolve(CWD, flags.out) : abs.replace(/\.(glb|gltf)$/i, '.normalized.glb');
      fs.writeFileSync(outFile, r.buffer);
      const rel = path.relative(CWD, outFile);
      out.normalized = { out: rel.startsWith('..') ? outFile : rel, scale: +r.scale.toFixed(6), pivot: r.pivot, translation: r.translation.map((v) => +v.toFixed(6)) };
    } catch (e) { die(1, e.message); }
  }
  emit(out, () => {
    console.log(`${path.relative(CWD, abs)}  (${report.generator}, glTF ${report.version ?? '?'})`);
    console.log(`  hierarchy: ${report.stats.nodes} nodes, depth ${report.stats.maxDepth}, ${report.stats.meshes} meshes, ${report.stats.skinnedMeshes} skinned, ${report.stats.animations} clips`);
    console.log(`  complexity: ${report.stats.triangles} triangles, ${report.stats.vertices} vertices, ${report.stats.materials} materials, ${report.stats.morphTargets} morph targets`);
    console.log(`  materials: ${report.stats.doubleSided} double-sided, ${report.stats.blendMaterials} blended`);
    console.log(`  textures: ${report.stats.images} images (${report.stats.externalImages} external)`);
    console.log(`  bounds: ${report.bounds.size.join(' x ')} m, origin at ${report.bounds.center.join(', ')} (center)`);
    console.log(`  units: ${report.units}`);
    console.log(`  collision: ${report.collisionFit}`);
    for (const w of report.warnings) console.log(`  warning: ${w}`);
    if (out.normalized) console.log(`  normalised: scale ${out.normalized.scale}, pivot ${out.normalized.pivot} -> ${out.normalized.out}`);
  });
  process.exit(0);
};

commands.preview = async ({ pos, sets, flags }) => {
  const spec = await loadSource(pos[0] || die(2, 'usage: threefold preview <scene>'), sets);
  const server = await startPreviewServer({ root: SDK, source: spec.file, sets: spec.params, port: Number(flags.port || 0) });
  console.log(`ThreeFold preview of ${spec.id}: http://127.0.0.1:${server.address().port}/  (edit the source and reload; Ctrl-C to stop)`);
};

commands.studio = async ({ pos, flags, sets }) => {
  let selected = pos[0] || 'gen.deck';
  // The film player has its own catalog. It also works from a fresh checkout
  // before the optional local import, so opening it never loads scene assets.
  let query = '';
  if (selected === 'silverscreen') {
    const { film, time } = typedParams({
      film: { type: 'string', default: 'frost' },
      time: { type: 'number', default: 3, min: 0, max: 30 },
    }, sets);
    if (!/^[a-z0-9_-]+$/.test(film)) die(2, 'Expected a Silverscreen film id.');
    query = '?' + new URLSearchParams({ silverscreen: film, t: String(time) });
    selected = 'gen.landscape';
  }
  if (Object.hasOwn(generators, selected)) selected = 'gen.' + selected;
  if (Object.hasOwn(quickstarts, selected)) selected = 'starter.' + selected;
  const custom = !builtInSource(selected);
  const spec = query ? { file: builtInSource(selected), params: {} } : await loadSource(selected, sets);
  // Serve a custom project by itself, with exactly the same file roots as
  // preview. No file paths can be chosen by the web client.
  const entries = custom ? [{
    id: 'project', name: spec.id, file: spec.file, sourceId: pos[0],
    schema: (await import(pathToFileURL(spec.file).href)).params || {},
  }] : await studioEntries();
  if (custom) selected = 'project';
  const studio = { selected, entries, initial: spec.params };
  const server = await startPreviewServer({ root: SDK, source: spec.file, studio, port: Number(flags.port || 0) });
  const url = 'http://127.0.0.1:' + server.address().port + '/studio' + query;
  emit({ ok: true, url }, () => console.log('ThreeFold Studio at ' + url + ' (Ctrl-C to stop)'));
};

commands.play = async ({ pos, flags, sets }) => {
  const spec = await loadSource(pos[0] || die(2, 'usage: threefold play <scene> [--host h] [--port n]'), sets);
  await compileToDefold(spec, flags);
  const { dist } = bobBundle();
  const host = flags.host || '127.0.0.1';
  const server = await serve([['/', findIndex(dist)]], undefined, { host, port: Number(flags.port || 0) });
  const url = `http://${host}:${server.address().port}/index.html`;
  emit({ ok: true, url }, () => console.log(`Play ${spec.id} at ${url} (Ctrl-C stops the server)`));
};

commands.list = async ({ pos }) => {
  if (pos[0] === 'generators') {
    const entries = Object.entries(generators).map(([key, value]) => ({ id: 'gen.' + key, ...value }));
    return emit({ ok: true, generators: entries }, () => {
      for (const entry of entries) console.log(entry.id.padEnd(22) + entry.name + ' (' + (quickstarts[entry.starter]?.title ?? 'Standalone') + ')');
    });
  }
  if (pos[0] === 'quickstarts') {
    const entries = Object.entries(quickstarts).map(([id, { title, controls, keyboard, touch, controller }]) => ({ id, title, controls, keyboard, touch, controller }));
    return emit({ ok: true, quickstarts: entries }, () => {
      for (const { id, title } of entries) console.log(id.padEnd(16) + title + (id === 'bellwether' ? ' (default)' : ''));
    });
  }
  if ((pos[0] || 'assets') !== 'assets') die(2, 'usage: threefold list assets|quickstarts|generators');
  const assets = await listAssets(SDK);
  emit({ ok: true, assets: assets.map((a) => ({ id: a.id, description: a.description, file: path.relative(SDK, a.file) })) }, () => {
    for (const a of assets) console.log(`${a.id.padEnd(26)} ${a.description}`);
    if (!assets.length) console.log('no assets (put constructors in assets/, see AGENTS.md)');
  });
};

commands.describe = async ({ pos }) => {
  const id = pos[0] || die(2, 'usage: threefold describe <asset-id>');
  const a = await findAsset(SDK, id) || die(1, `unknown asset '${id}'. Run threefold list assets.`);
  emit({ name: a.id, description: a.description, file: path.relative(SDK, a.file), parameters: a.params }, () => {
    console.log(`${a.id}: ${a.description}\n  file: ${path.relative(CWD, a.file)}\nparameters:`);
    for (const [k, p] of Object.entries(a.params)) {
      const lim = [p.min !== undefined ? `min ${p.min}` : '', p.max !== undefined ? `max ${p.max}` : '', p.values ? `one of ${p.values.join('|')}` : ''].filter(Boolean).join(', ');
      console.log(`  ${k.padEnd(16)} ${String(p.type).padEnd(8)} default ${JSON.stringify(p.default)}${lim ? ` (${lim})` : ''}  ${p.description || ''}`);
    }
  });
};

commands.init = async ({ pos, flags, sets }) => {
  const choice = Object.hasOwn(flags, 'quickstart') ? flags.quickstart : 'bellwether';
  if (!Object.hasOwn(quickstarts, choice)) die(2, 'choose --quickstart ' + Object.keys(quickstarts).join('|'));
  const starter = quickstarts[choice];
  const custom = Object.keys(sets).length > 0;
  let defaults;
  if (custom) {
    const file = builtInSource('starter.' + choice);
    const schema = file ? (await import(pathToFileURL(file).href)).params : {};
    const values = typedParams(schema, sets);
    defaults = Object.fromEntries(Object.keys(sets).map(k => [k, values[k]]));
  }
  const dirArg = pos[0] || '.';
  const targetDir = path.resolve(CWD, dirArg);
  const name = path.basename(targetDir).toLowerCase().replace(/[^a-z0-9-_]/g, '-') || 'my-threefold-game';
  const mainScene = path.join(targetDir, 'scenes/main.js');
  if (fs.existsSync(mainScene) && !flags.force) {
    die(1, `${path.relative(CWD, mainScene) || 'scenes/main.js'} already exists (pass --force to overwrite)`);
  }

  const pending = new Map();
  const write = (rel, content) => {
    const full = path.join(targetDir, rel);
    if (fs.existsSync(full) && !flags.force) die(1, rel + ' already exists (pass --force to overwrite)');
    pending.set(full, content);
    return rel;
  };

  const created = [];
  created.push(write('threefold.config.ts', `export default { title: ${JSON.stringify(starter.title)}, scene: 'scenes/main.js' }\n`));
  created.push(write('package.json', JSON.stringify({
    name,
    version: '0.1.0',
    private: true,
    type: 'module',
    scripts: {
      doctor: 'threefold doctor',
      build: 'threefold build',
      validate: 'threefold validate scenes/main.js',
      render: 'threefold render scenes/main.js --views ' + starter.view,
      play: 'threefold play scenes/main.js',
      tour: 'threefold tour scenes/main.js --tour all',
      compare: 'threefold compare scenes/main.js --views ' + starter.view,
      preview: 'threefold preview scenes/main.js',
      studio: 'threefold studio scenes/main.js',
    },
    dependencies: {
      three: '0.187.0',
      threefold: manifest.threefoldDistribution ?? `file:${SDK}`,
    },
  }, null, 2) + '\n'));

  if (choice !== 'room') {
    const entry = builtInSource('starter.' + choice);
    const source = path.dirname(entry);
    const soundDir = 'sounds/' + choice;
    const audio = fs.existsSync(path.join(source, soundDir))
      ? fs.readdirSync(path.join(source, soundDir)).filter(f => /\.(ogg|wav|md)$/i.test(f)).sort().map(f => soundDir + '/' + f)
      : [];
    for (const file of [path.basename(entry), 'lib/soundtrack.js', ...starter.files, ...audio]) {
      const dest = file === path.basename(entry) ? (custom ? 'starter.js' : 'main.js') : file;
      created.push(write('scenes/' + dest, fs.readFileSync(path.join(source, file))));
    }
    if (custom) {
      created.push(write('scenes/main.js', `// Studio recipe. Edit the values here or override them with --set.
import build, { params as schema } from './starter.js';
export * from './starter.js';

const recipe = ${JSON.stringify(defaults, null, 2)};
export const params = Object.fromEntries(Object.entries(schema).map(([key, field]) =>
  [key, { ...field, default: recipe[key] ?? field.default }]));
export default function main(options = {}) {
  return build({ ...recipe, ...options });
}
`));
    }
  } else {
  created.push(write('scenes/main.js', `import * as THREE from 'three';
import { builder } from 'threefold/authoring';

export const id = 'main';
export const player = {
  spawn: { position: [0, 0.01, 2.2], yaw: 0 },
  fov: 70,
};

export const views = {
  overview: { eye: [2.4, 2.1, 3.0], target: [0, 0.7, -0.3], fov: 45 },
  desk: { eye: [0.9, 1.35, 1.4], target: [0, 0.85, -0.4], fov: 45 },
};

export default function main() {
  const b = builder();
  const floorMat = new THREE.MeshStandardMaterial({ color: 0x7c746b, roughness: 0.88 });
  const wallMat = new THREE.MeshStandardMaterial({ color: 0xd8d2c5, roughness: 0.9 });
  const woodMat = new THREE.MeshStandardMaterial({ color: 0xa67c52, roughness: 0.72 });
  const metalMat = new THREE.MeshStandardMaterial({ color: 0x3a3f47, roughness: 0.35, metalness: 0.8 });
  const shadeMat = new THREE.MeshStandardMaterial({ color: 0xf4e8c1, roughness: 0.5, emissive: 0xffe4a0, emissiveIntensity: 0.4 });

  // Room floor and back wall
  b.floor(floorMat, [-3, -2.5, 3, 3], 0, 0.1);
  b.wall(wallMat, [-3, -2.5], [3, -2.5], 2.8, 0.16);
  b.wall(wallMat, [-3, -2.5], [-3, 3], 2.8, 0.16);
  b.wall(wallMat, [3, -2.5], [3, 3], 2.8, 0.16);

  // Desk
  b.group('desk', { id: 'desk', collision: { type: 'bounds' } }, () => {
    b.box(woodMat, [0, 0.76, -0.6], 1.4, 0.05, 0.7, { bevel: 0.006 });
    for (const [lx, lz] of [[-0.62, -0.88], [0.62, -0.88], [-0.62, -0.32], [0.62, -0.32]]) {
      b.box(metalMat, [lx, 0.37, lz], 0.05, 0.74, 0.05, { bevel: 0.004 });
    }
  });

  // Interactive lamp driven by scripts/lamp.ts
  b.light([0, 1.28, -0.6], 0xffdfa8, 12, 6, { id: 'desk_light', dynamic: true });
  b.moving('desk_lamp', [0, 0.785, -0.6], {
    script: '../scripts/lamp.ts',
    props: { light: 'desk_light', intensity: 12 },
  }, () => {
    b.box(metalMat, [0, 0.02, 0], 0.18, 0.04, 0.18, { bevel: 0.005 });
    b.rod(metalMat, [0, 0.04, 0], [0, 0.42, 0], 0.014);
    b.box(shadeMat, [0, 0.48, 0], 0.22, 0.18, 0.22, { bevel: 0.008 });
  });

  // Interactive hinged crate on the floor
  b.group('crate', { id: 'crate', collision: { type: 'bounds' } }, () => {
    b.box(woodMat, [-1.3, 0.22, -0.6], 0.6, 0.44, 0.44, { bevel: 0.008 });
  });
  b.moving('crate_lid', [-1.3, 0.44, -0.82], {
    interaction: { type: 'hinge', axis: [1, 0, 0], angle: -95, pivot: [0, 0, 0] },
  }, () => {
    b.box(woodMat, [0, 0.02, 0.22], 0.62, 0.04, 0.46, { bevel: 0.006 });
  });

  // Sun + hemisphere fill
  const sun = new THREE.DirectionalLight(0xfff5e4, 2.2);
  sun.position.set(3.5, 6, 4.5);
  b.add(sun);
  b.add(new THREE.HemisphereLight(0xd8e6ff, 0x4b4238, 0.55));
  return b.root;
}

export const tours = {
  default: [
    { walk: [0, 0.4] },
    { look: { object: 'desk_lamp' } },
    { use: true, expect: { object: 'desk_lamp', result: 'on' } },
    { assert: { objects: { desk_lamp: { on: true } }, lights: { desk_light: { intensity: 12 } } } },
    { screenshot: 'lamp_on' },
    { walk: [-1.1, 0.35] },
    { look: { object: 'crate_lid' } },
    { use: true, expect: { object: 'crate_lid', result: 'opening' } },
    { settle: true },
    { assert: { objects: { crate_lid: { open: true } } } },
    { screenshot: 'crate_open' },
  ],
};
`));

  created.push(write('scripts/lamp.ts', `import { defineScript, emit, setLight } from 'threefold/runtime';

export default defineScript<{ light: string; intensity: number }, { on: boolean }>({
  init(self) {
    self.state.on = false;
    setLight(self.props.light, 0);
  },
  onUse(self) {
    self.state.on = !self.state.on;
    setLight(self.props.light, self.state.on ? self.props.intensity : 0);
    emit(self, self.state.on ? 'lamp_on' : 'lamp_off');
    return self.state.on ? 'on' : 'off';
  },
});
`));

  }
  created.push(write('AGENTS.md', `# ${name} (ThreeFold project)

## Game source

Choose the shipping platform first. Use \`npm run build -- --target native\` for this
desktop or \`npm run build -- --target html5\` for the browser. For iPhone or iPad,
run \`npx threefold build --project-only\` and follow [Native iOS](.agents/skills/threefold/SKILL.md#native-ios)
to package \`.build/project\` with Bob, check the bundle and launch it on the target.
A web tour proves browser behavior only. Report native blockers and get explicit
approval before substituting a WebView.

Keep project resources in \`threefold.config.ts\`. See \`docs/components.md\` in the SDK checkout.
Write gameplay, camera logic, UI and saves in TypeScript with \`defineScript\`
from \`threefold/runtime\`. Follow the existing script binding in \`scenes/main.js\` or its imported starter.
Do not handwrite game Lua or Defold scripts, patch generated files or replace
the SDK host. Report missing capabilities and implement reusable support in
ThreeFold when SDK work is in scope. Check that \`npx threefold validate scenes/main.js --json\`
lists your entry points in \`scripts\` and prove behavior with a Defold tour.

## ${starter.title}

Run \`npm run play\` and open the local URL. ${starter.controls}${starter.controller ? '\n\n**Controller** — ' + starter.controller : ''}

This game is built with **ThreeFold**: Three.js scenes in \`scenes/\` and
TypeScript gameplay scripts in \`${choice === "room" ? "scripts" : "scenes/scripts"}/\`, compiled to native Defold and
verified from the command line.

Read \`.agents/skills/threefold/SKILL.md\` for the ThreeFold authoring,
scripting, and verification workflow.

## Commands

\`\`\`bash
npx threefold doctor                                # verify toolchain once
npx threefold validate scenes/main.js               # compile & type-check
npm run render                                      # screenshots -> artifacts/main/defold/
npx threefold tour scenes/main.js --tour all        # verify gameplay in real Defold
npx threefold compare scenes/main.js                # browser vs Defold visual diff
npm run studio                                      # edit a variation and export art
npx threefold preview scenes/main.js                # live Three.js preview
npx threefold schema metadata                       # full userData.threefold schema
npx threefold help                                  # all CLI commands
\`\`\`

Always open and visually inspect rendered PNGs before calling visual work done,
and prove every interactive mechanic with tours (paired success + failure cases).
`));

  created.push(write('CLAUDE.md', '@AGENTS.md\n'));

  const skillSrc = path.join(SDK, 'skills/threefold/SKILL.md');
  if (fs.existsSync(skillSrc)) {
    created.push(write('.agents/skills/threefold/SKILL.md', fs.readFileSync(skillSrc, 'utf8')));
  }

  created.push(write('.gitignore', 'node_modules/\n.build/\ndist/\nartifacts/\ngenerated/\n.threefold/\n.DS_Store\n'));

  for (const [file, content] of pending) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }
  emit({ ok: true, dir: targetDir, name, quickstart: choice, files: created }, () => {
    console.log(`initialized ${starter.title} in ${path.relative(CWD, targetDir) || '.'}`);
    for (const f of created) console.log(`  + ${f}`);
    const cd = path.relative(CWD, targetDir);
    console.log(`\nnext steps:\n  ${cd ? `cd ${cd} && ` : ''}npm install\n  npm run doctor\n  npm run render\n  npm run tour\n  npm run play\n\n${starter.controls}`);
  });
};

commands.skill = async ({ pos, flags }) => {
  const skillSrc = path.join(SDK, 'skills/threefold/SKILL.md');
  if (!fs.existsSync(skillSrc)) die(1, `skill file not found at ${skillSrc}`);
  const sub = pos[0] || 'show';
  if (sub === 'show' || sub === 'path') {
    emit({ ok: true, name: 'threefold', path: skillSrc }, () => {
      console.log(`ThreeFold Agent Skill: ${skillSrc}`);
      console.log('Install globally:  threefold skill install          (~/.agents/skills/threefold/SKILL.md)');
      console.log('Install for Claude: threefold skill install --claude (~/.claude/skills/threefold/SKILL.md)');
      console.log('Install in project: threefold skill install --project (.agents/skills/threefold/SKILL.md)');
    });
    return;
  }
  if (sub !== 'install') die(2, 'usage: threefold skill [show|install [dir] [--claude|--project]]');
  let destDir;
  if (pos[1]) destDir = path.resolve(CWD, pos[1]);
  else if (flags.project) destDir = path.join(CWD, '.agents/skills/threefold');
  else if (flags.claude) destDir = path.join(os.homedir(), '.claude/skills/threefold');
  else destDir = path.join(os.homedir(), '.agents/skills/threefold');
  const destFile = path.join(destDir, 'SKILL.md');
  fs.mkdirSync(destDir, { recursive: true });
  fs.copyFileSync(skillSrc, destFile);
  emit({ ok: true, installed: destFile, source: skillSrc }, () => {
    console.log(`installed ThreeFold skill -> ${destFile}`);
  });
};

commands.help = async () => {
  console.log(`threefold - agent-first game content compiler: Three.js in, Defold out

usage: threefold <command> [args] [--json]

  <source> is a scene or asset file (.js .mjs .ts) or a registered asset id
  (furniture.cabinet), generator (gen.deck) or game (starter.skate). Parameters: --set key=value (typed from its params).

project & agents
  init [dir] [--quickstart id] [--set key=value] [--force]  scaffold a game (default: bellwether)
  clean [--dry-run]               clear compiler caches and Bob intermediates in this checkout or game
  list quickstarts                available starter games
  play <scene> [--host h] [--port n]         build and serve the playable Defold HTML5 bundle locally
  skill [show|install [dir]]      show or install the portable ThreeFold Agent Skill (--claude | --project)

discover
  list generators                 procedural source IDs and related starters
  list assets                     registered asset constructors (assets/)
  describe <asset-id>             parameters: type, default, limits, description
  schema metadata                 the userData.threefold schema (JSON)

check
  validate <source>               normalize + compile; errors exit 1
  inspect <source>                batches, motion groups, collision, objects, views
${installed ? '' : '  test                            the test suite (tests/*.test.mjs)'}

build and look
  compile <source> [--force]      IR (generated/<id>/) + Defold resources (preview/)
  build [--target native|html5]   build threefold.config.ts for the host desktop or web (--variant release|debug)
    --entry game                  use the normal gameplay entry even in a debug build
    --project-only                export .build/project for Defold's Bob without bundling
                                  iOS: use Bob with arm64_sim-ios (Simulator) or arm64-ios (device)
  build <source>                  compile, then bundle with bob (HTML5)
  render <source> [--target defold|browser] [--views a,b|all|orbit] [--output dir|file.png] [--no-build]
                                  screenshots (artifacts/<id>/<target>/<view>.png)
  tour <source> [--tour name|all] [--target defold|browser|native] [--native-input actions] [--visual graybox|final] [--fps n] [--viewport WxH]
                                  scripted walkthrough: walk, look, use, assert, screenshot
  compare <source> [--views a,b]  browser vs Defold report (artifacts/<id>/comparison.html)
  verify-build <scene> [--tour all|name|none] [--recording file|none] [--native none|--native-input actions] [--keep]
                                  copy the bundle to a clean directory, check hashes, launch it offline,
                                  run the tours and recordings against it
  evidence <scene> [--reviewed "note"]
                                  the unified evidence report (missing or stale evidence is not a pass)
  checkpoint save <scene> [--next "..." --accept "..."] | verify [latest|previous] | compare | restore [name]
                                  keep the last two verified playable builds with source, evidence, NEXT.md
  record <scene> [--drive tour] [--viewport WxH] [--fixed 60] [--host h --port n]
                                  record a person's input (F9 stops), or a tour made of real input
  replay <recording.json> [--repeat n] [--video]
                                  replay it through the game's input listeners; compare state and trace
  verify-geometry <source>        batching is lossless (independent triangle oracle) and buffers round-trip
  verify-resources [source]       check generated resources and the last build against their manifests
                                  (SHA-256; missing, truncated, corrupted, mismatched, stale)
  normalize <file.glb|file.gltf> [--width meters] [--pivot origin|center|bottom-center|top-center] [--out file]
                                  validate a glTF model (units, handedness, origin, pivot, bounds, normals,
                                  back faces, material slots, texture dependencies, complexity, hierarchy,
                                  anchors, collision fit) and write a normalised copy; the original stays
  compare <source> --behavior [--tour name|all]
                                  art substitution: run the tours with graybox and final visuals, diff behaviour
  studio [generator|starter|scene] interactive scene parameters, seed history and export
  studio silverscreen             procedural films (--set film=ocean --set time=3)
  preview <source> [--port n]     live browser preview (orbit, overlays, reload to see edits)

toolchain
  setup [--no-browser]            install the Defold builder and headless Chromium
  update [--check] [--project|--global]
                                  sync the project CLI and SDK, or the global install outside a game
  doctor                          check Java, Bob, Node.js, dependencies and Chromium
  --version                       installed ThreeFold version

exit codes: 0 ok, 1 invalid/failed, 2 usage, 3 build/capture failed, 4 environment`);
};

commands.test = async () => {
  if (installed) die(2, 'The SDK test suite runs from the source repository. Run threefold doctor to check your installation.');
  const results = [];
  const js = fs.readdirSync(path.join(ROOT, 'tests')).filter((f) => f.endsWith('.test.mjs')).map((f) => path.join(ROOT, 'tests', f));
  if (js.length) {
    const r = spawnSync(process.execPath, ['--test', ...js], { cwd: ROOT, encoding: 'utf8', stdio: JSON_OUT ? 'pipe' : 'inherit' });
    results.push({ suite: 'js', ok: r.status === 0 });
  }
  const ok = results.every((r) => r.ok);
  emit({ ok, results }, () => { for (const r of results) console.log(`${r.ok ? '[pass]' : '[FAIL]'} ${r.suite}`); });
  process.exit(ok ? 0 : 1);
};

commands.schema = async ({ pos }) => {
  const { METADATA } = await import('../scene/metadata.mjs');
  const what = pos[0] || 'metadata';
  if (what !== 'metadata') die(2, 'usage: threefold schema metadata');
  JSON_OUT = true;
  emit(METADATA, () => {});
};

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  const cmd0 = ['-v', '--version'].includes(command) ? 'version' : command;
  const cmd = !cmd0 || cmd0 === '--help' || cmd0 === '-h' || rest.includes('--help') ? 'help' : cmd0;
  // the toolchain check and the material inventory
  if (TOOLCHAIN_COMMANDS.has(cmd)) return runToolchainCommand(cmd, rest);
  JSON_OUT = rest.includes('--json'); // malformed --set must also report JSON
  if (cmd === 'clean') {
    if (rest.some(arg => arg !== '--dry-run' && arg !== '--json')) die(2, 'usage: threefold clean [--dry-run] [--json]');
    const { clean } = await import('./clean.mjs');
    let result;
    try { result = clean(CWD, rest.includes('--dry-run')); }
    catch (error) { die(1, error.message); }
    return emit(result, () => {
      for (const item of result.targets) console.log('  ' + item.path + ' (' + item.files + ' files)');
      console.log((result.dryRun ? 'Would remove ' : 'Removed ') + result.bytes + ' bytes from ' + result.root);
    });
  }
  const args = parseArgs(rest);
  JSON_OUT ||= !!args.flags.json;
  if (Object.hasOwn(args.flags, 'viewport')) {
    if ((cmd !== 'tour' || args.flags.target && args.flags.target !== 'defold') &&
        (cmd !== 'record' || !args.flags.drive))
      die(2, '--viewport applies to HTML5 tours and record --drive');
    const match = /^([1-9]\d*)x([1-9]\d*)$/.exec(args.flags.viewport);
    if (!match || !Number.isSafeInteger(+match[1]) || !Number.isSafeInteger(+match[2]))
      die(2, '--viewport takes width and height in pixels, for example 390x844');
    args.flags.viewportSize = { width: +match[1], height: +match[2] };
  }
  if (args.flags.visual) {
    try { setVisualMode(args.flags.visual); } catch (e) { die(2, e.message); }
  }
  const fn = commands[cmd];
  if (!fn) die(2, `unknown command '${cmd}'. Run threefold help.`);
  await fn(args);
}

main().catch((e) => die(1, e.stack || String(e)));
