import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { tree, treePlan, params as treeParams } from 'threefold/generators/tree';
import { vehicle, vehiclePlan, params as vehicleParams } from 'threefold/generators/vehicle';
import fracture, { fractureMesh } from 'threefold/generators/fracture';
import { normalize } from '../packages/scene/index.mjs';
import { compile } from '../packages/compiler/compile.mjs';

function check(root) {
  let triangles = 0;
  root.traverse((mesh) => {
    if (!mesh.isMesh) return;
    const { index, attributes } = mesh.geometry;
    for (const [name, attribute] of Object.entries(attributes)) {
      assert.equal(attribute.count, attributes.position.count, mesh.name + ' ' + name);
      assert.ok(attribute.array.every(Number.isFinite), mesh.name + ' ' + name);
    }
    if (index)
      assert.ok(
        index.array.every((i) => i < attributes.position.count),
        mesh.name,
      );
    triangles += (index?.count ?? attributes.position.count) / 3;
  });
  assert.ok(Number.isInteger(triangles) && triangles > 0);
  return triangles;
}

function compiled(root) {
  const ir = normalize(root);
  assert.deepEqual(ir.diagnostics, []);
  const result = compile(ir);
  assert.deepEqual(result.diagnostics, []);
  return { ir, result };
}

test('all EZ Tree presets grow to the requested height with valid indices, maps and seasonal foliage', () => {
  for (const species of treeParams.species.values)
    for (const form of treeParams.form.values) {
      const options = { species, form, seed: 521, height: 4.1, detail: 'street', density: 1.5 };
      const base = tree(options);
      check(base);
      assert.match(base.userData.credit, /EZ Tree.*Daniel Greenheck/);
      assert.equal(base.children.length, 2);
      assert.ok(Math.abs(new THREE.Box3().setFromObject(base, true).max.y - options.height) < 1e-5);
      const [bark, leaves] = base.children;
      assert.match(bark.material.map.name, /\.jpg$/);
      assert.ok(bark.material.normalMap && bark.material.roughnessMap && bark.material.aoMap);
      assert.equal(bark.material.map.colorSpace, THREE.SRGBColorSpace);
      assert.notEqual(bark.material.normalMap.colorSpace, THREE.SRGBColorSpace);
      assert.ok(leaves.material.alphaTest > 0 && leaves.material.side === THREE.DoubleSide);
      assert.equal(Boolean(base.userData.threefold?.collision), species !== 'bush');
      const winter = tree({ ...options, season: 'winter' });
      assert.equal(winter.children.length, treePlan(options).evergreen ? 2 : 1);
      assert.ok(Math.abs(new THREE.Box3().setFromObject(winter, true).max.y - options.height) < 1e-5);
    }
});

test('tree shapes repeat, autumn colours batch and street detail compiles into a trunk collider', () => {
  const materials = new Map(),
    options = { seed: 19, species: 'oak', detail: 'street' };
  const a = tree(options, { materials });
  const b = tree({ ...options, season: 'autumn' }, { materials, collision: false });
  const c = tree({ ...options, seed: 20 }, { materials });
  const points = (t) => t.children[0].geometry.attributes.position.array;
  assert.deepEqual(points(a), points(b));
  assert.notDeepEqual(points(a), points(c));
  assert.equal(a.children[0].material, c.children[0].material);
  assert.equal(a.children[1].material, b.children[1].material);
  assert.notDeepEqual(
    a.children[1].geometry.attributes.color.array,
    b.children[1].geometry.attributes.color.array,
  );
  assert.ok(!b.userData.threefold?.collision);
  assert.ok(check(a) < check(tree({ ...options, detail: 'full' })));
  const { ir, result } = compiled(a);
  assert.equal(result.bodies.length, 1);
  assert.equal(Object.keys(ir.textures).length, 4);
});

test('the fleet fits the road, every wheel has usable UVs and damage matches the plan', () => {
  for (const body of vehicleParams.body.values)
    for (const condition of vehicleParams.condition.values) {
      const options = { body, condition, seed: 43 };
      const plan = vehiclePlan(options);
      assert.deepEqual(plan, vehiclePlan(options));
      assert.deepEqual(plan.collision.size, [plan.width, plan.height, plan.length]);
      const car = vehicle(options, { detail: 'street' });
      check(car);
      assert.deepEqual(car.userData.threefold.collision, plan.collision);
      const wheels = car.getObjectsByProperty('name', 'Wheel'),
        flat = car.getObjectsByProperty('name', 'Flat tyre');
      assert.equal(wheels.length + flat.length, 4);
      assert.equal(flat.length, condition === 'parked' ? 0 : 1);
      for (const wheel of [...wheels, ...flat]) {
        assert.ok(Math.abs(new THREE.Box3().setFromObject(wheel, true).min.y) < 1e-6);
      }
      const lens = car.getObjectByName('Broken headlamp');
      assert.equal(Boolean(lens), condition === 'wrecked');
      if (lens) {
        assert.match(lens.userData.credit, /Three Piñata.*Daniel Greenheck/);
        assert.ok(lens.getObjectByName('Headlamp rim fragment'));
        assert.ok(lens.getObjectByName('Fallen lens fragment'));
      }
    }
});

test('signwritten vans share the glass but keep distinct paint wear and unit numbers', () => {
  const materials = new Map();
  const a = vehicle({ seed: 6, lettering: 'BELLWETHER' }, { materials });
  const b = vehicle({ seed: 24, wear: 0.63, lettering: 'BELLWETHER' }, { materials, collision: false });
  assert.equal(vehiclePlan({ seed: 6 }).number, '07');
  assert.equal(vehiclePlan({ seed: 24 }).number, '12');
  assert.equal(a.getObjectByName('Glazing').material, b.getObjectByName('Glazing').material);
  assert.notEqual(a.getObjectByName('Pressed body').material, b.getObjectByName('Pressed body').material);
  assert.ok(!b.userData.threefold?.collision);
  assert.ok(check(a) > check(vehicle({ seed: 6 }, { detail: 'street' })));
  assert.equal(compiled(a).result.bodies.length, 1);
  assert.throws(() => vehiclePlan({ lettering: 'two\nlines' }), /single line/);
});

// Signed tetrahedral volumes catch missing faces even when all the fragment
// pivots, bounding boxes and triangle counts look plausible.
function volume(pieces) {
  let result = 0;
  const a = new THREE.Vector3(),
    b = a.clone(),
    c = a.clone();
  for (const { geometry } of pieces) {
    const {
      index,
      attributes: { position },
    } = geometry;
    for (let i = 0; i < index.count; i += 3) {
      a.fromBufferAttribute(position, index.getX(i));
      b.fromBufferAttribute(position, index.getX(i + 1));
      c.fromBufferAttribute(position, index.getX(i + 2));
      result += a.dot(b.cross(c)) / 6;
    }
  }
  return result;
}

test('Voronoi cutting preserves the source, its transform and the volume of symmetric solids', () => {
  for (const mode of ['pane', 'solid']) {
    const depth = mode === 'pane' ? 0.1 : 1;
    const tile = new THREE.Mesh(new THREE.BoxGeometry(1, 1, depth), new THREE.MeshStandardMaterial());
    tile.position.set(1.2, -0.6, 4.7);
    tile.rotation.set(0.2, 0.4, 0.6);
    tile.scale.set(2, 0.75, 1.4);
    const source = tile.geometry.attributes.position.array.slice();
    const inside = new THREE.MeshStandardMaterial();
    const options = { mode, seed: 12, pieces: 16, inside };
    const a = fractureMesh(tile, options),
      b = fractureMesh(tile, options);
    assert.deepEqual(tile.geometry.attributes.position.array, source);
    assert.equal(tile.geometry.groups.length, 6);
    assert.deepEqual(a.position, tile.position);
    assert.deepEqual(a.quaternion.toArray(), tile.quaternion.toArray());
    assert.deepEqual(a.scale, tile.scale);
    assert.equal(a.children.length, 16);
    assert.deepEqual(
      a.children.map((x) => x.position),
      b.children.map((x) => x.position),
    );
    assert.ok(Math.abs(volume(a.children) - depth) < 1e-6);
    assert.ok(a.children.every((x) => x.material[0] === tile.material && x.material[1] === inside));
    const before = new THREE.Box3().setFromObject(tile, true),
      after = new THREE.Box3().setFromObject(a, true);
    assert.ok(before.min.distanceTo(after.min) < 1e-5 && before.max.distanceTo(after.max) < 1e-5);
    check(a);
  }
});

test('edge impacts keep distinct cells and single-material cuts can be batched', () => {
  const tile = new THREE.Mesh(
    new THREE.BoxGeometry(1, 1, 0.1).toNonIndexed(),
    new THREE.MeshStandardMaterial(),
  );
  tile.geometry.deleteAttribute('normal');
  tile.geometry.deleteAttribute('uv');
  const parts = fractureMesh(tile, {
    seed: 4,
    mode: 'pane',
    pieces: 24,
    impact: [0.5, 0.5, 0.05],
    radius: 0.8,
  });
  assert.equal(parts.children.length, 24);
  assert.ok(parts.children.every((x) => x.material === tile.material && !x.geometry.groups.length));
  assert.ok(Math.abs(volume(parts.children) - 0.1) < 1e-6);
  assert.ok(!tile.geometry.attributes.normal);
  check(parts);
  assert.throws(() => fractureMesh(tile, { impact: [12, -99, 1] }), /local bounds/);
  assert.throws(() => fractureMesh(tile, { radius: 1 }), /impact/);
  assert.throws(() => fractureMesh(tile, { pieces: 129 }), /pieces/);
  assert.throws(() => fractureMesh(tile, { seed: 0 }), /seed/);
  assert.throws(() => fractureMesh(new THREE.Mesh(new THREE.PlaneGeometry())), /thickness/);
  tile.geometry.setDrawRange(3, 6);
  assert.throws(() => fractureMesh(tile), /draw range/);
});

test('the Studio impact clip starts assembled and matches a scrubbed pose in Three.js', () => {
  const { root, plan, tours, previewClip } = fracture({ progress: 0.4 });
  assert.equal(plan.fragments, root.children.length);
  assert.equal(root.animations[0].name, previewClip);
  assert.equal(root.animations[0].tracks.length, 2 * root.children.length);
  assert.ok(tours.impact.some((s) => s.screenshot === 'burst'));
  const pose = root.children.map((piece) => piece.position.clone());
  const mixer = new THREE.AnimationMixer(root);
  mixer.clipAction(root.animations[0]).play();
  mixer.setTime(0);
  const size = new THREE.Box3().setFromObject(root, true).getSize(new THREE.Vector3());
  assert.ok(size.distanceTo(new THREE.Vector3(2.4, 1.5, 0.115)) < 1e-5);
  mixer.setTime(0.6);
  for (const [i, piece] of root.children.entries()) assert.ok(pose[i].distanceTo(piece.position) < 1e-5);
  check(root);
  compiled(root);
});
