import { builder, canvas, rng } from 'threefold/authoring';
import { atlasFrame } from 'threefold/stdlib/atlas';
import { artwork } from './paint.mjs';

export const id = 'sprites';
export const stage = false;
export const views = { cast: { eye: [0, 0, 10], target: [0, 0, 0], fov: 2 * Math.atan(.45) * 180 / Math.PI } };
const silks = {
  ember: ['#681c44', '#c02245', '#ff4835', '#ff9652', '#ffd679'],
  frost: ['#282864', '#2e64b8', '#219fe5', '#79e2ed', '#ecfcff'],
  wisteria: ['#571957', '#90228b', '#dc50d4', '#ff8ccb', '#ffdda5'],
  moss: ['#133738', '#116360', '#249472', '#6fdd98', '#ddffa8'],
};
const steel = {
  moon: ['#282043', '#3b3961', '#716287', '#acb6cc', '#fffbd5'],
  brass: ['#39253c', '#683842', '#aa684e', '#e5b875', '#fff2af'],
  cobalt: ['#242141', '#2c4779', '#3e89b6', '#72cef9', '#e3ffff'],
};
export const params = {
  seed: { type: 'integer', default: 73, min: 1, max: 999999, description: 'Crests and cloth' },
  scarf: { type: 'string', default: 'ember', values: Object.keys(silks), description: 'Silk dye' },
  armor: { type: 'string', default: 'moon', values: Object.keys(steel), description: 'Plate metal' },
  trail: { type: 'integer', default: 63, min: 24, max: 76, description: 'Scarf length' },
  blade: { type: 'integer', default: 49, min: 20, max: 58, description: 'Sword length' },
};

// The same grid drives the illustrated cast, the game and the PNG export.
// Each actor has eight poses. Every frame shares its actor's pivot.
export const sheet = { columns: 4, rows: 8, width: 160, height: 64 };
export const poses = { ranger: 0, bat: 8, hound: 16, guard: 24 };

// The painted silhouettes are anchors for the articulated parts.
const ranger = [
  '......................ss',
  '....................swws..i',
  '.................bswwis..si',
  '................bswwssllsi',
  '...............lswssbsswi',
  '..............kbslbbbswws',
  '..............kbbvvkkiiii',
  '..............kvvkkkiwwi',
  '..............kavvkkkiti',
  '............drrfovvkkvs',
  '..........drfffooyorrdk',
  '.........dmrrrfrrrffrd',
  '........abblllsmdrrdvv',
  '.......ablswwslbvdvbls',
  '......kbbslbblbvvkbsswb',
  '......vvvbvvtvvbbkvbbsl...yy',
  '.....kvvkvkvtbbtlskvkkbs.byw',
  '....kbblkkkvvbbvsk.kvblssow',
  '...kvlsvk.kvkvvbl..kkbbslmo',
  '...kbbvk.kmmoyyyo...kvaamkv',
  '..kavvk.kdddmmyyok.....kv',
  '..kmmlkdrffddvvvbvk',
  '..kkvkdrfrdkvbbblsvk',
  '....drfrrdkvbbvvvbslk',
  '..drfrddkkvbvvkkvvblsk',
  '.drdddk.kbbvvk..kvbbllk',
  'dddk...kbbvvk....kkvbbsk',
  '......kbbvvk.......kbbsk',
  '.....kvvvvk........kvblk',
  '....kmomvk.........kvvlk',
  '...kvbbvk..........kmmmk',
  '..kvvlvk...........kbbsk',
  '.kvbbvk............kbbvk',
  'kvvvvk.............kvvvk',
  'kkvvk..............kvvbvk',
  'kbbvk..............kkbbblkk',
  'kkkkk..............kkkkkkkkk',
];
const guard = [
  '...............mmrrfffooo',
  '.............mooyyomrrfffoo',
  '............moyyommd..drrrffo',
  '...........kmmomdk.....ddrrffo',
  '..........kbssslsk.......ddrff',
  '.........kswysblbsk........drrf',
  '........ksyoslbbbblk........ddrf',
  '.......klymsllbvbbvk.........drf',
  '......koyyyoslllvvvk..........dr',
  '......kkkkkkvvbbvvkk..m',
  '.......ffyoookkvkkk.kmo',
  '.......kkrffkvkvdmmoyomk',
  '.......klmvkvvramysolbsk',
  '........kbbvddkoyslbvbbbk',
  '.........kkrdkomlblbvvkklk',
  '........klllkmlbvvvkkvamkd',
  '.......kssllvkkkkkkkvvbbkdd',
  '......kbbvkvblsllvkkvkvllkdr',
  '.....kvvvkkvbbvvkkkavkbbbkdr',
  '...kbllbkvkllsslllvakkvbbvkdr',
  '..klslvkkkvvbbvvkkvdkkvvlvkdr',
  '..kvvvkk.kvlsllbvvvdkkabblkdrr',
  '...kkk..kmmamoyyommdkklssvk.ddr',
  '.......kdddrdmmyomddkkbbvvk..ddr',
  '......kddrdkvvbbvvdrrkkvkk....dr',
  '.....kdrrdkvbbvvbvvdrdkk.......dr',
  '....kdrddkvlbvvkvbbvdddk........d',
  '...kdddkvslvvkkkvvbblvddk',
  '...kdkvbsbvvkk..kvvbbvkdk',
  '....kblslvvk.....kvbbvlkk',
  '...klsllbvk.......kvvlblk',
  '...kbvvvkk.........kvvbslk',
  '...kvbbvk..........kvvbbvk',
  '...kvllvk..........kvvbblk',
  '...kvbbvk...........kvvbvk',
  '..kvlbvvk...........kvvvvk',
  '.klsbbvvk...........kvvbbvk',
  'kbbvvkkk............kkvbbblkk',
  'kkkkkkk.............kkkkkkkkk',
];
const hound = [
  '.............r....d....d...........m',
  '....m........fr..dr...rd..........ro',
  '....or......dfordfr.drfd....d....roy',
  '....mor...drfoyfooyrffrdd..dr...dof',
  '.....mrfmrfyyomorrrffrddrrrffrddrf',
  '....klsyyomrmddavvvvammrrofomammd',
  '...ksyomllbvvvalbblvkvvvmmlbvvvk',
  '..klllvvkvvkkvblblbvkbbvkbbvvlbk',
  '.kvyyfkvvkk.kvlvbvvkvvvk.kvlbvvk',
  'klsbbvkvk...kvbbvkk.kkk..kvvbvk',
  'kkkkmook....kvvvk.......kvbbvk',
  '..kdwwk....kvllk.........kkvbvk',
  '....k.....kblvk............kvvk',
  '.........kvvk...............kvk',
  '.......kllvk...............kbvk',
  '......kkkkk...............kkkkk',
];
const wing = [
  '............mmooooy',
  '.........mmoyommd',
  '.......moyomdaak',
  '.....mofrddakkk',
  '....offrdaak..k',
  '...mfrdakk',
  '..mrddkvvk',
  '..rdkvblvk',
  '.ddkblkvk',
  '.aklvk.k...k',
  'kblk...k',
  'kvk',
];
const mask = [
  'k..........k',
  'vk........kv',
  'bvk..ll..kvb',
  'kbbklyylkbbk',
  '.kllmssmlvk',
  '.kvvkkkkvvk',
  '..koywwyok',
  '..kkfoofkk',
  '...kvrrvk',
  '....kllk',
  '.....kk',
];

/** Transparent native-resolution sprite sheet. */
export function spriteSheet({ seed = 73, scarf = 'ember', armor = 'moon', trail = 63, blade = 49 } = {}) {
  if (!Object.hasOwn(silks, scarf) || !Object.hasOwn(steel, armor) ||
    !Number.isInteger(trail) || trail < 24 || trail > 76 || !Number.isInteger(blade) || blade < 20 || blade > 58)
    throw new RangeError('Invalid costume settings');
  const { width, height, columns, rows } = sheet;
  const surface = canvas(columns * width, rows * height), g = surface.getContext('2d');
  const [v,b,l,s,w] = steel[armor], [d,r,f,o,y] = silks[scarf];
  const hero = { k: '#100d24', v,b,l,s,w,t: '#29caca',i: '#acffff',d,r,f,o,y,m: '#884655',a: '#51304a' };
  const foe = { ...hero, v:'#301938', b:'#4d2742', l:'#884254', s:'#c87960',
    d:'#671a3e', r:'#c1283c', f:'#ff5935', o:'#ffa14f', y:'#ffe07f' };
  const roll = rng(seed).child('regalia');
  const plumage = roll.int(4, 11), style = roll.int(0, 2), wind = roll.range(8, 16);
  const tatter = Array.from({ length: trail }, () => roll.int(0, 2));
  const crest = Array.from({ length: 17 }, () => roll.int(0, 3));
  for (const [kind, first] of Object.entries(poses)) for (let frame = 0; frame < 8; frame++) {
    const index = first + frame, phase = frame * Math.PI / 4;
    const palette = kind === 'ranger' ? hero : foe;
    g.save();
    g.translate((index % columns + .5) * width, (Math.floor(index / columns) + .5) * height);
    const dot = (x, y, key, w = 1, h = 1) => {
      g.fillStyle = palette[key];
      g.fillRect(Math.round(x), Math.round(y), w, h);
    };
    function paint(rows, dx, dy, warp) {
      rows.forEach((row, j) => {
        for (let i = 0; i < row.length; i++) {
          if (row[i] === '.') continue;
          const [x,y] = warp ? warp(i,j) : [i,j];
          dot(dx + x, dy + y, row[i]);
        }
      });
    }
    // Bend the legs about their hips and lift the recovering foot.
    function gait(rows, x, y, hip, mid, stride, lift) {
      paint(rows, x, y, (u,v) => {
        const t = Math.max(0, (v - hip) / (rows.length - hip - 1));
        const side = u < mid ? 1 : -1;
        return [u + t * stride * side, v - t*t * Math.max(0, side * lift)];
      });
    }
    if (kind === 'ranger') {
      const run = frame >= 1 && frame <= 4;
      const bob = run && frame % 2 ? -1 : frame >= 6 ? 2 : 0;
      for (let i = 0; i < trail; i++) {
        const t = i / trail;
        const wave = Math.sin(i / wind - phase) * Math.min(1, t * 4);
        const top = -8 + bob - wave * 8 - 3 * Math.sin(i / 5 - phase) - (frame === 5 ? 8*t : 0);
        dot(-i, top, 'd', 1, Math.ceil((1-t)*6) + tatter[i]);
        dot(-i, top, 'f', 1, Math.ceil((1-t)*4));
        if (i < trail * .67) dot(-i, top, wave > 0 ? 'y' : 'o');
      }
      // A separate silhouette on every seed, from the gorget to the plumes.
      for (let i = 0; i < plumage; i++) {
        const h = -11 - i - style + bob;
        dot(3-i, h, 'b', 3, 3);
        dot(3-i, h, 's', 3);
        if (style === 1) dot(1-i, h-1, 'o', 2);
      }
      const stride = [0,5,10,4,-1,6,0,-2][frame];
      const lift = [0,5,0,-5,0,7,1,0][frame];
      gait(ranger, -14, -18 + bob, 23, 14, stride, lift);
      const slope = [-.36,-.21,-.24,-.2,-.12,-.18,-.57,.17][frame];
      for (let i = 0; i < blade; i++) {
        const h = -.5 + bob + i * slope;
        dot(13+i, h, 't', 1, i < blade * .65 ? 3 : 2);
        dot(13+i, h, 'w', 1, i < blade * .72 ? 2 : 1);
      }
      for (let i = -4; i <= 4; i++) dot(13+i*.4, i + bob, i < 1 ? 'y' : 'o', 2);
    } else if (kind === 'bat') {
      for (const sign of [-1, 1]) {
        const spread = .82 + .16 * Math.cos(phase);
        paint(wing, sign*2, -7, (u,v) => [sign*u*spread, v + Math.sin(phase)*u*.7]);
        for (let i = 0; i < plumage - 2; i++)
          dot(sign * (2 + spread*(17+i)), -6 + Math.sin(phase)*12 + i*.37, i < 4 ? 'o' : 'r');
      }
      paint(mask, -6, -4);
    } else if (kind === 'hound') {
      const stride = Math.sin(phase);
      for (let i = 0; i < crest.length; i++) {
        const h = crest[i] + Math.round(2 + 2*Math.sin(phase + i));
        dot(i-9, -8-h, 'r', 2, h+3);
        dot(i-9, -8-h, 'o');
      }
      gait(hound, -18, -8, 8, 19, stride*5, Math.cos(phase)*3);
    } else {
      for (let i = 0; i < 16; i++) {
        const h = -13+Math.sin(i/5 + phase)*2;
        dot(10+i,h,'r',1,3+crest[i]);
        dot(10+i,h,'o');
      }
      gait(guard, -15, -19, 27, 14, 4 - 4*Math.cos(phase), Math.sin(phase)*4);
      for (let i = -34; i < 21; i++) dot(i, 4 + i*.12 + Math.sin(phase)*2, 'k', 1, 3);
      for (let i = 0; i < 15; i++) {
        const h = Math.ceil(i*.23);
        dot(i-46, -h + Math.sin(phase)*2, 'o', 1, h*2+1);
        dot(i-46, -h + Math.sin(phase)*2, 'y');
      }
      dot(-10, 4 + Math.sin(phase)*2, 'l', 6, 3);
    }
    g.restore();
  }
  return surface;
}

// Expand the logical pixels for filtered sampling at game resolution.
export function spriteMaterial(options) {
  const surface = spriteSheet(options);
  return artwork(2 * surface.width, 2 * surface.height, g => {
    g.imageSmoothingEnabled = false;
    g.drawImage(surface, 0, 0, 2 * surface.width, 2 * surface.height);
  }, { cutout: true });
}

export function actorPanel(b, material, unit, frame) {
  const { columns, rows, width, height } = sheet;
  const panel = b.panel(material, [0,0,0], width*unit, height*unit, { shadow:false });
  const uv = panel.geometry.attributes.uv, rect = atlasFrame(columns, rows, frame);
  for (let i = 0; i < uv.count; i++)
    uv.setXY(i, uv.getX(i)*rect.scaleX+rect.u, uv.getY(i)*rect.scaleY+rect.v);
  const indices = Array.from(panel.geometry.index.array);
  panel.geometry.setIndex(indices.concat(indices.slice().reverse())); // turn around in play
  return panel;
}

// A small painted stage for checking silhouettes against light and shadow.
export default function specimen(options = {}) {
  const b = builder(), r = rng(options.seed ?? 73).child('moon');
  const sheetImage = spriteSheet(options);
  const art = artwork(1280,720,g => {
    g.imageSmoothingEnabled = false;
    g.scale(4,4);
    const box = (x,y,w,h,color) => { g.fillStyle = color; g.fillRect(Math.round(x), Math.round(y), w,h); };
    const sky = g.createLinearGradient(0, 0, 0, 141);
    sky.addColorStop(0, '#191939'); sky.addColorStop(.52,'#2d668e'); sky.addColorStop(1,'#3bd5cc');
    box(0,0,320,180,sky);
    const glow = g.createRadialGradient(114, 76, 6, 114, 76, 120);
    glow.addColorStop(0, '#9bffe0'); glow.addColorStop(.64, '#51dfd869'); glow.addColorStop(1, '#14467400');
    box(0,0,320,180,glow);
    for (let y = -48; y <= 48; y++) {
      const dx = Math.round(Math.sqrt(48**2 - y*y));
      box(121-dx,y+81,dx*2,1,y < 0 ? '#beffe8' : '#9dffdb');
    }
    for (let i = 0; i < 54; i++) box(r.int(12,275),r.int(26,129),r.int(3,58),r.int(1,3),'#4cbdbc38');
    for (let i = 0; i < 22; i++) {
      const x = r.int(0,316), y = r.int(76,147);
      box(x,y,13,74,'#19507855');
      for (let j = 0; j < 8; j++) box(x+j,y-j*3,15-j*2,4,'#1555756a');
      for (let j = y+5; j < 133; j += 10) box(x+5,j,2,4,'#ffeca15c');
    }
    const stone = ['#20152f','#272043','#302648','#27213d','#171634'];
    for (let i = 0; i < 26; i++) {
      const width = 21 + i % 2 * 4 + Math.max(0, Math.round(69 - 18 * Math.sqrt(i)));
      for (const x of [0,320 - width]) {
        box(x,6*i,width,6,'#14122b');
        for (let j = 0; j < width-9; j += 14) box(x+j,6*i+1,13,5,r.pick(stone));
        box(x,6*i,width,1,'#47365d');
      }
    }
    for (const x of [40,278]) {
      const h = x === 40 ? 49 : 69;
      box(x,0,2,h,'#1b1334');
      for (let i = 0; i < h; i+=5) box(x,i,1,2,'#765072');
      box(x-6,h-1,14,17,'#331d35');
      box(x-4,h+2,10,11,'#ef6736');
      box(x-2,h+3,6,9,'#ffde82');
      box(x-7,h+15,16,3,'#1b1430');
      const fire = g.createRadialGradient(x,h+8,1,x,h+8,28);
      fire.addColorStop(0,'#ffaf4abf'); fire.addColorStop(1,'#ff420900');
      box(x-28,h-20,56,56,fire);
    }
    box(0,136,320,44,'#130e24');
    for (let y = 140; y < 180; y += 8)
      for (let x = (y%16 ? -8 : 0); x <= 320; x += 19) box(x,y,18,7,r.pick(stone));
    for (let i = 0; i < 320; i++) {
      const y = r.int(134,137);
      box(i,y,1,4,'#267b8b'); box(i,y,1,1,'#71f2cf');
      if (r.chance(.21)) box(i,140,1,r.int(3,18),'#13656c');
    }
    for (let i = 0; i < 83; i++) box(r.int(0,320),r.int(0,180),1,1,r.pick(['#ff9145','#ffdd8e','#affff5']));
    const { columns, width, height } = sheet;
    function draw(frame, x, y, k = 1) {
      g.drawImage(sheetImage, (frame % columns)*width, Math.floor(frame / columns)*height, width, height,
        x-width*k*.5, y-height*k*.5, width*k, height*k);
    }
    draw(poses.bat+5, 218, 48, 1.6);
    draw(poses.guard, 245, 104, 1.58);
    draw(poses.hound+1, 173, 123, 1.6);
    draw(poses.ranger, 105, 99, 2);
  });
  b.panel(art, [0,0,0], 16, 9, { shadow:false });
  return b.root;
}
