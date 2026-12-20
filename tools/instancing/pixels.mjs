import assert from 'node:assert/strict';
import fs from 'node:fs';
import { decodePNG } from '../../packages/scene/textures.mjs';

// Chromium can silently fall back to a different backend. Check the game's
// actual context before counting a hardware run.
export async function webglRenderer(page, requireMetal) {
  const adapter = await page.evaluate(() => {
    const gl = document.querySelector('canvas').getContext('webgl2');
    if (!gl) throw Error('Expected the game to create a WebGL 2 context');
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    return gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
  });
  if (requireMetal) assert.match(adapter, /ANGLE Metal Renderer/i, 'Expected hardware WebGL 2 via Metal, got ' + adapter);
  return adapter;
}

// Normalized mean absolute RGB difference and fraction of pixels over 10%.
export function compare(a, b) {
  const src = decodePNG(fs.readFileSync(a)), dst = decodePNG(fs.readFileSync(b));
  assert.equal(src.width, dst.width);
  assert.equal(src.height, dst.height);
  let changed = 0, sum = 0, visible = 0;
  for (let i = 0; i < src.data.length; i += 4) {
    let diff = 0;
    for (let k = 0; k < 3; k++) diff += Math.abs(src.data[i + k] - dst.data[i + k]);
    sum += diff;
    if (diff / 765 > 0.1) changed++;
    if (src.data[i] !== src.data[0] || src.data[i + 1] !== src.data[1] || src.data[i + 2] !== src.data[2]) visible++;
  }
  const n = src.width * src.height;
  const metrics = { mean: sum / (765 * n), changed: changed / n };
  assert.ok(visible > 0.01 * n, 'empty frame');
  assert.ok(metrics.mean < 0.002 && metrics.changed < 0.005, a + ' differs from ' + b + ': ' + JSON.stringify(metrics));
  return metrics;
}
