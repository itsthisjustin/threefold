// The same lit scene in two separate games, plus a custom main that changes
// copies before the first present(). Run from the SDK with Bob and Chromium.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { findIndex, launch, serve } from '../../packages/preview/automation/session.mjs';
import { compare, webglRenderer } from './pixels.mjs';

const { values: { 'webgl-metal': webglMetal } } = parseArgs({ options: { 'webgl-metal': { type: 'boolean' } } });
assert.ok(!webglMetal || process.platform === 'darwin', '--webgl-metal requires macOS');
const root = path.resolve(import.meta.dirname, '../..');
const out = path.join(root, 'artifacts/instancing', webglMetal ? 'materials-metal' : 'materials');
fs.mkdirSync(out, { recursive: true });
fs.mkdirSync(path.join(root, '.cache'), { recursive: true });
const project = fs.mkdtempSync(path.join(root, '.cache/instance-materials-'));
const write = (file, data) => fs.writeFileSync(path.join(project, file), data);

async function check(browser, mode) {
  const dusk = mode.startsWith('dusk-');
  const custom = mode === 'custom' || dusk;
  const expanded = mode.endsWith('expanded');
  write('threefold.config.ts', 'export default ' + JSON.stringify({
    title: 'Instance materials', scene: 'scene.js', main: custom ? 'main.ts' : undefined,
  }));
  write('scene.js', `
    import scene, { views } from '../../scenes/instance_materials.js';
    export { views };
    export default function create() {
      const root = scene({ mode: '${expanded ? 'expanded' : 'auto'}' });
      const mesh = root.getObjectByProperty('isInstancedMesh', true);
      if (${mode === 'custom'}) mesh.userData.threefold.instances = 'dynamic';
      return root;
    }
  `);
  if (custom) {
    fs.mkdirSync(path.join(project, 'game'), { recursive: true });
    write('game/main.ts', dusk ? `
      import { present } from 'threefold/runtime';
      const scene = require('main.generated.scene');
      const presentation = require('threefold.runtime.presentation');
      let frames = 0;
      export function update(self: object) {
        present(self);
        if (++frames === 6) {
          const L = scene.lighting;
          L.sun_intensity = 0.35;
          L.sun_color = [1, 0.45, 0.24];
          L.ambient_color = [0.35, 0.5, 1];
          L.ambient_intensity = 0.17;
          L.fog_density = 0.105;
          L.background = [0.18, 0.21, 0.36];
          presentation.apply_materials(self);
        }
        if (frames === 12) print('INSTANCE_MAIN_OK');
      }
    ` : `
      import { type InstanceState, getInstance, getInstanceCount, setInstanceTransform, setInstanceColor,
        setInstanceVisible, present } from 'threefold/runtime';
      let rest: InstanceState;
      export function init() {
        assert(getInstanceCount('banners') === 4 && getInstanceCount('trim') === 4);
        assert(getInstance('trim', 0).color[0] === 1);
        const saved = getInstance('banners', 0);
        saved.color[0] = 0;
        rest = getInstance('banners', 0);
        assert(rest.color[0] > 0);
        setInstanceTransform('banners', 0, { position: vmath.vector3(-2, 0.4, 0) });
        setInstanceColor('banners', 0, [0.25, 0.5, 1]);
        setInstanceVisible('banners', 1, false);
        let caught = 0;
        try { setInstanceTransform('banners', 0, { scale: vmath.vector3(1, 0, 1) }); } catch { caught++; }
        try { setInstanceColor('banners', 0, [-1, 0, 0]); } catch { caught++; }
        try { setInstanceVisible('trim', 0, false); } catch { caught++; }
        try { getInstance('banners', 4); } catch { caught++; }
        assert(caught === 4);
      }
      let frames = 0;
      export function update(self: object) {
        present(self);
        if (++frames === 6) {
          const v = getInstance('banners', 0);
          assert(v.position.x === -2 && v.color[1] === 0.5 && v.scale.y > 0);
          assert(!getInstance('banners', 1).visible);
          setInstanceTransform('banners', 0, { position: rest.position });
          setInstanceColor('banners', 0, rest.color);
          setInstanceVisible('banners', 1, true);
        }
        if (frames === 12) print('INSTANCE_MAIN_OK');
      }
    `);
  }
  const data = JSON.parse(execFileSync(process.execPath, [
    'packages/cli/threefold.mjs', 'build', '--target', 'html5', '--variant', 'debug', '--entry', 'game', '--json',
  ], { cwd: root, env: { ...process.env, THREEFOLD_ROOT: root, THREEFOLD_CWD: project }, encoding: 'utf8' }));
  assert.ok(data.ok);
  assert.equal(data.stats.model_instances, expanded ? 0 : 8);
  const server = await serve([['/', findIndex(data.dist)]]);
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    page.on('console', msg => {
      if (/ERROR:|THREEFOLD_(SCRIPT_)?ERROR/.test(msg.text())) errors.push(msg.text());
    });
    for (const view of custom ? ['front'] : ['front', 'back']) {
      const ready = page.waitForEvent('console', {
        predicate: msg => msg.text().includes(custom ? 'INSTANCE_MAIN_OK' : 'THREEFOLD_READY') || errors.length,
        timeout: 60000,
      });
      await page.goto('http://127.0.0.1:' + server.address().port + '/?view=' + view);
      await ready;
      assert.deepEqual(errors, []);
      if (webglMetal) await webglRenderer(page, true);
      await page.locator('canvas').first().screenshot({ path: path.join(out, mode + '-' + view + '.png') });
      assert.deepEqual(errors, []);
    }
    await page.close();
  } finally { server.close(); }
}

const browser = await launch({ offline: true, webglMetal });
try {
  for (const mode of ['expanded', 'auto', 'custom', 'dusk-expanded', 'dusk-auto']) await check(browser, mode);
  const report = {
    customMain: compare(path.join(out, 'auto-front.png'), path.join(out, 'custom-front.png')),
    lightingChange: compare(path.join(out, 'dusk-expanded-front.png'), path.join(out, 'dusk-auto-front.png')),
  };
  assert.throws(() => compare(path.join(out, 'auto-front.png'), path.join(out, 'dusk-auto-front.png')), /differs/);
  for (const view of ['front', 'back']) report[view] = compare(
    path.join(out, 'expanded-' + view + '.png'), path.join(out, 'auto-' + view + '.png'));
  fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(report);
} finally {
  await browser.close();
  fs.rmSync(project, { recursive: true, force: true });
}
