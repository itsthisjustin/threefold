import * as THREE from 'three';
import { streetPlan, params as streetParams } from 'threefold/generators/street';
import lastStop, { encounter, pad, spawn, views } from './showcase_wave_shooter.js';
export { views };
export const stage = false;
export const display = { fitCamera: true };
export const lighting = { shadows: { center: [0, 1, 0], radius: 16 } };
export const params = {
  ...streetParams,
  crowd: { type: 'integer', min: 8, max: 18, default: 14, description: 'Enemies per wave' },
};
export const bindings = {
  keys: {
    W: 'forward', A: 'left', S: 'back', D: 'right', UP: 'forward', DOWN: 'back', LEFT: 'left', RIGHT: 'right',
    E: 'fire', SPACE: 'fire', R: 'reload', LSHIFT: 'dodge', F: 'restart', P: 'pause',
  },
  touch: 'fingers',
  mouse: { LEFT: 'aim' },
  gamepad: {
    LSTICK_LEFT:'walkLeft', LSTICK_RIGHT:'walkRight', LSTICK_UP:'walkForward', LSTICK_DOWN:'walkBack',
    RSTICK_LEFT:'aimLeft', RSTICK_RIGHT:'aimRight', RSTICK_UP:'aimUp', RSTICK_DOWN:'aimDown',
    DISCONNECTED:'unplug',
    LPAD_UP: 'forward', LPAD_DOWN: 'back', LPAD_LEFT: 'left', LPAD_RIGHT: 'right',
    RPAD_DOWN: 'fire', RPAD_LEFT: 'reload', RPAD_RIGHT: 'dodge', RPAD_UP: 'restart', START: 'pause',
  },
};
export default function game(options = {}) {
  return lastStop({ ...options, playable: true });
}

const hold = (key, seconds = .1) => ({ input: { hold: key, seconds } });
const check = survivor => ({ assert: { objects: { survivor } } });
const until = (survivor, timeout = 5) => ({ until: { objects: { survivor } }, timeout });

const holdUntil = (key, survivor, timeout) => ({
  input: { hold: key, until: { objects: { survivor } }, timeout },
});

function padButton(action) {
  const {x,y} = pad.buttons.find(b => b.action === action);
  return [x/1280,1-y/720];
}
const stick = [(pad.stick.x + pad.stick.radius)/1280,1-pad.stick.y/720];
const touchUntil = (points,survivor,timeout=4) => ({
  input: { fingers:[points], until:{objects:{survivor}}, timeout },
});
function project({x,z}) {
  const { eye, target, fov } = views.hero;
  const cam = new THREE.PerspectiveCamera(fov,16/9,.03,300);
  cam.position.fromArray(eye);
  cam.lookAt(...target);
  cam.updateMatrixWorld();
  return new THREE.Vector3(x,Math.abs(z) > 4.15 ? 1.35 : 1.17,z).project(cam);
}
export const tours = {
  controller(options) {
    // The nearest foe is #0. Aim at a different, well separated target
    // so a fallback to auto-fire cannot pass the check.
    const origin = project(spawn);
    const directions = encounter(streetPlan(options),0,options.crowd).map(enemy => {
      const p = project(enemy).sub(origin);
      return new THREE.Vector2(p.x*16/9,p.y).normalize();
    });
    const gap = v => Math.min(...directions.filter(w => w!==v).map(w => v.distanceTo(w)));
    const target = directions.slice(1).sort((a,b) => gap(b)-gap(a))[0];
    return [
      {input:{gamepad:{left:[-.6,0],right:target.toArray()},until:{objects:{survivor:{shots:1}}},timeout:2}},
      check({kills:1,ammo:5,lastTarget:directions.indexOf(target),method:'controller'}),{screenshot:'twin_stick'},
      {input:{gamepad:{left:[1,0],buttons:['RPAD_RIGHT'],disconnect:true},seconds:.12}},
      check({paused:true,dodges:1,steering:false,method:'keys'}),
      {input:{gamepad:{buttons:['START']}}},check({paused:false,steering:false}),
      {input:{gamepad:{buttons:['RPAD_LEFT']}}},check({reloading:true}),until({ammo:6}),
      {input:{gamepad:{buttons:['RPAD_UP']}}},check({active:false,shots:0}),
    ];
  },
  pause: [
    {input:{press:'e'}}, {input:{press:'r'}},
    {input:{touch:[[pad.pause.x/1280,1-pad.pause.y/720]]}},
    check({paused:true,reloading:true,shots:1,ammo:5}),
    {input:{fingers:[[stick,padButton('fire')]],seconds:1.35}},
    check({paused:true,steering:false,shots:1,reloading:true,ammo:5,health:3}),
    {assert:{sounds:{street:{playing:false,paused:true}},audio:{output:[0,.0001]}}},
    {screenshot:'paused'},
    {input:{press:'p'}}, until({paused:false,reloading:false,ammo:6}),
    check({steering:false,shots:1}),
    {assert:{sounds:{street:{playing:true,paused:false}},audio:{level:[.0001,.65],output:[.0001,1]}}},
    {input:{click:[pad.pause.x/1280,1-pad.pause.y/720]}}, check({paused:true}),
    hold('f'), check({active:false,paused:false,shots:0,ammo:6}),
    {assert:{sounds:{street:{playing:true,paused:false},shot:{playing:false,paused:false}}}},
  ],
  touch: [
    touchUntil([stick,padButton('fire')], {steering:true,shots:1}),
    check({steering:false,kills:1}), {screenshot:'thumbs'},
    touchUntil([stick,padButton('dodge')], {dodges:1}),
    {input:{touch:[padButton('reload')]}}, check({reloading:true}),
    until({reloading:false,ammo:6}), {screenshot:'reload'},
    hold('f'), check({active:false,steering:false,health:3}),
  ],
  aim(options) {
    const p = project(encounter(streetPlan(options),0,options.crowd)[0]);
    return [
      { screenshot: 'street' },
      { input: { click: [(p.x + 1) / 2, (1 - p.y) / 2] } },
      check({ kills: 1, lastTarget: 0, ammo: 5, shots: 1 }),
      { screenshot: 'first_shot' },
      hold('r'), check({ reloading: true }),
      until({ reloading: false, ammo: 6, grounded: 1 }),
      { assert: { sounds: { street: { playing: true } }, audio: { level: [.0001, .65] },
        events: ['shot', 'reload'].map(sound => ({ type: 'sound_started', sound })) } },
      { screenshot: 'knockdown' },
      hold(['d', 'ShiftLeft'], .18), check({ dodges: 1 }),
      hold('f'), check({ kills: 0, grounded: 0, active: false, reloads: 0, health: 3 }),
    ];
  },
  survive({ crowd }) {
    return [
      holdUntil('e', { incoming: true }, 16),
      check({ kills: crowd, grounded: crowd }),
      { screenshot: 'supply' }, holdUntil('d', { supplied: true }, 3),
      check({ health: 3, ammo: 6 }),
      { screenshot: 'incoming' }, until({ wave: 2, incoming: false }),
      holdUntil('e', { done: true }, 16), check({ won: true, kills: 2 * crowd, grounded: 2 * crowd }),
      { screenshot: 'cleared' }, hold('f'),
      check({ kills: 0, wave: 1, grounded: 0, active: false, health: 3 }),
    ];
  },
  cover({ traffic }) {
    if (!traffic) return [hold('a', .7), check({ inCover: false }), hold('f')];
    return [
      holdUntil('a', { inCover: true }, 3), { screenshot: 'cover' },
      hold('d', .35), check({ inCover: false }),
      hold('f'), check({ active: false, flanked: false, inCover: false }),
    ];
  },
  lastStand: [
    { input: { click: [.96, .13] } }, check({ shots: 1, ammo: 5, kills: 0 }),
    until({ done: true }, 12), check({ health: 0, won: false }),
    { screenshot: 'overrun' }, hold('f'), check({ active: false, wave: 1, health: 3 }),
  ],
};
