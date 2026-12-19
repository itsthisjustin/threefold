import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { batchScenery } from '../packages/preview/browser/batch.mjs';

test('Studio batches static meshes at their world poses without replacing the export hierarchy', () => {
  const scene = new THREE.Scene(), root = new THREE.Group();
  root.position.set(3, 1, -1);
  root.rotation.y = .6;
  scene.add(root);
  const material = new THREE.MeshStandardMaterial();
  const group = new THREE.Group();
  root.add(group);
  group.scale.set(2,1,.5);
  for (let i=0; i<6; i++) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(),material);
    m.position.set(i, i / 3, i * .1);
    m.castShadow = m.receiveShadow = true;
    group.add(m);
  }
  const objects = [...group.children];
  const before = new THREE.Box3().setFromObject(root, true);
  batchScenery(root,scene);
  assert.equal(scene.children.length,2);
  const batch = scene.children[1];
  assert.ok(batch.castShadow && batch.receiveShadow);
  assert.equal(batch.material,material);
  const after = new THREE.Box3().setFromObject(batch, true);
  assert.ok(before.min.distanceTo(after.min)<1e-5 && before.max.distanceTo(after.max)<1e-5);
  assert.ok(objects.every((o,i) => o === group.children[i] && o.visible && !o.layers.mask));
  assert.equal(batch.geometry.index.count, objects.length*36);
});

test('Studio leaves interactive, hidden, mirrored and special draw paths alone', () => {
  const scene = new THREE.Scene(), root = new THREE.Group(), geo = new THREE.BoxGeometry();
  const material = new THREE.MeshStandardMaterial();
  scene.add(root);
  const skip = [
    m => { m.userData.threefold = {motion:'independent'}; },
    m => { m.userData.threefold = {script:'./lever.ts'}; },
    m => { m.userData.threefold = {viewmodel:{}}; },
    m => { m.visible = false; },
    m => { m.scale.x = -1; },
    m => { m.renderOrder = 1; },
    m => { m.morphTargetInfluences = [0]; },
    m => { m.geometry = geo.clone(); m.geometry.setDrawRange(0,3); },
  ];
  const glass = new THREE.MeshStandardMaterial({transparent:true});
  const parent = new THREE.Group();
  parent.userData.threefold = {interaction:{type:'hinge'}};
  root.add(parent);
  for (let i=0; i<4; i++) {
    for (const mark of skip) {
      const obj = new THREE.Mesh(geo,material);
      mark(obj);
      root.add(obj);
    }
    parent.add(new THREE.Mesh(geo, material));
    root.add(new THREE.InstancedMesh(geo,material,2),new THREE.Mesh(geo,glass));
  }
  batchScenery(root,scene);
  assert.equal(scene.children.length,1);
  root.traverse(o=>assert.equal(o.layers.mask,1));
});

test('an animated parent and its children stay live while nearby scenery batches', () => {
  const root = new THREE.Group(), scene = new THREE.Scene(), wagon = new THREE.Group();
  wagon.name = 'wagon';
  scene.add(root);
  root.add(wagon);
  const material = new THREE.MeshStandardMaterial();
  const mesh = () => new THREE.Mesh(new THREE.BoxGeometry(), material);
  for (let i=0;i<5;i++) {
    wagon.add(mesh());
    root.add(mesh());
  }
  const clip = new THREE.AnimationClip('travel',1,[
    new THREE.VectorKeyframeTrack('wagon.position',[0,1],[0,0,0,1,0,0]),
  ]);
  batchScenery(root,scene,[clip]);
  assert.equal(scene.children.length,2);
  for(const o of wagon.children) assert.equal(o.layers.mask,1);
  for(const o of root.children.slice(1)) assert.equal(o.layers.mask,0);
  const mixer = new THREE.AnimationMixer(root);
  mixer.clipAction(clip).play();
  mixer.setTime(.5);
  assert.equal(wagon.children[2].getWorldPosition(new THREE.Vector3()).x,.5);
});
