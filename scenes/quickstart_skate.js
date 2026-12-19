import * as THREE from 'three';
import { builder, rng } from 'threefold/authoring';
import { artwork, selectCell } from 'threefold/generators/paint';

import { skyline, params as skylineParams, skylineTexture } from 'threefold/generators/skyline';
import { deck, deckParams } from 'threefold/generators/deck';
import { addSounds } from './lib/soundtrack.js';

export const params = { ...deckParams, ...skylineParams };
export const saveKey = ({ seed }) => 'after_hours_v1_' + seed;
export const bindings = {
  keys: { UP: 'ollie', LEFT: 'kickflip', RIGHT: 'heelflip', DOWN: 'shove', SPACE: 'catch', V: 'tre', F: 'restart' },
  mouse: { LEFT: 'use' }, touch: 'fingers',
  gamepad: { LPAD_UP: 'ollie', LPAD_LEFT: 'kickflip', LPAD_RIGHT: 'heelflip', LPAD_DOWN: 'shove', RPAD_DOWN: 'catch', RPAD_UP: 'tre', BACK: 'restart', DISCONNECTED: 'unplug' },
};
export const stage = false;
export const display = { html5ScaleMode: 'stretch', highDpi: true, maxPixelRatio: 2 };
export const views = { hero: { eye: [0.38, 0.55, 1.29], target: [0, 0.23, 0], fov: 30 } };
function trickLine({ seed = 194 }) {
  const draw = rng(seed).child('line');
  const line = [0, 1, 2, 3];
  for (let i = 3; i > 0; i--) {
    const j = draw.int(0, i);
    [line[i], line[j]] = [line[j], line[i]];
  }
  return line;
}

const swipe = (x, y) => ({
  input: {
    touch: [
      [0.5, 0.68],
      [x, y],
    ],
  },
});
const tap = { input: { touch: [[0.5, 0.5]] } };
const keys = ['ArrowUp', 'ArrowLeft', 'ArrowRight', 'ArrowDown'];
const press = hold => ({ input: { hold, seconds: .08 } });
const until = deck => ({ until: { objects: { deck } }, timeout: 2 });
const land = input => [input, until({ catchable: true }), tap, until({ air: false })];
const tail = [.29,.68], nose = [.69,.7], flick = [.52,.3];
const bonus = { input: { fingers: [[tail,nose], [tail,flick]] } };
export const tours = {
  controller: [
    {input:{gamepad:{buttons:['LPAD_LEFT']}}}, until({catchable:true,method:'controller'}),
    {screenshot:'controller_catch'},
    {input:{gamepad:{buttons:['RPAD_DOWN']}}}, until({air:false}),
    {assert:{objects:{deck:{trick:'kickflip',landed:true,score:1}}}},
    {input:{gamepad:{buttons:['RPAD_UP']}}}, until({catchable:true}),
    {input:{gamepad:{buttons:['RPAD_DOWN']}}}, until({air:false}),
    {assert:{objects:{deck:{trick:'tre',bonus:true,score:1}}}},
    {input:{gamepad:{buttons:['BACK']}}}, {assert:{objects:{deck:{bonus:false,score:0}}}},
  ],
  persistence: options => {
    const order = trickLine(options);
    const check = deck => ({ assert: { objects: { deck } } });
    return [
      ...land(swipe(.51, .32)), ...land(bonus),
      // Quit in midair. A pending trick must never earn a stamp on reload.
      swipe(.75,.64), check({ air:true }), { reload:true },
      check({ bonus:true, score:1, air:false, stamps:[true,false,false,false] }),
      { screenshot:'saved_card' },
      ...keys.slice(1).flatMap(key => land(press(key))),
      tap, ...land(press(keys[order[0]])), { reload:true },
      check({ challenge:true, progress:1, score:4, bonus:true, air:false }),
      ...land(press(keys[order[1]])), check({ progress:2 }),
      { screenshot:'resumed_line' },
      press('f'), { reload:true }, check({ challenge:false, progress:0, score:0, bonus:false }),
    ];
  },
  fingerboard: [
    // Lifting the tail early cancels the gesture, even when the front finger moves.
    { input: { fingers: [[tail,nose], [null,flick]] } },
    { assert: { objects: { deck: { air:false, pinned:false, bonus:false, method:'touch' } } } },
    bonus, { wait:.35 }, { screenshot:'tre_flip' },
    until({ catchable:true }), tap, until({ air:false }),
    { assert: { objects: { deck: { trick:'tre', landed:true, bonus:true, score:0 } } } },
    { screenshot:'bonus' }, press('f'),
    { assert: { objects: { deck: { bonus:false, pinned:false, method:'keys' } } } },
  ],
  ollie: [
    ...land(swipe(.51, .32)),
    { assert: { objects: { deck: { trick: 'ollie', landed: true, score: 1 } },
      sounds: { rooftop: { playing: true } }, audio: { level: [.0001, .5] },
      events: ['pop', 'catch', 'wheels'].map(sound => ({ type: 'sound_started', sound })) } },
    { screenshot: 'ollie' },
  ],
  line: options => {
    const order = trickLine(options);
    return [
      ...keys.flatMap(key => land(press(key))),
      tap,
      { assert: { objects: { deck: { challenge: true, progress: 0 } } } },
      ...land(press(keys[order[0]])), ...land(press(keys[order[2]])),
      { assert: { objects: { deck: { progress: 0, breaks: 1 } } } },
      ...order.flatMap((i, n) => [
        ...land(press(keys[i])),
        { assert: { objects: { deck: { progress: n + 1 } } } },
      ]),
      { screenshot: 'line' }, tap,
      { assert: { objects: { deck: { challenge: false, score: 0, progress: 0 } } } },
    ];
  },
  flip: [
    tap,
    { assert: { objects: { deck: { air: false, score: 0 } } } },
    swipe(0.24, 0.61),
    { wait: 0.28 },
    { screenshot: 'kickflip' },
    { wait: 1.4 },
    { assert: { objects: { deck: { trick: 'kickflip', landed: false, score: 0 } } } },
    swipe(0.51, 0.32),
    until({ catchable: true }),
    tap,
    until({ air: false }),
    { assert: { objects: { deck: { trick: 'ollie', landed: true, score: 1 } } } },
    { screenshot: 'caught' },
    ...[
      [0.24, 0.64, 'kickflip'],
      [0.82, 0.65, 'heelflip'],
      [0.5, 0.92, 'shove'],
    ].flatMap(([x, y, trick], i) => [
      swipe(x, y),
      until({ catchable: true }),
      tap,
      until({ air: false }),
      { assert: { objects: { deck: { trick, landed: true, score: i + 2 } } } },
    ]),
    { screenshot: 'complete' },
    tap,
    { assert: { objects: { deck: { score: 4, challenge: true, air: false } } } },
  ],
};

function print(w, h, paint) {
  const map = artwork(w, h, paint).emissiveMap;
  return new THREE.MeshStandardMaterial({ map, roughness: 0.76 });
}

function sand(g, r, w, h, n) {
  for (let i = 0; i < n; i++) {
    g.fillStyle = r.pick(['#fff5db26', '#0b12282f', '#02082036']);
    g.fillRect(r.int(0, w), r.int(0, h), r.int(1, 4), r.int(1, 3));
  }
}

export default function afterHours(options = {}) {
  const b = builder(),
    r = rng(options.seed ?? 194);
  addSounds(b.root, new URL('./sounds/skate/', import.meta.url), {
    rooftop: { loop: true, volume: .27 }, pop: .8, catch: .56, wheels: .7, bail: .75,
  });
  const concrete = print(1024, 1024, (g) => {
    g.fillStyle = '#797775';
    g.fillRect(0, 0, 1024, 1024);
    sand(g, r, 1024, 1024, 160000);
    for (let i = 0; i < 280; i++) {
      g.strokeStyle = r.pick(['#342a2c33', '#e2ccb92a']);
      g.lineWidth = r.range(0.5, 4);
      const x = r.int(0, 1024),
        y = r.int(0, 1024);
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + r.int(-40, 90), y + 55);
      g.stroke();
    }
    g.strokeStyle = '#343039';
    g.lineWidth = 4;
    g.strokeRect(0, 0, 1024, 1024);
    g.fillStyle = '#dfa34a';
    g.fillRect(0, 174, 1024, 19);
  });
  const rail = new THREE.MeshStandardMaterial({ color: 0x252930, metalness: 0.47, roughness: 0.4 });
  const orange = new THREE.MeshStandardMaterial({ color: 0xd14d19 });
  const neon = new THREE.MeshStandardMaterial({ emissive: 0xff793b, emissiveIntensity: 3 });
  for (let x = -2; x <= 2; x++)
    for (let z = -2; z <= 1; z++)
      b.panel(concrete, [x * 1.8, 0, z * 1.8], 1.8, 1.8, { rotation: [-90, 0, 0] });
  // A low grind box, black coping and a guard rail along the roof.
  for (let i = 0; i < 4; i++)
    b.box(concrete, [0.85, 0.04 + i * 0.04, -0.78 - i * 0.15], 0.94, 0.08 + i * 0.08, 0.18, { bevel: 0.009 });
  b.box(concrete, [-0.89, 0.11, -0.85], 1.1, 0.22, 0.42, { bevel: 0.008 });
  b.box(rail, [-0.89, 0.217, -0.636], 1.1, 0.024, 0.024);
  for (const x of [-1.27, -0.53]) b.rod(orange, [x, 0, -0.45], [x, 0.225, -0.45], 0.012);
  b.rod(orange, [-1.4, 0.229, -0.45], [-0.39, 0.229, -0.45], 0.015);
  b.box(concrete, [0, 0.12, -1.54], 7, 0.24, 0.14);
  for (let i = -9; i <= 9; i++) b.box(rail, [i * 0.35, 0.58, -1.54], 0.017, 0.7, 0.017);
  for (const y of [0.31, 0.57, 0.92]) b.box(rail, [0, y, -1.54], 7, 0.012, 0.017);
  for (const x of [-1.65, 0.19, 1.61]) {
    b.rod(rail, [x, 0, -1.46], [x, 0.94, -1.46], 0.022);
    b.box(neon, [x, 0.7, -1.43], 0.015, 0.39, 0.015);
    b.light([x, 0.57, -1.36], 0xff7739, 0.22, 1.6);
  }
  // Hazy city silhouette and scattered lit windows.
  // Extend the sky upward for portrait screens. Each pixel still spans
  // the same distance, so the horizon stays put when the phone rotates.
  const extraSky = 512;
  const city = new THREE.MeshStandardMaterial({
    color: 0, metalness: 1, emissive: 0xffffff, emissiveMap: skylineTexture(skyline(options), { ...options, extraSky }),
  });
  const extra = extraSky / 256;
  b.panel(city, [0, .19 + extra/2, -2.64], 8, 3 + extra, { shadow: false });
  const line = trickLine(options);
  const labels = [];
  b.moving('deck', [0, 0.086, 0], {
    script: './scripts/skate.ts', persistent: true, props: { line, labels, view: views.hero },
  }, () => b.add(deck(options)));
  const shade = artwork(
    256,
    128,
    (g) => {
      g.scale(2, 1);
      const shadow = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      shadow.addColorStop(0, '#080713c9');
      shadow.addColorStop(1, '#08071300');
      g.fillStyle = shadow;
      g.fillRect(0, 0, 128, 128);
    },
    { transparent: true },
  );
  b.moving('contact', [0, 0.001, 0], () => {
    b.panel(shade, [0, 0, 0], 1.04, 0.39, { rotation: [-90, 0, 0], shadow: false });
  });
  const sun = new THREE.DirectionalLight(options.sky === 'midnight' ? 0x839eff : 0xffbd87, options.sky === 'midnight' ? 1.5 : 2.8);
  sun.position.set(-4, 4, -4);
  b.add(sun);
  b.add(new THREE.HemisphereLight(options.sky === 'midnight' ? 0xaaa8ff : 0xffe2c2, 0x8891cf, 1.12));
  b.light([0.04, 0.41, 0.72], 0xffb57c, 0.56, 1.36);
  // Four stamps form a line. Lit stamps persist between attempts.
  function caption(id, text, x, y, size, color, width, icon) {
    const lit = id === 'tre_stamp' || id?.startsWith('stamp') || id === 'catch_now' || id === 'complete';
    const lines = Array.isArray(text) ? text : [text];
    const w = width ?? Math.ceil(size * Math.max(...lines.map(line=>line.length)) * 0.65 + 52);
    const h = 50;
    const mat = artwork(w, h, (g,row) => {
      g.fillStyle = lit ? '#ff914f' : '#191923';
      g.beginPath();
      g.roundRect(0, 0, w, h, 12);
      g.fill();
      g.textBaseline = 'middle';
      g.textAlign = 'center';
      if (icon) {
        g.fillStyle = lit ? '#191923' : '#ff914f';
        g.font = 'bold 24px sans-serif';
        g.fillText(lit ? '✓' : icon, 24, h / 2);
      }
      g.fillStyle = lit ? '#191923' : color;
      g.font = 'bold ' + size + 'px monospace';
      g.fillText(lines[row], w / 2 + (icon ? 15 : 0), h / 2, w - (icon ? 54 : 24));
    }, { cutout: true, rows:lines.length });
    const depth = id?.startsWith('stamp') ? 0.51 : 0.52,
      unit = (2 * depth * Math.tan(Math.PI / 12)) / 720;
    const cam = new THREE.PerspectiveCamera();
    cam.position.fromArray(views.hero.eye);
    cam.lookAt(...views.hero.target);
    const pos = cam.localToWorld(new THREE.Vector3((x - 640) * unit, (360 - y) * unit, -depth));
    labels.push({id, x, y, depth, w, prompts:lines.length>1});
    const label = b.moving(id, pos.toArray(), {}, () => {
      const face = b.panel(mat, [0, 0, 0], w * unit, h * unit, { shadow:false });
      if (lines.length > 1) selectCell(face, 1, lines.length);
      face.quaternion.copy(cam.quaternion);
    });
    label.userData.previewHidden = !['title', 'ready', 'bonus'].includes(id) && !id.startsWith('basic');
  }
  caption('title', 'AFTER HOURS', 142, 54, 24, '#ff914f', 220, '⁄⁄');
  // Prompt rows follow keyboard, touch, then standard controller.
  caption('bonus', ['360 FLIP   /   V', '360 FLIP   /   2 FINGERS', '360 FLIP   /   TOP BUTTON'], 409, 54, 18, '#ffefb8', 265, '✦');
  caption('tre_stamp', '360 FLIP', 409, 54, 18, '#191923', 265, '✦');
  const names = ['OLLIE', 'KICKFLIP', 'HEELFLIP', 'SHOVE-IT'];
  names.forEach((name, i) => {
    const x = 646 + i * 151;
    const icon = ['↑', '←', '→', '↓'][i];
    caption('basic' + i, name, x, 54, 18, '#fff0db', 143, icon);
    caption('stamp' + i, name, x, 54, 18, '#191923', 143, icon);
  });
  for (let i = 0; i < 4; i++) {
    caption('goal' + i, 'LINE   ' + (i + 1) + '/4    ' + names[line[i]], 409, 54, 17, '#ffefb8', 265);
  }
  for (const [id, msg] of Object.entries({
    ready: ['ARROWS TO POP   /   SPACE TO CATCH', 'SWIPE TO POP   /   TAP TO CATCH', 'D-PAD TO POP   /   BOTTOM TO CATCH'],
    pin: 'HOLD LEFT   /   FLICK RIGHT FINGER UP',
    flick: 'RELEASE TO FLIP',
    retry_pin: 'KEEP THE TAIL DOWN UNTIL THE FLICK',
    tre_land: '360 FLIP   /   BONUS LANDED',
    air: 'WAIT FOR THE GRIP TAPE',
    catch_now: ['SPACE OR CLICK TO CATCH','TAP TO CATCH','BOTTOM BUTTON TO CATCH'],
    caught: 'CAUGHT',
    miss: ['MISSED   /   ARROWS TO RETRY','MISSED   /   FLICK TO RETRY','MISSED   /   D-PAD TO RETRY'],
    land: ['LANDED   /   TRY ANOTHER ARROW','LANDED   /   FLICK AGAIN','LANDED   /   TRY ANOTHER DIRECTION'],
    complete: ['ALL FOUR   /   SPACE FOR THE LINE','ALL FOUR LANDED   /   TAP FOR THE LINE','ALL FOUR   /   BOTTOM FOR THE LINE'],
    start_line: 'LAND THE CALLED TRICKS IN ORDER',
    broken: 'LINE BROKEN   /   START AGAIN',
    done: ['LINE COMPLETE   /   SPACE TO REPLAY','LINE COMPLETE   /   TAP TO REPLAY','LINE COMPLETE   /   BOTTOM TO REPLAY'],
    perfect: 'PERFECT CATCH',
  }))
    caption(id, msg, 640, 663, 21, '#ffebc5');
  caption('left_pad', 'HOLD', 380, 610, 19, '#ffefb8', 174, '●');
  caption('right_pad', 'FLICK UP', 900, 610, 19, '#ffefb8', 174, '↑');
  return b.root;
}
