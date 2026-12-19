import test from 'node:test';
import assert from 'node:assert/strict';
import interior, { roomPlan, buildingPlan, furnishings, floorHeight } from 'threefold/generators/interior';
import { intersects } from '../packages/generators/interior-plan.mjs';

test('floor plans tile each wing, keep entrance lanes clear and fit the essential pieces', () => {
  const expected = { kitchen: 'sink', bedroom: 'bed', lounge: 'sofa', study: 'desk' };
  for (const layout of ['apartment', 'railroad', 'residence'])
    for (const width of [4.6, 6]) {
      for (let seed = 1; seed <= 20; seed++) {
        const p = buildingPlan({ layout, width, depth: 4.2, seed, floors: 3 });
        for (const level of p.levels) {
          assert.equal(level.y, level.floor * floorHeight);
          for (let col = 0; col < p.cols; col++) {
            let rear = p.back;
            for (const room of level.rooms.filter((r) => r.col === col)) {
              assert.ok(Math.abs(room.z - room.depth / 2 - rear) < 1e-6);
              rear += room.depth;
              assert.ok(Math.abs(Math.abs(room.x - level.hallX) - (p.hallWidth + room.width) / 2) < 1e-6);
              assert.equal(room.furniture[0].type, expected[room.kind]);
              for (const [i, a] of room.furniture.entries()) {
                assert.ok(Math.abs(a.x) + a.w / 2 < room.width / 2);
                assert.ok(Math.abs(a.z) + a.d / 2 < room.depth / 2);
                for (const b of [...room.clear, ...room.furniture.slice(0, i)]) assert.ok(!intersects(a, b));
              }
            }
            assert.ok(Math.abs(rear - p.depth / 2) < 1e-6);
          }
        }
      }
    }
});

test('room pins survive reseeding and do not change neighbouring rooms', () => {
  const p = { floors: 3, rooms: '1L1:kitchen,3R1:bedroom' };
  const a = buildingPlan(p);
  assert.deepEqual(a, buildingPlan(p));
  for (const b of [a, buildingPlan({ ...p, seed: 78 })]) {
    assert.equal(b.levels[0].rooms[0].kind, 'kitchen');
    assert.equal(b.levels[2].rooms.find((r) => r.slot === '3R1').kind, 'bedroom');
    assert.deepEqual(b.levels[1], buildingPlan({ floors: 3, seed: b.seed }).levels[1]);
  }
  for (const rooms of ['0L1:study', '1R2:workshop', '1L1:kitchen,1L1:study'])
    assert.throws(() => buildingPlan({ rooms }), RangeError);
});

test('changing personal effects leaves gameplay space and furniture fixed', () => {
  const settings = { kind: 'study', door: 'right', reserved: [{ x: -1.8, z: 1, w: 1, d: 1.2 }] };
  const a = roomPlan({ ...settings, resident: 'botanist' });
  const b = roomPlan({ ...settings, resident: 'photographer', belongings: 45 });
  const bare = roomPlan({ ...settings, clutter: 0 });
  assert.equal(a.furniture[0].effects[0].type, 'plant');
  assert.equal(b.furniture[0].effects[0].type, 'camera');
  for (const r of [a, b]) {
    assert.deepEqual(
      r.furniture.map((item) => ({ ...item, effects: [] })),
      bare.furniture,
    );
    assert.ok(r.furniture.every((item) => !intersects(item, settings.reserved[0])));
    const group = furnishings(r);
    assert.equal(group.children.length, r.furniture.length);
    let solids = 0;
    group.traverse((o) => {
      if (o.userData.threefold?.collision) solids++;
    });
    assert.equal(solids, r.furniture.length);
  }
  const blocked = roomPlan({ reserved: [{ x: 0, z: 0, w: 10, d: 10 }] });
  assert.equal(blocked.furniture.length, 0);
  assert.ok(blocked.skipped.includes('desk'));
  assert.throws(() => roomPlan({ reserved: [{ x: 0, z: 0, w: -1, d: 1 }] }), RangeError);
});

test('isolated floors use their original rooms while stacked buildings provide a walkable route', () => {
  const opts = { layout: 'railroad', floors: 2, walls: 'full' };
  const top = interior({ ...opts, display: 'top' });
  const stacked = interior({ ...opts, display: 'stacked' });
  assert.deepEqual(top.plan.levels, stacked.plan.levels);
  assert.equal(top.assignments.length, 3);
  assert.equal(stacked.assignments.length, 6);
  assert.equal(top.player, undefined);
  assert.equal(stacked.root.getObjectByName('level_1').position.y, floorHeight);
  assert.ok(stacked.views.kitchen && stacked.views.bedroom && stacked.views.hallway);
  assert.ok(stacked.tours.upstairs.some((step) => step.assert?.player?.y_min > 3 - 0.1));
});
