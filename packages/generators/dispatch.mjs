// A stamped metal receiver, its frequency scale and the matching work order.
// Coordinates are metres, with the tuning dial on the +Z face.
import * as THREE from 'three';
import { builder, canvas, rng } from 'threefold/authoring';
import { selectCell } from './paint.mjs';
export { selectCell };

export const id = 'dispatch';
export const stage = false;
export const views = {
  bench: { eye: [.49,.59,1.22], target:[0,.243,0], fov:30 },
  tuning: { eye: [0,.231,1.1], target:[0,.251,0], fov:33 },
};
const cases = { olive:0x535e4c, marine:0x365666, cream:0xc6bda2, rescue:0x9c422b };
const bands = {
  harbor:['NORTH PIER','BREAKWATER','LIGHTHOUSE','FERRY SLIP','DOCK NINE','LOW TIDE','SHIPYARD','TUG BASIN'],
  upland:['HILL POST','LOOKOUT','RIDGE ROAD','QUARRY','RADAR HILL','REPEATER','HIGH PASS','PINE LAKE'],
  depot:['EAST TOWER','FOUNDRY','WAREHOUSE','POWER HOUSE','SUBSTATION','MILL ROAD','SOUTH YARD','OLD BRIDGE'],
};
export const params = {
  seed: { type:'integer', min:1, max:999999, default:37, description:'Frequency and call sign' },
  casing: { type:'string', values:Object.keys(cases), default:'olive', description:'Enamel finish' },
  band: { type:'string', values:Object.keys(bands), default:'harbor', description:'Service district' },
  channels: { type:'integer', min:4, max:8, default:6, description:'Tuning stops' },
  wear: { type:'number', min:0, max:1, default:.48, description:'Paint wear' },
};

export function dispatchPlan({seed=37,casing='olive',band='harbor',channels=6,wear=.48} = {}) {
  if (!Object.hasOwn(cases,casing) || !Object.hasOwn(bands,band) ||
      !Number.isInteger(channels) || channels<4 || channels>8 || !(wear>=0 && wear<=1))
    throw new RangeError('Unknown receiver or invalid tuning scale');
  const r = rng(seed).child('stations'), names = [...bands[band]];
  let khz = 10 * r.int(49,78);
  const stations = Array.from({length:channels},(_,i) => {
    khz += r.int(7,13)*10;
    return { name:names.splice(r.int(0,names.length-1),1)[0], khz,
      x: -.106 + i * .428 / (channels-1) };
  });
  const target = r.int(1,channels-1); // never tuned when found
  return {seed,casing,band,wear,stations,target,call:stations[target],
    serial: 'BW-' + r.int(110,989), ticket: 'D-' + r.int(1000,9999)};
}

function printed(width,height,paint,glow=0) {
  const c = canvas(width,height);
  paint(c.getContext('2d'));
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  return new THREE.MeshStandardMaterial({
    map, emissiveMap:glow>0 ? map : null, emissive:0xffffff, emissiveIntensity:glow, roughness:.69,
  });
}

function frequencyScale(plan) {
  return printed(1536,288,c => {
    const glow=c.createLinearGradient(0,0,0,288);
    glow.addColorStop(0,'#6e3b17'); glow.addColorStop(.32,'#ffcc72');
    glow.addColorStop(.78,'#f3b463'); glow.addColorStop(1,'#8d4625');
    c.fillStyle=glow; c.fillRect(0,0,1536,288);
    c.fillStyle='#321a14'; c.textAlign='center';
    c.fillRect(41,178,1454,4);
    for (let i=0; i<=10*(plan.stations.length-1); i++) {
      const x=768+(-.214+.428*i/(10*(plan.stations.length-1))) * 1536/.518;
      const h=i%10===0 ? 78 : i%5===0 ? 51 : 30;
      c.fillRect(x-2,178-h,4,h);
      if (i%10===0) {
        c.font='bold 57px monospace';
        c.fillText(plan.stations[i/10].khz,x,90);
        c.font='bold 35px monospace';
        c.fillText('0'+(i/10+1),x,228);
      }
    }
    c.fillStyle='#ffedbf3b'; c.fillRect(6,15,1518,9);
  },.74);
}

function statusStrip(plan) {
  const labels = [
    'STANDBY   /   ' + plan.serial, 'NO FUSE INSTALLED', 'READ DISPATCH FIRST',
    'READY TO CALL', 'NO REPLY  /  RETUNE', 'LINK ESTABLISHED',
    'REPORT TO DESK', 'REPORT FILED',
  ];
  return printed(1280,768,c => {
    for (const [i,label] of labels.entries()) {
      c.save(); c.translate(i%2*640,Math.floor(i/2)*192);
      c.fillStyle='#081a1b'; c.fillRect(0,0,640,192);
      c.fillStyle=[1,2,4].includes(i) ? '#ff9960' : '#8bffd2';
      c.font='bold 47px monospace'; c.textAlign='center';
      c.fillText(label,320,105,600);
      c.font='bold 28px monospace'; c.fillStyle='#80bcaa';
      c.fillText(i===3||i===4 ? 'TUNE TO YOUR STATION' : i===5 ? 'REPORT TO THE DESK' : 'FIELD  TRANSCEIVER',320,151);
      for (let y=0; y<192; y+=5) { c.fillStyle='#04140c40'; c.fillRect(0,y,640,2); }
      c.restore();
    }
  },.92);
}

/** With a prefix, the display, knob and needle become independently addressable.
 * No scripts are required for the static prop. */
export function receiver(plan, prefix='') {
  const b=builder();
  const r=rng(plan.seed).child('enamel');
  const mat=(color,roughness=.63,metalness=.12)=>new THREE.MeshStandardMaterial({color,roughness,metalness});
  const charcoal=mat(0x15191a),black=mat(0x090c0d),steel=mat(0x8c8e83,.39,.6);
  const silver=mat(0xddd1af,.38,.38),trim=mat(0x353a35),orange=mat(0xff5722);
  const enamel=mat(cases[plan.casing],.52,.26);
  const box=(m,x,y,z,w,h,d,bevel=0)=>b.box(m,[x,y,z],w,h,d,{bevel});
  const plate=(m,x,y,z,w,h)=>b.panel(m,[x,y,z],w,h,{shadow:false});
  const spindle=(m,x,y,z,t,radius)=>b.rod(m,[x,y,z],[x,y,z+t],radius,{segments:32});
  const part=(name,pos,draw)=>prefix ? b.moving(prefix+name,pos,{},draw) : b.at(pos,0,draw);
  box(charcoal,0,.227,-.015,.846,.411,.267,.037);
  box(enamel,0,.232,-.012,.854,.411,.257,.032);
  box(steel,0,.23,.111,.836,.396,.022,.015);
  box(enamel,0,.23,.123,.822,.382,.016,.012);
  for (const side of [-1,1]) {
    for (const z of [-.093,.076]) box(charcoal,side*.319,.018,z,.118,.036,.063,.008);
    box(steel,side*.245,.45,0,.04,.085,.048,.007);
    spindle(charcoal,side*.245,.462,.023,.012,.013);
    box(black,side*.427,.235,0,.006,.224,.17,.002);
    for (let i=0;i<10;i++) box(enamel,side*.431,.136+i*.022,0,.011,.012,.18,.002);
    for (const sign of [-1,1]) {
      const x=side*.392,y=.23+sign*.171;
      spindle(charcoal,x,y,.131,.004,.011);
      spindle(steel,x,y,.135,.005,.008);
      box(trim,x,y,.1405,.012,.002,.001).rotation.z=r.range(0,3);
    }
  }
  box(charcoal,0,.496,0,.53,.035,.06,.014);
  for (let i=-13; i<=13; i++) box(trim,i*.014,.512,0,.006,.004,.046,.001);
  // Scraped edges, rub marks and chipped corners.
  for (let i=0; i<plan.wear*172; i++) {
    const side=r.pick([-1,1]);
    box(i%3?steel:trim,r.range(-.384,.384),.23+side*r.range(.17,.184),.1314,
      r.range(.0005,.014),r.range(.0005,.0015),.0005);
  }
  box(trim,-.267,.23,.134,.208,.315,.018,.009);
  box(black,-.267,.23,.145,.192,.301,.007,.003);
  for (let i=-13; i<=13; i++) box(enamel,-.267,.23+i*.0108,.151,.196,.005,.007,.0015);
  for (let i=-7; i<=7; i++) box(charcoal,-.267+i*.012,.23,.149,.002,.291,.002);
  box(steel,-.267,.11,.158,.14,.028,.006,.002);
  plate(printed(560,112,c=>{
    c.fillStyle='#282b28'; c.fillRect(0,0,560,112);
    c.fillStyle='#ded5b7'; c.font='bold 56px monospace'; c.textAlign='center';
    c.fillText('B W   /   0 4',280,77,520);
  }),-.267,.11,.162,.137,.025);
  box(charcoal,.108,.31,.14,.549,.151,.024,.01);
  box(steel,.108,.31,.151,.531,.111,.012,.004);
  plate(frequencyScale(plan),.108,.31,.158,.518,.098);
  const station=plan.stations[prefix ? 0 : plan.target];
  part('Needle',[station.x,.31,.16],()=>{
    box(orange,0,-.018,0,.005,.062,.002);
    box(black,0,.011,.0016,.014,.006,.002);
  });
  return finishReceiver(b,plan,prefix,{box,plate,part,spindle,charcoal,black,steel,silver,trim,orange});
}

function finishReceiver(b,plan,prefix,{box,plate,part,spindle,charcoal,black,steel,silver,trim,orange}) {
  box(charcoal,-.011,.167,.138,.283,.096,.018,.006);
  const readout=statusStrip(plan);
  part('Screen',[-.011,.167,.148],()=>selectCell(plate(readout,0,0,0,.27,.081),2,4));
  for (let i=0; i<5; i++) {
    const x=-.126+i*.054;
    box(black,x,.087,.135,.052,.044,.011,.004);
    box(i===0 ? orange : i===4 ? trim : silver,x,.087,.148,.042,.032,.031,.004);
  }
  for (const [x,y,d] of [[.312,.144,.069],[.186,.17,.035],[.186,.095,.027]]) {
    spindle(black,x,y,.134,.018,d+.009);
    spindle(steel,x,y,.151,.006,d+.003);
    spindle(charcoal,x,y,.157,.037,d);
    for (let i=0; i<32; i++) {
      const a=i*Math.PI/16;
      box(trim,x+d*Math.cos(a),y+d*Math.sin(a),.172,.002,.003,.027).rotation.z=a;
    }
    spindle(silver,x,y,.194,.004,.74*d);
    spindle(trim,x,y,.198,.002,.63*d);
    if (x===.312) {
      part('Knob',[x,y,.201],()=>{
        box(orange,0,.034,0,.008,.042,.003,.001);
        spindle(steel,0,0,0,.003,.011);
      });
    } else box(silver,x,y+.01,.201,.002,.014,.001).rotation.z=.3;
  }
  return b.root;
}

export default function dispatch(options={}) {
  const b=builder(), plan=dispatchPlan(options);
  b.add(receiver(plan));
  const desk=printed(1024,768,c=>{
    const r=rng(plan.seed).child('worktop');
    c.fillStyle='#423023'; c.fillRect(0,0,1024,768);
    for (let i=0; i<6000; i++) {
      c.fillStyle=r.pick(['#b590571c','#3421162f','#130f0c2f']);
      c.fillRect(r.int(-140,1023),r.int(0,768),r.int(17,202),r.int(1,3));
    }
    for(let i=0; i<5; i++) {
      c.fillStyle='#211a15'; c.fillRect(0,i*154,1024,3);
      c.fillStyle='#64442e'; c.fillRect(0,i*154+3,1024,2);
    }
  });
  b.box(desk,[0,-.041,0],3.4,.08,2.5);
  b.box(new THREE.MeshStandardMaterial({color:0x203337}),[0,.26,-.79],3.4,2,.08);
  b.add(new THREE.HemisphereLight(0xb6d6ff,0xffce86,.63));
  b.light([-.55,.87,.68],0xffd190,2.4,3.8);
  b.light([.63,.59,-.43],0x88caff,1.16,2);
  b.light([.36,.32,.68],0xffaa62,.21,1.55);
  return b.root;
}
