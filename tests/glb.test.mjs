// glTF/GLB input tests: GLB chunk round trip, analysis, and the normalised
// copy (uniform scale + pivot wrapper, original untouched).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { splitGLB, packGLB, analyzeGLB, normalizeGLB } from '../packages/scene/glb.mjs';
import { loadGLTF } from '../packages/authoring/gltf.mjs';

const CRATE = path.resolve('scenes/models/crate.glb');

test('GLB splits and packs back identically', () => {
  const buf = fs.readFileSync(CRATE);
  const { json, bin } = splitGLB(buf);
  const packed = packGLB(json, bin);
  const again = splitGLB(packed);
  assert.deepEqual(again.json, json);
  assert.deepEqual(Buffer.from(again.bin), Buffer.from(bin));
  assert.throws(() => splitGLB(Buffer.from('nope')), /not a GLB/);
});

test('analysis reports the crate honestly', async () => {
  const { json } = splitGLB(fs.readFileSync(CRATE));
  const { scene } = await loadGLTF(new URL(`file://${CRATE}`));
  const r = analyzeGLB(json, scene);
  assert.equal(r.stats.triangles, 24);
  assert.equal(r.stats.meshes, 2);
  assert.equal(r.units, 'meters (plausible)');
  assert.equal(r.unreachable, 0);
  assert.ok(r.bounds.size[0] > 0.5 && r.bounds.size[0] < 0.7);
});

test('the normalised copy scales and pivots; the original is untouched', async () => {
  const buf = fs.readFileSync(CRATE);
  const { json, bin } = splitGLB(buf);
  const { scene } = await loadGLTF(new URL(`file://${CRATE}`));
  const report = analyzeGLB(json, scene);
  const r = normalizeGLB(json, bin, { width: 0.28, pivot: 'bottom-center' }, report.bounds);
  const out = path.join('/tmp', `crate_norm_${process.pid}.glb`);
  fs.writeFileSync(out, r.buffer);
  try {
    const { scene: s2 } = await loadGLTF(new URL(`file://${out}`));
    const box = (await import('three')).Box3;
    const b = new box().setFromObject(s2);
    const size = b.getSize(new (await import('three')).Vector3());
    assert.ok(Math.abs(Math.max(size.x, size.z) - 0.28) < 1e-3, `width ${size.x} x ${size.z}`);
    assert.ok(Math.abs(b.min.y) < 1e-3, `bottom at ${b.min.y}`);
    assert.equal(b.min.x + size.x / 2, 0, 'centred on x');
  } finally {
    fs.unlinkSync(out);
  }
  // the original file on disk is unchanged
  assert.deepEqual(fs.readFileSync(CRATE), buf);
});