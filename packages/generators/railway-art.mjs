import * as THREE from 'three';
import { tippingWagon, receivingBins } from './railway-cargo.mjs';
import { canvas, rng } from 'threefold/authoring';

const foliage = {
  summer:[0x9bbd48,0x659748,0x3f8744,0x1e623f,0xa8cd51,0x3d8e61],
  spring:[0xa5c259,0x659a54,0xffbaab,0xdb7d88,0xffd9c3,0x469674],
  harvest:[0xc3ad4e,0xa68735,0xe58733,0xba5427,0xfab034,0xac4932],
};
const trains = {cherry:0xc2352c,teal:0x227f88,marigold:0xff9f25};
const material = (color,extra) => new THREE.MeshStandardMaterial({color,roughness:.81,...extra});
export function palette(plan) {
  const colors={
    ballast:0x8a7665, iron:0x253339, chrome:0xbcb8ab, cedar:0x996038, tie:0x643b28,
    stone:0xa49b87, sand:0xe6be83, cream:0xffe4ac, white:0xfff7dd, roof:0x206272,
    blue:0x288597, red:0xbf3f2e, clay:0xdb5832, brick:0x923f2e, grass:0x94b854,
    deep:0x344b38, leaf:0x478443, fruit:0xf34427, sun:0xffb92b, peach:0xff9263,
    oak:0xb27c45, bark:0x6e4030, green:0x298164, shadow:0x213d3a, cab:trains[plan.livery],
  };
  const m=Object.fromEntries(Object.entries(colors).map(([k,c])=>[k,material(c)]));
  m.brass=material(0xebaa45,{roughness:.35,metalness:.44});
  m.window=material(0x20343d,{roughness:.32,metalness:.2});
  m.glow=material(0xffae38,{emissive:0xffaa29,emissiveIntensity:1.27});
  m.leaves=foliage[plan.season].map(c=>material(c));
  return m;
}

function pattern(width,height,draw) {
  const c=canvas(width,height);
  draw(c.getContext('2d'));
  const texture=new THREE.CanvasTexture(c);
  texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
  texture.colorSpace=THREE.SRGBColorSpace;
  return texture;
}

function grass(plan,planted) {
  const r=rng(plan.seed).child('grass'), colors=foliage[plan.season];
  const map=pattern(1024,1024,g=>{
    g.fillStyle='#'+colors[0].toString(16); g.fillRect(0,0,1024,1024);
    for (let i=0;i<860;i++) {
      const x=r.int(0,1024), y=r.int(0,1024), size=r.int(24,146);
      const hue=r.pick(['#fff9b3','#efff76','#849936','#216341','#385e39']);
      const shade=g.createRadialGradient(x,y,1,x,y,size);
      shade.addColorStop(0,hue+'30'); shade.addColorStop(1,hue+'00');
      g.fillStyle=shade;g.fillRect(x-size,y-size,2*size,2*size);
    }
    for(let i=0;i<68000;i++) {
      g.fillStyle=r.pick(['#1843291b','#ecffa026','#fbeb902a','#5f742826']);
      g.fillRect(r.int(0,1024),r.int(0,1024),r.int(1,6),r.int(1,4));
    }
    function ground(x,z,radius,shade) {
      const u=512+x*32,v=512+z*32,rad=radius*32;
      const shadow=g.createRadialGradient(u,v,rad*.1,u,v,rad);
      shadow.addColorStop(0,shade); shadow.addColorStop(1,'#193e2800');
      g.fillStyle=shadow;g.fillRect(u-rad,v-rad,rad*2,rad*2);
    }
    for(const [x,z] of planted){
      ground(x,z,1.29,'#225426b5');
      ground(x,z,.493,'#152811a8');
    }
    for(const [x,z] of [[-8.6,plan.incoming-2.5],[8.3,-plan.spread-2.47],[8.92,plan.spread-2.37]]) {
      for(let i=-2;i<3;i++)ground(x+i,z,2.54,'#2838217c');
    }
    for (const route of plan.routes) for(const p of route.knots) ground(p.x,p.z,1.34,'#4d322639');
  });
  return material(0xffffff,{map});
}

function water(plan) {
  const r=rng(plan.seed).child('water');
  const map=pattern(1024,512,g=>{
    g.fillStyle='#3896ac'; g.fillRect(0,0,1024,512);
    for(let i=0;i<1600;i++) {
      g.fillStyle=r.pick(['#a1fcf840','#2e83a83b','#51dac53d','#16508558']);
      g.fillRect(r.int(0,1024),r.int(0,512),r.int(8,104),r.int(2,14));
    }
    for(let i=0;i<180;i++) {
      g.fillStyle='#d3ffff92';
      g.fillRect(r.int(0,1024),r.int(0,512),r.int(7,35),r.int(1,3));
    }
  });
  map.repeat.set(3.8,3.6);
  return material(0xffffff,{map,roughness:.46,emissive:0x277787,emissiveIntensity:.22});
}

const stoneGeo = new THREE.IcosahedronGeometry(1);
const crownGeo = new THREE.IcosahedronGeometry(1,1);
const canopy = new THREE.IcosahedronGeometry(1);
const leafPos=canopy.attributes.position;
for(let i=0;i<leafPos.count;i++){
  const x=leafPos.getX(i),y=leafPos.getY(i),z=leafPos.getZ(i);
  const d=1+.137*Math.sin(3.5*x+6.19*z+3*y);
  leafPos.setXYZ(i,x*d,y*d,z*d);
}
canopy.computeVertexNormals();
function clump(b,m,x,y,z,w,h,d,leaf=false) {
  const mesh=new THREE.Mesh(leaf===2?canopy:leaf?crownGeo:stoneGeo,m);
  mesh.scale.set(w,h,d);
  mesh.position.set(x,y,z);
  mesh.rotation.y=x*.68+z*1.31;
  b.add(mesh);
  return mesh;
}
function appleTree(b,m,r,x,z,k) {
  const fruit=r.chance(.62), leaves=m.leaves;
  b.at([x,0,z],r.range(-50,50),()=>{
    b.rod(m.bark,[0,0,0],[.09,1.48*k,.055],k*.16,{r2:k*.103,segments:7});
    for(let i=0;i<6;i++) {
      const a=i*2.399, u=Math.cos(a), v=Math.sin(a);
      b.rod(m.bark,[0,k*.68,0],[u*k*.57,k*1.52,v*k*.53],k*.082,{r2:k*.036,segments:6});
      b.rod(m.bark,[0,k*.38,0],[u*k*.36,.005,v*k*.36],k*.091,{r2:k*.025,segments:5});
      const h=k*r.range(1.35,1.94);
      clump(b,leaves[3],u*.449*k,h-.13*k,v*.432*k,.62*k,.578*k,.623*k,2);
      clump(b,leaves[i%3 ? 2 : 5],u*.515*k,h+.144*k,v*.477*k,.599*k,.571*k,.561*k,2);
      for(let j=-1;j<2;j++){
        const angle=a+j*.489;
        const scale=k*r.range(.19,.33);
        const mat=j?leaves[i%2?5:2]:leaves[4];
        clump(b,mat,Math.cos(angle)*.695*k,h+r.range(.406,.603)*k,Math.sin(angle)*.71*k,scale,scale*.827,scale,2);
      }
      if(fruit) {
        clump(b,m.fruit,u*.94*k,h,v*.92*k,.101*k,.109*k,.101*k,true);
        clump(b,m.leaf,u*.94*k,h+.104*k,v*.91*k,.084*k,.041*k,.049*k);
      }
    }
    clump(b,leaves[2],0,2.027*k,0,.868*k,.657*k,.78*k,2);
    clump(b,leaves[4],-.06*k,2.41*k,.02*k,.56*k,.453*k,.518*k,2);
    for(let i=0;i<36;i++) {
      const a=r.range(0,6.28),u=r.range(.61,1.058)*k, h=r.range(1.407,2.366)*k;
      const size=r.range(.089,.232)*k;
      clump(b,r.pick([leaves[4],leaves[2],leaves[5]]),u*Math.cos(a),h,u*Math.sin(a),size,size*.65,size);
    }
  });
}
const creek = z => 1.67+.19*Math.sin(z*1.68)+.17*Math.sin(z*.95);

export function country(b,plan,m) {
  const r=rng(plan.seed).child('valley');
  b.panel(water(plan),[0,-.496,0],54,54,{rotation:[-90,0,0],shadow:false});
  hills(b,plan);
  const fields=[];
  for(const side of [-1,1]) {
    const coastline=[];
    for(let i=0;i<=134;i++) {
      const z=-23+i*.25;
      coastline.push([creek(z)+side*(1.12+r.range(-.072,.073)),z]);
    }
    const points=[...coastline,[side*19.5,10.5],[side*19.5,-23]];
    const shape=new THREE.Shape(points.map(([x,z])=>new THREE.Vector2(x,-z)));
    const geo=new THREE.ShapeGeometry(shape), uv=geo.attributes.uv, pos=geo.attributes.position;
    for(let i=0;i<uv.count;i++) uv.setXY(i,.5+pos.getX(i)/32,.5+pos.getY(i)/32);
    const meadow=new THREE.Mesh(geo,m.grass);
    fields.push(meadow);
    meadow.rotation.x=-Math.PI/2;
    b.add(meadow);
    const edge=new THREE.ExtrudeGeometry(shape,{depth:.68,bevelEnabled:false});
    const bank=new THREE.Mesh(edge,m.sand);
    bank.rotation.x=-Math.PI/2; bank.position.y=-.691;
    b.add(bank);
    for (const [x,z] of coastline) {
      const scale=r.range(.085,.236);
      clump(b,r.pick([m.stone,m.sand,m.tie]),x-side*.068,-.29,z,scale,scale*1.19,scale*1.33);
      if(r.chance(.6)) clump(b,r.pick([m.green,m.grass,m.leaf]),x+side*.097,.048,z,scale,.118,scale);
    }
  }
  // Keep trunks, orchard canopies and clumps clear of both routes.
  const planted=[];
  const free=(x,z,buffer)=>{
    if(Math.abs(x-creek(z))<1.2+buffer) return false;
    // Keep both tipping bays clear, including the low camera approach.
    if(x>3.51-buffer && x<8.45+buffer && Math.abs(Math.abs(z-2.73)-plan.spread)<2.38+buffer) return false;
    const i=Math.min(96,Math.max(0,Math.round((x+12.75)*4)));
    if(plan.routes.some(({knots})=>Math.abs(knots[i].z-z)<.97+buffer)) return false;
    if(x>5-buffer && x<11.84+buffer && Math.abs(z+plan.spread+1.86)<1.86+buffer) return false;
    if(x>5-buffer && x<11.84+buffer && Math.abs(z-plan.spread+1.91)<1.57+buffer) return false;
    if(x< -5.48+buffer && x> -11.5-buffer && Math.abs(z-plan.incoming+2.38)<2.2+buffer) return false;
    return true;
  };
  for(let i=0; i<700 && planted.length<plan.orchard; i++){
    const x=r.range(-14,14),z=r.range(-14.65,8.75);
    if (!free(x,z,1.1) || (z>1.1 && Math.abs(x)<5 && z<6)) continue;
    if(z>plan.incoming && z<6 && x< -3 && x> -11.74) continue;
    if(x>3.65 && x<6.9 && z > -plan.spread-1.12 && z<plan.spread) continue;
    if(x>5 && x<12 && z>plan.spread+.85 && z<plan.spread+3.27) continue;
    if(Math.abs(z-6.79)<.609 || (x< -4 && Math.abs(z+5.127)<.375)) continue;
    if(x< -11.51 && Math.abs(z-plan.incoming+1.58)<.94) continue;
    if(x>11.57 && Math.abs(Math.abs(z+1.56)-plan.spread)<1.11) continue;
    if(planted.some(([u,v])=>(u-x)**2+(v-z)**2<3.47)) continue;
    appleTree(b,m,r,x,z,r.range(.64,1.12)*(z>5?.7:1));
    planted.push([x,z]);
  }
  // A separate seed keeps the distant treeline independent of the orchard.
  const distant=rng(plan.seed).child('hills');
  const pine=[m.deep,material(0x296144),material(0x437b51),material(0x638e4e)];
  for(let i=0;i<99;i++){
    const x=distant.range(-19,18.9),z=distant.range(-21.45,-11.19);
    if (Math.abs(x-creek(z))<2.32) continue;
    const k=distant.range(.65,1.38);
    if(z< -15.4 && Math.abs(x-creek(z))>4.23)
      clump(b,m.leaves[1],x,-.17,z,2.531*k,k*.92,1.98*k,true);
    b.rod(m.bark,[x,0,z],[x,k*1.98,z],.127*k,{segments:6});
    for(let j=0;j<4;j++) {
      const h=k*(.711+j*.554);
      b.rod(pine[j],[x,h,z],[x,h+1.416*k,z],k*(1.06-j*.164),{r2:.036*k,segments:8});
    }
  }
  const turf=grass(plan,planted);
  for(const field of fields) field.material=turf;
  for(let i=0;i<1330;i++){
    const x=r.range(-14.8,14.8),z=r.range(-14.9,9.9);
    if(!free(x,z,.01))continue;
    const w=r.range(.028,.105);
    clump(b,r.pick([m.leaf,m.leaves[4],m.leaves[1]]),x,.018,z,w,.085,w*.81);
    if(i%3===0) clump(b,r.pick([m.sun,m.white,m.peach]),x,.10,z,w*.71,.049,w*.7);
  }
}

function crate(b,m,x,y,z,size,filled=true) {
  b.at([x,y,z],()=>{
    b.box(m.tie,[0,size*.29,0],size*.95,size*.54,size*.93);
    for(const sign of [-1,1]){
      for(const a of [.18,.47]){
        b.box(m.oak,[0,size*a,size*.495*sign],size,size*.216,size*.043);
        b.box(m.cedar,[size*.49*sign,size*a,0],size*.039,size*.216,size);
      }
      for(const side of [-1,1]) b.box(m.sand,[size*.435*side,size*.33,size*.49*sign],size*.084,size*.67,size*.083);
    }
    if(filled) for(let j=0;j<3;j++)for(let i=0;i<3;i++){
      const a=(j-1)*size*.305, c=(i-1)*size*.31;
      clump(b,(i+j)%3?m.fruit:m.clay,a,size*.615,c,size*.155,size*.161,size*.155,true);
      clump(b,m.leaf,a+.035,size*.772,c,size*.083,size*.046,size*.048);
    }
  });
}

function house(b,m,width,depth,color,accent,roof,shop=false) {
  const w=width*.5, d=depth*.5, h=1.68;
  b.box(color,[0,h*.5,0],width,h,depth);
  b.extrude(m.cream,[0,.015,0],[[-d,h-.04],[d,h-.04],[0,h+d*.677]],width,{rotation:[0,90,0]});
  for (const side of [-1,1]) {
    b.box(accent,[w*side,1,0],.096,.15,depth+.04);
    b.box(accent,[0,.124,d*side],width+.073,.196,.074);
    b.box(accent,[0,1.535,d*side],width+.117,.163,.118);
    for(const end of [-1,1]) b.box(m.tie,[w*side,.794,d*end],.136,1.79,.146);
    const ridge=h+d*.68+.08;
    const slope=.822;
    const half=(d+.23)/slope;
    b.at([0,ridge,0],[side*34.75,0,0],()=>{
      b.box(m.tie,[0,-.067,side*half*.5],width+.46,.114,half);
      const rows=6,cols=Math.ceil((width+.45)/.46);
      const tile=(width+.43)/cols;
      for(let j=0;j<rows;j++) for(let i=0;i<cols;i++){
        const x=tile*(i-(cols-1)*.5);
        b.box((i+j)%3?roof:accent,[x,.034,(j+.5)*half*side/rows],tile-.008,.073,half/rows+.014,
          {rotation:[-side*5,0,0]});
      }
      for(const end of [-1,1]) b.box(m.cream,[(w+.224)*end,-.035,side*half*.5],.083,.133,half+.056);
    });
    if(side===1) b.rod(accent,[-w-.28,ridge+.078,0],[w+.28,ridge+.078,0],.114,{segments:8});
    const x=w*.625*side;
    b.box(m.cream,[x,.97,d+.026],.688,.81,.113);
    b.box(m.window,[x,.97,d+.087],.556,.702,.035);
    b.box(m.white,[x,.97,d+.125],.559,.049,.027);
    b.box(m.white,[x,.97,d+.124],.043,.733,.027);
    b.box(m.oak,[x,.549,d+.143],.81,.149,.195);
    for(let k=0;k<6;k++) {
      clump(b,m.leaf,x+(k-2.5)*.12,.663,d+.162,.114,.09,.091);
      clump(b,k%2?m.sun:m.fruit,x+(k-2.5)*.12,.751,d+.175,.066,.061,.062);
    }
    b.box(m.cream,[side*(w+.036),1,0],.084,.846,.733);
    b.box(m.window,[side*(w+.083),1,0],.02,.71,.609);
    b.box(m.white,[side*(w+.108),1,0],.046,.715,.046);
    b.box(m.white,[side*(w+.107),1,0],.041,.045,.62);
  }
  b.box(m.cream,[0,.704,d+.042],.827,1.416,.116);
  b.box(m.tie,[0,.688,d+.118],.68,1.376,.088);
  b.box(m.window,[0,.943,d+.171],.523,.598,.031);
  b.box(accent,[0,.337,d+.165],.53,.419,.045);
  b.rod(m.brass,[.226,.61,d+.181],[.226,.61,d+.271],.039);
  for(let i=0;i<13;i++) {
    const x=(width+.22)*(i-6)/13, col=i%2?m.white:shop?m.blue:m.clay;
    b.box(col,[x,1.58,d+.366],(width+.218)/13,.064,.802,{rotation:[15,0,0]});
    b.box(col,[x,1.416,d+.743],(width+.218)/13,.176,.057);
  }
  if(!shop){
    b.box(m.brick,[-w*.55,2.24,-.391],.417,1.3,.429);
    b.box(m.cream,[-w*.55,2.855,-.391],.55,.136,.572);
    b.box(m.shadow,[-w*.55,2.929,-.391],.348,.065,.34);
    b.rod(m.tie,[0,1.963,d+.221],[0,1.963,d+.575],.356,{segments:18});
    b.rod(m.white,[0,1.963,d+.566],[0,1.963,d+.59],.291,{segments:22});
    b.rod(m.iron,[0,1.963,d+.607],[.112,2.095,d+.607],.022);
    b.rod(m.iron,[0,1.963,d+.607],[-.164,1.877,d+.607],.021);
  }
}

function windmill(b,m,x,z) {
  b.at([x,0,z],()=>{
    b.rod(m.cream,[0,0,0],[0,2.67,0],.944,{r2:.688,segments:10});
    for(const h of [.164,1.24,2.56]) {
      b.rod(m.brick,[0,h,0],[0,h+.171,0],1.015-.093*h,{segments:10});
    }
    b.rod(m.clay,[0,2.717,0],[0,3.757,0],1.041,{r2:.06,segments:10});
    b.rod(m.red,[0,2.662,0],[0,2.809,0],1.081,{segments:10});
    clump(b,m.brass,0,3.754,0,.136,.136,.136,true);
    for(let j=0;j<8;j++) b.at([0,0,0],45*j,()=>{
      b.box(m.bark,[0,1.718,.778],.102,2.026,.113,{rotation:[-5,0,0]});
      b.box(m.blue,[.35,1.833,.639],.222,.398,.176,{rotation:[-4,22,0]});
    });
    b.box(m.tie,[0,.456,.867],.602,.892,.35);
    b.rod(m.iron,[0,2.312,.613],[0,2.312,1.23],.137);
    b.moving('sails',[0,2.312,1.238],{rotation:[0,0,26]},()=>{
      for(let i=0;i<4;i++) b.at([0,0,0],[0,0,90*i],()=>{
        b.box(m.cedar,[0,.963,0],.113,1.974,.103);
        b.box(m.brick,[.392,1.215,0],.052,1.4,.061);
        for(let j=0;j<6;j++) b.box(j===5?m.red:m.white,[.227,.627+j*.232,-.027],.408,.189,.056);
      });
      b.rod(m.brass,[0,0,-.034],[0,0,.217],.211,{segments:10});
    });
  });
}

function lantern(b,m,x,z) {
  b.rod(m.iron,[x,0,z],[x,1.81,z],.055);
  b.rod(m.iron,[x,0,z],[x,.384,z],.114,{r2:.084});
  b.rod(m.iron,[x,1.772,z],[x,1.863,z],.182);
  b.rod(m.glow,[x,1.869,z],[x,2.143,z],.133,{r2:.161,segments:6});
  b.rod(m.iron,[x,2.14,z],[x,2.344,z],.226,{r2:.041,segments:6});
}

function fence(b,m,x,z,length,angle=0) {
  b.at([x,0,z],angle,()=>{
    for(let i=0;i<=length;i++){
      b.box(m.cream,[i*.81,.294,0],.127,.525,.127);
      b.rod(m.white,[i*.81,.552,0],[i*.81,.682,0],.111,{r2:.01,segments:4});
    }
    for(const h of [.17,.397]) b.box(m.sand,[length*.405,h,.04],length*.81,.092,.082);
  });
}

export function village(b,plan,m,playable=false) {
  receivingBins(b,plan,m,playable);
  const deck=(x,z,w)=>{
    b.box(m.tie,[x,.078,z-1.615],w,.19,3.19);
    for(let i=0;i<19;i++){
      b.box(i%3?m.oak:m.cedar,[x+w*(i-9)/19,.188,z-1.602],w/19-.01,.075,3.219);
    }
    b.box(m.cream,[x,.174,z],w+.046,.17,.087);
  };
  const yard=plan.incoming-.857, mill=-plan.spread-.866,market=plan.spread-.869;
  deck(-8.637,yard,5.77);
  deck(8.544,mill,5.374);
  deck(8.882,market,5.398);
  b.at([-8.508,.226,yard-1.942],()=>house(b,m,3.43,1.694,m.sand,m.red,m.clay));
  b.at([9.121,.226,market-1.889],()=>house(b,m,3.246,1.59,m.cream,m.roof,m.blue,true));
  windmill(b,m,6.995,mill-1.877);
  for(let j=0;j<2;j++){
    crate(b,m,-11.017,.229,yard-.63-j*.82,.698);
    crate(b,m,6.857,.229,market-.64-j*.81,.714);
    crate(b,m,8.643+j*.768,.229,mill-.751,.694,false);
  }
  for(const [x,z] of [[-6.12,yard-.22], [11.185,market-.326],[10.944,mill-.325]]) lantern(b,m,x,z);
  for(let i=0;i<4;i++) {
    const x=9.18+(i%2)*.996, z=mill-1.802-Math.floor(i/2)*.842;
    b.rod(m.sun,[x-.434,.596,z],[x+.434,.596,z],.425,{segments:9});
    for(const side of [-1,1]) b.rod(m.oak,[x+side*.26,.596,z],[x+side*.26+.062,.596,z],.438,{segments:9});
  }
  fence(b,m,-12.19,plan.incoming+1.12,5);
  fence(b,m,-6.278,plan.incoming+1.118,3);
  fence(b,m,5.957,market-3.28,7);
  fence(b,m,-13.63,-5.127,10);
  fence(b,m,-3.193,-8.331,4);
  fence(b,m,-11.25,6.776,9);
  fence(b,m,6.239,6.805,8);
  const path=rng(plan.seed).child('footpath');
  for(const [x,z,count,yaw] of [[-11.9,yard-.57,9,-8],[11.999,market-.73,7,4],[11.82,mill-.51,8,8]]){
    const side=Math.sign(x);
    b.at([x,0,z],yaw,()=>{
      for(let i=0;i<count;i++) for(const row of [-1,1]) {
        b.box(i%4?m.sand:m.cream,[side*(i*.62+.14*row),.016,row*.253],path.range(.547,.589),.055,.465,
          {rotation:[0,path.range(-4,4),0]});
      }
    });
  }
  const sign=material(0xfff0ba,{map:pattern(128,128,g=>{
      g.fillStyle='#fdf3d7';g.fillRect(0,0,128,128);
      g.fillStyle='#1d3f40';g.font='bold 91px sans-serif';g.fillText('W',15,99);
    })});
  for (const side of [-1,1]) {
    const route=plan.routes[side===-1?0:1];
    const pt=route.knots[51];
    b.at([pt.x,0,pt.z+side*1.12],-55,()=>{
      b.rod(m.tie,[0,0,0],[0,1.244,0],.059);
      b.box(m.iron,[0,1.21,0],.605,.605,.094,{bevel:.04});
      b.panel(sign,[0,1.21,.054],.533,.533);
    });
  }
  // A mechanical indicator points to the selected line.
  b.at([-3.327,0,plan.incoming+1.071],()=>{
    b.box(m.tie,[0,.068,0],.506,.183,.497);
    b.rod(m.iron,[0,0,0],[0,1.141,0],.076);
    b.moving('points',[0,.958,0],{rotation:[0,0,42]},()=>{
      b.box(m.white,[0,0,.111],1.015,.199,.073);
      b.box(m.red,[.274,0,.158],.447,.196,.039);
      b.rod(m.iron,[0,0,.078],[0,0,.219],.107);
    });
  });
}

function chassis(b,m,name,axles,length,color) {
  b.box(m.iron,[0,.371,0],.896,.211,length,{bevel:.038});
  b.box(color,[0,.501,0],1.021,.142,length+.076,{bevel:.031});
  for (const sign of [-1,1]){
    b.box(m.brass,[sign*.513,.551,0],.033,.038,length);
    b.box(m.iron,[0,.282,(length*.5+.108)*sign],.219,.139,.255);
    for(const side of [-1,1]){
      b.rod(m.iron,[side*.358,.473,sign*length*.5],[side*.358,.473,sign*(length*.5+.184)],.09);
    }
  }
  axles.forEach((z,i)=>b.moving(name+i,[0,.225,z],()=>{
    b.rod(m.iron,[-.421,0,0],[.421,0,0],.058,{segments:7});
    for(const sign of [-1,1]){
      b.rod(m.iron,[sign*.324,0,0],[sign*.493,0,0],.225,{segments:14});
      b.rod(m.red,[sign*.49,0,0],[sign*.509,0,0],.176,{segments:14});
      b.rod(m.brass,[sign*.512,0,0],[sign*.571,0,0],.062,{segments:10});
      for(let j=0;j<3;j++) b.box(m.brass,[sign*.514,0,0],.028,.306,.033,{rotation:[j*60,0,0]});
    }
  }));
}

export function rollingStock(b,plan,m,path,{playable,script,props}) {
  // +Z is the local front of each car. The wagon follows the same curve
  // a coupler length behind the locomotive even through the turnout.
  const place=(name,d,meta,draw)=>{
    const p=path.sample(d);
    return b.moving(name,[p.x,p.y,p.z],{...meta,rotation:Math.atan2(p.dx,p.dz)*180/Math.PI},draw);
  };
  place('engine',plan.home,playable?{script,props,persistent:true}:{},()=>{
    chassis(b,m,'drive',[-.634,.046,.681],1.946,m.cab);
    b.rod(m.cab,[0,.881,-.316],[0,.881,.824],.333,{segments:18});
    b.rod(m.iron,[0,.881,.799],[0,.881,.974],.341,{segments:18});
    for (const z of [-.297,.038,.708,.954]) {
      b.rod(m.brass,[0,.881,z],[0,.881,z+.039],.354,{segments:18});
    }
    b.rod(m.iron,[0,.881,.943],[0,.881,1.033],.267,{segments:18});
    b.rod(m.brass,[0,.881,1.021],[0,.881,1.084],.107,{segments:10});
    b.rod(m.glow,[0,.881,1.082],[0,.881,1.096],.079,{segments:10});
    b.rod(m.iron,[0,1.177,.628],[0,1.674,.628],.112,{r2:.202,segments:12});
    b.rod(m.brass,[0,1.592,.628],[0,1.679,.628],.221,{segments:12});
    b.rod(m.iron,[0,1.647,.628],[0,1.683,.628],.17,{segments:12});
    b.rod(m.brass,[0,1.171,.121],[0,1.335,.121],.128);
    clump(b,m.brass,0,1.334,.121,.13,.067,.13,true);
    b.box(m.cab,[0,.831,-.58],1,.529,.733,{bevel:.04});
    b.box(m.brass,[0,1.097,-.58],1.028,.064,.751);
    for(const side of [-1,1]){
      for(const z of [-.9,-.275]) b.box(m.cab,[side*.433,1.391,z],.114,.614,.119);
      b.box(m.iron,[side*.347,.627,.355],.129,.094,.941);
      b.box(m.brass,[side*.505,.883,-.626],.025,.198,.33);
      b.box(m.iron,[side*.524,.882,-.627],.027,.123,.238);
      b.box(m.brass,[side*.545,.883,-.634],.018,.095,.037,{rotation:[22,0,0]});
    }
    b.box(m.iron,[0,1.717,-.591],1.246,.095,1.066,{bevel:.039});
    b.box(m.roof,[0,1.789,-.59],1.184,.107,1.015,{bevel:.053});
    b.box(m.blue,[0,1.847,-.59],.839,.06,.982,{bevel:.021});
    for(let j=0;j<4;j++) {
      b.moving('steam'+j,[0,1.86+j*.301,.63-j*.187],()=>{
        const radius=.104+j*.043;
        clump(b,m.white,0,0,0,radius,radius,radius,true);
        clump(b,m.white,.029,radius*.389,radius*.713,radius*.64,radius*.639,radius*.56);
      });
    }
  });
  place('wagon',plan.home-plan.coupler,{},()=>{
    chassis(b,m,'trail',[-.473,.47],1.653,m.sun);
    b.box(m.oak,[0,.603,0],1.016,.173,1.635);
    tippingWagon(b,m,playable);
  });
}

// A painted horizon also keeps the view from the cab in the same valley.
function hills(b,plan) {
  const r=rng(plan.seed).child('horizon');
  const sky=pattern(2048,640,g=>{
    const air=g.createLinearGradient(0,0,0,610);
    air.addColorStop(0,'#69bfe4'); air.addColorStop(.74,'#b2e9ef');air.addColorStop(1,'#fff4c7');
    g.fillStyle=air;g.fillRect(0,0,2048,640);
    for(let i=0;i<38;i++){
      const x=r.range(-24,2048),y=r.range(70,452),w=r.range(13,53);
      g.fillStyle='#fffce492';
      for(let k=-1;k<=1;k++){
        g.beginPath();g.ellipse(x+k*w,y+w*.16*Math.abs(k),w*(k?1.26:1.4),w*(k?.28:.53),0,0,Math.PI*2);g.fill();
      }
    }
    for(const [j,fill] of ['#94c6bc','#79b7a1','#62a284','#588f6f'].entries()) {
      g.beginPath();g.moveTo(0,640);
      for(let x=0;x<=2048;x+=4) {
        const p=x*Math.PI/1024;
        const y=501+j*29+21*Math.sin(p*11+j*2)+17*Math.sin(p*7-j*.3)+7*Math.cos(29*p+j);
        g.lineTo(x,y);
        if(j>1){ g.lineTo(x+1.7,y-r.range(1,10));g.lineTo(x+3.5,y); }
      }
      g.lineTo(2048,640);g.closePath();g.fillStyle=fill;g.fill();
    }
  });
  const mat=material(0,{emissive:0xffffff,emissiveMap:sky,metalness:1});
  const shell=new THREE.CylinderGeometry(26,26,26,64,1,true);
  // Use an inward winding rather than a negative world scale.
  const order=shell.index.array;
  for(let i=0;i<order.length;i+=3) [order[i],order[i+2]]=[order[i+2],order[i]];
  shell.computeVertexNormals();
  const panorama=new THREE.Mesh(shell,mat);
  panorama.position.y=12;
  panorama.userData.threefold={shadow:false};
  b.add(panorama);
}
