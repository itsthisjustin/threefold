import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { ROOT } from '../scripts/build.mjs';
import { DebugLines } from '../scripts/debug.mjs';
import { buildComponents, installPerspective } from '../scripts/project.mjs';
import { writeProjectAssets } from '../compiler/project-assets.mjs';
import { writeDefold } from '../compiler/backends/defold.mjs';

const preview = path.join(ROOT, 'preview');
const generated = [
  'main/generated',
  'main/materials',
  'main/render',
  'main/shaders',
  'main/sounds',
  'main/textures',
  'main/preview.collection',
];
const marker = '.threefold-project.json';

function sceneFiles(project) {
  const files = [];
  for (const root of generated) {
    const file = path.join(project, root);
    for (const rel of fs.statSync(file).isDirectory() ? fs.readdirSync(file, { recursive: true }) : ['']) {
      const name = path.join(root, rel);
      const stat = fs.statSync(path.join(project, name));
      if (stat.isFile()) files.push([name, stat.size]);
    }
  }
  return files;
}

function cachedScene(previous, key) {
  if (!key || !fs.existsSync(previous)) return null;
  const last = JSON.parse(fs.readFileSync(path.join(previous, marker)));
  if (last.key !== key || !last.files || !generated.every((name) => fs.existsSync(path.join(previous, name))))
    return null;
  return last.files.every(
    ([name, size]) => fs.statSync(path.join(previous, name), { throwIfNoEntry: false })?.size === size,
  )
    ? last
    : null;
}

// Preserve Bob's incremental output only for repeated editor exports with
// the same scene, entry and resource names. A removed module or a different
// bootstrap must not leave a stale file available to a remote engine.
function buildInputs(project, variant, entry) {
  const names = fs.readdirSync(project, { recursive: true })
    .filter(name => !generated.some(dir => name === dir || name.startsWith(dir + path.sep)))
    .sort();
  return createHash('sha256').update(JSON.stringify([variant, entry, names]))
    .update(fs.readFileSync(path.join(project, 'game.project'))).digest('hex');
}

function safeBobCache(build) {
  const plain = dir => fs.readdirSync(dir, { withFileTypes: true }).every(item => {
    const file = path.join(dir, item.name);
    return item.isDirectory() ? plain(file) : item.isFile() && fs.lstatSync(file).nlink === 1;
  });
  try {
    const entries = fs.readdirSync(build, { withFileTypes: true });
    return fs.lstatSync(build).isDirectory() && entries.length === 1 &&
      entries[0].isDirectory() && entries[0].name === 'default' &&
      fs.lstatSync(path.join(build, 'default', '_BobBuildState_')).isFile() && plain(build);
  } catch {
    return false;
  }
}

function replaceOutput(from, dest, reuseBuild = false) {
  if (!fs.existsSync(dest)) return fs.renameSync(from, dest);
  if (!fs.existsSync(path.join(dest, marker)))
    throw Error('Refusing to overwrite an unmanaged directory: ' + dest);
  const backup = from + '-previous';
  fs.renameSync(dest, backup);
  const prior = path.join(backup, 'build');
  const next = path.join(from, 'build');
  let moved = false;
  try {
    if (reuseBuild && safeBobCache(prior)) {
      fs.renameSync(prior, next);
      moved = true;
    }
    fs.renameSync(from, dest);
  } catch (error) {
    if (moved) fs.renameSync(next, prior);
    fs.renameSync(backup, dest);
    throw error;
  }
  fs.rmSync(backup, { recursive: true, force: true });
  return moved;
}

// Only cache an explicitly declared scene input set. Rebuild gameplay, data,
// fonts, atlases and sounds on every invocation, including cache hits.
function sceneKey(config, file) {
  if (!config.sceneInputs || !config.main) return null;
  const hash = createHash('sha256').update(
    JSON.stringify([
      config.sceneVariant,
      config.flashlight,
      process.env.THREEFOLD_NO_AO,
      process.env.THREEFOLD_CWD,
    ]),
  );
  function add(source) {
    hash.update(source);
    if (fs.statSync(source).isDirectory()) {
      for (const name of fs.readdirSync(source).sort()) add(path.join(source, name));
    } else hash.update(fs.readFileSync(source));
  }
  for (const source of [file, config.scene, ...config.sceneInputs]) add(source);
  for (const dir of [
    'packages/cli',
    'packages/scene',
    'packages/compiler',
    'packages/authoring',
    'packages/astrobotany',
    'packages/generators',
    'main/shaders',
    'stdlib/flashlight.mjs',
    'stdlib/player-bridge.lua',
    'preview/input/game.input_binding',
    'main/materials',
    'node_modules/three/package.json',
    'package.json', // includes pinned generator revisions
  ])
    add(path.join(ROOT, dir));
  return hash.digest('hex');
}

async function sceneResources(project, config, api, warnings, debugLines) {
  const spec = await api.loadSource(config.scene);
  if (config.main && spec.player) throw Error('Choose either a custom main or the scene player');
  if (config.flashlight && spec.player)
    throw Error('Set flashlight on the scene player when using the standard host');
  if (config.flashlight) spec.flashlight = config.flashlight;
  const compiled = api.compileSpec(spec);
  if (config.main && Object.values(compiled.objects).some((o) => o.script))
    throw Error('Custom main replaces scene script dispatch. Omit main to run scene object scripts.');
  const scripts = path.join(project, '.scripts.lua');
  if (!config.main) {
    await api.compileScripts(spec, compiled, scripts, debugLines);
    fs.rmSync(scripts + '.map', { force: true });
  }
  const errors = compiled.diagnostics.filter((d) => d.level === 'error');
  if (errors.length)
    throw Error(errors.map((d) => [d.file, d.line, d.node, d.message].filter(Boolean).join(': ')).join('\n'));
  warnings.push(...compiled.diagnostics.filter((d) => d.level === 'warning')
    .map((d) => d.node ? d.node + ': ' + d.message : d.message));
  const result = writeDefold(compiled, {
    project,
    lighting: compiled.lighting,
    views: compiled.views,
    pngCompression: 2,
    defaultView: Object.keys(spec.views)[0] || 'three_quarter',
    player: spec.player ? { spawn: spec.player.spawn, fov: spec.player.fov } : null,
  });
  warnings.push(...result.warnings);
  if (!config.main) fs.renameSync(scripts, path.join(project, 'main/generated/scripts.lua'));
  if (spec.player) api.addPlayer(project, spec.player);
  return {
    display: spec.display,
    stats: compiled.stats,
    // A shader sampler may be a table indexed by exact texel coordinates.
    shaderTextures: [...new Set(Object.values(compiled.ir.materials)
      .flatMap(m => m.shader?.samplers.map(s => s.texture) ?? []).filter(Boolean))],
    instancing: compiled.instancing,
    ao: compiled.ao,
    lightIds: compiled.lighting.point_lights.map(light => light.id),
    passes: { skinned: compiled.batches.some(b => b.skin), morph: compiled.batches.some(b => b.morph),
      instanced: compiled.batches.some(b => b.instances && b.cast_shadow) },
  };
}

export async function buildProject(root, flags, api) {
  const file = path.join(root, 'threefold.config.ts');
  if (!fs.existsSync(file)) throw Error('Expected threefold.config.ts in ' + root + ' or pass a scene file.');
  process.chdir(root);
  const config = (await import(pathToFileURL(file).href)).default;
  const known = new Set([
    'scene',
    'title',
    'main',
    'target',
    'scripts',
    'hud',
    'limits',
    'sceneInputs',
    'sceneVariant',
    'debug',
    'data',
    'effects',
    'bindings',
    'sounds',
    'bundleId',
    'notices',
    'samples',
    'display',
    'shadowSize',
    'flashlight',
  ]);
  for (const field of Object.keys(config ?? {}))
    if (!known.has(field)) throw Error('Unknown project option: ' + field);
  if (config?.debug && !config.main) throw Error('Debug entry overrides require a custom main');
  if (config?.debug?.hud && !config.hud) throw Error('A debug HUD requires a project HUD');
  if (config?.hud && !config.hud.script) throw Error('HUD requires a TypeScript script');
  if (!config?.scene || !config.title) throw Error('Project requires title and scene');
  for (const key of Object.keys(config.limits ?? {}))
    if (!['meshes', 'resources', 'sounds', 'drawCalls', 'textureSize'].includes(key))
      throw Error('Unknown project limit: ' + key);
  const projectOnly = flags['project-only'] === true;
  if ('project-only' in flags && !projectOnly) throw Error('Use --project-only without a value');
  const target = flags.target ?? (projectOnly ? 'native' : config.target ?? 'native');
  const platform = target === 'native' ? api.nativePlatform : target === 'html5' ? 'wasm-web' : null;
  if (!platform && !(projectOnly && target === 'native')) throw Error('Expected native (supported host) or html5 target');
  if (!flags.output && 'output' in flags) throw Error('Expected --output followed by a directory');
  const variant = flags.variant ?? 'release';
  if (!['release', 'debug'].includes(variant)) throw Error('Expected release or debug variant');
  if (projectOnly && target !== 'native') throw Error('--project-only cannot create an HTML5 bundle');
  if ('entry' in flags && !['game', 'debug'].includes(flags.entry)) throw Error('Expected --entry game or debug');
  if (flags.entry === 'debug' && variant !== 'debug') throw Error('--entry debug requires --variant debug');
  if (flags.entry === 'debug' && !config.debug) throw Error('--entry debug requires a project debug entry');
  const entry = flags.entry ?? (variant === 'debug' && config.debug ? 'debug' : 'game');
  const dest = path.resolve(root, flags.output ?? (target === 'native' ? 'dist/current' : 'dist/html5'));
  const build = path.join(root, '.build');
  const previous = path.join(build, 'project');
  if (dest === root || !dest.startsWith(root + path.sep) || dest.startsWith(build + path.sep) || dest === build)
    throw Error('Bundle output must be inside the project and outside .build');
  for (const dir of projectOnly ? [previous] : [previous, dest])
    if (fs.existsSync(dir) && !fs.existsSync(path.join(dir, marker)))
      throw Error(
        'Refusing to overwrite an unmanaged directory: ' + dir + ' (choose a new output or move the old build)',
      );
  fs.mkdirSync(build, { recursive: true });
  if (!projectOnly) fs.mkdirSync(path.dirname(dest), { recursive: true });
  const project = fs.mkdtempSync(path.join(build, 'stage-'));
  const output = projectOnly ? undefined : fs.mkdtempSync(path.join(path.dirname(dest), '.bundle-'));
  const warnings = [];
  try {
    for (const name of [
      'game.project',
      'threefold.texture_profiles',
      'input',
      'threefold',
      'main/renderer',
      'main/preview.script',
    ])
      fs.cpSync(path.join(preview, name), path.join(project, name), { recursive: true });
    const key = sceneKey(config, file);
    const last = !flags.force && cachedScene(previous, key);
    const cached = !!last;
    if (cached)
      for (const name of generated)
        fs.cpSync(path.join(previous, name), path.join(project, name), {
          recursive: true,
          mode: fs.constants.COPYFILE_FICLONE,
          preserveTimestamps: projectOnly,
        });
    const debugLines = variant === 'debug' ? new DebugLines(root) : undefined;
    const scene = cached ? last.scene : await sceneResources(project, config, api, warnings, debugLines);
    if (!cached && key && key !== sceneKey(config, file)) throw Error('Scene changed while compiling. Rebuild.');
    const files = key ? (last?.files ?? sceneFiles(project)) : undefined;
    const entries = {};
    const debug = entry === 'debug' ? config.debug : undefined;
    if (config.main) entries['main/preview.script'] = debug?.main ?? config.main;
    if (config.hud) entries['hud.gui_script'] = debug?.hud ?? config.hud.script;
    const fixtures = debug?.fixtures ?? {};
    if (Object.keys(entries).length)
      buildComponents({
        source: config.scripts ?? 'game',
        project,
        entries,
        debugLines,
        declarations: path.join(build, 'defold.d.ts'),
        external: [
          'main.generated.scene',
          'threefold.runtime.*',
          ...Object.keys(config.data ?? {}),
          ...Object.keys(config.debug?.fixtures ?? {}),
        ],
        onWarning: (msg) => warnings.push(msg),
      });
    for (const [name, source] of Object.entries(fixtures)) {
      if (!/^\w+$/.test(name)) throw Error('Invalid fixture name ' + name);
      fs.copyFileSync(source, path.join(project, name + '.lua'), fs.constants.COPYFILE_EXCL);
    }
    const { lightIds, shaderTextures, ...summary } = scene;
    writeProjectAssets(project, { ...config, display: config.display ?? scene.display }, scene.stats, shaderTextures);
    if (config.effects) installPerspective({ project, passes: scene.passes, effects: config.effects, lightIds });
    const publish = () => {
      // Keep the editor's line map out of the runtime archive. On a project-only
      // export the editor takes over the platform-specific build.
      const inputs = projectOnly && key ? buildInputs(project, variant, entry) : undefined;
      if (debugLines) fs.writeFileSync(path.join(project, '.threefold-debug.json'), JSON.stringify(debugLines));
      fs.writeFileSync(path.join(project, marker), JSON.stringify({ key, scene, files, inputs }));
      const reused = replaceOutput(project, previous, !!inputs && cached && last.inputs === inputs);
      return {
        ok: true, title: config.title, platform: projectOnly ? 'defold' : platform,
        variant, entry, projectOnly, dist: projectOnly ? null : dest, project: previous,
        cached, reusedBuild: !!reused, warnings, ...summary,
      };
    };
    if (projectOnly) return publish();
    const log = path.join(build, 'bob.log');
    const args = [
      '-jar',
      path.join(ROOT, 'tools/bob.jar'),
      '--platform',
      platform,
      '--architectures',
      platform,
      '--variant',
      variant,
      '--build-report-json',
      path.join(output, 'resources.json'),
      '--bundle-output',
      output,
      'build',
      'bundle',
    ];
    const bob = spawnSync(api.java, args, { cwd: project, encoding: 'utf8', maxBuffer: 64 << 20 });
    const text = (bob.stdout || '') + (bob.stderr || '');
    fs.writeFileSync(log, text);
    if (bob.error) throw bob.error;
    if (bob.status !== 0)
      throw Object.assign(
        Error('Defold build failed. See ' + log + '\n' + text.trim().split('\n').slice(-16).join('\n')),
        { exitCode: 3 },
      );
    fs.writeFileSync(path.join(output, marker), JSON.stringify({ title: config.title, platform, variant }));
    const result = publish();
    replaceOutput(output, dest);
    return result;
  } finally {
    for (const dir of [project, output]) if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
}
