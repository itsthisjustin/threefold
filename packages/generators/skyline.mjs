import * as THREE from 'three';
import { canvas, rng } from 'threefold/authoring';

const palettes = {
  dusk: ['#1b1d43','#875783','#ffae62','#78506b','#432f4d','#201d36','#ffe4a6','#ff8954'],
  midnight: ['#07152e','#263466','#537d9a','#303e65','#1c2847','#0e1731','#95eaff','#f28767'],
  ember: ['#2d1635','#a73849','#ff974f','#8b4050','#53243a','#30142c','#ffdf95','#fd8369'],
};
export const skylineParams = {
  seed: { type:'integer', default:194, min:1, max:999999, description:'Block and window layout' },
  sky: { type:'string', default:'dusk', values:Object.keys(palettes), description:'Time of day' },
  density: { type:'number', default:1, min:.5, max:1.8, description:'Buildings per block' },
};

/** Build a skyline plan in a 2048 by 768 design space. Palette and window
 * changes never move the buildings. Use the plan for parallax or geometry. */
export function skyline({ seed=194, sky='dusk', density=1 } = {}) {
  if (!Object.hasOwn(palettes, sky) || !(density>=.5 && density<=1.8)) throw Error('Invalid skyline settings');
  const layers=[];
  for(let j=0;j<3;j++) {
    const r=rng(seed).child('block'+j), buildings=[];
    for(let x=-16;x<2048;){
      const width=Math.round(r.int(46,130)/density);
      const y=r.int(243,421)+j*94-48*Math.cos(x/197);
      buildings.push({ x, y:Math.round(y), width, roof:r.pick(['flat','steps','spire','tank']) });
      x+=width+r.int(2,10);
    }
    layers.push(buildings);
  }
  return {seed,sky,layers};
}

/** One unlit backdrop, or a single transparent layer for parallax. */
export function skylineTexture(plan, { layer, lights=.36, extraSky=0 } = {}) {
  if (!Number.isInteger(extraSky) || extraSky < 0 || extraSky > 1280)
    throw new RangeError('extraSky must be 0 to 1280 pixels');
  const surface=canvas(2048,768+extraSky), g=surface.getContext('2d'), palette=palettes[plan.sky];
  g.translate(0,extraSky);
  if(layer===undefined){
    const sky=g.createLinearGradient(0,0,0,570);
    sky.addColorStop(0,palette[0]); sky.addColorStop(.62,palette[1]); sky.addColorStop(1,palette[2]);
    g.fillStyle=sky;g.fillRect(0,-extraSky,2048,768+extraSky);
    if (extraSky) {
      const stars=rng(plan.seed).child('stars');
      for (let i=0; i<extraSky; i++) {
        const radius=stars.range(.4,1.9);
        g.fillStyle=stars.pick([palette[6]+'78', '#faf2f441', '#e2e4ffba']);
        g.beginPath();
        g.arc(stars.int(0,2047),stars.int(-extraSky,88),radius,0,Math.PI*2);
        g.fill();
      }
    }
    const skyRng=rng(plan.seed).child('sky');
    const sunX=skyRng.int(590,1450), sunY=skyRng.int(184,282);
    const glow=g.createRadialGradient(sunX,sunY,24,sunX,sunY,290);
    glow.addColorStop(0,palette[6]+'a0');glow.addColorStop(1,palette[6]+'00');
    g.fillStyle=glow;g.fillRect(0,-extraSky,2048,768+extraSky);
    g.fillStyle=palette[6];g.beginPath();g.arc(sunX,sunY,44,0,Math.PI*2);g.fill();
    for(let i=0;i<94;i++){
      g.fillStyle=i%3?palette[6]+'17':palette[0]+'1c';
      g.fillRect(skyRng.int(0,2047),skyRng.int(105,391),skyRng.int(14,220),skyRng.int(1,8));
    }
  }
  plan.layers.forEach((buildings,j)=>{
    if(layer!==undefined && j!==layer)return;
    for(const {x,y,width:w,roof} of buildings){
      const r=rng(plan.seed).child(j+'-'+x);
      g.fillStyle=palette[3+j];
      g.fillRect(x,y,w,768-y);
      g.fillRect(x+w*.24,y-12,w*.42,13);
      if(roof==='steps'||roof==='spire')g.fillRect(x+w*.35,y-34,w*.22,32);
      if(roof==='spire'){
        g.fillRect(x+w*.45,y-104,2,76);
        g.fillStyle=palette[7];g.fillRect(x+w*.45-1,y-107,4,4);
      }
      if(roof==='tank'){
        for(const u of [.62,.77])g.fillRect(x+u*w,y-27,3,28);
        g.fillRect(x+w*.56,y-42,w*.3,22);
      }
      g.fillStyle='#09072140';g.fillRect(x,y,w*.19,768-y);
      const stride=r.int(10,15);
      for(let v=y+7;v<768;v+=stride){
        const row=r.float();
        for(let u=x+6;u<x+w-7;u+=10){
          const lit=r.float() < lights*(.45+row);
          const tint=r.pick([palette[6],palette[7],'#afc3f2']);
          g.fillStyle=lit?tint+(j===0?'75':'ba'):'#0c11222b';
          g.fillRect(u,v,5,Math.min(6,stride-4));
        }
      }
    }
  });
  const texture=new THREE.CanvasTexture(surface);
  texture.colorSpace=THREE.SRGBColorSpace;
  texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
  return texture;
}

export const id = 'skyline';
export const params = {
  ...skylineParams, lights: { type: 'number', min: 0, max: 1, default: .36, description: 'Lit windows' },
};
export const stage = false;
export const views = { rooftops: { eye: [0, 0, 3.65], target: [0, 0, 0], fov: 44 } };
export default function panorama(options = {}) {
  const scene = new THREE.Scene();
  const map = skylineTexture(skyline(options), options);
  scene.add(new THREE.Mesh(new THREE.PlaneGeometry(8, 3),
    new THREE.MeshStandardMaterial({ color: 0, emissive: 0xffffff, emissiveMap: map })));
  return scene;
}
