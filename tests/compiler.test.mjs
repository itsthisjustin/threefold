// ThreeFold compiler tests (Node's built-in test runner): bin/threefold test
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import * as THREE from 'three';
import { normalize, serialize } from '../packages/scene/index.mjs';
import { compile } from '../packages/compiler/compile.mjs';
import { applyBoxUVs, applyWorldUVs, uvModeFor } from '../packages/scene/uv.mjs';
import { validateMetadata } from '../packages/scene/metadata.mjs';
import { builder, meta, rng } from '../packages/authoring/index.mjs';

const oak = new THREE.MeshStandardMaterial({ color: 0x8c6642, roughness: 0.78 });
const brass = new THREE.MeshStandardMaterial({ color: 0xb59447, roughness: 0.3, metalness: 0.9 });
import { stage, needsStage } from '../packages/authoring/stage.mjs';
import { listAssets } from '../packages/authoring/registry.mjs';
import room from '../scenes/room.js';
import cabinet from '../assets/furniture/cabinet.js';

const ROOT = path.resolve(import.meta.dirname, '..');

test('invalid vertex attributes identify the mesh and component before export', () => {
  for (const attribute of ['position', 'uv', 'normal']) {
    const wheel = new THREE.Mesh(new THREE.BoxGeometry(), brass);
    wheel.name = 'Tyre';
    wheel.geometry.attributes[attribute].setY(3, NaN);
    const ir = normalize(wheel);
    const error = ir.diagnostics.find((d) => d.code === 'geometry-nonfinite');
    assert.equal(error.level, 'error');
    assert.equal(error.node, 'Tyre');
    assert.equal(error.message, attribute + ' at vertex 3, component 1 is NaN');
    assert.equal(Object.keys(ir.geometries).length, 0);
  }
});

const uvExtent = (g, axis) => {
  const uv = g.attributes.uv, n = g.attributes.normal;
  let du = 0, dv = 0;
  const umin = [Infinity, Infinity], umax = [-Infinity, -Infinity];
  for (let i = 0; i < uv.count; i++) {
    const nn = [n.getX(i), n.getY(i), n.getZ(i)];
    if (Math.abs(nn[axis] - 1) > 1e-6) continue;
    umin[0] = Math.min(umin[0], uv.getX(i)); umax[0] = Math.max(umax[0], uv.getX(i));
    umin[1] = Math.min(umin[1], uv.getY(i)); umax[1] = Math.max(umax[1], uv.getY(i));
  }
  du = umax[0] - umin[0]; dv = umax[1] - umin[1];
  return [du, dv];
};

test('box UVs are in meters and U runs along the longer side', () => {
  const g = applyBoxUVs(new THREE.BoxGeometry(2, 0.5, 0.3));
  const [du, dv] = uvExtent(g, 2); // +Z face: 2 x 0.5
  assert.ok(Math.abs(du - 2) < 1e-6 && Math.abs(dv - 0.5) < 1e-6, `du=${du} dv=${dv}`);
  const tall = applyBoxUVs(new THREE.BoxGeometry(0.3, 2, 0.3));
  const [tu, tv] = uvExtent(tall, 2);
  assert.ok(Math.abs(tu - 2) < 1e-6 && Math.abs(tv - 0.3) < 1e-6, 'U follows the long (vertical) side of a post');
});

test('world UVs keep courses level on every wall and line up across pieces', () => {
  // a narrow, tall wall piece rotated 90 degrees: V must still be world height
  const piece = new THREE.Mesh(new THREE.BoxGeometry(0.4, 2.6, 0.12));
  piece.rotation.y = Math.PI / 2; piece.position.set(-2, 1.3, 0.5); piece.updateMatrixWorld();
  const g = applyWorldUVs(piece.geometry, piece.matrixWorld);
  const pos = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const w = new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(piece.matrixWorld);
    const n = new THREE.Vector3(0, 0, 0);
    if (Math.abs(w.y - uv.getY(i)) > 1e-5 && Math.abs(-w.z - uv.getY(i)) > 1e-5) assert.fail(`vertex ${i}: V ${uv.getY(i)} is not world height ${w.y}`);
    void n;
  }
  assert.equal(uvModeFor('world'), 'world');
  assert.equal(uvModeFor('box'), 'box');
  assert.equal(uvModeFor(undefined), 'keep');
});

test('metadata validation reports unknown fields and bad enums', () => {
  const errs = validateMetadata({ id: 'x', interaction: { type: 'teleporter' }, colour: 1 }, 'x');
  assert.ok(errs.some((e) => /colour/.test(e)), errs.join('\n'));
  assert.ok(errs.some((e) => /teleporter/.test(e)), errs.join('\n'));
  assert.deepEqual(validateMetadata({ id: 'd', interaction: { type: 'slider', axis: [0, 0, 1], distance: 0.3 } }, 'd'), []);
});

test('unsupported content is reported, not dropped silently', () => {
  const root = new THREE.Group();
  // a ShaderMaterial is translated; one built on Three.js's lighting chunks can't be
  root.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.ShaderMaterial({ lights: true,
    fragmentShader: '#include <common>\n#include <lights_pars_begin>\nvoid main() { gl_FragColor = vec4(1.0); }' })));
  // Points drawn with a mesh material: Three.js would draw them; the translation can't
  root.add(new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3)), new THREE.MeshStandardMaterial()));
  const ir = normalize(root, { id: 't' });
  assert.ok(ir.diagnostics.some((d) => d.level === 'error' && /shader chunk <lights_pars_begin>/.test(d.message)));
  assert.ok(ir.diagnostics.some((d) => d.level === 'error' && /lights: true/.test(d.message)));
  assert.ok(ir.diagnostics.some((d) => d.level === 'error' && /Points needs a PointsMaterial/.test(d.message)));
});

test('the room compiles: semantic batching keeps the door, drawers, cassette and radio independent', () => {
  const c = compile(normalize(room({ seed: 7, drawers: 3 }), { id: 'room' }));
  assert.equal(c.diagnostics.filter((d) => d.level === 'error').length, 0);
  const groups = [...c.groups.keys()].sort();
  assert.deepEqual(groups, ['cassette', 'door', 'drawer_1', 'drawer_2', 'drawer_3', 'radio', 'room']);
  assert.equal(c.objects.door.interaction.type, 'hinge', 'the furnished room has a functional door');
  assert.equal(c.objects.door.interaction.latch, true, 'a door latches when it shuts');
  assert.equal(c.groups.get('cassette').parent, 'drawer_2', 'the cassette moves with its drawer');
  // static geometry is merged per material + zone: no batch mixes groups
  for (const b of c.batches) assert.ok(c.groups.has(b.group));
  assert.ok(c.batches.length < c.stats.meshes / 2, `${c.batches.length} batches for ${c.stats.meshes} meshes`);
  // interactive objects get an interaction box the runtime aims at
  assert.ok(c.objects.drawer_2.target && c.objects.drawer_2.target.size.length === 3);
  assert.equal(c.objects.cassette.collectible.item, 'cassette_tape');
});

test('cabinet bounds collision excludes its moving drawers', () => {
  const c = compile(normalize(cabinet({ drawers: 3 }), { id: 'cab' }));
  const carcass = c.bodies.find((b) => b.group === 'cab' || b.collision_group === 'world');
  assert.ok(carcass, 'carcass has a world collision body');
  const s = carcass.shapes[0];
  // the drawers protrude 0.03 m (handles) and slide out; the carcass box must
  // stay within the carcass depth (0.46 + top overhang 0.02)
  assert.ok(s.size[2] <= 0.481, `carcass depth ${s.size[2]}`);
});

test('same source and seed give identical IR; another seed differs', () => {
  const a = serialize(normalize(room({ seed: 7 }), { id: 'room' }));
  const b = serialize(normalize(room({ seed: 7 }), { id: 'room' }));
  const c = serialize(normalize(room({ seed: 8 }), { id: 'room' }));
  assert.equal(a.json, b.json);
  assert.ok(Buffer.compare(Buffer.from(a.bin), Buffer.from(b.bin)) === 0);
  assert.notEqual(a.json + Buffer.from(a.bin).toString('hex'), c.json + Buffer.from(c.bin).toString('hex'));
  const r1 = rng(5), r2 = rng(5);
  assert.equal(r1.float(), r2.float());
});

test('assets are registered with schemas; staging adds ground and lights only to unlit assets', async () => {
  const assets = await listAssets(ROOT);
  const ids = assets.map((a) => a.id);
  for (const id of ['furniture.cabinet', 'furniture.table', 'electronics.radio']) assert.ok(ids.includes(id), id);
  const cab = assets.find((a) => a.id === 'furniture.cabinet');
  assert.equal(cab.params.drawers.type, 'integer');
  const obj = cabinet({ drawers: 2 });
  assert.ok(needsStage(obj));
  const frame = stage(obj);
  assert.ok(Math.abs(frame.max.y - 0.95) < 0.02, `frame top ${frame.max.y}`);
  assert.ok(!needsStage(obj), 'staged object now has lights');
  assert.ok(!needsStage(room()), 'a scene with lights is not staged');
});

test('builder helpers produce standard Three.js objects with metadata', () => {
  const b = builder();
  const box = b.box(oak, [0, 0.5, 0], 1, 1, 1, { bevel: 0.01, solid: true });
  assert.ok(box.isMesh && box.geometry.isBufferGeometry);
  assert.equal(box.userData.threefold.collision.type, 'box');
  assert.equal(box.material, oak);
  const d = b.moving('door', [1, 0, 0], { interaction: { type: 'hinge', axis: [0, 1, 0], angle: 90 } });
  assert.equal(d.userData.threefold.motion, 'independent');
  meta(d, { persistent: true });
  assert.equal(d.userData.threefold.persistent, true);
});

test('a returned scripted asset keeps its pivot, picking bounds and independent children on stage', () => {
  const root = new THREE.Mesh(new THREE.BoxGeometry(1,.5,1),oak);
  root.position.set(3,.25,-2);
  root.rotation.y = Math.PI / 4;
  meta(root,{id:'case',persistent:true,script:'./case.ts',collision:{type:'bounds'}});
  const lid = new THREE.Mesh(new THREE.BoxGeometry(1,.1,1),oak);
  lid.position.y=.3;
  meta(lid,{id:'threefold_world',interaction:{type:'hinge',axis:[1,0,0],angle:100}});
  root.add(lid);
  stage(root);
  const ir = normalize(root);
  const {groups,objects,bodies,diagnostics} = compile(ir);
  assert.deepEqual(diagnostics,[]);
  assert.equal(root.parent,null);
  assert.equal(lid.parent,root);
  assert.equal(objects.case.script,'./case.ts');
  assert.equal(objects.case.persistent,true);
  assert.equal(objects.threefold_world.parent,'case');
  assert.equal(objects.threefold_world.script,'threefold:hinge');
  assert.deepEqual(groups.get('case').position,[3,.25,-2]);
  const [x,y,z] = groups.get('threefold_world').position;
  assert.ok(Math.hypot(x,y-.3,z)<1e-6);
  assert.equal(bodies.find(b=>b.group==='case').type,'kinematic');
  assert.deepEqual(objects.case.target.size,[1.01,.51,1.01]);
  const floor = ir.nodes.find(n=>n.name==='stage_ground');
  assert.equal(floor.group,ir.nodes[0].id);
  assert.deepEqual(floor.world.slice(12,15),[3,-.01,-2]);
});

// --- functional contracts and art substitution ---
import { functional, setVisualMode } from '../packages/authoring/index.mjs';
import { diffBehaviour, behaviourOf } from '../packages/playtest/behavior.mjs';

const colliderOf = (ir, id) => compile(ir).bodies.filter((b) => b.group === id && b.collision_group === 'world').flatMap((b) => b.shapes);

test('a door contract owns collision and interaction whatever its visual', () => {
  const build = (visual) => {
    const d = functional.door({ id: 'door', width: 1.2, height: 2.1, thickness: 0.04 });
    if (visual) d.setVisual(visual);
    const g = new THREE.Group(); g.add(d.root);
    return { d, ir: normalize(g, { id: 'door_case' }) };
  };
  // a final visual that wrongly carries its own (thicker) collision
  const bogus = () => { const b = builder(); b.box(oak, [0, 1.05, 0], 1.2, 2.1, 0.04, { solid: { size: [1.2, 2.1, 0.5] } }); return b.root; };
  setVisualMode('final');
  const fin = build(bogus);
  setVisualMode('graybox');
  const gray = build(bogus);
  setVisualMode('final');
  assert.equal(fin.d.visual, 'final');
  assert.equal(gray.d.visual, 'graybox');
  assert.deepEqual(colliderOf(fin.ir, 'door'), colliderOf(gray.ir, 'door'), 'same collider with either visual');
  assert.deepEqual(colliderOf(fin.ir, 'door')[0].size, [1.2, 2.1, 0.04]);
  assert.ok(fin.ir.diagnostics.some((x) => x.code === 'contract' && /owns collision/.test(x.message)), 'visual collision is reported and ignored');
  const it = (ir) => ir.nodes.find((n) => n.id === 'door').interaction;
  assert.deepEqual(it(fin.ir), it(gray.ir));
});

test('a visual that does not fit its contract is reported', () => {
  const small = () => { const b = builder(); b.box(oak, [0, 0.9, 0], 0.8, 1.8, 0.04); return b.root; };
  const d = functional.door({ id: 'small_door' }).setVisual(small);
  const g = new THREE.Group(); g.add(d.root);
  const ir = normalize(g, { id: 'fit' });
  const msgs = ir.diagnostics.filter((x) => x.code === 'contract').map((x) => x.message).join('\n');
  assert.match(msgs, /0\.800 m along x; the contract is 1\.200 m/);
  assert.match(msgs, /1\.800 m along y/);
});

test('cabinet contract: drawers carry their contents; ids and anchors are stable', () => {
  const cab = functional.cabinet({ id: 'cab', drawers: 3 });
  const item = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.02, 0.05), brass);
  meta(item, { id: 'watch', collectible: { item: 'watch' }, persistent: true });
  cab.drawers[1].put(item, [0.1, 0]);
  const g = new THREE.Group(); g.add(cab.root);
  const c = compile(normalize(g, { id: 'cab_case' }));
  assert.deepEqual([...c.groups.keys()].sort(), ['cab_drawer_1', 'cab_drawer_2', 'cab_drawer_3', 'root', 'watch']);
  assert.equal(c.groups.get('watch').parent, 'cab_drawer_2');
  assert.equal(c.objects.cab_drawer_2.contract.type, 'drawer');
  assert.throws(() => cab.drawers[0].put(new THREE.Object3D(), [2, 0]), /outside the drawer interior/);
});

test('the behaviour diff names the first divergence and tolerates small position noise', () => {
  const run = (over = {}) => ({ ok: true, failures: [], steps: [{ kind: 'use', ok: true, result: { result: 'opening' } }],
    final_state: { player: { position: [0, 0, 1] }, inventory: {}, objects: { door: { open: true, t: 1, position: [0, 0, 0] } }, events: [{ type: 'opening', object: 'door' }, { type: 'opened', object: 'door' }], ...over } });
  assert.deepEqual(diffBehaviour(behaviourOf(run()), behaviourOf(run({ player: { position: [0.02, 0, 1] } }))), []);
  const d = diffBehaviour(behaviourOf(run()), behaviourOf(run({ events: [{ type: 'opening', object: 'door' }, { type: 'blocked', object: 'door' }], objects: { door: { open: true, t: 0.4, position: [0, 0, 0] } } })));
  assert.ok(d.some((x) => /events diverge at #1: opened:door vs blocked:door/.test(x)), d.join('\n'));
  assert.ok(d.some((x) => /door\.t: 1 vs 0\.4/.test(x)), d.join('\n'));
  assert.ok(diffBehaviour(behaviourOf(run()), behaviourOf(run({ player: { position: [0.2, 0, 1] } }))).some((x) => /0\.200 m apart/.test(x)));
});

// --- integrity: lossless batching and resource manifests ---
import { checkBatchEquivalence } from '../packages/compiler/equivalence.mjs';
import { buildManifest, verifyManifest } from '../packages/compiler/manifest.mjs';
import { spawnSync } from 'node:child_process';

test('standalone games report their own toolchain without Git errors', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-standalone-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const version of ['1.0.0', '2.0.0']) {
    const pkg = path.join(dir, version, 'node_modules/three');
    fs.mkdirSync(pkg, { recursive: true });
    fs.writeFileSync(path.join(pkg, 'package.json'), JSON.stringify({ version }));
  }
  const check = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import { toolchain } from './packages/compiler/manifest.mjs';
    for (const root of process.argv.slice(1)) {
      const { three, revision, dirty } = toolchain(root);
      console.log(three, revision, dirty);
    }`, path.join(dir, '1.0.0'), path.join(dir, '2.0.0')],
    { cwd: ROOT, encoding: 'utf8', env: { ...process.env, GIT_CEILING_DIRECTORIES: fs.realpathSync(dir) } });
  assert.equal(check.status, 0, check.stderr);
  assert.equal(check.stderr, '');
  assert.deepEqual(check.stdout.trim().split(/\r?\n/), ['1.0.0 null null', '2.0.0 null null']);
});
import fs from 'node:fs';
import os from 'node:os';
import doorScene from '../scenes/door.js';

test('semantic batching is lossless (independent triangle oracle) and the oracle catches damage', () => {
  for (const [name, root] of [['room', room({ seed: 7 })], ['door', doorScene()]]) {
    const c = compile(normalize(root, { id: name }));
    const r = checkBatchEquivalence(c);
    assert.ok(r.ok, `${name}: ${r.problems.join('; ')}`);
    assert.ok(r.triangles > 500);
  }
  const fresh = () => compile(normalize(doorScene(), { id: 'door' }));
  const mutate = (fn) => { const c = fresh(); fn(c.batches.find((b) => b.triangles > 10)); return checkBatchEquivalence(c); };
  assert.match(mutate((b) => { b.positions[4] += 0.01; }).problems.join(), /changed/, 'moved vertex');
  assert.match(mutate((b) => { for (let k = 0; k < 3; k++) [b.positions[3 + k], b.positions[6 + k]] = [b.positions[6 + k], b.positions[3 + k]]; }).problems.join(), /changed|no source/, 'flipped winding');
  assert.match(mutate((b) => { b.positions = b.positions.slice(0, -9); b.normals = b.normals.slice(0, -9); b.uvs = b.uvs.slice(0, -6); b.colors = b.colors.slice(0, -12); }).problems.join(), /triangle count/, 'dropped triangle');
  assert.match(mutate((b) => { b.uvs[0] += 0.05; }).problems.join(), /uv differs/, 'shifted UV');
});

test('the resource manifest detects missing, truncated, corrupted, resized and stale files', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-manifest-'));
  fs.mkdirSync(path.join(dir, 'out'));
  for (const f of ['a.buffer', 'b.mesh', 'c.lua', 'd.bin']) fs.writeFileSync(path.join(dir, 'out', f), `content of ${f} `.repeat(20));
  const m = buildManifest(dir, ['out'], { scene: 't' });
  assert.equal(m.resources.length, 4);
  assert.ok(verifyManifest(dir, m).ok);
  fs.rmSync(path.join(dir, 'out/a.buffer'));
  fs.writeFileSync(path.join(dir, 'out/b.mesh'), 'short');
  const c = fs.readFileSync(path.join(dir, 'out/c.lua')); c[3] ^= 1; fs.writeFileSync(path.join(dir, 'out/c.lua'), c);
  fs.appendFileSync(path.join(dir, 'out/d.bin'), 'more');
  fs.writeFileSync(path.join(dir, 'out/stale.buffer'), 'old');
  const v = verifyManifest(dir, m);
  const kinds = Object.fromEntries(v.problems.map((p) => [path.basename(p.path), p.problem]));
  assert.deepEqual(kinds, { 'a.buffer': 'missing', 'b.mesh': 'truncated', 'c.lua': 'corrupted', 'd.bin': 'mismatched', 'stale.buffer': 'unlisted' });
  fs.rmSync(dir, { recursive: true, force: true });
});

// --- textures authored on Three.js materials ---
import { encodePNG, decodePNG, materialTextures } from '../packages/scene/textures.mjs';
import { texture } from '../packages/authoring/index.mjs';
import jpeg from 'jpeg-js';

test('JPEG textures keep file orientation, flipY and data-map colour space', async (t) => {
  const { readTexture } = await import('../packages/scene/textures.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'threefold-jpeg-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'orientation.JPEG');
  const data = Buffer.alloc(16 * 16 * 4);
  for (let i = 0; i < 256; i++) {
    data[i * 4 + (i < 128 ? 0 : 2)] = 255;
    data[i * 4 + 3] = 255;
  }
  fs.writeFileSync(file, jpeg.encode({ data, width: 16, height: 16 }, 100).data);
  const tex = texture(file);
  const pixels = readTexture(tex);
  assert.deepEqual([pixels.width, pixels.height, pixels.kind, pixels.linear], [16, 16, 'file', false]);
  assert.ok(pixels.data[0] > 250 && pixels.data[2] < 5 && pixels.data[3] === 255);
  const normal = texture(file, { colorSpace: 'linear' });
  normal.flipY = false;
  const flipped = readTexture(normal);
  assert.equal(flipped.linear, true);
  assert.ok(flipped.data[2] > 250 && flipped.data[0] < 5);
  fs.writeFileSync(file, 'bad JPEG');
  assert.match(readTexture(tex).error, /orientation\.JPEG/);
});

test('PNG codec round-trips and texture() reads files in orientation', () => {
  const img = { width: 3, height: 2, data: Uint8Array.from({ length: 24 }, (_, i) => (i * 37) & 255) };
  assert.deepEqual(decodePNG(encodePNG(img)).data, img.data);
  const t = texture(new URL('./fixtures/textures/orientation.png', import.meta.url));
  const r = materialTextures(new THREE.MeshStandardMaterial({ map: t })).textures.albedo;
  assert.equal(r.width, 64);
  const px = (x, y) => Array.from(r.data.subarray((y * 64 + x) * 4, (y * 64 + x) * 4 + 3));
  assert.deepEqual(px(2, 2), [220, 40, 40], 'row 0 is the top: red top-left');
  assert.deepEqual(px(61, 61), [245, 245, 245], 'white bottom-right');
  assert.equal(r.color_space, 'srgb');
});

test('DataTexture: bottom-first rows are flipped, linear data is encoded to sRGB, ORM packs factors', () => {
  const d = new Uint8Array(2 * 2 * 4).fill(255);
  d.set([128, 0, 0, 255], 0);                          // bottom-left texel, linear 0.5 red
  const t = new THREE.DataTexture(d, 2, 2); t.needsUpdate = true;
  const r = materialTextures(new THREE.MeshStandardMaterial({ map: t })).textures.albedo;
  assert.deepEqual(Array.from(r.data.subarray(8, 11)), [188, 0, 0], 'bottom-left moved to the last row, 0.5 linear -> 188 sRGB');
  assert.equal(r.converted, 'linear->srgb');
  const rough = new THREE.DataTexture(new Uint8Array([0, 200, 0, 255]), 1, 1); rough.needsUpdate = true;
  const m = new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.25, roughnessMap: rough });
  const orm = materialTextures(m).textures.orm;
  assert.deepEqual(Array.from(orm.data.subarray(0, 3)), [255, 100, 64], 'occlusion 1, roughness 200*0.5, metallic 255*0.25');
});

test('signed normal scales survive tangent-free glTF import without changing the shared map', () => {
  const bytes = new Uint8Array([30, 200, 240, 255, 251, 31, 215, 70]);
  const normalMap = new THREE.DataTexture(bytes, 2, 1);
  normalMap.wrapS = normalMap.wrapT = THREE.RepeatWrapping;
  function bake(x, y) {
    const { textures, warnings } = materialTextures(new THREE.MeshStandardMaterial({
      normalMap, normalScale: new THREE.Vector2(x, y),
    }));
    assert.deepEqual(warnings, []);
    assert.equal(textures.normal.normal_scale, Math.max(Math.abs(x), Math.abs(y)));
    return textures.normal;
  }
  const original = bake(.74, .74);
  const flipped = bake(.74, -.74);
  assert.notEqual(original.id, flipped.id);
  assert.deepEqual([...flipped.data], [30, 55, 240, 255, 251, 224, 215, 70]);
  assert.deepEqual([...bake(-1, -1).data], [225, 55, 240, 255, 4, 224, 215, 70]);
  assert.deepEqual([...bake(-.5, 1).data], [176, 200, 240, 255, 66, 31, 215, 70]);
  assert.deepEqual([...bake(0, 0).data], [...bytes]);
  assert.deepEqual([...bytes], [30, 200, 240, 255, 251, 31, 215, 70]);
  assert.deepEqual([...original.data], [...bytes]);
});

test('texture problems are reported, not silently dropped', () => {
  const canvasTex = new THREE.CanvasTexture({ width: 4, height: 4 });
  const w = materialTextures(new THREE.MeshStandardMaterial({ map: canvasTex, bumpMap: new THREE.DataTexture(new Uint8Array(4), 1, 1) })).warnings.join('\n');
  assert.match(w, /CanvasTexture without a canvas.*canvas\(width, height\)/);
  assert.doesNotMatch(w, /bumpMap/, 'bump maps are exported (per-pixel bump in the shader)');
  const jpg = new THREE.Texture(); jpg.userData.threefold = { file: '/nowhere/x.jpg' };
  assert.match(materialTextures(new THREE.MeshStandardMaterial({ map: jpg })).warnings.join(), /not found/);
});

test('canvas(), emissive and alpha maps: pixels exported, alpha packed into the albedo, blend flagged', async () => {
  const { canvas } = await import('../packages/authoring/canvas.mjs');
  const { normalize } = await import('../packages/scene/normalize.mjs');
  const c = canvas(4, 4), g = c.getContext('2d');
  g.fillStyle = '#ff0000'; g.fillRect(0, 0, 4, 4);
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace;
  const alpha = new THREE.DataTexture(new Uint8Array(16 * 4).fill(0).map((_, i) => (i % 4 === 1 ? (i < 32 ? 255 : 64) : 255)), 4, 4); alpha.needsUpdate = true;
  const emissiveMap = new THREE.CanvasTexture(canvas(2, 2));
  const mat = new THREE.MeshStandardMaterial({ map, alphaMap: alpha, emissiveMap, transparent: true, alphaTest: 0.1 });
  const r = materialTextures(mat);
  assert.deepEqual(Array.from(r.textures.albedo.data.subarray(0, 3)), [255, 0, 0]);
  const alphas = new Set(Array.from(r.textures.albedo.data.filter((_, i) => i % 4 === 3)));
  assert.deepEqual([...alphas].sort((a, b) => a - b), [64, 255], 'alphaMap green channel in the albedo alpha');
  assert.ok(r.textures.emissive, 'emissive map exported');
  const ir = normalize(new THREE.Mesh(new THREE.PlaneGeometry(), mat), { id: 'maps' });
  const m = Object.values(ir.materials)[0];
  assert.equal(m.blend, true);
  assert.equal(m.alpha_test, 0.1);
  assert.ok(m.maps.albedo && m.maps.emissive);
});

// --- input recordings (packages/playtest/input.mjs) ---
import { validateRecording, firstDivergence, RECORDING_FORMAT, RECORDING_VERSION } from '../packages/playtest/input.mjs';

test('recordings are versioned and replays name the first diverging frame', () => {
  const ok = { format: RECORDING_FORMAT, version: RECORDING_VERSION, scene: 's', source: 's.js', frames: 10, final_state: {frame:10}, fixed_rate: 60, events: [{ f: 3, type: 'keydown', code: 'KeyW' }] };
  assert.deepEqual(validateRecording(ok), []);
  assert.match(validateRecording({...ok, final_state:null}).join(), /final_state/);
  assert.match(validateRecording({...ok, source_base:'nowhere'}).join(), /source_base/);
  assert.match(validateRecording({...ok, events:[{f:4,type:'touching'}]}).join(), /unknown input/);
  assert.match(validateRecording({...ok, events:[{f:4,type:'mousemove'}]}).join(), /coordinates/);
  for (const type of ['mousewheel','DOMMouseScroll']) {
    const event = {f:3,type,x:20,y:13,delta:-120};
    assert.deepEqual(validateRecording({...ok, events:[event]}),[]);
    assert.match(validateRecording({...ok, events:[{...event,delta:null}]}).join(),/wheel/);
  }
  const pad = {axes:[-.72,0,1,.12], buttons:Array(17).fill(0)};
  const gamepad = {f:4,type:'gamepad',pad};
  assert.deepEqual(validateRecording({...ok,events:[gamepad,{f:5,type:'gamepad',pad:null}]}),[]);
  for (const invalid of [undefined, {}, {...pad,axes:[0,0,0]}, {...pad,axes:[0,0,NaN,1]},
    {...pad,buttons:Array(17).fill(2)}, {...pad,buttons:[]}]) {
    assert.match(validateRecording({...ok,events:[{...gamepad,pad:invalid}]}).join(),/standard controller/);
  }
  assert.match(validateRecording({ ...ok, version: 99 }).join(), /version 99/);
  assert.match(validateRecording({ ...ok, events: [{ type: 'keydown' }] }).join(), /event 0/);
  const a = [{ f: 30, player: [0, 0, 0], objects: { door: { open: false, t: 0 } } }, { f: 60, player: [0, 0, 1], objects: { door: { open: true, t: 0.5 } } }];
  assert.equal(firstDivergence(a, structuredClone(a)), null);
  const b = structuredClone(a); b[1].objects.door.t = 0.4;
  assert.equal(firstDivergence(a, b).frame, 60);
  const c = structuredClone(a); c[0].player = [0.2, 0, 0];
  assert.match(firstDivergence(a, c).differences[0], /player 0.200 m apart/);
});

test('animation clips: sampled with Three.js, relative to the parent game object, animated objects independent', async () => {
  const THREE = await import('three');
  const { normalize } = await import('../packages/scene/normalize.mjs');
  const root = new THREE.Group(); root.name = 'root';
  const arm = new THREE.Group(); arm.name = 'arm'; arm.position.set(1, 0, 0); root.add(arm);
  const frame = new THREE.Group(); frame.name = 'frame'; frame.position.set(0, 2, 0); arm.add(frame);   // static, between
  const hand = new THREE.Group(); hand.name = 'hand'; frame.add(hand);
  hand.add(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), new THREE.MeshStandardMaterial()));
  const qz = (d) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), d * Math.PI / 180).toArray();
  root.animations = [
    new THREE.AnimationClip('swing', 1, [new THREE.QuaternionKeyframeTrack('arm.quaternion', [0, 1], [...qz(0), ...qz(90)])]),
    new THREE.AnimationClip('slide', 1, [new THREE.VectorKeyframeTrack('hand.position', [0, 1], [0, 0, 0, 0.5, 0, 0])]),
    new THREE.AnimationClip('bad', 1, [new THREE.NumberKeyframeTrack('ghost.visible', [0], [1])]),
  ];
  const ir = normalize(root, { id: 'anim' });
  const node = (name) => ir.nodes.find((n) => n.name === name);
  assert.equal(node('arm').motion, 'independent');
  assert.equal(node('hand').motion, 'independent');
  assert.equal(node('frame').motion, 'static');
  assert.ok(ir.diagnostics.some((d) => d.code === 'animation' && /ghost/.test(d.message)));
  const swing = ir.animations.find((c) => c.name === 'swing');
  assert.equal(swing.tracks.length, 1);
  assert.equal(swing.tracks[0].samples, 31);
  // the last sample is the end of the clip: 90° about Z
  const q = swing.tracks[0].rotation.slice(-4);
  assert.ok(Math.abs(q[2] - Math.SQRT1_2) < 1e-5 && Math.abs(q[3] - Math.SQRT1_2) < 1e-5, JSON.stringify(q));
  // hand relative to its game-object parent (arm): includes the static frame's offset
  const slide = ir.animations.find((c) => c.name === 'slide').tracks[0];
  assert.deepEqual(slide.position.slice(-3), [0.5, 2, 0]);
  assert.deepEqual(slide.position.slice(0, 3), [0, 2, 0]);
  // the source tree is back at rest after sampling
  assert.equal(arm.quaternion.w, 1);
  assert.equal(hand.position.x, 0);
});

test('glTF input: GLB with embedded PNG and clips, .gltf with external buffer and JPEG, normalized like Three.js content', async () => {
  const { loadGLTF } = await import('../packages/authoring/gltf.mjs');
  const { normalize } = await import('../packages/scene/normalize.mjs');
  const { readTexture } = await import('../packages/scene/textures.mjs');
  const crate = await loadGLTF('scenes/models/crate.glb');
  const sign = await loadGLTF('scenes/models/sign.gltf');
  assert.deepEqual(crate.animations.map((c) => c.name), ['open', 'wobble']);
  const wood = crate.scene.getObjectByName('crate_body').material.map;
  const face = sign.scene.getObjectByName('sign_panel').material.map;
  // pixels decoded in Node; glTF's top-left origin is flipped to the exporter's convention
  const w = readTexture(wood), f = readTexture(face);
  assert.equal(w.error, undefined); assert.equal(f.error, undefined);
  assert.deepEqual([w.width, w.height, f.width, f.height], [64, 64, 128, 64]);
  const px = (t, x, y) => [...t.data.subarray((y * t.width + x) * 4, (y * t.width + x) * 4 + 3)];
  // glTF images are stored top row = v 0; the exporter's convention is top row = v 1,
  // so rows come out flipped (the renders match the browser's: scenes/gltf.js)
  assert.deepEqual(px(w, 46, 63 - 14), [70, 45, 25]);             // the dark mark
  assert.notDeepEqual(px(w, 46, 14), [70, 45, 25]);
  assert.ok(px(f, 92, 31)[0] > 150 && px(f, 92, 31)[1] < 90);     // the red disc (JPEG, approximately)
  assert.ok([...globalThis.__threefold_files].some((p) => p.endsWith('sign.jpg')));
  const root = crate.scene; root.animations = crate.animations;
  const ir = normalize(root, { id: 'gltf' });
  assert.equal(ir.diagnostics.filter((d) => d.level === 'error').length, 0);
  assert.ok(ir.animations.find((c) => c.name === 'open').tracks.length === 1);
});

test('skinning: bones become game objects; the compiled skin matrices reproduce Three.js skinned vertices', async () => {
  const THREE = await import('three');
  const { normalize } = await import('../packages/scene/normalize.mjs');
  const { compile } = await import('../packages/compiler/compile.mjs');
  const mod = await import('../scenes/skinning.js');
  const root = mod.default();
  const ir = normalize(root, { id: 'skin' });
  assert.equal(ir.diagnostics.filter((d) => d.level === 'error').length, 0);
  const mesh = ir.nodes.find((n) => n.skin);
  assert.equal(mesh.skin.bones.length, 5);
  for (const b of mesh.skin.bones) assert.equal(ir.nodes.find((n) => n.id === b).motion, 'independent');
  const batch = compile(ir).batches.find((b) => b.skin === mesh.id);
  assert.ok(batch && batch.skin_index.length === batch.positions.length / 3 * 4);
  // pose the source at t = 1 and skin a vertex the way the shader does:
  // sum of weight x (bone world x bind constant) x bind-space position
  const mixer = new THREE.AnimationMixer(root); mixer.clipAction(root.animations[0]).play(); mixer.setTime(1); root.updateMatrixWorld(true);
  const sm = root.getObjectByName('tentacle'), M = (a) => new THREE.Matrix4().fromArray(a);
  for (const i of [0, 500, 1500, batch.positions.length / 3 - 1]) {
    const p = new THREE.Vector3().fromArray(batch.positions, i * 3), acc = new THREE.Vector3();
    for (let k = 0; k < 4; k++) {
      const w = batch.skin_weight[i * 4 + k]; if (!w) continue;
      const bi = batch.skin_index[i * 4 + k];
      acc.addScaledVector(p.clone().applyMatrix4(sm.skeleton.bones[bi].matrixWorld.clone().multiply(M(mesh.skin.bind[bi]))), w);
    }
    // Three.js's own CPU skinning of the same vertex
    const ref = new THREE.Vector3();
    const g = sm.geometry, P = g.attributes.position;
    let best = 0, bd = Infinity;
    for (let j = 0; j < P.count; j++) { const d = ref.fromBufferAttribute(P, j).distanceToSquared(p); if (d < bd) { bd = d; best = j; } }
    sm.getVertexPosition(best, ref); ref.applyMatrix4(sm.matrixWorld);
    assert.ok(acc.distanceTo(ref) < 1e-4, `vertex ${i}: ${acc.toArray()} vs ${ref.toArray()}`);
  }
});

test('audio: sound() emitters normalize with PositionalAudio defaults; formats and missing files are errors', async () => {
  const THREE = await import('three');
  const { sound } = await import('../packages/authoring/audio.mjs');
  const { normalize } = await import('../packages/scene/normalize.mjs');
  const root = new THREE.Group();
  const hum = sound('scenes/sounds/hum.wav', { id: 'hum', loop: true, refDistance: 2 }); hum.position.set(1, 2, 3); root.add(hum);
  root.add(sound('scenes/sounds/missing.wav', { id: 'gone' }));
  root.add(sound('scenes/sounds/hum.mp3', { id: 'mp3' }));
  const ir = normalize(root, { id: 'audio' });
  const a = ir.audio.find((x) => x.id === 'hum');
  assert.deepEqual([a.loop, a.ref_distance, a.rolloff, a.distance_model, a.positional, a.gain], [true, 2, 1, 'inverse', true, 1]);
  assert.deepEqual(a.position, [1, 2, 3]);
  assert.equal(ir.nodes.find((n) => n.id === 'hum').motion, 'independent');
  const errs = ir.diagnostics.filter((d) => d.code === 'audio').map((d) => d.message).join('\n');
  assert.match(errs, /missing\.wav not found/);
  assert.match(errs, /only \.wav .* and \.ogg/);
});

test('light grid: any number of lights; cells list exactly the lights whose range and cone reach them', async () => {
  const THREE = await import('three');
  const { buildLightGrid, LIGHT_TEX_WIDTH } = await import('../packages/compiler/lightgrid.mjs');
  const lights = [];
  for (let i = 0; i < 40; i++) lights.push({ type: 'point', position: [i - 20, 2, 0], radius: 1.5, color: [1, 1, 1], intensity: 5 });
  const cosA = Math.cos(Math.PI / 8);
  lights.push({ type: 'spot', position: [0, 3, 5], radius: 0, color: [1, 1, 1], intensity: 50, direction: [0, -1, 0], cos_outer: cosA, cos_inner: cosA });
  const bounds = new THREE.Box3(new THREE.Vector3(-21, 0, -2), new THREE.Vector3(21, 3, 8));
  const g = buildLightGrid(lights, bounds);
  assert.equal(g.count, 41);
  assert.equal(g.lights.length, 41 * 16);
  assert.equal(g.width, LIGHT_TEX_WIDTH);
  const [x0, y0, z0, cell] = g.grid_min, [nx, ny] = g.grid_dims;
  const cellOf = (p) => { const c = [0, 1, 2].map((k) => Math.floor((p[k] - [x0, y0, z0][k]) / cell)); return c[0] + nx * (c[1] + ny * c[2]); };
  const listAt = (p) => { const c = cellOf(p); for (let k = 0; k < g.cells.length; k += 3) if (g.cells[k] === c) return g.indices.slice(g.cells[k + 1], g.cells[k + 1] + g.cells[k + 2]); return []; };
  // a point light's own cell lists it; a cell 3 m away (range 1.5) does not
  assert.ok(listAt([5, 2, 0]).includes(25));
  assert.ok(!listAt([5, 2, 4]).includes(25));
  // the spot (infinite range) reaches the floor below it, not the floor behind it
  assert.ok(listAt([0, 0.2, 5]).includes(40));
  assert.ok(!listAt([0, 0.2, -1.5]).includes(40));
  // no cell lists all 41: the grid is what keeps the per-pixel loop short
  assert.ok(g.stats.max_per_cell < 10, `max per cell ${g.stats.max_per_cell}`);
  assert.equal(buildLightGrid([], bounds), null);
});

test('Points, Lines and Sprites are translated as Three.js draws them', async () => {
  const { normalize } = await import('../packages/scene/normalize.mjs');
  const root = new THREE.Group();
  const pg = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 1, 0, 0.5, 1, 0, 1, 1, 0], 3));
  pg.setAttribute('color', new THREE.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1], 3));
  const pts = new THREE.Points(pg, new THREE.PointsMaterial({ color: 0xffffff, size: 0.2, vertexColors: true }));
  pts.name = 'dust';
  const loop = new THREE.LineLoop(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0], 3)), new THREE.LineBasicMaterial({ color: 0x00ff00 }));
  loop.name = 'cable';
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0x0000ff, rotation: Math.PI / 2, sizeAttenuation: false }));
  sprite.name = 'glow'; sprite.position.set(0, 2, 0); sprite.scale.set(2, 1, 1); sprite.center.set(0, 0);
  root.add(pts, loop, sprite);
  root.add(new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2), new THREE.MeshStandardMaterial()));
  const ir = normalize(root, { id: 'thin' });
  assert.equal(ir.diagnostics.filter((d) => d.code === 'thin-converted').length, 0, 'not converted by default');
  const node = (n) => ir.nodes.find((x) => x.id.endsWith(n));
  const P = node('dust').prim, L = node('cable').prim, S = node('glow').prim;
  assert.equal(P.kind, 'points'); assert.equal(P.positions.length, 9);
  // vertex colours are linear in Three.js, sRGB in the IR
  assert.deepEqual(P.colors.slice(0, 8), [1, 0, 0, 1, 0, 1, 0, 1]);
  assert.deepEqual(ir.materials[P.material].unlit, { kind: 'points', size: 0.2, size_attenuation: true, rotation: 0, fog: true });
  // a LineLoop closes: (0,1) (1,2) (2,0)
  assert.deepEqual(L.segments, [0, 1, 1, 2, 2, 0]);
  // a sprite's corners: Three.js's unit quad moved by center (0,0), scaled (2,1), turned 90 degrees
  const corners = []; for (let i = 0; i < 8; i += 2) corners.push([S.offsets[i], S.offsets[i + 1]].map((v) => Math.round(v * 1e6) / 1e6 + 0));
  assert.deepEqual(corners, [[0, 0], [0, 2], [-1, 2], [-1, 0]]);
  assert.equal(ir.materials[S.material].unlit.size_attenuation, false);
  // 3 unlit batches beside the mesh
  const c = compile(ir);
  assert.deepEqual(c.prims.map((b) => b.kind).sort(), ['lines', 'points', 'sprite']);
  const pb = c.prims.find((b) => b.kind === 'points'), lb = c.prims.find((b) => b.kind === 'lines'), sb = c.prims.find((b) => b.kind === 'sprite');
  assert.equal(pb.vertices, 18, 'two triangles per point');
  assert.deepEqual(pb.params, [1, 0.2, 1, 0]);
  assert.equal(lb.vertices, 6, 'two vertices per segment');
  assert.deepEqual(Array.from(sb.positions.slice(0, 3)), [0, 2, 0], 'every sprite vertex is anchored at its centre');
  assert.equal(c.stats.draw_calls, c.batches.length + 3);
});

test('convertThin (explicit): sizes as in Three.js, children kept; rig.bake keeps the authored pose', async () => {
  const { convertThin } = await import('../packages/authoring/thin.mjs');
  const { rig } = await import('../packages/authoring/rig.mjs');
  const width = (o) => { o.updateMatrixWorld(true); const b = new THREE.Box3().setFromObject(o); return b.max.x - b.min.x; };
  const root = new THREE.Group();
  const s = new THREE.Sprite(new THREE.SpriteMaterial()); s.scale.set(2, 2, 1); s.name = 'sprite';
  const p = new THREE.Points(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3()]), new THREE.PointsMaterial({ size: 0.3 })); p.name = 'points';
  const label = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1)); label.name = 'label'; label.position.y = 1; p.add(label);
  root.add(s, p);
  assert.equal(convertThin(root), 2);
  assert.ok(Math.abs(width(root.getObjectByName('sprite')) - 2) < 1e-6, 'a sprite at scale 2 is 2 m wide, as in Three.js');
  const pm = root.getObjectByName('points');
  assert.ok(pm.isMesh && root.children.indexOf(pm) === 1, 'replaced in place');
  assert.equal(root.getObjectByName('label')?.parent, pm, 'children move to the replacement');
  pm.remove(label);
  assert.ok(Math.abs(width(pm) - 0.3 * Math.tan(THREE.MathUtils.degToRad(25))) < 1e-6, 'the PointsMaterial size is used');
  const r = rig({ id: 'd' }); const body = r.joint('body', { position: [0, 0.5, 0] });
  r.bake('rise', 1, (t) => { body.position.y = 0.5 + t; });
  assert.equal(body.position.y, 0.5, 'baking leaves the authored pose in place');
});

test('rig: joints keep ids and hierarchy; baked clips sample position/rotation tracks', async () => {
  const { rig } = await import('../packages/authoring/rig.mjs');
  const r = rig({ id: 'drone' });
  const body = r.joint('body', { position: [0, 0.35, 0] });
  const cam = r.joint('camera_mount', { parent: body, position: [0, 0.05, 0.12] });
  const clip = r.bake('hover', 1, (t) => {
    body.position.y = 0.35 + Math.sin(t * Math.PI * 2) * 0.04;
    cam.rotation.x = Math.sin(t * Math.PI * 2) * 0.15;
  }, { rate: 30 });
  assert.equal(clip.duration, 1);
  assert.deepEqual(clip.tracks.map((t) => t.name).sort(), ['body.position', 'camera_mount.quaternion'], 'only the channels that move become tracks');
  const { normalize } = await import('../packages/scene/normalize.mjs');
  const ir = normalize(r.root, { id: 'rig' });
  const ids = ir.nodes.map((n) => n.id);
  assert.ok(ids.includes('drone_body') && ids.includes('drone_camera_mount'), 'joints keep stable ids');
  const bodyNode = ir.nodes.find((n) => n.id === 'drone_body');
  const camNode = ir.nodes.find((n) => n.id === 'drone_camera_mount');
  assert.equal(camNode.parent, 'drone_body', 'the mount stays under the body');
  assert.equal(bodyNode.motion, 'independent', 'animated joints become motion groups');
  assert.equal(camNode.motion, 'independent');
  const anim = ir.animations.find((a) => a.name === 'hover');
  assert.ok(anim, 'the baked clip is sampled');
  const bt = anim.tracks.find((t) => t.node === 'drone_body');
  assert.ok(bt && bt.samples > 20, 'position sampled over the clip');
  // the body rises and falls: y varies and returns
  const ys = bt.position.filter((_, i) => i % 3 === 1);
  assert.ok(Math.max(...ys) - Math.min(...ys) > 0.05, 'the hover amplitude survives sampling');
  assert.ok(Math.abs(ys[0] - ys[ys.length - 1]) < 1e-3, 'the loop closes');
  const ct = anim.tracks.find((t) => t.node === 'drone_camera_mount');
  assert.ok(ct && ct.samples > 20, 'the mount rotation is sampled');
});

test('morph targets: relative deltas, weights and names in the IR; a power-of-two delta image', async () => {
  const { morphImage } = await import('../packages/compiler/backends/defold.mjs');
  const geo = new THREE.BoxGeometry(0.2, 0.2, 0.2);
  const n = geo.attributes.position.count;
  // absolute target (three.js default): every vertex 0.1 higher
  const up = new Float32Array(geo.attributes.position.array); for (let i = 1; i < up.length; i += 3) up[i] += 0.1;
  geo.morphAttributes.position = [new THREE.BufferAttribute(up, 3)];
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial());
  mesh.name = 'blob'; mesh.userData.threefold = { id: 'blob' };
  mesh.morphTargetInfluences = [0.25]; mesh.morphTargetDictionary = { rise: 0 };
  const ir = normalize(mesh, { id: 'morph' });
  assert.equal(ir.diagnostics.filter((d) => d.level === 'error').length, 0);
  const node = ir.nodes.find((x) => x.morph);
  assert.deepEqual(node.morph, { targets: 1, names: ['rise'], weights: [0.25] });
  const g = ir.geometries[node.mesh.geometry];
  const mp = g.attributes.morph_position;
  assert.equal(mp.itemSize, 3);
  for (let i = 0; i < n; i++) assert.deepEqual([mp.array[i * 3], mp.array[i * 3 + 1], mp.array[i * 3 + 2]].map((v) => Math.round(v * 1e6) / 1e6 + 0), [0, 0.1, 0], 'made relative');
  const c = compile(ir);
  const b = c.batches.find((x) => x.morph);
  assert.equal(b.morph_vertex.length, b.positions.length / 3);
  const img = morphImage(b.morph);
  for (const d of [img.width, img.height]) assert.equal(d & (d - 1), 0, 'power of two (Defold resizes others)');
  assert.ok(img.width <= 2048);
  // 100 targets is an error (64 at most)
  const many = new THREE.BoxGeometry(0.1, 0.1, 0.1);
  many.morphAttributes.position = Array.from({ length: 65 }, () => new THREE.BufferAttribute(new Float32Array(many.attributes.position.count * 3), 3));
  const m2 = new THREE.Mesh(many, new THREE.MeshStandardMaterial()); m2.updateMorphTargets();
  assert.ok(normalize(m2, { id: 'many' }).diagnostics.some((d) => d.level === 'error' && /64/.test(d.message)));
});

test('moving lights: excluded from the static cell lists, with index space reserved for them', async () => {
  const { buildLightGrid } = await import('../packages/compiler/lightgrid.mjs');
  const bounds = new THREE.Box3(new THREE.Vector3(-4, 0, -4), new THREE.Vector3(4, 3, 4));
  const lights = [
    { type: 'point', position: [0, 1, 0], radius: 2, color: [1, 1, 1], intensity: 1 },
    { type: 'point', position: [2, 1, 2], radius: 2, color: [1, 1, 1], intensity: 1, moving: { group: 'arm', offset: [1, 0, 0] } },
  ];
  const g = buildLightGrid(lights, bounds);
  const listed = new Set(); for (let k = 0; k < g.cells.length; k += 3) for (const i of g.indices.slice(g.cells[k + 1], g.cells[k + 1] + g.cells[k + 2])) listed.add(i);
  assert.ok(listed.has(0)); assert.ok(!listed.has(1), 'the moving light is listed at run time, not baked');
  assert.equal(g.stats.moving, 1);
});

test('material maps: displacement moves vertices as Three.js; bump, light and environment maps are exported', async () => {
  const { displaceGeometry, equirectUV, prefilterEnvironment, ENV_W, ENV_H, ENV_ROWS, ENV_RANGE } = await import('../packages/scene/maps.mjs');
  const mk = (h) => { const d = new Uint8Array(4 * 4 * 4).fill(h); const t = new THREE.DataTexture(d, 4, 4); t.needsUpdate = true; return t; };
  // displacement: position += normal * (h * scale + bias)
  const plane = new THREE.PlaneGeometry(1, 1, 2, 2);
  const img = { width: 4, height: 4, data: new Uint8Array(64).fill(255) };
  const { geometry } = displaceGeometry(plane, img, { scale: 0.2, bias: -0.05 });
  for (let i = 0; i < geometry.attributes.position.count; i++) assert.ok(Math.abs(geometry.attributes.position.getZ(i) - 0.15) < 1e-6);
  // three.js's equirectUv: +X at u 0.5, up at v 1
  assert.deepEqual(equirectUV(new THREE.Vector3(1, 0, 0)).map((v) => Math.round(v * 1e6) / 1e6), [0.5, 0.5]);
  assert.equal(equirectUV(new THREE.Vector3(0, 1, 0))[1], 1);
  // a uniform environment stays uniform at every level, irradiance included (RGBM decodes to it)
  const flat = { width: 32, height: 16, data: new Float32Array(32 * 16 * 3).fill(0.5) };
  const atlas = prefilterEnvironment(flat, { samples: 16 });
  assert.equal(atlas.width, ENV_W); assert.equal(atlas.height, ENV_H * ENV_ROWS);
  for (const row of [0, 3, 6]) {
    const o = (row * ENV_H + 10) * ENV_W * 4 + 40 * 4;
    const v = atlas.data[o] / 255 * atlas.data[o + 3] / 255 * ENV_RANGE;
    assert.ok(Math.abs(v - 0.5) < 0.02, `level ${row}: ${v}`);
  }
  // in normalize: maps become textures and parameters
  const scene = new THREE.Scene();
  const env = new THREE.DataTexture(new Float32Array(8 * 4 * 4).fill(1), 8, 4, THREE.RGBAFormat, THREE.FloatType);
  env.mapping = THREE.EquirectangularReflectionMapping; env.needsUpdate = true;
  scene.environment = env;
  const m = new THREE.MeshStandardMaterial({ bumpMap: mk(128), bumpScale: 2, lightMap: mk(200), lightMapIntensity: 3, displacementMap: mk(255), displacementScale: 0.1 });
  m.lightMap.channel = 1;
  const g = new THREE.PlaneGeometry(1, 1, 1, 1); g.setAttribute('uv1', g.attributes.uv.clone());
  scene.add(new THREE.Mesh(g, m));
  const ir = normalize(scene, { id: 'maps' });
  assert.equal(ir.diagnostics.filter((d) => /not exported|ignored/.test(d.message)).length, 0, ir.diagnostics.map((d) => d.message).join('; '));
  const mat = Object.values(ir.materials).find((x) => x.light);
  assert.deepEqual(mat.light, { intensity: 3, channel: 1 });
  assert.equal(mat.normal_strength, -2, 'bump: the negative strength is the bump scale');
  assert.ok(mat.maps.env && ir.textures[mat.maps.env].color_space === 'rgbm');
  assert.equal(mat.environment.intensity, 1);
  const geo = Object.values(ir.geometries)[0];
  assert.ok(Math.abs(geo.attributes.position.array[2] - 0.1) < 1e-6, 'displaced along +Z by the full scale');
  const c = compile(ir);
  assert.ok(c.batches[0].uv1, 'a light map on uv1 carries the second UV set');
});

test('rig.bake: static joints stay static (batching), validation, loop continuity, events', async () => {
  const { rig } = await import('../packages/authoring/rig.mjs');
  const { normalize } = await import('../packages/scene/normalize.mjs');
  const mesh = (m) => new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), m);
  const mat = new THREE.MeshStandardMaterial({ color: 0x808080 });
  const r = rig({ id: 'arm' });
  const base = r.joint('base'); base.add(mesh(mat));
  const still = r.joint('bracket', { parent: base, position: [0, 0.1, 0] }); still.add(mesh(mat));
  const elbow = r.joint('elbow', { parent: base, position: [0, 0.2, 0] }); elbow.add(mesh(mat));
  // a clip that moves only the elbow, and sets the bracket to its own rest value (no change)
  const swing = r.bake('swing', 2, (t) => { elbow.rotation.z = 0.5 * Math.sin(Math.PI * t); still.position.y = 0.1; }, { events: [{ time: 1.5, name: 'top' }, { time: 0.5, name: 'mid' }] });
  assert.deepEqual(swing.tracks.map((t) => t.name), ['elbow.quaternion']);
  assert.deepEqual(swing.userData.threefold.events, [{ time: 0.5, name: 'mid' }, { time: 1.5, name: 'top' }], 'events sorted by time');
  assert.deepEqual(swing.userData.threefold.warnings, [], 'a periodic clip loops cleanly');
  // a looping clip that ends elsewhere is reported; loop: false is not
  const drift = r.bake('drift', 1, (t) => { elbow.position.x = t * 0.1; });
  assert.match(drift.userData.threefold.warnings[0], /loops but joint 'elbow' ends 100\.0 mm away/);
  assert.deepEqual(r.bake('push', 1, (t) => { elbow.position.x = t * 0.1; }, { loop: false }).userData.threefold.warnings, []);
  // every clip starts from the rest pose, whatever the previous one left
  const after = r.bake('after', 1, () => {});
  assert.equal(after.tracks.length, 0, 'nothing leaks from earlier clips');
  assert.equal(elbow.position.x, 0, 'the rest pose is restored');
  // errors: non-finite values, events outside the clip or badly named, duplicate names
  assert.throws(() => r.bake('nan', 1, () => { elbow.position.y = NaN; }), /joint 'elbow' has a non-finite transform/);
  assert.throws(() => r.bake('late', 1, () => {}, { events: [{ time: 2, name: 'x' }] }), /outside the clip/);
  assert.throws(() => r.bake('bad', 1, () => {}, { events: [{ time: 0.5, name: 'a b' }] }), /event names/);
  assert.throws(() => r.bake('swing', 1, () => {}), /exists already/);
  // the compiler: the bracket is not a motion group and batches with the base; events reach the IR, warnings the diagnostics
  const ir = normalize(r.root, { id: 'arm' });
  const node = (id) => ir.nodes.find((n) => n.id === id);
  assert.equal(node('arm_elbow').motion, 'independent');
  assert.notEqual(node('arm_bracket').motion, 'independent', 'a joint no clip moves stays static');
  assert.deepEqual(ir.animations.find((a) => a.name === 'swing').events, [{ time: 0.5, name: 'mid' }, { time: 1.5, name: 'top' }]);
  assert.ok(ir.diagnostics.some((d) => d.level === 'warning' && d.node === 'drift' && /loops but/.test(d.message)), 'the loop warning is reported');
});

test('viewmodel: top-level only, its own batches and material, no shadows, its beam moves with it', async () => {
  const { meta } = await import('../packages/authoring/index.mjs');
  const mat = new THREE.MeshStandardMaterial({ color: 0x808080 });
  const box = () => new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.2), mat);
  const root = new THREE.Group(); root.name = 'scene';
  root.add(box());                                   // the world
  const held = new THREE.Group(); held.name = 'held';
  meta(held, { id: 'held', viewmodel: { fov: 55, near: 0.02 } });
  const torch = box(); torch.position.set(0.1, -0.1, -0.3); held.add(torch);
  const beam = new THREE.SpotLight(0xffffff, 10, 5, 0.3); meta(beam, { id: 'beam' }); held.add(beam, beam.target);
  root.add(held);
  const ir = normalize(root, { id: 'vm' });
  const node = ir.nodes.find((n) => n.id === 'held');
  assert.equal(node.motion, 'independent');
  assert.deepEqual(node.viewmodel, { fov: 55, near: 0.02 });
  const c = compile(ir);
  const vmBatches = c.batches.filter((b) => b.viewmodel);
  assert.equal(vmBatches.length, 1, 'the held mesh is its own batch');
  assert.equal(vmBatches[0].group, 'held');
  assert.equal(vmBatches[0].cast_shadow, false, 'a viewmodel casts no sun shadow');
  assert.ok(c.batches.some((b) => !b.viewmodel && b.cast_shadow), 'the world still casts');
  // inside another moving object, or nested in a viewmodel: an error
  const bad = new THREE.Group(); meta(bad, { id: 'arm', motion: 'independent' });
  const inner = new THREE.Group(); meta(inner, { id: 'inner', viewmodel: {} }); bad.add(inner);
  const r2 = new THREE.Group(); r2.add(bad);
  assert.ok(normalize(r2, { id: 'bad' }).diagnostics.some((d) => d.level === 'error' && d.code === 'viewmodel'), 'a nested viewmodel is refused');
  const r3 = new THREE.Group(); meta(r3, { viewmodel: {} });
  assert.ok(normalize(r3, { id: 'bad2' }).diagnostics.some((d) => d.code === 'viewmodel'), 'the root cannot be a viewmodel');
});

test('rounded boxes allow bounded detail without changing their envelope', () => {
  const b = builder();
  function count(bevelSegments) {
    const { geometry } = b.box(oak, [0, 0, 0], 2, 1, 3, { bevel: 0.1, bevelSegments });
    geometry.computeBoundingBox();
    const size = geometry.boundingBox.getSize(new THREE.Vector3());
    assert.ok(size.distanceTo(new THREE.Vector3(2, 1, 3)) < 1e-5);
    return geometry.attributes.position.count;
  }
  assert.equal(count(), count(1));
  assert.equal(count(-1), count(1));
  assert.ok(count(4) > count(1));
  assert.equal(count(99), count(8));
});

test('thin-sheet sunlight is per material and does not turn other cutouts translucent', () => {
  function sheet(factor) {
    const material = new THREE.MeshStandardMaterial({ alphaTest: .4, side: THREE.DoubleSide });
    if (factor !== undefined) meta(material, { thinTransmission: factor });
    return normalize(new THREE.Mesh(new THREE.PlaneGeometry(), material), { id: 'leaves' });
  }
  assert.equal(Object.values(sheet(.45).materials)[0].thin_transmission, .45);
  assert.equal(Object.values(sheet().materials)[0].thin_transmission, undefined);
  for (const x of [-.01, 1.01, '0.3', NaN]) {
    assert.ok(sheet(x).diagnostics.some((d) => d.code === 'thin-transmission'));
  }
});

test('sibling numbering preserves normalized names and explicit suffix collisions', () => {
  const root = new THREE.Group();
  for (const name of ['lot_3', 'lot', 'lot', 'lot 4', 'lot', 'lot_3', 'lot']) {
    root.add(meta(new THREE.Group(), { id: name.replace(' ', '_') }));
  }
  const names = normalize(root, {id: 'numbered'}).nodes.map(n => n.id);
  assert.deepEqual(names.slice(1), ['lot_3', 'lot', 'lot_2', 'lot_4', 'lot_5', 'lot_3_2', 'lot_6']);
});

test('Defold staging accepts fast lossless PNG compression and validates it before deleting anything', async () => {
  const { encodePNG, decodePNG } = await import('../packages/scene/textures.mjs');
  const { writeDefold } = await import('../packages/compiler/backends/defold.mjs');
  const source = { width: 114, height: 135, data: Uint8Array.from({ length: 114 * 135 * 4 }, (_, i) => (i * 937 + (i >> 7)) % 256) };
  assert.deepEqual(encodePNG(source), encodePNG(source, 9));
  for (const level of [0, 2, 9]) assert.deepEqual(Array.from(decodePNG(encodePNG(source, level)).data), Array.from(source.data));
  for (const level of [-1, 1.5, 10, '3']) assert.throws(() => writeDefold({}, { pngCompression: level }), /pngCompression/);
});

test('only designated materials receive rain, with a bounded scalar response', () => {
  const road = (x) => {
    const material = new THREE.MeshStandardMaterial();
    if (x !== undefined) meta(material, { rainExposure: x });
    return normalize(new THREE.Mesh(new THREE.PlaneGeometry(), material), { id: 'road' });
  };
  assert.equal(Object.values(road(.8).materials)[0].rain_exposure, .8);
  assert.equal(Object.values(road().materials)[0].rain_exposure, undefined);
  for (const x of [-.01, 1.01, '0.5', NaN]) assert.ok(road(x).diagnostics.some(d => d.code === 'rain-exposure'));
});

test('rigid batch bounds use emitted positions in component space', async t => {
  const {writeDefold} = await import('../packages/compiler/backends/defold.mjs');
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-bounds-'));
  t.after(() => fs.rmSync(project, {recursive:true, force:true}));
  const b = builder(), material = new THREE.MeshStandardMaterial();
  b.moving('leaf', [12, 5, -8], () => {
    b.box(material, [1, 2, 3], 2, 2, 2);
    b.box(material, [-3, 1, 2], 2, 4, 2);
  });
  const scene = compile(normalize(b.root,{id:'localBox'}));
  writeDefold(scene,{project,views:{front:{}},lighting:{point_lights:[]}});
  const lua = fs.readFileSync(path.join(project,'main/generated/scene.lua'),'utf8');
  assert.match(lua,/bounds = \{ -4, -1, 1, 2, 3, 4 \}/);
});

test('opaque DoubleSide emits dedicated depth and colour tags without duplicating geometry', async () => {
  const { writeDefold } = await import('../packages/compiler/backends/defold.mjs');
  const root = new THREE.Group();
  for (const [i, side] of [THREE.FrontSide, THREE.DoubleSide, THREE.DoubleSide].entries()) {
    const material = new THREE.MeshStandardMaterial({ side, alphaTest: .43, color: i+1 });
    root.add(meta(new THREE.Mesh(new THREE.PlaneGeometry(), material), { shadow: i !== 2 }));
  }
  const scene = compile(normalize(root, {id:'canopy'}));
  assert.equal(scene.stats.triangles, 6);
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-double-'));
  try {
    writeDefold(scene, {project, views:{front:{}}, lighting:{point_lights:[]}});
    const meshes = path.join(project, 'main/render');
    const used = fs.readdirSync(meshes).filter(f=>f.endsWith('.mesh')).map(f => fs.readFileSync(path.join(meshes, f), 'utf8').split('\n')[0]);
    for (const [name, tag] of [['threefold','model'],['threefold_double','model_double'],['threefold_double_noshadow','model_double_noshadow']]) {
      assert.ok(used.includes('material: "/main/materials/'+name+'.material"'));
      assert.ok(fs.readFileSync(path.join(project,'main/materials',name+'.material'),'utf8').includes('tags: "'+tag+'"'));
    }
  } finally {
    fs.rmSync(project, {recursive:true, force:true});
  }
});

test('scene data preserves Lua keywords, punctuation and control characters', async t => {
  const { writeDefold } = await import('../packages/compiler/backends/defold.mjs');
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-keys-'));
  t.after(() => fs.rmSync(project, { recursive:true, force:true }));
  const keys = 'and break do else elseif end false for function goto if in local nil not or repeat return then true until while'.split(' ');
  const props = Object.fromEntries(keys.map(k => [k, 7]));
  props.waypoint = { 'end point': 'café\n9', 'a"b': '\u00007', normal: 'C:\\user' };
  const b = builder();
  b.moving('cargo', [0,0,0], { script:'threefold:button', props }, () =>
    b.box(new THREE.MeshStandardMaterial(), [0,0,0], 1,1,1));
  writeDefold(compile(normalize(b.root, {id:'keys'})), {project,views:{front:{}},lighting:{point_lights:[]}});
  const script = fs.readFileSync(path.join(project, 'main/generated/scene.lua'), 'utf8');
  for (const key of keys) assert.ok(script.includes('["' + key + '"] = 7'), key);
  assert.ok(script.includes('["end point"] = "café\\0109"'));
  assert.ok(script.includes('["a\\"b"] = "\\0007"'));
  assert.ok(script.includes('normal = "C:\\\\user"'));
});

test('texture transforms follow the material group after metre or authored UV projection', () => {
  const materials = [0, 1, 2].map((i) => {
    const map = new THREE.DataTexture(new Uint8Array([184, 132, 100, 255]), 1, 1);
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    if (i) {
      map.repeat.set(i * 0.45, 2 / i);
      map.offset.set(0.31 * i, 0.25);
      map.center.set(0.5, 0.5);
      map.rotation = i * 0.62;
    }
    return new THREE.MeshStandardMaterial({ map });
  });
  for (const mode of ['keep', 'world', 'box']) {
    // Two groups share vertices and the third one uses an identity transform.
    const g = new THREE.PlaneGeometry(3, 1, 2);
    g.addGroup(0, 3, 1);
    g.addGroup(3, 3, 2);
    g.addGroup(6, 6, 0);
    const mesh = meta(new THREE.Mesh(g, materials), { uv: mode });
    mesh.position.set(-2, 1, 3);
    mesh.scale.set(1.25, 2, 1);
    const ir = normalize(mesh);
    assert.ok(!ir.diagnostics.some(d => d.code === 'uv-transform'));
    const { batches } = compile(ir);
    const ref = mode === 'keep' ? g : mode === 'world' ? applyWorldUVs(g, mesh.matrixWorld) : applyBoxUVs(g, mesh.scale);
    const ids = ir.nodes.find(n => n.mesh).mesh.materials;
    for (const group of g.groups) {
      const batch = batches.find(b => b.material === ids[group.materialIndex]);
      const map = materials[group.materialIndex].map;
      map.updateMatrix();
      assert.equal(batch.uvs.length, group.count * 2);
      for (let i = 0; i < group.count; i++) {
        const j = group.start + i;
        const want = new THREE.Vector2().fromBufferAttribute(ref.attributes.uv, ref.index?.getX(j) ?? j).applyMatrix3(map.matrix);
        const got = new THREE.Vector2().fromArray(batch.uvs, i * 2);
        assert.ok(got.distanceTo(want) < 1e-5, mode + ' material ' + group.materialIndex);
      }
    }
    assert.equal(checkBatchEquivalence(compile(ir)).ok, true);
  }
});

test('changing a texture matrix does not mutate shared geometry or double-transform v1 UVs', () => {
  const map = new THREE.DataTexture(new Uint8Array([184, 132, 100, 255]), 1, 1);
  map.repeat.set(3, 7);
  const g = new THREE.PlaneGeometry(), original = g.attributes.uv.array.slice();
  const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({map}));
  const ir = normalize(mesh);
  const result = compile(ir).batches[0];
  assert.deepEqual(Array.from(result.uvs.slice(0, 2)), [0, 7]);
  assert.deepEqual(g.attributes.uv.array, original);
  ir.version = 1;
  const legacy = compile(ir).batches[0];
  assert.deepEqual(Array.from(legacy.uvs.slice(0, 2)), [0, 1]);
});

test('standard materials retain per-slot filtering even when all the pixels are identical', async t => {
  const { writeDefold } = await import('../packages/compiler/backends/defold.mjs');
  const tex = (magFilter, minFilter, generateMipmaps = true) => {
    const img = new THREE.DataTexture(new Uint8Array(16).fill(255), 2, 2);
    img.wrapS = img.wrapT = THREE.RepeatWrapping;
    return Object.assign(img, { magFilter, minFilter, generateMipmaps });
  };
  const sharp = tex(THREE.NearestFilter, THREE.NearestFilter);
  const soft = tex(THREE.LinearFilter, THREE.LinearMipmapLinearFilter);
  const stepped = tex(THREE.LinearFilter, THREE.LinearMipmapNearestFilter);
  const flat = tex(THREE.NearestFilter, THREE.LinearMipmapLinearFilter, false);
  const root = new THREE.Group();
  for (const [map, emissiveMap] of [[soft, soft], [sharp, soft], [sharp, stepped], [flat, sharp]]) {
    const material = new THREE.MeshStandardMaterial({ map, emissiveMap, emissive: 0xffffff });
    root.add(new THREE.Mesh(new THREE.PlaneGeometry(), material));
  }
  const ir = normalize(root, { id: 'filtering' });
  assert.deepEqual(ir.diagnostics.filter(d => d.code === 'texture'), []);
  assert.equal(Object.keys(ir.textures).length, 1);
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-filter-'));
  t.after(() => fs.rmSync(project, { recursive:true, force:true }));
  writeDefold(compile(ir), { project, views:{front:{}}, lighting:{point_lights:[]} });
  const meshes = path.join(project, 'main/render');
  const materials = fs.readdirSync(meshes).filter(file => file.endsWith('.mesh')).map(file => {
    const mesh = fs.readFileSync(path.join(meshes,file), 'utf8');
    const target = mesh.match(/material: "(.+?)"/)[1];
    const source = fs.readFileSync(path.join(project,target), 'utf8');
    assert.match(source, /tags: "model"/);
    const modes = [0,3].map(slot => {
      const block = source.match(new RegExp('samplers\\s*\\{\\s*name: "tex'+slot+'"([^}]*)\\}'))[1];
      const min = block.match(/filter_min: FILTER_MODE_MIN_(\w+)/)[1];
      const mag = block.match(/filter_mag: FILTER_MODE_MAG_(\w+)/)[1];
      if (min === 'NEAREST' || mag === 'NEAREST') assert.doesNotMatch(block, /max_anisotropy/);
      return min + '/' + mag;
    });
    return modes.join(' ');
  });
  assert.deepEqual(materials.sort(), [
    'LINEAR_MIPMAP_LINEAR/LINEAR LINEAR_MIPMAP_LINEAR/LINEAR',
    'NEAREST/NEAREST LINEAR_MIPMAP_LINEAR/LINEAR',
    'NEAREST/NEAREST LINEAR_MIPMAP_NEAREST/LINEAR',
    'LINEAR/NEAREST NEAREST/NEAREST',
  ].sort());
});

test('shadow overrides read morph deltas from the same texture unit as the color pass', async t => {
  const { writeDefold } = await import('../packages/compiler/backends/defold.mjs');
  const { default: morph } = await import('../scenes/morph.js');
  const { default: skin } = await import('../scenes/skinning.js');
  const root = new THREE.Group();
  const shapes = morph();
  root.add(shapes.getObjectByName('blob'), shapes.getObjectByName('arm_holder'), skin());
  const texture = value => {
    const map = new THREE.DataTexture(new Uint8Array(16).fill(value), 2, 2);
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    return map;
  };
  root.traverse(o => {
    if (o.isSkinnedMesh || o.morphTargetInfluences) {
      o.material = new THREE.MeshStandardMaterial({map:texture(200), normalMap:texture(135), emissiveMap:texture(77), emissive:0xffffff});
    }
  });
  const ir = normalize(root, {id:'shadow_units'});
  const scene = compile(ir);
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-shadow-units-'));
  t.after(() => fs.rmSync(project, {recursive:true, force:true}));
  writeDefold(scene, {project, views:{front:{}}, lighting:{point_lights:[]}});
  const read = file => fs.readFileSync(path.join(project, file), 'utf8');
  const slots = file => [...read(file).matchAll(/samplers\s*\{\s*name: "(\w+)"/g)].map(m => m[1]);
  const covered = [];
  for (const b of scene.batches.filter(b => b.morph || b.skin)) {
    const kind = b.skin ? 'skinned' : 'morph';
    const mesh = read('main/render/' + b.id + '.mesh');
    const maps = ir.materials[b.material].maps;
    const surface = mesh.match(/material: "(.+?)"/)[1];
    const shadow = slots('main/materials/threefold_' + kind + '_shadow.material');
    assert.deepEqual(shadow, ['tex0','morph_data']);
    assert.deepEqual(slots(surface).slice(0,7), [...shadow,'tex1','tex2','tex3','tex4','tex5']);
    const images = [...mesh.matchAll(/textures: "\/main\/textures\/(.+?)\.png"/g)].map(m => m[1]);
    assert.deepEqual(images, [maps.albedo, b.morph ? 'morph_' + b.morph.node : 'filler_white', maps.normal, 'filler_white', maps.emissive]);
    covered.push(b.skin && b.morph ? 'skinned+morph' : kind);
  }
  assert.deepEqual(covered.sort(), ['morph','skinned','skinned+morph']);
});
