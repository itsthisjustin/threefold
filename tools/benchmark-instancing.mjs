// Build the actual SDK project in isolation. Measure independent processes,
// never memory from a scene containing both paths. No network or GPU timing
// extensions are needed. See docs/instancing.md.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { traceMetal } from './instancing/metal.mjs';
import { compare, webglRenderer } from './instancing/pixels.mjs';
import { findNativeBinary } from '../packages/preview/automation/native.mjs';
import { findIndex, launch, open, serve } from '../packages/preview/automation/session.mjs';

const { values: { target, repeat, shape, motion, detail, metal, meshes, 'webgl-metal': webglMetal }, positionals } = parseArgs({ allowPositionals: true, options: {
  target: { type: 'string', default: 'html5' },
  repeat: { type: 'string', default: '1' },
  shape: { type: 'string', default: 'box' },
  motion: { type: 'boolean' },
  meshes: { type: 'boolean' },
  detail: { type: 'boolean' },
  metal: { type: 'boolean' },
  'webgl-metal': { type: 'boolean' },
} });
const counts = positionals.length ? positionals.map(Number) : [1000];
assert.ok(counts.every(n => Number.isInteger(n) && n > 0 && n <= 10000), 'Pass counts in [1, 10000]');
assert.ok(['box', 'hex'].includes(shape), '--shape box|hex');
assert.ok(!meshes || (!motion && counts.every(n => n * (shape === 'hex' ? 36 : 12) >= 4096)),
  'Use --meshes with a static field of at least 4096 triangles (342 boxes or 114 hex columns)');
assert.ok(['native', 'html5', 'both'].includes(target), '--target native|html5|both');
assert.ok(Number.isSafeInteger(+repeat) && +repeat > 0, '--repeat needs a positive integer');
assert.ok(target !== 'html5' || (!motion && !detail && !metal), 'Motion, --metal tracing and close-up timing require --target native');
assert.ok(!webglMetal || (target !== 'native' && os.platform() === 'darwin'), '--webgl-metal requires macOS and an HTML5 target');
const root = path.resolve(import.meta.dirname, '..'), project = path.join(root, 'tools/instancing');
const out = path.join(root, 'artifacts/instancing');
fs.mkdirSync(out, { recursive: true });
const json = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const results = /THREEFOLD_BENCH (\{[^\n]+\})/;
const errors = /THREEFOLD_(?:SCRIPT_)?ERROR|ERROR:(?:SCRIPT|GAMEOBJECT|GRAPHICS|RESOURCE|GAMESYS|ENGINE)/;

function build(platform, count, mode) {
  const t = performance.now();
  const command = [path.join(root, 'packages/cli/threefold.mjs'), 'build', '--target', platform, '--variant', 'debug', '--entry', 'game', '--json'];
  const env = { ...process.env, THREEFOLD_CWD: project, THREEFOLD_ROOT: root, TF_INSTANCE_MODE: mode,
    TF_INSTANCE_COUNT: String(count), TF_INSTANCE_SHAPE: shape, TF_INSTANCE_MESHES: meshes ? '1' : '0' };
  const data = JSON.parse(execFileSync(process.execPath, command, { cwd: root, env, encoding: 'utf8', maxBuffer: 16 << 20 }));
  assert.ok(data.ok);
  const resources = json(path.join(data.dist, 'resources.json')).resources;
  const bytes = pattern => resources.filter(r => pattern.test(r.file)).reduce((s, r) => s + r.size, 0);
  const source = path.join(data.project, 'main/render');
  const sourceBytes = fs.readdirSync(source).filter(f => /\.(glb|buffer)$/.test(f)).reduce((s, f) => s + fs.statSync(path.join(source, f)).size, 0);
  const model = mode !== 'expanded';
  assert.equal(data.stats.model_instances, model ? count : 0);
  assert.equal(data.stats.batches, 1);
  const indexCount = data.stats.triangles * 3 / count;
  return {
    dist: data.dist, result: {
      mode, platform: data.platform, variant: data.variant, buildMs: performance.now() - t,
      triangles: data.stats.triangles, storedVertices: data.stats.vertices, indexCount, sourceBytes,
      geometryBytes: bytes(/\.(meshsetc|bufferc)$/), collectionBytes: bytes(/\.collectionc$/),
      sceneBytes: bytes(/\/main\/generated\/scene\.luac$/), resourceBytes: bytes(/./), runs: [],
    },
  };
}

async function native(dist, traceResult, count) {
  const binary = findNativeBinary(dist);
  // Give each launch its own profiler port, including on a shared builder.
  const port = await new Promise((resolve, reject) => {
    const server = net.createServer();
    server.on('error', reject).listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      server.close(() => resolve(port));
    });
  });
  const args = ['--config=threefold.bench_exit=1', '--config=profiler.port=' + port,
    '--config=threefold.bench_samples=600', '--config=threefold.bench_warmup=100',
    '--config=threefold.view=' + (detail ? 'detail' : 'field'),
    '--config=profiler.remotery_port=' + port];
  if (traceResult) return traceMetal(binary, args, traceResult, count, detail);
  const t = performance.now();
  const proc = spawn(binary, args, { timeout: 90000 });
  let log = '', readyMs;
  for (const stream of [proc.stdout, proc.stderr]) stream.on('data', data => {
    log += data;
    if (!readyMs && log.includes('THREEFOLD_READY')) readyMs = performance.now() - t;
  });
  const status = await new Promise((resolve, reject) => proc.once('error', reject).once('close', resolve));
  assert.equal(status, 0, log.slice(-1600));
  assert.doesNotMatch(log, errors);
  assert.ok(readyMs && results.test(log), log.slice(-1600));
  return { ...JSON.parse(log.match(results)[1]), readyMs, adapter: log.match(/ADAPTER_FAMILY_\w+/)?.[0] };
}

// Installed before WebAssembly loads. Sample a handful of frames, then
// restore the GL methods before the timed portion of the run.
function trace() {
  const gl = WebGL2RenderingContext.prototype;
  window.traceFrames = () => {
    const frames = window.drawTrace = [], originals = {};
    let draws = [];
    for (const method of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) {
      const draw = originals[method] = gl[method];
      gl[method] = function (...args) {
        draws.push({ pass: this.getParameter(this.FRAMEBUFFER_BINDING) ? 'shadow' : 'main', method, args });
        return draw.apply(this, args);
      };
    }
    function sample() {
      if (draws.length) frames.push(draws);
      draws = [];
      if (frames.length < 8) requestAnimationFrame(sample);
      else Object.assign(gl, originals);
    }
    requestAnimationFrame(sample);
  };
  window.traceFrames();
}

async function web(dist, count, result, prefix) {
  const server = await serve([['/', findIndex(dist)]]);
  const browser = await launch({ offline: true, webglMetal });
  try {
    const session = await open(browser, 'http://127.0.0.1:' + server.address().port + '/?view=field',
      { target: 'defold', controller: trace });
    const { page, log } = session;
    const record = async () => {
      await page.waitForFunction(() => window.drawTrace.length === 8);
      return page.evaluate(() => window.drawTrace.slice(-5));
    };
    const frames = await record();
    if (!log.some(line => results.test(line) || errors.test(line))) {
      await page.waitForEvent('console', { predicate: msg => results.test(msg.text()) || errors.test(msg.text()), timeout: 180000 });
    }
    assert.doesNotMatch(log.join('\n'), errors);
    assert.deepEqual(session.errors, []);
    const measured = JSON.parse(log.join('\n').match(results)[1]);
    const adapter = await webglRenderer(page, webglMetal);
    if (prefix) await session.screenshot(prefix + '-field.png');
    const model = result.mode !== 'expanded';
    for (const calls of frames) {
      assert.deepEqual(calls.map(c => c.pass), ['shadow', 'main'], JSON.stringify(calls));
      for (const { method, args } of calls) {
        if (model) {
          assert.equal(method, 'drawElementsInstanced');
          assert.deepEqual(args, [4, result.indexCount, 5123, 0, count]);
        } else {
          // The Defold adapter can use an instanced API with count=1
          // even for an ordinary expanded Mesh.
          assert.ok(['drawArrays', 'drawArraysInstanced'].includes(method));
          assert.deepEqual(args, [4, 0, result.triangles * 3, ...(method === 'drawArrays' ? [] : [1])]);
        }
      }
    }
    let cropped;
    if (count >= 100 && prefix) {
      await session.run({ cmd: 'view', name: 'detail' });
      await page.evaluate(() => window.traceFrames());
      cropped = await record();
      if (model) for (const calls of cropped) {
        assert.equal(calls.length, 2);
        assert.equal(calls[0].args[4], count);
        assert.ok(calls[1].args[4] > 0 && calls[1].args[4] < count, JSON.stringify(calls));
      }
      await session.screenshot(prefix + '-detail.png');
    }
    assert.deepEqual(session.errors, []);
    return { ...measured, adapter, frames, cropped };
  } finally {
    await browser.close();
    server.close();
  }
}

for (const platform of target === 'both' ? ['native', 'html5'] : [target]) {
  for (const count of counts) {
    const view = platform === 'native' && detail ? 'detail' : 'field';
    const label = platform === 'html5' && webglMetal ? 'html5-metal' : platform;
    const file = path.join(out, [label, ...(meshes ? ['meshes'] : []), shape, count].join('-') + (view === 'detail' ? '-detail' : ''));
    const report = { count, shape, view, source: meshes ? 'Mesh' : 'InstancedMesh', host: [os.platform(), os.arch(), os.cpus()[0]?.model], paths: {} };
    const modes = ['expanded', count === 1 ? 'dynamic' : 'auto'];
    if (motion && platform === 'native') modes.push('moving');
    for (const mode of modes) {
      console.log('Building', platform, shape, count, mode);
      const { dist, result } = build(platform, count, mode);
      const key = mode === 'expanded' || mode === 'moving' ? mode : 'model';
      report.paths[key] = result;
      for (let run = 0; run < +repeat; run++) {
        const sample = platform === 'native' ? await native(dist) : await web(dist, count, result, run === 0 && file + '-' + key);
        assert.equal(sample.count, count);
        assert.equal(sample.mode, mode);
        assert.ok(sample.p50Ms > 0 && sample.p95Ms >= sample.p50Ms && sample.meanMs > 0);
        result.runs.push(sample);
        const { frames, cropped, ...metrics } = sample;
        console.log(metrics);
      }
      if (metal && platform === 'native') result.metalFrames = await native(dist, result, count);
    }
    if (platform === 'html5') {
      report.comparison = {};
      for (const view of count >= 100 ? ['field', 'detail'] : ['field']) {
        report.comparison[view] = compare(file + '-expanded-' + view + '.png', file + '-model-' + view + '.png');
      }
      console.log('WebGL differences', report.comparison);
    }
    fs.writeFileSync(file + '.json', JSON.stringify(report, null, 2) + '\n');
  }
}
