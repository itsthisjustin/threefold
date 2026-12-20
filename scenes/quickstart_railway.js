import * as THREE from 'three';
import { builder } from 'threefold/authoring';
import { railway, railwayPlan, views as scenery, params } from 'threefold/generators/railway';
import { heightfieldVertices } from 'threefold/stdlib/heightfield';
import { pickingFrame, projectPoint } from 'threefold/stdlib/picking';
import { addSounds } from './lib/soundtrack.js';
import { railHud } from './railway/hud.js';

export { params };
export const id = 'quickstart_railway';
// Changing livery or season keeps the same work order and excavations.
export const saveKey = ({seed}) => 'orchard_v1_' + seed;
export const stage = false;
export const display = { fitCamera: true };
export const views = { ...scenery, valley:{...scenery.valley,viewmodel:true} };
export const bindings = {
  keys:{ A:'mill',D:'market',SPACE:'go',C:'ride',X:'dig',W:'whistle',F:'restart' },
  mouse:{LEFT:'tap'}, touch:'fingers',
  gamepad:{ DISCONNECTED:'unplug',LPAD_LEFT:'mill',LPAD_RIGHT:'market',RPAD_DOWN:'go',RPAD_LEFT:'dig',RPAD_UP:'ride',RPAD_RIGHT:'restart',LPAD_UP:'whistle' },
};

function mapCamera() {
  const vec=([x,y,z])=>({x,y,z});
  return {eye:vec(views.valley.eye),target:vec(views.valley.target),fov:views.valley.fov*Math.PI/180};
}

function rockslide(b,slide) {
  const {x,y,z,cell,heights}=slide;
  const stone=[0x896146,0xb16a42,0xad7c55,0xc88151,0xb3bb4c,0x9dc24c];
  const linear=stone.map(c=>new THREE.Color(c).toArray());
  slide.colors=stone.map(c=>new THREE.Color(c).convertLinearToSRGB().toArray());
  b.moving('slide',[x-1.5*cell,y,z-1.5*cell],{},()=>{
    const geo=new THREE.BufferGeometry(),position=[],normal=[],color=[];
    heightfieldVertices(heights,3,(x,y,z,nx,ny,nz,i,layer)=>{
      position.push(x*cell,y*cell,z*cell);
      normal.push(nx,ny,nz);
      const k=ny && layer===2 ? 4+i%2 : (i+layer*2)%4;
      color.push(...linear[k]);
    });
    for(const [name,values] of Object.entries({position,normal,color}))
      geo.setAttribute(name,new THREE.Float32BufferAttribute(values,3));
    b.add(new THREE.Mesh(geo,new THREE.MeshStandardMaterial({vertexColors:true,roughness:1})));
  });
}

export default function build(options={}) {
  const plan=railwayPlan(options);
  const b=builder();
  rockslide(b,plan.slide);
  const valley=railway(plan,{playable:true,script:'./scripts/railway.ts',props:{...plan,map:mapCamera()}});
  b.add(valley);
  b.root.animations=valley.animations;
  railHud(b,plan);
  addSounds(b.root,new URL('./sounds/railway/',import.meta.url),{
    meadow:{loop:true,volume:.24},chuff:{loop:true,autoplay:false,volume:.55},
    bell:.52, whistle:.5, switch:.64,
  });
  return b.root;
}

const press=press=>({input:{press}});
const check=engine=>({assert:{objects:{engine}}});
const until=(engine,timeout=8)=>({until:{objects:{engine}},timeout});
const dig={input:{hold:'x',until:{objects:{engine:{remaining:0}}},timeout:6}};
const route=i=>press(i?'d':'a');
const point=p=>{
  const frame=pickingFrame(mapCamera(),16/9), hit=projectPoint(frame,p);
  return {input:{click:[hit.u,1-hit.v]}};
};
export const tours={
  controller:[
    {input:{gamepad:{buttons:['RPAD_LEFT'],disconnect:true}}},
    {wait:.5},check({dug:1}),
    {input:{gamepad:{buttons:['LPAD_RIGHT']}}},check({branch:1,method:'controller'}),
    {screenshot:'controller_dig'},
    {input:{gamepad:{buttons:['RPAD_LEFT']},until:{objects:{engine:{remaining:0}}},timeout:6}},
    {input:{gamepad:{buttons:['RPAD_UP']}}},until({aboard:true,settled:true}),
    {input:{gamepad:{buttons:['RPAD_DOWN']}}},until({moving:true}),
    {input:{gamepad:{buttons:['RPAD_DOWN']}}},until({halted:true}),
    {input:{gamepad:{buttons:['RPAD_RIGHT']}}},check({aboard:false,dug:0,branch:0}),
  ],
  persistence(options){
    const {slide,orders}=railwayPlan(options);
    const total=slide.heights.reduce((a,b)=>a+b,0);
    const cut=slide.heights.map((h,i)=>i===4?h-1:h);
    const saved={columns:cut,dug:1,remaining:total-1,home:true,delivered:0};
    return [
      point({x:slide.x,y:slide.y+3*slide.cell,z:slide.z}),check(saved),
      {screenshot:'excavated'},{reload:true},check(saved),{screenshot:'resumed'},
      dig,route(orders[0]),press(' '),until({crossing:true}),press('w'),
      until({delivered:1,whistles:1}),{reload:true},
      check({home:true,halted:true,unloaded:false,remaining:0,dug:total,delivered:1,
        whistles:1,signaled:false,target:orders[1],branch:orders[0]}),
      {screenshot:'next_load'},route(orders[1]),press(' '),until({delivered:2}),
      press('f'),{reload:true},
      check({home:true,dug:0,remaining:total,columns:slide.heights,delivered:0,whistles:0}),
    ];
  },
  landslide(options){
    const {slide}=railwayPlan(options);
    return [
      {screenshot:'yard'},press(' '),until({blocked:true}),check({halted:true,dug:0}),
      point({x:slide.x,y:slide.y+3*slide.cell,z:slide.z}),check({dug:1}),
      {screenshot:'dug'},dig,check({dug:slide.heights.reduce((a,b)=>a+b,0),blocked:false}),
      {screenshot:'clear'}, {input:{touch:[[1023/1280,659/720]]}},until({aboard:true,settled:true,method:'touch'}),
      {screenshot:'cab'},press(' '),until({moving:true,method:'keys'}),
      {assert:{sounds:{meadow:{playing:true},chuff:{playing:true}},audio:{level:[.0001,.8]}}},
      press(' '),until({halted:true}),check({home:false}),press('f'),
      check({branch:0,home:true,aboard:false,dug:0,delivered:0}),
      {screenshot:'restored'},
    ];
  },
  unload(options){
    const first=railwayPlan(options).orders[0];
    return [dig,route(first),press(' '),until({rolling:true,tipping:true,unloaded:false,delivered:0}),
      {assert:{animations:{unload:{playing:true}},counts:{delivered:0}}},
      {screenshot:'unloading'},press(' '),check({halted:true,tipping:true}),press('f'),
      {wait:2.5},{assert:{animations:{unload:{time:0,playing:false}},counts:{delivered:0,animation_finished:0}}},
      check({home:true,rolling:false,tipping:false,unloaded:false,delivered:0}),
      {reload:true},check({home:true,delivered:0,dug:0}),{screenshot:'reloaded'}];
  },
  delivery(options){
    const plan=railwayPlan(options);
    const steps=[dig];
    plan.orders.forEach((branch,i)=>{
      steps.push(point({x:plan.end,y:.93,z:(branch*2-1)*plan.spread-1.69}),
        check({branch,target:branch}),press(' '),until({locked:true}));
      if (i===0) steps.push(route(1-branch),check({branch}),press('c'));
      steps.push(until({crossing:true}),i===1?{input:{touch:[[839/1280,659/720]]}}:press('w'),check({signaled:true}));
      if (i===0) steps.push(until({aboard:true,settled:true}),{screenshot:'crossing'},press('c'));
      steps.push(until({unloaded:true,delivered:i+1,whistles:i+1}));
      if(i===0) steps.push({assert:{events:[
        {type:'animation_event',clip:'unload',event:'gate_open'},
        {type:'animation_event',clip:'unload',event:'fruit_rolling'},
        {type:'animation_event',clip:'unload',event:'fruit_settled'},
        {type:'delivered',object:'engine'},
      ],counts:{delivered:1}}},{screenshot:'received'});
      if(i!==plan.orders.length-1) steps.push(until({returning:true}),until({home:true}),check({locked:false,unloaded:false}));
    });
    return [...steps,until({won:true}),check({wrong:0,delivered:3,whistles:3,tipping:false}),
      {assert:{counts:{delivered:3,animation_finished:3}}},{screenshot:'win'},
      {input:{touch:[[.5,.5]]}},check({won:false,delivered:0,home:true})];
  },
  diversion(options){
    const first=railwayPlan(options).orders[0];
    return [dig,route(1-first),press(' '),until({wrong:1}),check({delivered:0,unloaded:false,whistles:0,tipping:false}),
      {screenshot:'diverted'},until({home:true}),route(first),press(' '),
      until({delivered:1}),check({target:first,wrong:1}),press('f'),check({wrong:0,home:true})];
  },
};
