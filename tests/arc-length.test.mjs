import test from 'node:test';
import assert from 'node:assert/strict';
import { arcLength, polyline } from '../stdlib/arc-length.ts';

test('equal distances along a steep grade, round trips and clamped endpoints', () => {
  const point = t => ({x: 0, y: -4*t*t*(3-2*t), z: -6*t});
  const path = arcLength(point, 192);
  assert.ok(path.length > 7.3 && path.length < 7.5);
  assert.equal(path.parameterAt(-1), 0);
  assert.equal(path.parameterAt(path.length + 1), 1);
  assert.equal(path.distanceAt(2), path.length);
  let prev = point(0);
  for (let i=1; i<=100; i++) {
    const d = path.length*i/100;
    const t = path.parameterAt(d);
    assert.ok(Math.abs(path.distanceAt(t)-d) < 1e-10);
    const p = point(t);
    assert.ok(Math.abs(Math.hypot(p.y-prev.y,p.z-prev.z)-path.length/100) < .0001);
    prev = p;
  }
});

test('stationary spans and a three-dimensional turn', () => {
  const fixed = arcLength(() => ({x: 1,y: 2,z: 3}), 2);
  assert.equal(fixed.parameterAt(0), 0);
  const pause = arcLength(t => ({x: Math.max(0,t-.5), y: 0, z: 0}), 4);
  assert.equal(pause.parameterAt(.25), .75);
  const helix = arcLength(t => ({x: Math.sin(t), y:t, z:Math.cos(t)}), 64);
  assert.ok(Math.abs(helix.length-Math.SQRT2)<.00001);
  for (const n of [0,-1,2.5,Infinity]) assert.throws(()=>arcLength(()=>({x:0,y:0,z:0}),n));
});

test('route samples follow distance, clamp endpoints and interpolate unit directions', () => {
  const start = {x:1,y:2,z:3}, corner = {x:4,y:2,z:3}, end = {x:4,y:8,z:11};
  const path = polyline([start,corner,end]);
  assert.deepEqual(path.distances, [0,3,13]);
  assert.equal(path.length, 13);
  assert.deepEqual(path.sample(-1), {...start,dx:1,dy:0,dz:0});
  assert.deepEqual(path.sample(14), {...end,dx:0,dy:.6,dz:.8});
  const {x,y,z} = path.sample(8);
  assert.deepEqual([x,y,z], [4,5,7]);
  for(let i=0;i<=130;i++){
    const p=path.sample(i/10);
    assert.ok(Math.abs(Math.hypot(p.dx,p.dy,p.dz)-1)<1e-12);
  }
  const a=path.sample(3-.00001), b=path.sample(3+.00001);
  assert.ok(Math.hypot(a.dx-b.dx,a.dy-b.dy,a.dz-b.dz)<1e-5);
  for (const points of [[],[start],[start,start],[start,{...end,x:Infinity}],[start,{...start,x:NaN}]])
    assert.throws(()=>polyline(points));
});
