// Adapted from Bellwether's depot, station and terminal. Everything here
// is generated locally, including the CRT face, city plan and work cloth.
import * as THREE from 'three';
import { interior, finishes } from './bellwether/interior.js';
import { builder } from 'threefold/authoring';
import { furnish } from './bellwether/station.js';
import { controls } from './bellwether/panel.js';
import { nightShift } from './bellwether/night.js';
import { consoleFace } from './bellwether/terminal.js';
import { addSounds } from './lib/soundtrack.js';
import { receiver, dispatchPlan } from 'threefold/generators/dispatch';
export { params } from 'threefold/generators/dispatch';

export const stage = false;
export const display = { fitCamera: true };
export const ao = {
  volumes: [{ position: [-3, 1.35, 11], size: [2.3, 2.9, 6] }],
  radius: 0.32, samples: 24, strength: 0.64,
};
export const views = {
  night: { eye:[-.79,1.72,10.82], target:[-2.97,1.39,12.29], fov:69 },
  window: { eye:[-2.14,1.62,11.25], target:[-1.36,1.52,13.95], fov:67 },
  ticket: { eye:[-2.62,1.28,10.49], target:[-3.37,1.17,10.33], fov:32 },
  receiver: { eye:[-2.25,1.25,12.91], target:[-3.29,1.135,12.88], fov:33 },
  desk: { eye: [-2.29, 1.58, 10.6], target: [-3.45, 1.17, 10.34], fov: 54 },
  workshop: { eye: [-0.3, 1.62, 9.2], target: [-3.4, 1.85, 11.75], fov: 72 },
  bench: { eye: [-1.58, 1.72, 11.3], target: [-3.46, 1.22, 11.52], fov: 60 },
};
export const bindings = {
  keys: { W:'forward', S:'back', A:'left', D:'right', UP:'forward', DOWN:'back',
    LEFT:'left', RIGHT:'right', E:'use', F:'flashlight', LSHIFT:'run' },
  gamepad: {
    LSTICK_LEFT:'walkLeft', LSTICK_RIGHT:'walkRight', LSTICK_UP:'walkForward', LSTICK_DOWN:'walkBack',
    RSTICK_LEFT:'lookLeft', RSTICK_RIGHT:'lookRight', RSTICK_UP:'lookUp', RSTICK_DOWN:'lookDown',
    LPAD_LEFT:'left', LPAD_RIGHT:'right', RPAD_DOWN:'use', RPAD_RIGHT:'flashlight', LSHOULDER:'run',
    DISCONNECTED:'unplug',
  },
  mouse: { LEFT:'click', WHEEL_UP:'tuneUp', WHEEL_DOWN:'tuneDown' }, touch:'fingers',
};
const fov = 68;
export const player = {
  script:'./scripts/depot.ts', props:{fov},
  spawn: { position: [-2.12, 0.01, 10.41], yaw: 85, pitch: -20 },
  fov,
  flashlight: {
    mount: 'chest', shadow: true, bounce: 0.34, softRadius: 1.24,
    range: 14, intensity: 19, angle: 34, penumbra: 0.68, color: [1, 0.945, 0.85],
  },
};

export default function depot(options = {}) {
  const plan = dispatchPlan(options);
  const inspection = view => ({...view,walkingFov:player.fov});
  const b = builder();
  const materials = finishes();
  function mat(color) {
    if (!materials.has(color)) {
      const options = { color, roughness: 0.78 };
      if (color === 0xffd882) Object.assign(options, { emissive: color, emissiveIntensity: 2 });
      materials.set(color, new THREE.MeshStandardMaterial(options));
    }
    return materials.get(color);
  }
  const box = (c, x, y, z, w, h, d, bevel = 0) => b.box(mat(c), [x, y, z], w, h, d, { bevel });
  const rod = (c, a, end, radius, opts) => b.rod(mat(c), a, end, radius, opts);
  controls(b);
  interior(b, mat);
  nightShift(b,mat,plan);
  furnish({ b, box, mat, detail: { rod } });
  // Recess the closed tray behind the counter edge. The player can reach
  // its handle without a hidden box blocking the interaction ray.
  b.solid([1.1,.89,2.64],[-3.4,.445,12.42]);
  b.solid([.976,.086,1.61],[-3.42,.847,10.28]);
  b.solid([.78,.80,1.61],[-3.52,.4,10.28]);
  b.solid([0.82, 2.1, 1.46], [-3.5, 1.05, 8.76]);
  b.solid([0.51, 0.84, 0.52], [-2.6, 0.42, 10.93]);
  b.moving('terminal', [-3.42, 1.16, 10.3], {
    script:'./scripts/terminal.ts', props:{view:inspection(views.ticket), ticket:plan.ticket},
  }, () => {
    const computer = b.at([-0.09, -0.27, 0], 78, () => {
      consoleFace(b,box,rod,plan);
      box(0xa9a690, 0, 0.012, 0.459, 1.06, 0.088, 0.45, 0.032);
      for (let i = 0; i < 13; i++)
        for (let j = 0; j < 5; j++)
          box(
            i % 5 ? 0xcdbb94 : 0x555750,
            (i - 6) * 0.074,
            0.072,
            0.326 + j * 0.067,
            0.066,
            0.037,
            0.061,
            0.008,
          );
    });
    computer.scale.setScalar(0.58);
  });
  b.moving('radio',[-3.31,.891,12.88],{
    script:'./scripts/receiver.ts',
    props:{view:inspection(views.receiver), stations:plan.stations, target:plan.target},
  },()=>b.add(receiver(plan,'dial'))).rotation.y = 88*Math.PI/180;
  b.light([-3.01,1.205,12.816],0xffb763,.018,.9,{id:'dialGlow',dynamic:true});
  b.light([-3.1,1.81,13.39],0xffc58a,.59,1.96);
  addSounds(b.root,new URL('./sounds/bellwether/',import.meta.url),{
    rain:{loop:true,volume:.36},
    carrier:{loop:true,autoplay:false,volume:.19,position:[-3.1,1.2,12.88],refDistance:1.25},
    relay:.48,signal:.53,drawer:{position:[-2.92,.67,9.74],volume:.64,refDistance:1.3},
  });
  b.light([-3.48, 1.29, 11.84], 0xffba72, 0.83, 2.23);
  b.light([-3.41, 1.35, 9.83], 0xffcb78, 0.81, 1.62);
  b.light([-3.26, 1.17, 10.34], 0x65ffbe, 0.009, 0.64, { id: 'phosphor', dynamic: true });
  b.add(new THREE.HemisphereLight(0xc5d3ff, 0xa87d65, 0.34));
  return b.root;
}
const key = press => ({ input:{press} });
const use = (object,result) => [{look:{object}},{use:true, expect:{object,result}}];
const ready = id => ({until:{ inputFocus:id, objects:{[id]:{blend:1}} }});
const exit = (press='e') => [key(press),{until:{inputFocus:false}}];
const start = [key('e'),ready('terminal'),{assert:{objects:{terminal:{accepted:true,page:1}}}}];
const approachRadio = [{walk:[-1.80,11.74]},{walk:[-2.09,12.89]}];

const tap = (x,y) => ({input:{touch:[[x,y]]}});
const stick = (x,y,player) => ({input:{touch:[[(144+x)/1280,1-(144+y)/720]],until:{player},timeout:5}});
export const tours = {
  controller:[
    {input:{gamepad:{buttons:['RPAD_DOWN']}}},ready('terminal'),
    {assert:{objects:{player:{method:'controller',hint:4}}}},{screenshot:'controller_order'},
    {input:{gamepad:{left:[0,-1],right:[1,1]},seconds:.25}},
    {assert:{inputFocus:'terminal',player:{near:[-2.12,0,10.41],within:.05,yaw_min:84,yaw_max:86}}},
    {input:{gamepad:{buttons:['RPAD_DOWN']}}},{until:{inputFocus:false}},
    {input:{gamepad:{buttons:['RPAD_RIGHT']}}},{assert:{flashlight:true}},
    {input:{gamepad:{left:[0,-.65]},until:{player:{x_min:-1.92}}}},
    {input:{gamepad:{right:[.8,.6]},until:{player:{yaw_max:67,pitch_min:-11}}}},
    {assert:{player:{x_min:-1.92,yaw_max:67,pitch_min:-11}}},{screenshot:'controller'},
  ],
  touch(options) {
    const plan=dispatchPlan(options);
    return [
      tap(.5,.5),ready('terminal'), {assert:{objects:{player:{method:'touch',hint:-1}}}}, {screenshot:'work_order'},
      tap(856/1280,663/720),{until:{inputFocus:false}},
      {assert:{objects:{terminal:{on:false}},lights:{phosphor:{intensity:0}}}},
      tap(.5,.5),ready('terminal'),tap(.5,.92),{until:{inputFocus:false}},
      {assert:{objects:{terminal:{on:true}}}},
      tap(.91,.08),{screenshot:'chest'},tap(.91,.08),
      // Turn toward the bench and lower the view to the drawer. Back
      // away for clearance, then pick the actual surfaces on screen.
      {input:{touch:[[.68,.42],[.68-5*Math.PI/180/.004/1280,.42+15*Math.PI/180/.004/720]]}},
      stick(0,-30,{x_min:-1.918}), {screenshot:'aim_tray'},
      tap(.698,.558),{settle:true},
      {assert:{objects:{partsTray:{open:true,t:1}}}},{screenshot:'open_tray'},
      tap(.72,.66),{assert:{inventory:{fuse:1}}},
      tap(.816,.722),{settle:true},{assert:{objects:{partsTray:{open:false}}}},
      stick(-90,0,{z_min:12.81}), {screenshot:'aim_radio'},
      tap(.5,.30),ready('radio'),{screenshot:'touch_tune'},
      tap(.588,.921),{assert:{objects:{radio:{channel:1}}}},
      tap(.41,.921),{assert:{objects:{radio:{channel:0}}}},
      tap(.385+.45*plan.target/(plan.stations.length-1),.4),
      {until:{objects:{radio:{settled:true,frequency:plan.call.khz}}}},
      tap(.77,.92),{assert:{objects:{radio:{linked:true}}}},tap(.5,.92),
      {until:{inputFocus:false}},stick(90,0,{z_max:10.45}),tap(.515,.26),
      ready('terminal'),{assert:{objects:{terminal:{complete:true},player:{touch:true,steering:false}}}},
      {screenshot:'touch_report'},
    ];
  },
  terminal:[
    {screenshot:'online'},...start,{assert:{objects:{player:{method:'keys',hint:4}}}},{screenshot:'dispatch'},
    {input:{hold:['w','d'],seconds:.4}},
    {assert:{inputFocus:'terminal', player:{near:[-2.12,0,10.41],within:.05}}},
    ...exit('f'),
    {assert:{objects:{terminal:{on:false}},lights:{phosphor:{intensity:0}}}},
    {screenshot:'standby'},key('e'),ready('terminal'),...exit(),
    {assert:{inputFocus:false,objects:{terminal:{on:true}}}},
    {walk:[-1.8,11.78]},{look:{object:'terminal'}},{screenshot:'field_desk'},
    {flashlight:true},{screenshot:'chest_light'},{flashlight:false},
  ],
  dispatch(options) {
    const plan = dispatchPlan(options);
    return [
      ...start,...exit(),{walk:[-1.86,9.75]},
      ...use('partsTray','opening'),{settle:true},
      {assert:{objects:{partsTray:{open:true,t:1}}}},
      {look:{object:'spareFuse'}},{screenshot:'parts'},
      {use:true,expect:{object:'spareFuse',result:'collected'}},
      {assert:{inventory:{fuse:1}}},
      ...use('partsTray','closing'),{settle:true},
      ...approachRadio,...use('radio','tuning'),ready('radio'),
      {assert:{inventory:{fuse:0},sounds:{carrier:{playing:true}},objects:{radio:{powered:true,channel:0}}}},
      {screenshot:'tuning'},key('e'),
      {assert:{inputFocus:'radio',objects:{radio:{linked:false,failures:1,status:4}}}},
      {screenshot:'no_reply'},
      {input:{wheel:'up'}}, {until:{objects:{radio:{channel:1}}}},
      {input:{wheel:'down'}}, {until:{objects:{radio:{channel:0}}}},
      ...Array.from({length:plan.target},()=>key('d')),
      {until:{objects:{radio:{settled:true,frequency:plan.call.khz}}}},
      {screenshot:'tuned'},key('e'),
      {assert:{objects:{radio:{linked:true,channel:plan.target}},
        sounds:{rain:{playing:true},carrier:{playing:false}},audio:{level:[.0001,.75]}}},
      {screenshot:'locked'},...exit(),
      {walk:[-1.76,11.62]},{walk:[-2.02,10.41]},...use('terminal','filed'),ready('terminal'),
      {assert:{objects:{terminal:{complete:true,page:3}}, events:[
        {type:'dispatch_read',ticket:plan.ticket},{type:'opened',object:'partsTray'},
        {type:'collected',item:'fuse'},{type:'fuse_installed'},
        {type:'no_reply'},{type:'signal_locked',khz:plan.call.khz},{type:'report_filed',ticket:plan.ticket},
      ]}},{screenshot:'complete'},{reset:true},
      {assert:{inputFocus:false,objects:{terminal:{complete:false,page:0},radio:{powered:false,linked:false},
        spareFuse:{collected:false},partsTray:{open:false}},inventory:{fuse:0}}},
    ];
  },
  noFuse:[
    ...start,...exit(),...approachRadio,...use('radio','needs_fuse'),ready('radio'),
    {assert:{inputFocus:'radio',objects:{radio:{powered:false,status:1}}}},
    {screenshot:'fuse_required'},...exit(),
  ],
};
