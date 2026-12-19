import test from 'node:test';
import assert from 'node:assert/strict';
import { gridRay } from '../stdlib/grid-ray.ts';

test('centred grid ray visits nearest faces, even from a cell edge', () => {
  const trace = (x,z,dx,dz) => {
    const path = [];
    gridRay(x,z,dx,dz,2,5,(a,b,i,j) => {
      path.push([a,b,i,j]);
      return path.length === 2;
    });
    return path;
  };
  assert.deepEqual(trace(0,0,.6,-1), [[0,-1,0,-1],[1,-1,1,0]]);
  assert.deepEqual(trace(-.9,0,-.3,-1), [[-1,0,-1,0],[-1,-1,0,-1]]);
  assert.deepEqual(trace(1,0,-1,0), [[0,0,-1,0],[-1,0,-1,0]]);
  assert.deepEqual(trace(0,0,0,0), []);
  assert.deepEqual(trace(0,0,1,1), [[1,0,1,0],[1,1,0,1]]);
});
