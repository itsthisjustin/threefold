import * as THREE from 'three';
import { builder, rng, texture } from 'threefold/authoring';
import { artwork } from 'threefold/generators/paint';
import { skylineParams } from 'threefold/generators/skyline';
import { deck, deckParams } from 'threefold/generators/deck';
import { addSounds } from './lib/soundtrack.js';
import { course, park } from './skate/park.js';
import { scoreboard } from './skate/hud.js';

export const params = { ...deckParams, ...skylineParams };
export const saveKey = ({ seed }) => 'after_hours_v1_' + seed;
export const stage = false;
// Reserve the sun map for the roof. The distant skyline never casts onto it.
export const lighting = { shadows: { center: [0, 1, 0], radius: 36 } };
export const display = { html5ScaleMode: 'stretch', highDpi: true, maxPixelRatio: 2 };
export const views = {
  hero: {
    eye: [-0.68, 0.54, course.start + 1.22],
    target: [0, 0.149, course.start - 0.5],
    fov: 43,
    viewmodel: true,
  },
  overview: { eye: [10, 16, 27], target: [0, 0, 0], fov: 61 },
};
export const bindings = {
  keys: {
    W: 'push',
    S: 'brake',
    A: 'left',
    D: 'right',
    UP: 'push',
    DOWN: 'brake',
    LEFT: 'left',
    RIGHT: 'right',
    SPACE: 'ollie',
    J: 'kickflip',
    K: 'heelflip',
    L: 'shove',
    V: 'tre',
    E: 'grind',
    LSHIFT: 'manual',
    F: 'restart',
    P: 'pause',
    G: 'line',
    H: 'clean',
  },
  gamepad: {
    LSTICK_LEFT: 'steerLeft',
    LSTICK_RIGHT: 'steerRight',
    LSTICK_UP: 'fast',
    LSTICK_DOWN: 'slow',
    LPAD_UP: 'push',
    LPAD_DOWN: 'brake',
    LPAD_LEFT: 'left',
    LPAD_RIGHT: 'right',
    RPAD_DOWN: 'ollie',
    RPAD_LEFT: 'kickflip',
    RPAD_RIGHT: 'shove',
    RPAD_UP: 'grind',
    LSHOULDER: 'tre',
    LTRIGGER: 'heelflip',
    RSHOULDER: 'manual',
    LSTICK_CLICK: 'line',
    BACK: 'restart',
    START: 'pause',
    RSTICK_CLICK: 'clean',
    DISCONNECTED: 'unplug',
  },
  mouse: { LEFT: 'use' },
  touch: 'fingers',
};

function trickLine({ seed = 194 }) {
  const draw = rng(seed).child('line');
  const line = [0, 1, 2, 3];
  for (let i = 3; i > 0; i--) {
    const j = draw.int(0, i);
    [line[i], line[j]] = [line[j], line[i]];
  }
  return line;
}

export default function afterHours(options = {}) {
  const b = builder();
  const falcon = texture(new URL('./skate/falcon.jpg', import.meta.url));
  b.add(park(options, falcon));
  addSounds(b.root, new URL('./sounds/skate/', import.meta.url), {
    rooftop: { loop: true, volume: 0.27 },
    pop: 0.8,
    catch: 0.56,
    wheels: 0.7,
    bail: 0.75,
    rolling: { loop: true, volume: 0 },
    grinding: { loop: true, volume: 0 },
  });
  const shade = artwork(
    256,
    128,
    (g) => {
      g.scale(2, 1);
      const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      grad.addColorStop(0, '#100d23ef');
      grad.addColorStop(0.47, '#100d23b8');
      grad.addColorStop(1, '#100d2300');
      g.fillStyle = grad;
      g.fillRect(0, 0, 128, 128);
      g.fillStyle = '#100b21cc';
      for (const u of [40, 88])
        for (const v of [48, 80]) {
          g.beginPath();
          g.ellipse(u, v, 7, 5, 0, 0, 2 * Math.PI);
          g.fill();
        }
    },
    { transparent: true }
  );
  b.moving('contact', [0, 0.009, course.start], { rotation: [0, 90, 0] }, () => {
    b.panel(shade, [0, 0, 0], 1.25, 0.61, { rotation: [-90, 0, 0], shadow: false });
  });
  const hot = new THREE.MeshStandardMaterial({ color: 0xffdf66, emissive: 0xffb648, emissiveIntensity: 3 });
  for (let i = 0; i < 7; i++)
    b.moving('spark' + i, [0, 0, 0], () => {
      b.box(hot, [0, 0, 0], 0.124, 0.018, 0.017, { shadow: false });
    }).userData.previewHidden = true;
  const labels = scoreboard(b);
  b.moving(
    'deck',
    [0, 0.086, course.start],
    {
      rotation: [0, 90, 0],
      script: './scripts/skate.ts',
      persistent: true,
      props: { park: course, labels, line: trickLine(options) },
    },
    () => b.add(deck({ ...options, gripMap: falcon }))
  );
  return b.root;
}

const check = (deck) => ({ assert: { objects: { deck } } });
const until = (deck, timeout = 4) => ({ until: { objects: { deck } }, timeout });
const key = (press) => ({ input: { press } });
const pad = (buttons, seconds = 0.09, left) => ({ input: { gamepad: { buttons, left }, seconds } });
const swipe = (u, v) => ({
  input: {
    touch: [
      [0.51, 0.66],
      [u, v],
    ],
  },
});
const tail = [0.29, 0.68],
  nose = [0.69, 0.7],
  flick = [0.52, 0.3];
const bonus = {
  input: {
    fingers: [
      [tail, nose],
      [tail, flick],
    ],
  },
};
const catchThroughLanding = {
  input: { touch: [[0.52, 0.55]], until: { objects: { deck: { air: false } } }, timeout: 2 },
};
const keys = ['Space', 'j', 'k', 'l'];
const land = (action) => [action, until({ air: true }), until({ air: false, landed: true })];
export const tours = {
  recovery: [
    key('h'),
    check({ clean: true }),
    key('j'),
    until({ catchable: true }),
    key('v'),
    until({ bails: 1 }),
    check({ combo: 0, points: 0, score: 0 }),
    until({ bail: 0 }),
    key('p'),
    check({ paused: true }),
    key('l'),
    check({ pop: 2, paused: true }),
    key('p'),
    key('h'),
    ...land(key('l')),
    check({ clean: false, score: 1, paused: false, reversed: true }),
    { screenshot: 'recovery' },
  ],
  ollie: [
    ...land(swipe(0.5, 0.3)),
    until({ points: 100 }),
    check({ score: 1, active: true, trick: 'ollie', bails: 0 }),
    { assert: { sounds: { rooftop: { playing: true } }, audio: { level: [0.0001, 0.65] } } },
    { screenshot: 'roll' },
  ],
  controller: [
    pad(['RPAD_LEFT', 'RPAD_UP'], 0.23, [1, 0]),
    check({ air: true, method: 'controller', trick: 'kickflip' }),
    {
      input: {
        gamepad: { buttons: ['RPAD_UP'] },
        until: { objects: { deck: { grinding: true } } },
        timeout: 3,
      },
    },
    check({ grinds: 1 }),
    { assert: { sounds: { grinding: { playing: true } }, audio: { level: [0.0001, 0.65] } } },
    { screenshot: 'rail' },
    pad(['LSHOULDER']),
    check({ air: true, trick: 'tre' }),
    {
      input: {
        gamepad: { buttons: ['RSHOULDER'] },
        until: { objects: { deck: { manual: true } } },
        timeout: 3,
      },
    },
    check({ bonus: true, manuals: 1 }),
    { screenshot: 'manual' },
    pad(['START']),
    check({ paused: true }),
    { assert: { sounds: { rolling: { paused: true }, grinding: { paused: true } } } },
    pad(['START']),
    check({ paused: false }),
    { input: { gamepad: { left: [-0.7, 0.4], disconnect: true }, seconds: 0.18 } },
    check({ paused: true }),
    key('p'),
    check({ paused: false, method: 'keys' }),
    pad(['BACK']),
    check({ active: false, points: 0, paused: false }),
  ],
  fingerboard: [
    {
      input: {
        fingers: [
          [tail, nose],
          [null, flick],
        ],
      },
    },
    check({ air: false, pinned: false, bonus: false, method: 'touch' }),
    bonus,
    { wait: 0.3 },
    { screenshot: 'tre_flip' },
    until({ catchable: true }),
    catchThroughLanding,
    check({ air: false, pop: 1, trick: 'tre', landed: true, bonus: true, perfect: true }),
    { screenshot: 'bonus' },
    key('f'),
    check({ bonus: false, pinned: false, active: false }),
    // An otherwise simultaneous release can straddle two input frames.
    ...[[null, flick], [tail, null]].flatMap((lift) => [
      ...land({ input: { fingers: [[tail, nose], [tail, flick], lift] } }),
      check({ lastTrick: 'tre', bonus: true, pinned: false, trickLands: 1, bails: 0 }),
      key('f'),
      check({ bonus: false, pinned: false, active: false }),
    ]),
  ],
  line: (options) => {
    const order = trickLine(options);
    return [
      ...keys.flatMap((k) => land(key(k))),
      check({ score: 4 }),
      key('g'),
      check({ challenge: true, progress: 0 }),
      ...land(key(keys[order[0]])),
      ...land(key(keys[order[2]])),
      check({ breaks: 1, progress: 0 }),
      ...order.flatMap((n, i) => [...land(key(keys[n])), check({ progress: i + 1 })]),
      { screenshot: 'line' },
    ];
  },
  flip: [
    ...land(swipe(0.22, 0.62)),
    check({ trick: 'kickflip', score: 1 }),
    ...land(swipe(0.86, 0.62)),
    check({ trick: 'heelflip', score: 2 }),
    ...land(swipe(0.52, 0.89)),
    check({ lastTrick: 'shove', score: 3, trickLands: 3, bails: 0 }),
    { screenshot: 'tricks' },
  ],
  persistence: [
    ...land(key('j')),
    until({ points: 300 }),
    ...land(key('v')),
    until({ points: 850 }),
    key('k'),
    check({ air: true }),
    { reload: true },
    check({ best: 850, points: 0, bonus: true, air: false, stamps: [false, true, false, false] }),
    { screenshot: 'personal_best' },
    key('f'),
    { reload: true },
    check({ score: 0, bonus: false, best: 850 }),
  ],
};
