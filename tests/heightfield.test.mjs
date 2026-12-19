import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { heightfieldVertices } from 'threefold/stdlib/heightfield';

test('a heightfield emits only exposed faces with outward unit normals', () => {
  function check(heights, columns, faces) {
    assert.equal(heightfieldVertices(heights, columns), 6 * faces);
    const vertices = [];
    const total = heightfieldVertices(heights, columns, (x,y,z,nx,ny,nz,i,layer) => {
      assert.ok(layer >= 0 && layer < heights[i]);
      assert.ok(x>=i%columns && x<=i%columns+1);
      assert.ok(z>=Math.floor(i/columns) && z<=Math.floor(i/columns)+1);
      const point = new Vector3(x,y,z);
      const normal = new Vector3(nx,ny,nz);
      vertices.push({point,normal});
      if(vertices.length%3===0) {
        const [a,b,c]=vertices.slice(-3);
        const face = new Vector3().crossVectors(b.point.clone().sub(a.point),c.point.clone().sub(a.point));
        for (const v of [a,b,c]) assert.equal(face.distanceTo(v.normal), 0);
      }
    });
    assert.equal(vertices.length, total);
  }
  check([], 2, 0);
  check([0,0], 1, 0);
  check([1], 1, 5);
  check([1,1], 2, 8);
  check([1,2], 1, 12);
  check([0,1,1,0], 2, 10);
  check([1,1,1,1,3,1,1,1,1], 3, 29);
  check([1,1,1,1,0,1,1,1,1], 3, 24);
});

test('invalid cells and incomplete rows fail before writing vertices', () => {
  let written = 0;
  for (const [values, columns] of [
    [[1],0], [[1],2], [[1],.5], [[1,-1],1], [[1,Infinity],1], [[1,NaN],1], [[1,.01],1],
  ]) assert.throws(() => heightfieldVertices(values, columns, () => written++));
  assert.equal(written, 0);
});
