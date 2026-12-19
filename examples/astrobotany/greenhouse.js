import * as THREE from 'three';
import { grow } from 'astrobotanyjs';
import { bakeLoop } from 'astrobotanyjs/three/export';
import { plantMesh } from 'threefold/astrobotany';
import { builder, canvas, rng } from 'threefold/authoring';
import { artwork, faceButton, selectCell } from 'threefold/generators/paint';

export const id = 'greenhouse';
export const params = {
  seed: { type: 'integer', min: 1, max: 99999, default: 25 },
  family: { type: 'string', values: ['emberpod', 'teadaisy', 'oneleaf', 'jadefrill', 'sporespike', 'coralbloom'], default: 'emberpod' },
  growth: { type:'number', min:1.5, max:5, default:2, description:'Seconds from seed to mature plant' },
  detail: { type: 'number', min: .05, max: .5, default: .16 },
  season: { type: 'number', min: 0, max: 4, default: 1 },
  glow: { type: 'number', min: 0, max: 6, default: 2.1 },
};
export const stage = false;
export const views = {
  garden: { eye: [1.25, 1.77, 5.6], target: [0, 1.31, 0], fov: 31 },
  flower: { eye: [-1.4, 1.8, 3.45], target: [0, 1.56, 0], fov: 30 },
};
export const autoplay = ['specimen_sway'];
export const bindings = {
  keys: { G:'germinate' }, mouse: { LEFT:'germinate' }, touch:'fingers',
  gamepad: { RPAD_DOWN:'germinate', DISCONNECTED:'unplug' },
};

export default function greenhouse({ family = 'emberpod', seed = 25, detail = .16, glow = 2.1, season = 1, growth = 2 } = {}) {
  const b = builder(), dice = rng(seed);
  const metal = color => new THREE.MeshStandardMaterial({ color, roughness: .47, metalness: .4 });
  const bronze = metal(0xbf8343), iron = metal(0x254151), tile = metal(0x16313d);
  const light = new THREE.MeshStandardMaterial({ color: 0xffdda0, emissive: 0xffcf75, emissiveIntensity: 2.8 });
  const soil = new THREE.MeshStandardMaterial({ color: 0x392c44 });
  const data = grow({ family, seed }, { detail });
  const animation = bakeLoop(data, { frames: 12, seconds: 4, grow: growth, normals: true, season });
  const plant = plantMesh(data, { id: 'specimen', animation, height: 1.88, glow, lamp: true });
  plant.position.y = .51;
  plant.userData.threefold.script = './specimen.ts';
  b.add(plant);
  b.root.animations = plant.animations;
  const sprout = plant.animations.find(clip=>clip.name==='specimen_grow');
  sprout.userData = {threefold:{events:[{time:sprout.duration*.68, name:'bloom'}]}};

  // Circular propagation table, two seedling beds and a brass seed plate.
  function planter(x, z, r, h) {
    const disc = (m,y,t,f) => b.rod(m, [x,y,z], [x,y+t,z], r*f, { segments: 48 });
    disc(iron,0,h,1);
    disc(bronze,h*.08,.034,1.01);
    disc(bronze,h-.08,.05,1.04);
    disc(light,h-.032,.012,1.02);
    disc(soil,h,.01,.94);
    for(let i=0;i<44;i++) {
      const t=i*Math.PI/22;
      b.rod(bronze,[x+r*Math.cos(t),.02,z+r*Math.sin(t)],[x+r*Math.cos(t),h-.05,z+r*Math.sin(t)],.011);
    }
    for(let i=0;i<72;i++) {
      const t=dice.range(0,2*Math.PI), d=dice.range(.2,.91)*r;
      b.box(soil,[x+d*Math.sin(t),h+.014,z+d*Math.cos(t)],.055,dice.range(.015,.052),.06,{rotation:[10,i*37,0]});
    }
  }
  planter(0,0,1.08,.50);
  for(const side of [-1,1]){
    const x=side*2.18;
    planter(x,-.62,.75,.27);
    for(let i=0;i<4;i++){
      const flower=plantMesh(grow({family: i%2?'oneleaf':'teadaisy',seed:seed+i+side+4},{detail:.06}),
        {id:'bed_'+(side+1)+'_'+i, height:.6+i*.29,glow:1.2});
      flower.position.set(x+Math.cos(i*1.75)*.33,.28,-.62+Math.sin(i*1.75)*.34);
      flower.rotation.y=i*1.9;
      b.add(flower);
    }
  }
  const plaque=artwork(768,144,(g,row)=>{
    g.fillStyle='#101e27';g.fillRect(0,0,768,144);g.textAlign='center';
    g.fillStyle='#f4d395';g.font='bold 51px serif';
    g.fillText(data.genome.name.common,384,65,736);
    g.font='bold 27px monospace';g.fillStyle='#80d6c4';
    g.fillText(family.toUpperCase()+'  /  '+seed,210,116,376);
    g.fillText(['[ G ]  REGROW','TAP TO REGROW','REGROW','GERMINATING','IN BLOOM'][row],574,116,344);
    if(row===2) faceButton(g,475,106,0,'#f4d395','#467677');
  },{rows:5});
  b.at([.23,.255,1.07],[0,12,0],()=>{
    b.box(bronze,[0,0,0],1.21,.242,.048,{bevel:.014});
    b.moving('plaque',[0,0,.025],()=>selectCell(b.panel(plaque,[0,0,0],1.18,.221),1,5));
  });

  // The radial ribs and narrow clerestory windows frame the living specimen.
  for(let i=-9;i<=7;i++)for(let j=-7;j<7;j++)b.box(tile,[i*.87,-.046,j*.87],.86,.082,.86);
  for(let i=-10;i<=10;i++){
    const t=i*.16;
    b.at([Math.sin(t)*4,0,-Math.cos(t)*4],-t*180/Math.PI,()=>{
      b.box(iron,[0,2,0],.087,4,.15);
      b.box(bronze,[0,2,.084],.026,4,.025);
      b.rod(iron,[0,4,0],[0,5.25,3.55],.065);
      b.box(iron,[.32,.46,0],.65,.92,.14);
      for(const y of [.15,.94,2.86,3.9])b.box(bronze,[.315,y,0],.65,.046,.123);
      if(i%3===0) {
        b.box(light,[0,1.34,.13],.055,.6,.055);
        b.light([0,1.35,.36],0xffb555,.55,2.2);
      }
    });
  }
  const sky=canvas(32,512), ctx=sky.getContext('2d'), grad=ctx.createLinearGradient(0,0,0,512);
  grad.addColorStop(0,'#130e32');grad.addColorStop(.42,'#313263');grad.addColorStop(.61,'#b25a82');grad.addColorStop(1,'#ffca87');
  ctx.fillStyle=grad;ctx.fillRect(0,0,32,512);
  const dusk=new THREE.CanvasTexture(sky);dusk.colorSpace=THREE.SRGBColorSpace;
  dusk.wrapS=dusk.wrapT=THREE.RepeatWrapping;
  b.panel(new THREE.MeshStandardMaterial({color:0,emissive:0xffffff,emissiveMap:dusk}),[0,2,-9],36,12,{shadow:false});
  for(let i=0;i<130;i++){
    const x=dice.range(-12,12),h=dice.range(.1,1.85);
    b.box(iron,[x,h*.5-.8,dice.range(-8,-5.7)],dice.range(.29,1.3),h,.7,{rotation:[0,0,dice.int(-26,26)]});
  }
  for(let i=0;i<100;i++){
    const s=dice.range(.004,.019);
    b.box(light,[dice.range(-4,4),dice.range(.58,4),dice.range(-4,1.3)],s,s,s,{shadow:false});
  }
  b.light([-1.5,2.1,1.1],0x77ffed,4,5);
  b.light([1.7,2.7,-1.6],0xee7bff,8,6);
  b.add(new THREE.HemisphereLight(0xaff2ff,0x724073,1.1));
  const sun=new THREE.DirectionalLight(0xffdfa7,1.8);
  sun.position.set(-4,7,4);b.add(sun);
  return b.root;
}

export const tours = {
  grow: [
    { input: { hold: 'g', seconds: .12 } },
    { assert: { objects: { specimen: { growing: true } }, animations: { specimen_grow: { playing: true } } } },
    { screenshot: 'germination' },
    { until: { objects: { specimen: { blooms:1, growing:false } } }, timeout:6 },
    { assert: { objects: { specimen: { cycles:1 } }, animations: { specimen_sway: { playing: true, loop: true } },
      events:[{type:'animation_event', clip:'specimen_grow', event:'bloom'}, {type:'animation_finished',clip:'specimen_grow'}] } },
    { screenshot: 'flower' },
  ],
  controls: [
    {input:{touch:[[.5,.5]]}}, {assert:{objects:{specimen:{growing:true,method:'touch'}}}},
    {input:{press:'g'}}, {until:{objects:{specimen:{cycles:1,blooms:1}}},timeout:6},
    {input:{gamepad:{buttons:['RPAD_DOWN']}}}, {assert:{objects:{specimen:{growing:true,method:'controller'}}}},
    {until:{objects:{specimen:{cycles:2,blooms:2}}},timeout:6},
    {assert:{animations:{specimen_sway:{playing:true}},counts:{animation_finished:2}}},
    {screenshot:'controller'},
  ],
  poses: [
    { animation: { clip: 'specimen_sway', time: 0 } },
    { screenshot: 'mature' },
    { animation: { clip: 'specimen_sway', stop: true } },
    { animation: { clip: 'specimen_grow', time: .67 } },
    { screenshot: 'sprout' },
  ],
};
