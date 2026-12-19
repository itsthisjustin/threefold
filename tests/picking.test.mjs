import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { walkGrid } from 'threefold/stdlib/grid';
import { pickingFrame, screenRay, screenPoint, projectPoint } from 'threefold/stdlib/picking';

test('grid visits only positive-length cell intervals and stops at a hit', () => {
  const cells = [];
  const visit = (...row) => { cells.push(row); return cells.length === 3; };
  assert.equal(walkGrid(0, 0, 2, -1, 1, 0, 8, visit), true);
  assert.deepEqual(cells, [[-1,0,2,0,1],[-2,1,2,1,2],[-3,2,2,2,3]]);
  cells.length = 0;
  assert.equal(walkGrid(.5, .5, .5, 1, 1, 1, 1.5, visit), false);
  assert.deepEqual(cells, [[0,0,0,0,.5],[1,1,1,.5,1.5]]);
  cells.length = 0;
  walkGrid(-2, 3, .1, 0, 0, 0, 6, visit);
  assert.deepEqual(cells, [[-2,3,0,0,6]]);
  for (const n of [Infinity, NaN]) {
    assert.equal(walkGrid(0,0,0,n,1,1,5,visit), false);
    assert.equal(walkGrid(0,0,0,1,1,1,n,visit), false);
  }
  assert.equal(cells.length, 1);
});

test('grid segments match independent plane crossings in all octants', () => {
  for (let n=0; n<128; n++) {
    const p = [n/5-10, -3.125, .015], v = [Math.sin(n), Math.cos(n), Math.sin(n*3.1)];
    const times = [0, 16];
    for (let axis=0; axis<3; axis++) {
      for (let plane=-32; plane<=32; plane++) {
        const t = (plane-p[axis])/v[axis];
        if (t>0 && t<16) times.push(t);
      }
    }
    times.sort((a,b)=>a-b);
    let count = 0;
    walkGrid(...p,...v,16,(i,j,k,a,b) => {
      assert.ok(Math.abs(times[count++]-a)<1e-10 && Math.abs(times[count]-b)<1e-10);
      assert.deepEqual([i,j,k], p.map((x,m)=>Math.floor(x+v[m]*(a+b)/2)));
    });
    assert.equal(count, times.length-1);
  }
});

test('camera rays match Three.js through walking, overhead, vertical and orthographic poses', () => {
  for (const aspect of [16/9, 390/844])
  for (const tilt of [0,.25,.5,.75,1]) for (const ortho of [undefined, 14]) {
    const eye = new THREE.Vector3(-4,2+tilt*20,5*(1-tilt));
    const target = new THREE.Vector3(-4,1,0);
    const degrees = 69-27*tilt;
    const lens = {eye,target,fov:degrees*Math.PI/180,ortho};
    const frame = pickingFrame(lens,aspect);
    const camera = ortho ? new THREE.OrthographicCamera(-7*aspect,7*aspect,7,-7,.05,110)
      : new THREE.PerspectiveCamera(degrees,aspect,.05,110);
    camera.position.copy(eye);
    if (tilt===1) camera.up.set(0,0,-1);
    camera.lookAt(target);
    camera.updateMatrixWorld();
    const caster = new THREE.Raycaster();
    for (const [u,v] of [[.5,.5],[.1,.9],[1,0],[.72,.63]]) {
      caster.setFromCamera(new THREE.Vector2(u*2-1,v*2-1),camera);
      const ray = screenRay(frame,u,v);
      assert.ok(caster.ray.direction.distanceTo(ray.direction)<1e-10);
      assert.ok(caster.ray.origin.distanceTo(ray.origin)<1e-10);
      const world = caster.ray.at(5,new THREE.Vector3());
      const point = projectPoint(frame,world);
      assert.ok(world.distanceTo(screenPoint(frame,u,v,point.depth))<1e-10);
      assert.ok(Math.abs(point.u-u)<1e-10 && Math.abs(point.v-v)<1e-10);
    }
    assert.equal(projectPoint(frame,eye),undefined);
    for (const depth of [0,-1,Infinity,NaN]) assert.throws(() => screenPoint(frame,.5,.5,depth),/depth/);
  }
  const eye={x:0,y:0,z:0};
  assert.throws(()=>pickingFrame({eye,target:eye},1),/direction/);
  assert.throws(()=>pickingFrame({eye,target:{...eye,z:1}},0),/lens/);
});
