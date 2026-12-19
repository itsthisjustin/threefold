// Orchard Line. The yard, sleepers and moving stock share the same paths.
// Both branches run west to east. The incoming section is shared exactly.
import * as THREE from 'three';
import { builder, rng } from 'threefold/authoring';
import { polyline } from 'threefold/stdlib/arc-length';
import { country, village, rollingStock, palette } from './railway-art.mjs';

export const id = 'railway';
export const stage = false;
export const views = {
  valley: {eye:[2.7,16.6,21.6],target:[0,.32,-.89],fov:33.6},
  platform: {eye:[-3.38,3.46,7.34],target:[-8.03,1.23,.1],fov:40},
  mill: {eye:[1,6.34,1.05],target:[7.55,1.19,-4.37],fov:45},
  crossing: {eye:[2.25,4.38,9.49],target:[1.81,.48,1.25],fov:49},
};

export const params = {
  seed: {type:'integer',min:1,max:999999,default:683,description:'Landscape and freight orders'},
  season: {type:'string',values:['spring','summer','harvest'],default:'summer',description:'Orchard season'},
  livery: {type:'string',values:['cherry','teal','marigold'],default:'cherry',description:'Locomotive paint'},
  spread: {type:'number',min:3.4,max:4.6,default:4,description:'Distance from center to each stop'},
  orchard: {type:'integer',min:8,max:48,default:34,description:'Orchard trees'},
};

export function railwayPlan({seed=683,season='summer',livery='cherry',spread=4,orchard=34}={}) {
  if (!params.season.values.includes(season) || !params.livery.values.includes(livery) ||
    !(spread>=3.4 && spread<=4.6) || !Number.isInteger(orchard) || orchard<8 || orchard>48)
    throw new RangeError('Invalid railway settings');
  const r = rng(seed).child('run');
  const incoming = r.range(.33,.95);
  const fork = -3.5, start = -8.2, station = 8.8;
  const routes = [-1,1].map(side => {
    const turn = side*spread, run = r.range(8.85,9.95);
    const knots = Array.from({length:97},(_,i)=>{
      const x = -12.75+i*.25, k = Math.min(1,Math.max(0,(x-fork)/run));
      return {x, y:.204, z:incoming+(turn-incoming)*k*k*(3-2*k)};
    });
    const path=polyline(knots);
    const index=Math.floor((station-knots[0].x)/.25);
    return {knots, stop:path.distances[index]+station-knots[index].x,
      crossing:path.distances[44], farBank:path.distances[65]};
  });
  const first = r.int(0,1);
  const rubble = Array.from({length:9},(_,i)=>i===4 ? 3 : r.int(1,2));
  return {seed,season,livery,spread,orchard,incoming,routes,
    home:start+12.75, coupler:2.16, fork:fork+12.75, end:station, orders:[first,1-first,r.int(0,1)],
    slide:{x:-5.34, y:.214,z:incoming,cell:.507,heights:rubble}};
}

function tracks(b,plan,m) {
  const routes=plan.routes.map(route=>polyline(route.knots));
  const wood=rng(plan.seed).child('sleepers');
  // A single connected strip of triangles avoids gaps on sharp curves.
  function strip(route,from,offset,width,bottom,top,mat) {
    const p=[],indices=[];
    const steps=Math.ceil((route.length-from)/.14);
    for(let i=0;i<=steps;i++) {
      const point=route.sample(from+(route.length-from)*i/steps);
      for(const [side,h] of [[-1,bottom],[-1,top],[1,top],[1,bottom]]) {
        const u=offset+side*width*.5;
        p.push(point.x-point.dz*u,h,point.z+point.dx*u);
      }
      if(!i) continue;
      const j=4*(i-1);
      for(let k=0;k<3;k++) indices.push(j+k,j+k+1,j+k+4,j+k+1,j+k+5,j+k+4);
    }
    const geo=new THREE.BufferGeometry();
    geo.setAttribute('position',new THREE.Float32BufferAttribute(p,3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    b.add(new THREE.Mesh(geo,mat));
  }
  for (const [i,route] of routes.entries()) {
    const from = i ? plan.fork : 0;
    strip(route,from,0,1.52,-.052,.06-i*.007,m.ballast);
    for (const side of [-1,1]) {
      strip(route,from,side*.379,.071,.121,.188+i*.003,m.iron);
      strip(route,from,side*.379,.066,.185+i*.003,.201+i*.003,m.chrome);
    }
    for(let d=.12; d<route.length;d+=.36){
      if (i && d<plan.fork+2.4) continue;
      const p=route.sample(d);
      const bridge=Math.abs(p.x-1.7)<1.95;
      const wide=(i===0 && d>plan.fork && d<plan.fork+2.6);
      b.at([p.x,0,p.z], Math.atan2(-p.dz,p.dx)*180/Math.PI,()=>{
        b.box(wood.pick([m.tie,m.cedar]),[0,.09,wide?.23:0],.175,.09,wide?2.06:1.23);
        for(const side of [-1,1]){
          b.box(m.iron,[0,.138,side*.379],.128,.029,.16);
          if (bridge) {
            b.box(m.cedar,[0,-.013,side*.76],.35,.124,.14);
            if (Math.floor(d/.36)%3===0) {
              b.box(m.tie,[0,.242,side*.745],.109,.61,.11);
              b.box(m.cream,[0,.549,side*.745],.13,.081,.13);
            }
          }
        }
      });
    }
    for(const side of [-1,1]) {
      strip(route,plan.fork+3.46,side*.56,.182,-.245,-.025,m.tie);
    }
    for (const x of [-12.47,11.08]) {
      if (i && x<0) continue;
      const p=route.sample(x<0?.28:route.length-.17);
      b.box(m.tie,[p.x,.374,p.z],.18,.177,1.22);
      for (const side of [-1,1]) b.box(m.red,[p.x,.278,p.z+side*.39],.146,.34,.104);
      for(let j=-1;j<=1;j++) b.box(m.white,[p.x,.375,p.z+.37*j],.196,.173,.146);
    }
    for(const x of [.44,2.96]){
      const point=route.sample(route.distances[Math.round((x+12.75)*4)]);
      b.at([point.x,-.43,point.z],-Math.atan2(point.dz,point.dx)*180/Math.PI,()=>{
        for (const side of [-1,1]) b.box(m.stone,[0,-.02,side*.48],.37,.57,.37,{bevel:.026});
        b.box(m.stone,[0,.23,0],.43,.18,1.61,{bevel:.025});
      });
    }
  }
  return routes;
}

export function railway(plan, {playable=false,script,props}={}) {
  const b=builder(), m=palette(plan);
  b.add(new THREE.HemisphereLight(0xfff9e2,0xf8b078,1.03));
  const sun = new THREE.DirectionalLight(0xffebbe,2.45);
  sun.position.set(-7,12,5);
  b.add(sun);
  country(b,plan,m);
  const routes=tracks(b,plan,m);
  village(b,plan,m,playable);
  rollingStock(b,plan,m,routes[0],{playable,script,props});
  return b.root;
}

export default function build(options={}) { return railway(railwayPlan(options)); }
