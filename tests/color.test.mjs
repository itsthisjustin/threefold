import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as THREE from 'three';
import { normalize } from '../packages/scene/index.mjs';
import { compile } from '../packages/compiler/compile.mjs';
import { deriveLighting, sceneBounds } from '../packages/compiler/lighting.mjs';
import { writeDefold } from '../packages/compiler/backends/defold.mjs';
import { launch } from '../packages/preview/automation/session.mjs';
import prims from '../scenes/prims.js';

test('auto framing includes lines, sprites and points at the same positions as Three.js', () => {
  const scene = prims();
  const sprite = new THREE.Sprite();
  sprite.position.set(0, 1, 4);
  sprite.scale.set(4, 3, 1);
  scene.add(sprite);
  const a = sceneBounds(compile(normalize(scene)));
  const b = new THREE.Box3().setFromObject(scene);
  for (const side of ['min', 'max']) assert.ok(a[side].distanceTo(b[side]) < 1e-5);
});

test('one color transform serves lit, instanced, skinned, morph and unlit materials', t => {
  const c = compile(normalize(prims()));
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'threefold-color-'));
  t.after(() => fs.rmSync(project, { recursive: true, force: true }));
  const source = file => fs.readFileSync(path.join(project, 'main', file), 'utf8');
  for (const mode of [undefined, 'legacy', 'three']) {
    const { lighting } = deriveLighting(c, { lighting: { toneMapping: mode } });
    assert.equal(lighting.toneMapping, mode ?? 'three');
    writeDefold(c, { project, lighting, views: { front: {} } });
    assert.equal(source('shaders/threefold_color.glsl').startsWith('#define THREEFOLD_LEGACY_COLOR'), mode === 'legacy');
    for (const family of ['', '_instanced', '_unlit'])
      assert.match(source('shaders/threefold' + family + '.fp'), /#include "\/main\/shaders\/threefold_color.glsl"/);
    for (const family of ['skinned', 'morph'])
      assert.match(source('materials/threefold_' + family + '.material'), /fragment_program: "\/main\/shaders\/threefold.fp"/);
  }
  const errors = [];
  const lighting = { toneMapping: 'unknown' };
  deriveLighting(c, { lighting }, (...args) => errors.push(args));
  assert.equal(errors[0][1], 'tone-mapping');
  assert.throws(() => writeDefold(c, { project, lighting }), /toneMapping/);
  assert.ok(source('shaders/threefold.fp'));
});

test('the default shader matches the installed Three.js ACES and sRGB chunks on a WebGL 2 color ramp', async t => {
  const browser = await launch({ offline: true });
  t.after(() => browser.close());
  const page = await browser.newPage();
  // Render the same saturated colors, greys and specular highlights twice.
  // Use actual shader code for both rows so changes to the Three.js version
  // and mistakes such as transposed matrices are visible.
  const rows = await page.evaluate(({ sdk, reference }) => {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 2;
    const gl = canvas.getContext('webgl2');
    if (!gl) throw Error('WebGL 2 required');
    const program = gl.createProgram();
    function attach(type, code) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, code);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program, shader);
    }
    attach(gl.VERTEX_SHADER, `#version 300 es
      void main() { gl_Position = vec4(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0, 0, 1); }`);
    attach(gl.FRAGMENT_SHADER, `#version 300 es
      precision highp float;
      out vec4 pixel;
      ${reference}
      ${sdk}
      void main() {
        float i = gl_FragCoord.x - .5;
        float v = i / 255.;
        vec3 rgb = i < 64. ? vec3(v) : vec3(v, fract(v * 7.), fract(v * 19.));
        float gain = i > 192. ? 12. : 1.;
        vec3 linear = sRGBTransferEOTF(vec4(rgb, 1.)).rgb * gain;
        vec3 expected = sRGBTransferOETF(vec4(ACESFilmicToneMapping(linear), 1.)).rgb;
        vec3 actual = display_color(to_linear(rgb) * gain);
        pixel = vec4(gl_FragCoord.y < 1. ? expected : actual, 1.);
      }`);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    gl.uniform1f(gl.getUniformLocation(program, 'toneMappingExposure'), 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const data = new Uint8Array(256 * 2 * 4);
    gl.readPixels(0, 0, 256, 2, gl.RGBA, gl.UNSIGNED_BYTE, data);
    return Array.from(data);
  }, {
    sdk: fs.readFileSync(new URL('../main/shaders/threefold_color.glsl', import.meta.url), 'utf8'),
    reference: THREE.ShaderChunk.tonemapping_pars_fragment + THREE.ShaderChunk.colorspace_pars_fragment,
  });
  assert.ok(rows[4 * 245] > 200);
  for (let i = 0; i < 1024; i++) assert.ok(Math.abs(rows[i] - rows[1024 + i]) <= 1, 'Channel ' + i);
});
