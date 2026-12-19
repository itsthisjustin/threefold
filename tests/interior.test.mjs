import test from 'node:test';
import assert from 'node:assert/strict';
import { Box3, MeshStandardMaterial, RepeatWrapping, SRGBColorSpace } from 'three';
import interior, {
  roomPlan,
  buildingPlan,
  furnishings,
  personalEffect,
  interiorFinishes,
  floorHeight,
} from 'threefold/generators/interior';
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

test('an existing shell can own materials, collisions, table props and switched lights', () => {
  const pieces = ['desk', 'chair', 'chair'];
  const plan = roomPlan({ pieces, density: 1, clutter: 0 });
  assert.deepEqual(
    plan.furniture.map((p) => p.type),
    pieces,
  );
  assert.equal(new Set(plan.furniture.map((p) => p.id)).size, 3);
  const oak = new MeshStandardMaterial();
  const options = {
    collision: false,
    lights: false,
    material: (color, role) => (role === 'wood' ? oak : undefined),
  };
  const group = furnishings(plan, 'coastal', options);
  let hasOak = false;
  group.traverse((o) => {
    assert.ok(!o.isLight && !o.userData.threefold?.collision);
    if (o.material === oak) hasOak = true;
    if (o.isMesh) assert.equal(o.material.emissive.getHex(), 0);
  });
  assert.ok(hasOak);
  for (const type of ['plant', 'journal', 'books', 'portrait', 'camera', 'film', 'tea', 'clock', 'tools']) {
    const item = personalEffect(type, 'ember', options);
    assert.ok(Math.abs(new Box3().setFromObject(item).min.y) < 0.001, type);
  }
  assert.throws(() => roomPlan({ pieces: ['missing'] }), RangeError);
  assert.throws(() => personalEffect('missing'), RangeError);
  assert.throws(() => furnishings(plan, 'missing'), RangeError);
  assert.throws(() => furnishings(plan, 'ember', { material: () => 42 }), TypeError);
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

test('support walls, low sills and narrow gaps constrain furniture without moving the door', () => {
  const room = roomPlan({
    door: 'right',
    width: 5,
    depth: 6,
    pieces: ['bookcase', 'wardrobe'],
    supportWalls: ['left'],
    reserved: [
      { x: -2, z: -1.25, w: 1.2, d: 3.5 },
      { x: -2, z: 2.5, w: 1.2, d: 1 },
    ],
  });
  assert.deepEqual(room.skipped, ['wardrobe']);
  const [shelf] = room.furniture;
  assert.equal(shelf.yaw, 90);
  assert.ok(shelf.z - shelf.d / 2 > 0.5 && shelf.z + shelf.d / 2 < 2);
  const sill = { x: 0, z: -2, w: 5, d: 1.2, maxHeight: 0.85 };
  const window = roomPlan({ pieces: ['wardrobe', 'desk'], supportWalls: ['back'], reserved: [sill] });
  assert.deepEqual(window.skipped, ['wardrobe']);
  assert.equal(window.furniture[0].type, 'desk');
  assert.throws(() => roomPlan({ supportWalls: ['roof'] }), RangeError);
  assert.throws(() => roomPlan({ reserved: [{ ...sill, maxHeight: -1 }] }), RangeError);
});

test('beds have walking space, storage opens and nightstands back onto the headboard wall', () => {
  const walls = { back: 0, left: 90, right: -90, front: 180 };
  for (const [wall, yaw] of Object.entries(walls)) {
    for (const size of ['single', 'double']) {
      for (let seed = 1; seed <= 36; seed++) {
        const room = roomPlan({
          seed,
          kind: 'bedroom',
          door: ['front', 'back', 'left', 'right'][seed % 4],
          bedSize: size,
          width: 5.2,
          depth: 5.3,
          supportWalls: [wall],
          pieces: ['nightstand', 'bed', 'nightstand', 'wardrobe', 'chest'],
        });
        if (room.door === wall) {
          // The bed can fit beside the door in a wide room, with a
          // nightstand on the side away from the door.
          assert.ok(room.furniture.every((a) => !intersects(a, room.clear[0])));
          if (!room.furniture.some((a) => a.type === 'bed'))
            assert.ok(!room.furniture.some((a) => a.type === 'nightstand'));
          continue;
        }
        const [left, bed, right] = room.furniture;
        assert.deepEqual([left.type, bed.type, right.type], ['nightstand', 'bed', 'nightstand']);
        const horizontal = yaw % 180 === 0;
        const along = (a) => (horizontal ? a.x : a.z);
        const wide = (a) => (horizontal ? a.w : a.d);
        const back = (a) => Math.abs(horizontal ? a.z : a.x) + (horizontal ? a.d : a.w) / 2;
        assert.equal(wide(bed), size === 'single' ? 1.06 : 1.68);
        const span = (horizontal ? room.width : room.depth) / 2;
        assert.ok(span - Math.abs(along(bed)) - wide(bed) / 2 >= 0.84);
        assert.ok(Math.abs((horizontal ? room.depth : room.width) / 2 - back(bed) - 0.11) < 1e-6);
        for (const table of [left, right]) {
          assert.equal(table.yaw, yaw);
          assert.ok(Math.abs(back(table) - back(bed)) < 1e-6);
          const gap = Math.abs(along(table) - along(bed)) - (wide(table) + wide(bed)) / 2;
          assert.ok(Math.abs(gap - 0.08) < 1e-6);
        }
        assert.ok((along(left) - along(bed)) * (along(right) - along(bed)) < 0);
      }
    }
  }
  for (const door of Object.keys(walls))
    for (let seed = 0; seed < 64; seed++) {
      const plan = roomPlan({ seed, door, kind: 'bedroom', width: 4.6, depth: 4.2 });
      assert.deepEqual(
        plan.furniture.slice(0, 4).map((a) => a.type),
        ['bed', 'nightstand', 'wardrobe', 'chest'],
      );
      assert.equal(plan.access.filter((a) => a.owner === 'bed_0').length, 3);
      for (const region of plan.access) {
        assert.ok(Math.abs(region.x) + region.w / 2 <= plan.width / 2 - 0.089);
        assert.ok(Math.abs(region.z) + region.d / 2 <= plan.depth / 2 - 0.089);
        assert.ok(
          plan.furniture.every((a) => !intersects(a, region, -1e-5)),
          region.owner + ' ' + region.face,
        );
        const face = plan.furniture.find((a) => a.id === region.owner);
        const depth = face.yaw % 180 ? region.w : region.d;
        if (region.face === 'foot') assert.ok(depth >= 0.84);
        if (region.face === 'left' || region.face === 'right')
          assert.ok((face.yaw % 180 ? region.d : region.w) >= 0.75);
        if (face.type === 'chest' || face.type === 'wardrobe') assert.ok(depth >= 0.88);
      }
    }
});

test('narrow bedrooms resize the art and keep a path around the mattress', () => {
  const opts = {
    kind: 'bedroom',
    width: 3.08,
    depth: 4.25,
    door: 'right',
    supportWalls: ['back'],
    pieces: ['bed', 'nightstand'],
  };
  const room = roomPlan(opts);
  assert.deepEqual(room.skipped, []);
  const [bed, table] = room.furniture;
  assert.equal(bed.w, 1.06);
  assert.ok(bed.z - table.z > 0.76);
  const model = furnishings(room);
  const dims = new Box3().setFromObject(model.getObjectByName(bed.id), true);
  assert.ok(dims.max.x - dims.min.x <= bed.w + 0.001);
  assert.deepEqual(roomPlan({ ...opts, bedSize: 'double' }).skipped, opts.pieces);
  assert.throws(() => roomPlan({ bedSize: 'tiny' }), RangeError);
  const walkway = { x: 0, z: 0.47, w: 3, d: 0.54 };
  assert.deepEqual(roomPlan({ ...opts, reserved: [walkway] }).skipped, []);
  const obstacle = { ...walkway, occupied: true };
  assert.deepEqual(roomPlan({ ...opts, reserved: [obstacle] }).skipped, opts.pieces);
  assert.throws(() => roomPlan({ reserved: [{ ...walkway, occupied: 4 }] }), RangeError);
});

test('a constrained wall can serve a bed and a wardrobe without sacrificing the foot aisle', () => {
  const plan = roomPlan({
    kind: 'bedroom',
    width: 3.44,
    depth: 5.34,
    door: 'left',
    bedSize: 'single',
    supportWalls: ['right'],
    pieces: ['bed', 'nightstand', 'wardrobe'],
    reserved: [
      { x: 0, z: -2.29, w: 3.44, d: 0.48, maxHeight: 1.06 },
      { x: 0, z: 1.96, w: 3.44, d: 1.22 },
      { x: 1.49, z: 1.96, w: 0.39, d: 0.786, occupied: true },
    ],
  });
  assert.deepEqual(plan.skipped, []);
  const [bed, , wardrobe] = plan.furniture;
  assert.ok(bed.z < -1);
  assert.ok(wardrobe.z - bed.z - (bed.d + wardrobe.d) / 2 >= 0.75);
});

test('interior finishes share registered metre-scale albedo, normal and roughness maps', () => {
  const finish = interiorFinishes();
  for (const surface of [
    'parquet',
    'wallpaper',
    'veneer',
    'linen',
    'wool',
    'enamel',
    'terrazzo',
    'ceramic',
    'limewash',
  ]) {
    const m = finish(surface);
    assert.equal(m, finish(surface));
    assert.equal(finish(surface, 0x984811).map, m.map);
    assert.equal(m.map.colorSpace, SRGBColorSpace);
    for (const tex of [m.normalMap, m.roughnessMap]) {
      assert.ok(tex.repeat.equals(m.map.repeat));
      assert.equal(tex.image.width, m.map.image.width);
      assert.equal(tex.wrapS, RepeatWrapping);
      assert.equal(tex.wrapT, RepeatWrapping);
      assert.equal(tex.colorSpace, '');
    }
    assert.ok(['world', 'box'].includes(m.userData.threefold.uv));
  }
  assert.throws(() => finish('unknown'), RangeError);
});

test('stools and coffee tables stay with the piece they serve, including in a tight room', () => {
  for (const [anchor, companion, gap] of [
    ['sofa', 'coffee', 0.62],
    ['chair', 'coffee', 0.62],
    ['dining', 'stool', 0.12],
    ['desk', 'stool', 0.12],
  ]) {
    for (const door of ['left', 'right', 'front', 'back']) {
      for (const width of [3.2, 5.5]) {
        const room = roomPlan({ pieces: [companion, anchor], width, depth: width, door, seed: 71 });
        const owner = room.furniture.find((x) => x.type === anchor);
        const item = room.furniture.find((x) => x.type === companion);
        if (!item) {
          assert.equal(width, 3.2);
          assert.ok(room.skipped.includes(companion));
          continue;
        }
        assert.ok(owner);
        assert.equal(item.yaw, owner.yaw);
        const dx = Math.abs(item.x - owner.x) - (item.w + owner.w) / 2;
        const dz = Math.abs(item.z - owner.z) - (item.d + owner.d) / 2;
        assert.ok(Math.min(dx, dz) < 0);
        assert.ok(Math.max(dx, dz) > 0.1 && Math.max(dx, dz) <= gap + 1e-5);
      }
    }
  }
});

test('exterior windows clear cupboards, room entrances and the stair hall, and fit above low seats', () => {
  let count = 0,
    overSofa = 0;
  for (const layout of ['apartment', 'railroad', 'residence', 'hallway']) {
    for (const floors of [1, 2]) {
      const p = buildingPlan({ layout, floors });
      for (const level of p.levels)
        for (const room of level.rooms) {
          for (const [side, { u, span, picture }] of Object.entries(room.windows)) {
            const horizontal = ['back', 'front'].includes(side);
            assert.ok(side !== room.door);
            if (side === 'back') assert.ok(floors === 1 && room.row === 0 && layout !== 'hallway');
            if (side === 'front') assert.ok(room.row === p.rows - 1);
            if (side === 'right') assert.ok(room.col === 1 || p.rows === 1);
            if (side === 'left') assert.equal(room.col, 0);
            const edge = (horizontal ? room.depth : room.width) / 2;
            const extent = (horizontal ? room.width : room.depth) / 2;
            assert.ok(Math.abs(u) + span / 2 <= extent - 0.199);
            if (picture !== undefined) assert.ok(Math.abs(picture - u) > span / 2 + 0.4);
            for (const a of room.furniture) {
              const position = { front: a.z, back: -a.z, right: a.x, left: -a.x }[side];
              const centre = { front: -a.x, back: a.x, left: -a.z, right: a.z }[side];
              const setback = edge - position - (horizontal ? a.d : a.w) / 2;
              if (setback > 0.32) continue;
              if (Math.abs(centre - u) < (span + (horizontal ? a.w : a.d)) / 2) {
                assert.ok(a.h < 0.93, a.type + ' blocks ' + room.slot + ' ' + side + ' window');
                if (a.type === 'sofa') overSofa++;
              }
            }
            count++;
          }
        }
    }
  }
  assert.ok(count > 20 && overSofa > 0);
});
