import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { getPlantData, getStandData } from 'weedsjs/geometry';
import sample, { params, plant, plantCatalog, plantTextures, getHedgePlan, stand, weeds, weedsPlan } from 'threefold/generators/weeds';
import { normalize } from 'threefold/scene';
import { compile } from 'threefold/compiler';
import { bakeColorBuffer } from '../packages/compiler/backends/color-buffer.mjs';

function samePlant(mesh, data) {
  const g = mesh.geometry;
  assert.deepEqual(g.index.array, data.index);
  for (const name of ['position', 'normal', 'color', 'uv', 'organ']) {
    assert.deepEqual(g.attributes[name === 'uv' ? 'plantUv' : name].array, data.attributes[name], name);
  }
  assert.equal(g.userData.scientificName, data.scientificName);
  assert.match(mesh.userData.credit, /WeedsJS.*maxliebscher.*MIT/);
  assert.equal(mesh.material.side, THREE.DoubleSide);
  assert.ok(mesh.material.vertexColors);
}

test('WeedsJS specimens and sloped stands retain the upstream CPU buffers and root heights', () => {
  const materials = new Map();
  const bud = { seed: 7, variant: 2, maturity: 0.87, lod: 'near' };
  const one = plant('poppy', bud, { materials });
  samePlant(one, getPlantData('poppy', bud));
  const bank = {
    roots: [{ x: -0.6, z: 0.3, yaw: 0.12, scale: 0.83 }, { x: 0.6, z: 1, y: 4 }],
    surfaceAt: (x, z) => ({ height: x / 2 - z, normal: new THREE.Vector3(-0.5, 1, 1).normalize() }),
    seed: 87, lod: 'mid',
  };
  const two = stand('yellowIris', bank, { materials });
  samePlant(two, getStandData('yellowIris', bank));
  assert.equal(two.geometry.userData.roots, 2);
  assert.ok(two.geometry.boundingBox.min.y < -0.5 && two.geometry.boundingBox.max.y >= 4);
  assert.equal(one.material, two.material);
  const atlas = two.material.map;
  assert.ok(atlas.isDataTexture && two.material.normalMap && two.material.roughnessMap);
  assert.equal(atlas.colorSpace, THREE.SRGBColorSpace);
  assert.ok(atlas.image.data.some(v => v < 138));
  assert.ok(two.material.normalMap.image.data.some(v => v < 98));
  assert.throws(() => bakeColorBuffer(two), /shared atlas/);
  const { streams: [p, n, c, uv] } = bakeColorBuffer(two, { atlas });
  assert.equal(uv.name, 'texcoord0');
  assert.equal(uv.data.length, two.geometry.index.count * 2);
  assert.ok(uv.data.every(x => x > 0 && x < 1));
  assert.equal(p.data.length, two.geometry.index.count * 3);
  assert.equal(p.data.length, n.data.length);
  assert.ok(c.data.every(Number.isFinite));
  assert.ok(c.data.some(x => x !== 1));
});

test('Studio covers the full installed WeedsJS plant catalog, including crops, vines and aquatic plants', () => {
  for (const species of Object.keys(plantCatalog)) {
    assert.ok(params.species.values.includes(species));
    const { root, views } = sample({ species, count: 1 });
    const g = root.children[0].geometry;
    assert.ok(g.index.count > 0 && g.index.count % 3 === 0, species);
    assert.ok(g.index.array.every(i => i < g.attributes.position.count), species);
    for (const attribute of ['position', 'normal', 'color', 'uv'])
      assert.ok(g.attributes[attribute].array.every(Number.isFinite), species + ' ' + attribute);
    for (const view of Object.values(views)) {
      assert.ok(view.eye.every(Number.isFinite) && view.target.every(Number.isFinite), species);
    }
    assert.equal(g.userData.species, species);
    const pt = new THREE.Vector3();
    for (const view of [views.border, views.overhead]) {
      const camera = new THREE.PerspectiveCamera(view.fov, 4 / 3, .001, 200);
      camera.position.fromArray(view.eye);
      camera.lookAt(...view.target);
      camera.updateMatrixWorld();
      for (let i = 0; i < g.attributes.position.count; i++) {
        pt.fromBufferAttribute(g.attributes.position, i).project(camera);
        assert(Math.max(Math.abs(pt.x), Math.abs(pt.y)) < .92, species + ' clipped at ' + i);
      }
    }
    g.dispose();
    root.children[0].material.dispose();
  }
});

test('Seeded patches preserve locations across detail levels, batch together and add no collisions', () => {
  const options = { species: 'wildflowers', seed: 317, count: 8, spacing: 0.17 };
  const a = weedsPlan(options);
  assert.deepEqual(a, weedsPlan(options));
  assert.notDeepEqual(a.roots, weedsPlan({ ...options, seed: 318 }).roots);
  for (const key of ['roots', 'cover'])
    assert.deepEqual(a[key], weedsPlan({ ...options, detail: 'far', maturity: 0.9 })[key]);
  const root = weeds(options, { heightAt: x => x * 0.05 });
  assert.equal(root.children.reduce((n, m) => n + m.geometry.userData.roots, 0), a.roots.length + a.cover.length);
  const ir = normalize(root);
  assert.deepEqual(ir.diagnostics, []);
  const { stats, diagnostics } = compile(ir);
  assert.deepEqual(diagnostics, []);
  assert.equal(stats.draw_calls, 1);
  assert.equal(stats.collision_bodies, 0);
  assert.ok(stats.triangles > compile(normalize(weeds({ ...options, detail: 'far' }))).stats.triangles);
  const rows = weedsPlan({ species: 'wheat', layout: 'rows', count: 6, spacing: 0.25 });
  assert.deepEqual(rows.roots.map(r => r.x), [-0.25, 0, 0.25, -0.25, 0, 0.25]);
  assert.equal(rows.cover.length, 0);
  assert.throws(() => weedsPlan({ species: '__proto__' }), /not one of/);
  assert.throws(() => weedsPlan({ count: 1.8 }), /integer/);
  assert.throws(() => stand('wheat', { roots: [{ x: 1, z: NaN }] }), /finite/);
});


test('Shared atlas preserves smooth leaf UVs, hedge cores and unmapped boards', () => {
  const { map, normalMap, roughnessMap } = plantTextures();
  const plan = getHedgePlan({ species: 'boxHedge', seed: 12, width: .6, height: 1.2, path: [[-1.5, 0], [1.5, .3]] });
  const hedge = plant('boxHedge', { plan, lod: 'near' });
  assert.equal(hedge.material.map, map);
  assert.equal(hedge.material.normalMap, normalMap);
  assert.equal(hedge.material.roughnessMap, roughnessMap);
  assert.equal(hedge.material.metalnessMap, roughnessMap);
  assert.ok(roughnessMap.image.data.every((v, i) => (i % 4 !== 2) || v === 0));
  assert.equal(normalMap.colorSpace, THREE.NoColorSpace);
  assert.equal(roughnessMap.colorSpace, THREE.NoColorSpace);
  const { uv, plantUv, organ } = hedge.geometry.attributes;
  const core = new Set(), edge = new Set();
  for (let i = 0; i < uv.count; i++) {
    if (organ.getX(i) === 0 && plantUv.getX(i) > 1) core.add(uv.getX(i));
    if (organ.getX(i) === 1 && plantUv.getX(i) < 0) edge.add(uv.getX(i));
  }
  assert(core.size > 3 && edge.size > 1);
  const matte = new Set();
  for (let i = 1; i < roughnessMap.image.data.length; i += 4) matte.add(roughnessMap.image.data[i]);
  assert(matte.size > 42);
  const board = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  const root = new THREE.Group().add(board, hedge);
  const { streams } = bakeColorBuffer(root, { atlas: map });
  const texcoords = streams.find(s => s.name === 'texcoord0').data;
  const n = 2 * board.geometry.index.count;
  assert(texcoords.slice(0, n).every(v => v === 0));
  assert(texcoords.slice(n).every(v => v > 0 && v < 1));
  assert.throws(() => bakeColorBuffer(root, { atlas: normalMap }), /shared atlas/);
  assert.equal(bakeColorBuffer(board).streams.length, 3);
});

test('WeedsJS detail tiers keep a nonempty, finite specimen at the ends of the growth controls', () => {
  for (const species of Object.keys(plantCatalog)) {
    for (const detail of ['near', 'mid', 'far']) {
      for (const [growth, maturity, drought] of [[.25, 0, 1], [1, 1, 0]]) {
        const { root } = sample({ species, detail, count: 1, growth, maturity, drought });
        const g = root.children[0].geometry;
        assert(g.index.count > 0 && g.attributes.position.array.every(Number.isFinite), species + ' ' + detail);
        g.dispose();
        root.children[0].material.dispose();
      }
    }
  }
});
