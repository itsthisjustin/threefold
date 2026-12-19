// A side-tipping fruit wagon. The bed pivots along its left lip and the
// hinged wall folds out into a ramp. All tracks are local to the wagon.
import * as THREE from 'three';

const pivot = -.448, floor = .71, radius = .177, incline = .6;
const duration = 2.4, ramp = .334, rail = .204, tray = .218;
const ease = (t,a,b) => {
  const k=Math.max(0,Math.min(1,(t-a)/(b-a)));
  return k*k*(3-2*k);
};
const bed = t => incline*(ease(t,.21,.71)-ease(t,1.48,2.04));
const gate = t => (Math.PI/2+incline)*(ease(t,.025,.38)-ease(t,1.78,2.36));
const axis = new THREE.Vector3(0,0,1);
const fruitName = index => 'apple'+index;

// A rolling sphere gains 5/7 of the acceleration along a slope. After the
// ramp, continue with the exit velocity until the floor of the tray. A
// small rebound and rolling friction settle each pair into its own lane.
export function applePose(index,t) {
  const lane = Math.floor(index/2), inner = index%2===0;
  const z = (lane-1.5)*.369;
  const x = inner ? -.204 : .204;
  const start = .41+lane*.022+(inner?0:.074);
  const g=9.81, accel=5/7*g*Math.sin(incline);
  const length = x-pivot+ramp, travel = Math.sqrt(2*length/accel);
  const roll = Math.min(travel,Math.max(0,t-start));
  const angle = bed(t), c=Math.cos(angle), s=Math.sin(angle);
  const dist = accel*roll*roll/2, along=x-pivot-dist;
  let px = pivot+along*c-radius*s, py = floor+along*s+radius*c;
  let spin = angle+dist/radius;
  if (t>=start+travel) {
    const speed=accel*travel, vx=speed*Math.cos(incline), down=speed*Math.sin(incline);
    const exitX=pivot-ramp*Math.cos(incline)-radius*Math.sin(incline);
    const exitY=floor-ramp*Math.sin(incline)+radius*Math.cos(incline);
    const landing=tray+radius-rail, flight=(Math.sqrt(down*down+2*g*(exitY-landing))-down)/g;
    const dt=t-start-travel, air=Math.min(flight,dt), rest=dt-air;
    const atFloor=exitX-vx*flight;
    const rebound=(down+g*flight)*.18;
    const stop=inner?-1.738:-1.313;
    const friction=Math.min(1,rest/.35);
    px = exitX-vx*air + (stop-atFloor)*friction*(2-friction);
    py = exitY-down*air-g*air*air/2 + Math.max(0,rebound*rest-g*rest*rest/2);
    spin = incline+(length+exitX-px)/radius;
  }
  return {x:px,y:py,z,spin};
}

function apple(b,m,index) {
  const r=radius;
  b.oval(index%3?m.fruit:m.clay,[0,0,0],2*r,2*r,r*1.964,{segments:12,rings:9});
  b.rod(m.tie,[0,.146,0],[.018,.231,0],.015,{segments:5});
  b.oval(m.leaf,[.063,.207,0],.13,.038,.062,{segments:7,rings:4});
}

export function receivingBins(b,plan,m,playable) {
  for(let i=0;i<2;i++) {
    const z=(i*2-1)*plan.spread;
    // The last section of each route is level and points along +X.
    b.at([plan.end-plan.coupler,0,z],90,()=>{
      b.box(m.tie,[-1.513,.147,0],1.234,.142,1.791,{bevel:.016});
      for (const side of [-1,1]) {
        b.box(m.oak,[-1.513,.358,.827*side],1.228,.345,.079);
        b.box(m.cedar,[-1.513+side*.57,.317,0],.079,.273,1.59);
        b.box(m.sun,[-1.513+side*.57,.452,0],.096,.037,1.59);
        for (const x of [-2.103,-.923]) b.box(m.iron,[x,.269,.821*side],.118,.458,.116);
      }
      if (playable) {
        const load=b.moving('received'+i,[0,rail,0],()=>{
          for(let j=0;j<8;j++){
            const p=applePose(j,duration);
            b.at([p.x,p.y,p.z],[0,0,p.spin*180/Math.PI],()=>apple(b,m,j));
          }
        });
        load.userData.previewHidden=true;
      }
    });
  }
}

export function tippingWagon(b,m,playable) {
  // A static generator export needs no independent parts or animation.
  const part=(id,pos,draw)=>playable?b.moving(id,pos,draw):b.at(pos,draw);
  part('cargo',[pivot,floor,0],()=>{
    b.box(m.oak,[.448,-.029,0],.896,.058,1.55);
    b.box(m.sun,[.918,.116,0],.067,.296,1.613);
    b.box(m.brass,[.925,.264,0],.082,.053,1.665);
    for (const side of [-1,1]) b.box(m.cedar,[.448,.118,side*.791],.906,.305,.056);
  });
  part('unloadGate',[pivot,floor,0],()=>{
    b.box(m.sun,[-.032,ramp/2,0],.064,ramp,1.629);
    b.box(m.brass,[-.034,ramp-.026,0],.078,.055,1.661);
    for (const z of [-.63,0,.63]) b.box(m.tie,[-.069,.157,z],.034,.301,.044);
  });
  for(let i=0;i<8;i++) {
    const p=applePose(i,0);
    part(fruitName(i),[p.x,p.y,p.z],()=>apple(b,m,i));
  }
  if (!playable) return;
  const times=Array.from({length:Math.round(duration*30)+1},(_,i)=>i/30);
  const tracks=[];
  function rotate(id,angles){
    const q=new THREE.Quaternion();
    tracks.push(new THREE.QuaternionKeyframeTrack(id+'.quaternion',times,
      angles.flatMap(angle=>q.setFromAxisAngle(axis,angle).toArray())));
  }
  rotate('cargo',times.map(bed));
  rotate('unloadGate',times.map(gate));
  for(let i=0;i<8;i++){
    const poses=times.map(t=>applePose(i,t));
    tracks.push(new THREE.VectorKeyframeTrack(fruitName(i)+'.position',times,poses.flatMap(p=>[p.x,p.y,p.z])));
    rotate(fruitName(i),poses.map(p=>p.spin));
  }
  const tip = new THREE.AnimationClip('unload',duration,tracks);
  tip.userData={threefold:{events:[
    {time:.38,name:'gate_open'}, {time:1.02,name:'fruit_rolling'}, {time:1.84,name:'fruit_settled'},
  ]}};
  b.root.animations.push(tip);
}
