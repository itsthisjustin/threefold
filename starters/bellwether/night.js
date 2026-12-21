import * as THREE from 'three';
import { canvas, rng } from 'threefold/authoring';
import { skyline, skylineTexture } from 'threefold/generators/skyline';

// Near pipework, wet glass and distant buildings all sit at different depths.
export function nightShift(b, mat, plan) {
  const r = rng(plan.seed).child('yard');
  const steel = mat(0x344046), trim = mat(0x687776), seal = mat(0x1e2729);
  const lamp = new THREE.MeshStandardMaterial({color:0x251307, emissive:0xffad4f, emissiveIntensity:1.4});
  const back = skylineTexture(skyline({seed:plan.seed,sky:'midnight',density:1.2}), {lights:.53});
  const city = new THREE.MeshStandardMaterial({color:0x000000,metalness:1,emissive:0x85adf6,emissiveMap:back});
  const pane = canvas(1536,640), g = pane.getContext('2d');
  for (let i=0; i<1870; i++) {
    const x=r.int(0,1535), y=r.int(0,639), length=r.int(3,83);
    const fall=g.createLinearGradient(0,y-length,0,y);
    fall.addColorStop(0,'#91caff00'); fall.addColorStop(1,r.pick(['#c8e9ff43','#2a43552c','#b4d5ee24']));
    g.fillStyle=fall; g.fillRect(x,y-length,r.pick([1,1,1,2]),length);
    g.fillStyle=r.pick(['#fcfffca3','#5c80999f','#b4eaff70']); g.fillRect(x,y,1,2);
  }
  const streaks = new THREE.CanvasTexture(pane);
  streaks.wrapS=streaks.wrapT=THREE.RepeatWrapping;
  streaks.colorSpace=THREE.SRGBColorSpace;
  const rain=new THREE.MeshStandardMaterial({color:0x3d637c, map:streaks,emissiveMap:streaks,
    emissive:0x789fca,transparent:true,roughness:.36,depthWrite:false});

  b.at([-1.75,0,14],180,()=>{
    b.panel(city,[0,1.84,-3.4],16,6,{shadow:false});
    const beam=(m,x,y,z,w,h,d)=>b.box(m,[x,y,z],w,h,d,{bevel:.003,shadow:false});
    for (let i=0;i<4;i++) {
      const x=-3.6+i*2.18, y=r.range(1.25,2.27), z=r.range(-2.8,-2.15);
      beam(seal,x,y-1.47,z,1.97,2.93,.38);
      beam(steel,x,y,z,2.05,.045,.42);
      for (let j=-3;j<=3;j++) for (const k of [0,1]) {
        beam(r.chance(.23)?lamp:steel,x+j*.25,y-.18-k*.27,z+.196,.16,.173,.01);
        beam(seal,x+j*.25,y-.18-k*.27,z+.205,.01,.177,.009);
      }
      beam(steel,x-.66,y+.21,z,.17,.41,.21);
    }
    for (const x of [-.91,1.34]) {
      beam(seal,x,1.84,-1.31,.042,3.54,.057);
      beam(steel,x,2.59,-1.30,.53,.029,.054);
    }
    for (let j=0;j<3;j++) b.wire(seal,[[-3.1,2.84-j*.14,-1.31],[-.91,2.59-j*.057,-1.31],
      [.13,2.41-j*.086,-1.31],[1.34,2.59-j*.057,-1.31],[3.88,2.28-j*.14,-1.31]],.006);
    b.moving('glass',[0,2.02,.014],{script:'./scripts/rain.ts'},()=>{
      b.panel(rain,[0,0,0],3,1.24,{shadow:false});
    });
    for (const x of [-1.5,-.5,.5,1.5]) {
      beam(seal,x,2.02,.03,.068,1.245,.126);
      beam(steel,x,2.02,.093,.053,1.245,.027);
      for (const y of [1.54,2.51]) beam(trim,x,y,.113,.022,.05,.016);
    }
    for (const y of [1.418,2.364,2.63]) {
      beam(seal,0,y,.034,3.1,.058,.128);
      beam(steel,0,y,.1,3.1,.046,.023);
    }
    beam(trim,0,1.441,.101,3.14,.046,.28);
    for(const x of [-1,0,1]) {
      beam(steel,x,1.49,.102,.112,.073,.053);
      beam(trim,x+.049,1.51,.145,.138,.02,.022);
    }
    for(let i=0;i<5;i++) beam(trim,0,2.7-i*.052,.173,3.12,.012,.074).rotation.x=-.43;
    for(const x of [-1.28,1.28]) b.rod(seal,[x,2.74,.174],[x,2.45,.174],.004);
    b.rod(seal,[-1.44,2.72,.214],[-1.44,1.92,.214],.003);
    beam(steel,-1.44,1.89,.214,.023,.086,.021);
    b.light([.25,2.24,.29],0x799fe4,1.9,3.6);
  });
}
