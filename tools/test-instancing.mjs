// Standalone Defold Model probe. Run with node tools/test-instancing.mjs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import * as THREE from 'three';
import { buildComponents } from 'threefold/components';
import { findJava } from '../packages/cli/doctor.mjs';
import { packGLB } from '../packages/scene/glb.mjs';
import { decodePNG } from '../packages/scene/textures.mjs';
import { findIndex, serve, launch } from '../packages/preview/automation/session.mjs';
import palette from '../scenes/instances.js';

const count = Number(process.argv[2] ?? 5);
const columns = new Map([[1, 1], [5, 5], [100, 20], [1000, 50]]).get(count);
assert.ok(columns, 'usage: node tools/test-instancing.mjs [1|5|100|1000]');
const rows = count / columns;
const root = path.resolve(import.meta.dirname, '..');
const cache = path.join(root, '.cache');
fs.mkdirSync(cache, { recursive: true });
const work = fs.mkdtempSync(path.join(cache, 'instancing-'));
const project = path.join(work, 'project');
const source = path.join(work, 'game');
const dist = path.join(work, 'dist');
const out = path.join(root, 'artifacts/instancing');
for (const dir of [project, source, out]) fs.mkdirSync(dir, { recursive: true });
const write = (file, data) => fs.writeFileSync(path.join(project, file), data);
const cell = count <= 5 ? 120 : 24;
const rowHeight = count <= 5 ? 256 : 48;
const width = columns * cell + 40, height = rows * rowHeight;
const bars = palette().getObjectByName('bars');

// Only the fixture's indexed box. Instance transforms stay outside the GLB.
function boxGLB(g) {
  g.computeBoundingBox();
  const streams = [g.attributes.position, g.attributes.normal, g.attributes.uv, g.index];
  const parts = streams.map(a => Buffer.from(a.array.buffer, a.array.byteOffset, a.array.byteLength));
  const bin = Buffer.concat(parts);
  let offset = 0;
  const bufferViews = parts.map(part => {
    const view = { buffer: 0, byteOffset: offset, byteLength: part.length };
    offset += part.length;
    return view;
  });
  const accessors = streams.map((a, i) => ({
    bufferView: i, componentType: i === 3 ? 5123 : 5126, count: a.count,
    type: ['VEC3', 'VEC3', 'VEC2', 'SCALAR'][i],
  }));
  Object.assign(accessors[0], { min: g.boundingBox.min.toArray(), max: g.boundingBox.max.toArray() });
  return packGLB({
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3, material: 0 }] }],
    materials: [{ name: 'palette' }], buffers: [{ byteLength: bin.length }], bufferViews, accessors,
  }, bin);
}

write('bar.glb', boxGLB(bars.geometry));
write('bar.model', 'mesh: "/bar.glb"\nmaterials { name: "palette" material: "/bar.material" }\n');
write('bar.go', 'components { id: "model" component: "/bar.model" }\n');
write('bar.material', `name: "bar"
tags: "model"
vertex_program: "/bar.vp"
fragment_program: "/bar.fp"
vertex_space: VERTEX_SPACE_LOCAL
vertex_constants { name: "view_proj" type: CONSTANT_TYPE_VIEWPROJ }
attributes {
  name: "instance_color"
  semantic_type: SEMANTIC_TYPE_NONE
  vector_type: VECTOR_TYPE_VEC4
  data_type: TYPE_FLOAT
  step_function: VERTEX_STEP_FUNCTION_INSTANCE
  double_values { v: 1 v: 1 v: 1 v: 1 }
}
`);
write('bar.vp', `#version 140
in highp vec4 position;
in highp mat4 mtx_world;
in mediump vec4 instance_color;
out mediump vec4 tint;
uniform vs_uniforms { highp mat4 view_proj; };
void main() {
    tint = instance_color;
    gl_Position = view_proj * mtx_world * vec4(position.xyz, 1.0);
}
`);
write('bar.fp', `#version 140
in mediump vec4 tint;
out mediump vec4 frag;
void main() { frag = tint; }
`);
write('game.input_binding', '');
write('game.project', `[project]
title = Instancing
[bootstrap]
main_collection = /main.collectionc
[input]
game_binding = /game.input_bindingc
[display]
width = ${width}
height = ${height}
high_dpi = 0
[model]
max_count = ${count}
[html5]
scale_mode = fit
show_fullscreen_button = 0
show_made_with_defold = 0
show_console_banner = 0
`);

const instances = [], colors = [], expected = [];
for (let i = 0; i < count; i++) {
  const index = i % bars.count;
  const m = new THREE.Matrix4(), c = new THREE.Color();
  bars.getMatrixAt(index, m);
  bars.getColorAt(index, c);
  const rgb = c.convertLinearToSRGB().toArray();
  if (i < bars.count) colors.push(`vmath.vector4(${rgb.join(', ')}, 1)`);
  const x = 20 + (i % columns + 0.5) * cell;
  const base = Math.floor(i / columns) * rowHeight + (count <= 5 ? 32 : 6);
  const y = base + m.elements[13] * cell;
  const sy = m.elements[5] * cell;
  instances.push(`instances { id: "bar${i}" prototype: "/bar.go"
    position { x: ${x} y: ${y} z: 0 }
    scale3 { x: ${cell} y: ${sy} z: 1 }
  }`);
  expected.push({ x, base, rgb, sy });
}
// Assign attributes through the real TypeScript-to-Lua component path.
fs.writeFileSync(path.join(source, 'main.ts'), `
export function init() {
  const colors = [${colors.join(', ')}]
  for (let i = 0; i < ${count}; i++) {
    go.set("/bar" + i + "#model", "instance_color", colors[i % colors.length])
  }
}
`);
buildComponents({ source, project, entries: { 'main.script': 'main.ts' } });
write('main.go', 'components { id: "main" component: "/main.script" }\n');
write('main.collection', `name: "main"
instances { id: "controller" prototype: "/main.go" }
${instances.join('\n')}
`);
execFileSync(findJava(), ['-jar', path.join(root, 'tools/bob.jar'), '--platform', 'wasm-web',
  '--architectures', 'wasm-web', '--variant', 'debug', '--bundle-output', dist, 'build', 'bundle'],
  { cwd: project, stdio: 'inherit' });

const browser = await launch({ offline: true });
const server = await serve([['/', findIndex(dist)]]);
try {
  const page = await browser.newPage({ viewport: { width, height } });
  const errors = [];
  page.on('console', msg => { if (/ERROR:/.test(msg.text())) errors.push(msg.text()); });
  page.on('pageerror', err => errors.push(err.message));
  await page.addInitScript(() => {
    // Group actual API submissions by animation frame, including non-instanced draws.
    const frames = window.framesDrawn = [];
    let draws = [];
    function sample() {
      if (draws.length) frames.push(draws);
      draws = [];
      if (frames.length < 8) requestAnimationFrame(sample);
    }
    requestAnimationFrame(sample);
    const gl = WebGL2RenderingContext.prototype;
    for (const method of ['drawElementsInstanced', 'drawArraysInstanced', 'drawArrays', 'drawElements']) {
      const draw = gl[method];
      gl[method] = function (...args) {
        if (frames.length < 8) draws.push({ method, args });
        return draw.apply(this, args);
      };
    }
  });
  await page.goto('http://127.0.0.1:' + server.address().port);
  await page.waitForFunction(() => window.framesDrawn.length === 8, null, { timeout: 30000 });
  const frames = await page.evaluate(() => window.framesDrawn.slice(-5));
  const png = await page.locator('canvas').first().screenshot();
  assert.deepEqual(errors, []);
  const frame = decodePNG(png);
  assert.equal(frame.width, width);
  assert.equal(frame.height, height);
  for (const { x, base, rgb, sy } of expected) {
    // Sample both ends and both sides of the silhouette.
    for (const [y, color] of [[base - 2, [0, 0, 0]], [base + 2, rgb], [base + sy - 2, rgb], [base + sy + 2, [0, 0, 0]]]) {
      const start = ((height - y) * width + x) * 4;
      const pixel = [...frame.data.slice(start, start + 3)];
      assert.ok(color.every((c, i) => Math.abs(c * 255 - pixel[i]) <= 2), JSON.stringify({ x, y, color, pixel }));
    }
  }
  const report = { target: 'Defold wasm-web, Chromium SwiftShader', count,
    glbBytes: fs.statSync(path.join(project, 'bar.glb')).size, frames };
  console.log(JSON.stringify(report));
  for (const calls of frames) {
    assert.equal(calls.length, 1);
    const { method, args } = calls[0];
    assert.equal(method, 'drawElementsInstanced');
    assert.equal(args[0], 4); // TRIANGLES
    assert.equal(args[1], bars.geometry.index.count);
    assert.equal(args[4], count);
  }
  fs.writeFileSync(path.join(out, `palette-${count}.png`), png);
  fs.writeFileSync(path.join(out, `draws-${count}.json`), JSON.stringify(report, null, 2));
  console.log(`passed: ${count} models, one indexed instanced draw per frame`);
} finally {
  await browser.close();
  server.close();
}
fs.rmSync(work, { recursive: true, force: true });
