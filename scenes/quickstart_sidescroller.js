import { params as costumes } from 'threefold/generators/sprites';
import battlements, { pad } from './showcase_sidescroller.js';
export { spriteSheet } from 'threefold/generators/sprites';
export { views } from './showcase_sidescroller.js';
export const stage = false;
export const display = { fitCamera: true };
export const params = {
  ...costumes,
  foes: { type: 'integer', default: 9, min: 7, max: 12, description: 'Enemies' },
  gap: { type: 'integer', default: 64, min: 48, max: 92, description: 'Broken span' },
};
export const bindings = {
  keys: {
    A: 'left',
    D: 'right',
    LEFT: 'left',
    RIGHT: 'right',
    W: 'jump',
    UP: 'jump',
    SPACE: 'jump',
    E: 'attack',
    LSHIFT: 'dash',
    F: 'restart',
    P: 'pause',
    H: 'clean',
  },
  touch: 'fingers',
  mouse: { LEFT: 'tap' },
  gamepad: {
    LSTICK_LEFT: 'moveLeft',
    LSTICK_RIGHT: 'moveRight',
    DISCONNECTED: 'unplug',
    LPAD_LEFT: 'left',
    LPAD_RIGHT: 'right',
    RPAD_DOWN: 'jump',
    RPAD_LEFT: 'attack',
    RPAD_RIGHT: 'dash',
    RPAD_UP: 'restart',
    START: 'pause',
  },
};
export default function game(options = {}) {
  return battlements({ ...options, playable: true });
}

const check = (ranger) => ({ assert: { objects: { ranger } } });
const hold = (hold, until, timeout = 6) => ({
  input: { hold, until: { objects: { ranger: until } }, timeout },
});
const reset = [
  { input: { press: 'f' } },
  check({ active: false, health: 3, defeated: 0, cleared: 0, x: 260 }),
];
function thumbs(actions, ranger, timeout = 9) {
  const fingers = [
    actions.map((action) => {
      const { x, y } = pad.buttons.find((b) => b.action === action);
      return [x / 1280, 1 - y / 720];
    }),
  ];
  return { input: { fingers, until: { objects: { ranger } }, timeout } };
}
export const tours = {
  combo: [
    { input: { press: 'h' } },
    check({ clean: true, active: false }),
    hold(['a', 'e'], { move: 'cut', cutting: true }),
    check({ attacks: 1 }),
    hold(['a', 'e'], { move: 'lift', cutting: true }),
    check({ attacks: 2 }),
    hold(['a', 'e'], { move: 'thrust', cutting: true }),
    check({ attacks: 3 }),
    { screenshot: 'running_thrust' },
    { input: { press: 'h' } },
    check({ clean: false }),
    ...reset,
  ],
  controller: [
    { input: { gamepad: { left: [-0.65, 0], buttons: ['RPAD_RIGHT'] }, seconds: 0.12 } },
    check({ active: true, dashes: 1, dashDirection: -1, method: 'controller' }),
    { screenshot: 'controller' },
    { input: { gamepad: { buttons: ['LPAD_LEFT', 'RPAD_LEFT'], disconnect: true }, seconds: 0.17 } },
    check({ paused: true, method: 'keys' }),
    { wait: 0.35 },
    check({ paused: true }),
    { input: { gamepad: { buttons: ['START'] } } },
    check({ paused: false }),
    { input: { gamepad: { buttons: ['RPAD_DOWN'] } } },
    check({ grounded: false }),
    { input: { gamepad: { buttons: ['RPAD_UP'] } } },
    check({ active: false, dashes: 0, x: 260 }),
  ],
  pause: [
    hold('w', { airborne: true }),
    { input: { press: 'p' } },
    check({ paused: true, grounded: false }),
    { input: { hold: ['e', 'd', 'ShiftLeft'], seconds: 1.1 } },
    check({ paused: true, grounded: false, dashes: 0, attacks: 0, health: 3, x: 260 }),
    { assert: { sounds: { wind: { playing: false, paused: true } }, audio: { output: [0, 0.0001] } } },
    { screenshot: 'paused' },
    { input: { touch: [[0.5, 0.54]] } },
    check({ paused: false, attacks: 0 }),
    { until: { objects: { ranger: { grounded: true } } }, timeout: 2 },
    {
      assert: {
        sounds: { wind: { playing: true, paused: false } },
        audio: { level: [0.0001, 0.68], output: [0.0001, 1] },
      },
    },
    { input: { touch: [[pad.pause.x / 1280, 1 - pad.pause.y / 720]] } },
    check({ paused: true }),
    ...reset,
    check({ paused: false }),
    { assert: { sounds: { wind: { playing: true, paused: false } } } },
  ],
  touch({ foes }) {
    return [
      thumbs(['left', 'strike'], { leftWall: true }),
      { screenshot: 'thumbs' },
      thumbs(['jump', 'strike'], { leftClear: true }),
      thumbs(['right'], { edge: true, collected: true }),
      thumbs(['right', 'jump'], { crossed: true }),
      thumbs(['strike'], { unlocked: true }, 11),
      check({ cleared: foes }),
      thumbs(['right'], { won: true }),
      { screenshot: 'touch_win' },
      { input: { touch: [[0.5, 0.5]] } },
      check({ done: false, active: false, health: 3 }),
      thumbs(['left', 'dash'], { dashes: 1 }),
      check({ dashDirection: -1 }),
      ...reset,
    ];
  },
  jump: [
    hold('w', { airborne: true }),
    hold('e', { attacks: 1 }),
    { screenshot: 'strike' },
    hold('e', { grounded: true }),
    {
      assert: {
        sounds: { wind: { playing: true } },
        audio: { level: [0.0001, 0.68] },
        events: [
          { type: 'sound_started', sound: 'leap' },
          { type: 'sound_started', sound: 'blade' },
        ],
      },
    },
    hold(['a', 'ShiftLeft'], { dashes: 1 }),
    check({ dashReady: false, dashDirection: -1 }),
    { screenshot: 'dash' },
    ...reset,
  ],
  crossing({ foes }) {
    return [
      { screenshot: 'spawn' },
      hold(['a', 'e'], { leftWall: true }),
      hold(['w', 'e'], { leftClear: true }, 9),
      { screenshot: 'left' },
      hold('d', { edge: true, collected: true }),
      hold(['d', 'w', 'e'], { crossed: true }),
      { screenshot: 'crossing' },
      hold('e', { unlocked: true }, 11),
      check({ defeated: foes, cleared: foes }),
      { screenshot: 'gate' },
      hold('d', { done: true }),
      check({ won: true }),
      { screenshot: 'win' },
      ...reset,
    ];
  },
  fall: [hold('d', { done: true }), check({ won: false, fell: true }), { screenshot: 'fall' }, ...reset],
  ambush: [
    { input: { press: 'a' } },
    { until: { objects: { ranger: { done: true } } }, timeout: 13 },
    check({ health: 0, fell: false, won: false }),
    { screenshot: 'overrun' },
    ...reset,
  ],
};
