import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { grow } from 'astrobotanyjs';
import { bakeLoop } from 'astrobotanyjs/three/export';
import { plantMesh } from 'threefold/astrobotany';
import { params } from './greenhouse.js';

test('greenhouse families round trip from grow() to standard Three.js attributes', () => {
  for (const family of params.family.values) {
    const data = grow({ family, seed: 25 }, { detail: .08 });
    assert.equal(data.genome.family, family);
    const mesh = plantMesh(data, { id: family, height: 1.5, lamp: true });
    assert.equal(mesh.geometry.getIndex().count, data.index.length);
    assert.equal(mesh.geometry.attributes.color.count, data.count);
    assert.equal(mesh.geometry.groups.reduce((n, g) => n + g.count, 0), data.index.length);
    assert.ok(mesh.material.length <= 9);
    assert.equal(mesh.children.length, data.lamp ? 1 : 0);
    assert.ok(Math.abs(data.height * mesh.scale.x - 1.5) < 1e-5);
    if (data.thinCount) assert.ok(mesh.material.some(m => m.side === THREE.DoubleSide));
    assert.ok(mesh.material.every(m => m.isMeshStandardMaterial));
  }
});

test('baked growth meets looping sway at the same pose and preserves normals', () => {
  const data = grow({ family: 'emberpod', seed: 25 }, { detail: .12 });
  const animation = bakeLoop(data, { frames: 8, seconds: 4, normals: true, grow: 2 });
  const mesh = plantMesh(data, { id: 'plant', animation });
  assert.deepEqual(mesh.animations.map(c => c.name), ['plant_sway', 'plant_grow']);
  const n = animation.frames.length + animation.grow.frames.length;
  assert.equal(mesh.geometry.morphAttributes.normal.length, n);
  assert.deepEqual(mesh.geometry.morphAttributes.position[0].array, animation.frames[0]);
  assert.equal(mesh.morphTargetInfluences[0], 1);
  for (const clip of mesh.animations) {
    const track = clip.tracks[0];
    assert.equal(track.getValueSize(), n);
    assert.deepEqual(Array.from(track.values.slice(-n)), mesh.morphTargetInfluences);
    for(let i=0; i<track.values.length; i+=n)
      assert.equal(track.values.slice(i,i+n).reduce((a,b) => a+b,0), 1);
  }
});
