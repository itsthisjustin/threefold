import test from 'node:test';
import assert from 'node:assert/strict';
import { rng } from 'threefold/authoring';
import { rider, start, pop, advance, ground } from '../starters/scripts/skateMotion.ts';
import { course } from '../starters/skate/park.js';

function run(hz = 60) {
  const board = rider(course),
    steps = Math.ceil(90 / hz);
  const tick = (seconds, action = {}) => {
    const input = { turn: 0, push: 0, manual: false, grind: false, ...action };
    for (let i = 0; i < Math.round(seconds * hz) * steps; i++) advance(course, board, input, 1 / hz / steps);
  };
  return { board, tick, jump: (trick) => pop(course, board, trick) };
}

test('the rooftop matches the faces of each bank and the perimeter', () => {
  for (const { x, z, half, flat, run, height } of course.banks) {
    assert.equal(ground(course, x, z), height);
    assert.ok(Math.abs(ground(course, x + half + 0.5, z) - height * 0.5) < 1e-8);
    for (const side of [-1, 1]) {
      const halfway = ground(course, x, z + side * (flat + run * 0.5));
      assert.ok(Math.abs(halfway - height * 0.5) < 1e-8);
      assert.ok(ground(course, x, z + side * (flat + run)) < 1e-8);
    }
  }
  assert.equal(ground(course, course.width, course.length), course.lip);
  assert.equal(ground(course, -course.width + course.rim * 0.5, 0), course.lip / 4);
  assert.equal(ground(course, 0, course.length - course.rim), 0);
});

test('the first kickflip can become a grind, 360 flip, manual and bank at different frame rates', () => {
  for (const hz of [15, 20, 30, 60, 120, 144]) {
    const { board: s, tick, jump } = run(hz);
    tick(5);
    assert.equal(s.remaining, 90);
    assert.ok(jump(1));
    tick(0.23, { turn: 1 });
    tick(0.8, { grind: true });
    tick(0.3);
    assert.equal(s.grinds, 1, hz + ' Hz');
    assert.equal(s.grinding, true);
    assert.equal(s.rail, 0);
    assert.equal(s.y, course.rails[0].y);
    assert.equal(s.points, 0);
    assert.ok(jump(4));
    tick(1.09, { manual: true });
    assert.equal(s.manual, true);
    assert.equal(s.combo, 4);
    tick(0.53);
    assert.equal(s.combo, 0);
    assert.equal(s.bails, 0);
    assert.equal(s.points, s.bestCombo);
    assert.ok(s.points > 5850 && s.points < 6200);
  }
});

test('steering and braking work independently of the trick buttons', () => {
  const { board: s, tick } = run();
  start(s);
  tick(0.32, { turn: -0.8, push: 1 });
  assert.ok(s.speed > 7 && s.x < 0 && s.yaw < 0);
  tick(1, { push: -1 });
  assert.equal(s.speed, 0);
  const d = s.distance;
  tick(0.75, { push: -1 });
  assert.equal(s.distance, d);
  tick(0.6);
  assert.ok(s.distance > d);
});

test('the board only catches nearby rails and can steer out of a locked grind', () => {
  const miss = run();
  miss.jump(1);
  miss.tick(1.4, { grind: true });
  assert.equal(miss.board.grinds, 0);
  assert.equal(miss.board.points, 300);
  const { board: s, tick } = run();
  s.x = course.rails[0].x;
  start(s);
  tick(0.54, { grind: true });
  assert.ok(s.air && s.y > 0 && s.y < course.rails[0].y);
  tick(0.4, { grind: true });
  assert.equal(s.grinding, true);
  tick(0.65, { turn: -1 });
  assert.ok(!s.grinding && !s.air && s.x < 1);
  assert.equal(s.trick, '');
  assert.equal(s.bails, 0);
});

test('a catch counts once and a late extra flip costs only the unsaved combo', () => {
  const { board: s, tick, jump } = run();
  jump(1);
  tick(0.6);
  assert.equal(s.catchable, true);
  jump(0);
  jump(0);
  assert.equal(s.perfect, true);
  assert.equal(s.pending, 350);
  tick(0.82);
  assert.equal(s.points, 350);
  jump(1);
  tick(0.66);
  jump(4);
  tick(0.22);
  assert.equal(s.bails, 1);
  assert.equal(s.points, 350);
  assert.equal(s.pending, 0);
  assert.equal(jump(0), false);
  tick(0.8);
  assert.ok(jump(0));
});

test('a transfer requires launching up a bank and clearing its far side', () => {
  const { board: s, tick, jump } = run();
  start(s);
  s.z = 3.8;
  s.y = ground(course, 0, s.z);
  tick(0.11);
  jump(2);
  tick(1.27);
  assert.equal(s.transfers, 1);
  assert.equal(s.combo, 2);
  assert.equal(s.bails, 0);
  const uphill = run();
  uphill.board.z = -11.6;
  uphill.jump(1);
  uphill.tick(1);
  assert.equal(uphill.board.bails, 0);
  assert.equal(uphill.board.transfers, 0);
});

test('automatic airtime clears the previous trick and gives no idle score', () => {
  const { board: s, tick } = run();
  start(s);
  s.trick = 'tre';
  s.perfect = true;
  tick(3.1);
  assert.ok(s.launches > 0);
  assert.equal(s.trick, '');
  assert.equal(s.perfect, false);
  tick(89);
  assert.ok(s.done && !s.air);
  assert.ok(s.distance > 540 && s.launches > 2);
  assert.equal(s.points, 0);
  assert.ok(Math.abs(s.x) <= course.width && Math.abs(s.z) <= course.length);
});

test('a manual needs recovery before it can score again and can lose balance', () => {
  const { board: s, tick } = run();
  start(s);
  tick(0.4, { manual: true });
  tick(0.05);
  tick(0.15, { manual: true });
  assert.equal(s.manuals, 1);
  tick(0.5);
  const bank = s.points;
  assert.ok(bank > 100);
  tick(2.8, { manual: true, turn: 1 });
  assert.equal(s.bails, 1);
  assert.equal(s.points, bank);
});

test('at time up only a landed trick counts and input can no longer extend it', () => {
  for (const bail of [false, true]) {
    const { board: s, tick, jump } = run();
    jump(1);
    tick(0.62);
    if (bail) jump(4);
    s.remaining = 0.01;
    tick(0.1);
    assert.equal(s.done, false);
    assert.equal(jump(3), false);
    tick(0.4, { manual: true });
    assert.ok(s.done && !s.air && !s.manual);
    assert.equal(s.points, bail ? 0 : 300);
    const end = structuredClone(s);
    tick(3, { push: 1, turn: 1 });
    assert.deepEqual(s, end);
  }
});

test('full-length runs with mixed input stay inside the roof and clear the floor', () => {
  for (const seed of [1, 194, 999]) {
    const random = rng(seed),
      { board: s, tick, jump } = run(30);
    start(s);
    for (let i = 0; i < 470; i++) {
      if (random.chance(0.28)) jump(random.int(0, 4));
      tick(0.2, {
        push: random.range(-1, 1),
        turn: random.range(-1, 1),
        manual: random.chance(0.2),
        grind: random.chance(0.35),
      });
      assert.ok(Math.abs(s.x) <= course.width && Math.abs(s.z) <= course.length);
      assert.ok(s.y + 0.001 >= ground(course, s.x, s.z) && s.y < 7);
      assert.ok(!s.air || !s.grinding);
      assert.ok(s.speed >= 0 && s.speed <= 9.66);
    }
    assert.equal(s.done, true);
  }
});
