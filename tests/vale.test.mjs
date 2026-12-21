import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { boots, clips, poses, sheet, spriteMaterial } from '../packages/generators/sprites.mjs';
import { dashTime, foe, footPose, hitWindow, patrol } from '../starters/scripts/valeMotion.ts';

const inClip = (tile, name) => {
  const { first, count } = clips[name];
  assert.ok(tile >= first && tile < first + count, tile + ' in ' + name);
};

test('Pixel Vale maps every named clip onto the painted pixels without resampling', () => {
  const n = sheet.rows * sheet.columns;
  const frames = Object.values(clips).flatMap(({ first, count }) =>
    Array.from({ length: count }, (_, i) => first + i)
  );
  assert.deepEqual(
    frames,
    Array.from({ length: n }, (_, i) => i)
  );
  assert.deepEqual(poses, {
    ranger: clips.idle.first,
    bat: clips.flap.first,
    hound: clips.gallop.first,
    guard: clips.march.first,
  });
  for (const [name, grid] of [
    ['upper', sheet],
    ['boots', boots],
  ]) {
    const material = spriteMaterial({}, name);
    const tex = material.map;
    assert.equal(tex, material.emissiveMap);
    assert.equal(tex.generateMipmaps, false);
    assert.equal(tex.magFilter, THREE.NearestFilter);
    assert.equal(tex.minFilter, THREE.NearestFilter);
    assert.equal(tex.image.width * grid.cell.u, grid.width);
    assert.equal(tex.image.height * grid.cell.v, grid.height);
    assert.equal(THREE.MathUtils.isPowerOfTwo(tex.image.width), true);
    assert.equal(THREE.MathUtils.isPowerOfTwo(tex.image.height), true);
  }
});

test('ground speed drives the ranger’s stride while airborne and landing poses override it', () => {
  const pose = (grounded = true, speed = 154, vy = 0, stride = 0.25, land = 0, dash = 0) =>
    footPose(clips, 0.6, grounded, speed, vy, stride, land, dash);
  inClip(pose(true, 0), 'idle');
  inClip(pose(), 'run');
  assert.equal(pose(), pose(true, -154, 0, 2.25));
  inClip(pose(false, 90, -300), 'rise');
  inClip(pose(false, 90, 160), 'fall');
  inClip(pose(true, 90, 0, 0.2, 0.12), 'land');
  inClip(pose(false, 90, 0, 0.45, 0, dashTime), 'dash');
  for (const name of ['cut', 'lift', 'thrust']) {
    assert.equal(hitWindow(name, 0), false);
    assert.equal(hitWindow(name, 0.26), name !== 'thrust');
    assert.equal(hitWindow(name, 0.5), true);
    assert.equal(hitWindow(name, 0.97), false);
  }
});

test('a guard and a hound telegraph, commit, strike and recover at each play rate', () => {
  for (const fps of [20, 30, 60, 120])
    for (const kind of ['guard', 'hound']) {
      const spawn = { kind, left: true, x: 140, y: 230, first: poses[kind], phase: 0, speed: 54 };
      const unit = foe(spawn);
      let firstHit, lastHit;
      for (let frame = 0; frame < fps * 0.78; frame++) {
        const time = (frame + 1) / fps;
        // Cross behind the attacker immediately after it begins the wind-up.
        patrol(unit, spawn, clips, time, 1 / fps, true, frame === 0 ? 170 : 90, 256, 30, 286);
        if (frame === 0) inClip(unit.pose, kind === 'guard' ? 'jab' : 'crouch');
        if (unit.dangerous) {
          assert.equal(unit.turn, 1);
          inClip(unit.pose, kind === 'guard' ? 'jab' : 'pounce');
          firstHit ??= time;
          lastHit = time;
        }
      }
      assert.ok(firstHit >= 0.18 && firstHit < 0.3 && lastHit - firstHit > 0.1);
      assert.equal(unit.dangerous, false);
      assert.ok(unit.rest > 0 && unit.charge < 0);
    }
});
