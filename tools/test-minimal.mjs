// Run with node tools/test-minimal.mjs after threefold doctor.
// Check actual dependencies and rendered frames for both supported gameplay hosts.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../packages/scripts/build.mjs';
import { decodePNG } from '../packages/scene/textures.mjs';
import { findIndex, launch, open, serve } from '../packages/preview/automation/session.mjs';

const cache = path.join(ROOT, '.cache');
fs.mkdirSync(cache, { recursive: true });
const cwd = fs.mkdtempSync(path.join(cache, 'minimal-'));
const write = (file, contents) => fs.writeFileSync(path.join(cwd, file), contents);
const pose = `
  const eye = vmath.vector3(1, 1, 3)
  setCamera({eye, target:vmath.vector3(0,0,0), exposure:1.25, fov:math.rad(45)})
  setSpotlight({position:eye, direction:vmath.vector3(-1,-1,-3), shadow:true, bounce:.3, intensity:15})
`;
const browser = await launch();
try {
  fs.mkdirSync(path.join(cwd, 'game'));
  write('package.json', '{"type":"module"}');
  for (const custom of [false, true]) {
    const name = custom ? 'graded' : 'plain';
    const config = { title: 'Minimal', scene: 'scene.ts' };
    if (custom) {
      config.main = 'main.ts';
      config.effects = { grade: 0.15 };
      write(
        'game/main.ts',
        `
        import {setCamera, setSpotlight, present} from 'threefold/runtime'
        let frames = 0
        export function update(self: object) {
          ${pose}
          present(self)
          if (++frames === 8) html5.run("window.threefold_ready = true")
        }`,
      );
    } else {
      write(
        'camera.ts',
        `
        import {defineScript, setCamera, setSpotlight} from 'threefold/runtime'
        export default defineScript({init() { ${pose} }})`,
      );
    }
    write('threefold.config.ts', 'export default ' + JSON.stringify(config));
    write(
      'scene.ts',
      `
      import * as THREE from 'three'
      export const stage = false
      export default () => {
        const box = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({color:0xa04010}))
        ${custom ? '' : "box.userData.threefold = {id:'sample',script:'./camera.ts'}"}
        return new THREE.Group().add(box)
      }`,
    );
    const build = JSON.parse(
      execFileSync(path.join(ROOT, 'bin/threefold'), ['build', '--target', 'html5', '--json'], {
        cwd,
        encoding: 'utf8',
      }),
    );
    const resources = JSON.parse(fs.readFileSync(path.join(build.dist, 'resources.json'))).resources.map(
      (r) => r.file,
    );
    assert.equal(
      resources.some((f) => f.includes('/postfx/')),
      custom,
    );
    assert.deepEqual(
      resources.filter((f) => /player\.goc|bodycam|inventory|flashlight|postfx\/(ambient|glow|meter)/.test(f)),
      [],
    );
    for (const file of custom ? ['main.lua'] : ['main/generated/scripts.lua', 'main/generated/controls.lua']) {
      assert.doesNotMatch(
        fs.readFileSync(path.join(build.project, file), 'utf8'),
        /bodycam|inventory|flashlight|threefold:player/,
      );
    }
    const server = await serve([['/', findIndex(build.dist)]]);
    try {
      const session = await open(browser, 'http://127.0.0.1:' + server.address().port + '/index.html', {
        target: 'defold',
      });
      const file = await session.screenshot(path.join(ROOT, 'artifacts/minimal', name + '.png'));
      const { data, width, height } = decodePNG(fs.readFileSync(file));
      const i = 4 * (Math.floor(height / 2) * width + Math.floor(width / 2));
      assert.ok(data[i] > 70 && data[i] > 2 * data[i + 1], 'Expected a lit red box at the center of ' + file);
      assert.deepEqual(session.errors, []);
      assert.doesNotMatch(session.log.join('\n'), /GL_INVALID_OPERATION|[Ff]eedback loop/);
      console.log('PASS', name, resources.length, 'resources', file);
      await session.page.close();
    } finally {
      server.close();
      server.closeAllConnections();
    }
  }
} finally {
  await browser.close();
  fs.rmSync(cwd, { recursive: true, force: true });
}
