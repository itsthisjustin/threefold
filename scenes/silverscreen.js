// Gökay Aydoğan's SilverScreen https://github.com/gokayfem/silverscreen
// Run node tools/import-silverscreen.mjs once before loading this scene.
import * as T from 'three';
import { builder, texture } from 'threefold/authoring';
import library from '../.cache/silverscreen-port/index.mjs';
import { OceanSim } from '../.cache/silverscreen-port/sea.mjs';

export const id = 'silverscreen';
export const description = 'SilverScreen by Gökay Aydoğan · https://github.com/gokayfem/silverscreen';
export const stage = false;
export const params = {
  film: { type: 'string', values: library.films.map(f => f.id), default: 'frost', description: 'SilverScreen film.' },
  time: { type: 'number', default: 0, min: 0, max: 30, description: 'Start time in seconds.' },
  live: { type: 'boolean', default: true, description: 'Advance the film and ocean clock.' },
  pier: { type: 'boolean', default: false, description: 'Add a walkable foreground deck.' },
};
export const views = { shot: { eye: [0, 1.6, 2], target: [0, 1.6, 0], fov: 60 } };
export const player = { spawn: { position: [0, .01, 2], yaw: 0 }, fov: 60 };
const vertexShader = 'in vec3 position;out vec2 st;void main(){st=position.xy*.5+.5;gl_Position=vec4(position.xy,0.,1.);}';
function quad(name, fragmentShader, values, vertex = vertexShader) {
  const uniforms = Object.fromEntries(Object.entries(values).map(([k, value]) => [k, { value }]));
  return new T.RawShaderMaterial({ name, fragmentShader, vertexShader: vertex, uniforms,
    glslVersion: T.GLSL3, depthTest: false, depthWrite: false });
}

// Record one upstream OceanSim frame. Each FFT draw reuses the same JS material,
// so snapshot its uniforms while retaining the actual attachment references.
function ocean(passes, film, time) {
  let target;
  const recorder = {
    capabilities: { getMaxAnisotropy: () => 1 },
    getRenderTarget: () => null, getClearColor: c => c, getClearAlpha: () => 1,
    setClearColor() {}, clear() {}, setRenderTarget(t) { target = t; },
    render({ material: m }) {
      const name = 'sea' + passes.length;
      const inputs = Object.fromEntries(Object.entries(m.uniforms).map(([k, u]) => [k, u.value]));
      // The film seeks with dt=0. Read the initial clear alpha instead of
      // retaining a second set of history targets for temporal foam.
      delete inputs.uPrev;
      const shader = m.fragmentShader.replace('uniform sampler2D uPrev;', '')
        .replace('texelFetch( uPrev, id, 0 ).w', '1.0');
      passes.push({ name, material: quad(name, shader, inputs, m.vertexShader),
        target, once: !passes.length, clear: { depth: false } });
    },
  };
  const sim = new OceanSim(recorder, {
    windSpeed: ({ ocean: 4.7, tide: 3.4 })[film] || 5.5, windDirection: 31, fetchKm: 36,
    spreadBlend: .83, windSwell: .22, gamma: 3.3, shortWavesFade: .047, capillaryFade: .096,
    waveScale: .87, swellScale: .36, swellWindSpeed: 5.4, swellDirection: -23,
    swellFetchKm: 58, swellSwell: 1, choppiness: .75, foamRecovery: .7, timeScale: 1,
  });
  sim.initMat.uniforms.uSeed.value = 1337;
  sim.dirty = true;
  sim.time = 43 + time * .4;
  sim.update(0);
  const maps = {};
  sim.displacement.slice(0, 3).forEach((t, i) => maps['disp' + i] = t);
  sim.slope.forEach((t, i) => maps['slope' + i] = t);
  return maps;
}

const air = `uniform highp sampler2D airVolume;
vec4 ssAir(vec3 p,float lod){
  float z=fract(p.z)*64.-.5;
  float y=fract(p.y)*64.+1.;
  vec2 rows=(mod(floor(z)+vec2(0.,1.),64.)*66.+y)/4224.;
  return mix(textureLod(airVolume,vec2(p.x,rows.x),lod),
             textureLod(airVolume,vec2(p.x,rows.y),lod),fract(z));
}`;
const buffer = (w, h) => new T.WebGLRenderTarget(w, h, { type: T.HalfFloatType, depthBuffer: false });

// Defold doesn't build mipmaps on render targets. Lay out the FFT maps in
// a grid, halve the grid at each level, then pack all levels into one
// texture. Wrap each tile's edge into its one-pixel gutter for filtering.
function waveAtlas(passes, maps, values, water) {
  const names = Object.keys(maps).filter(k => water.includes(k));
  const cols = Math.min(4, names.length), rows = Math.ceil(names.length / cols);
  const grid = `vec2(${cols}.,${rows}.)`;
  const draw = (name, w, h, inputs, body) => {
    const shader = `precision highp float;
      uniform highp sampler2D ${Object.keys(inputs).join(',')};
      in vec2 st; out vec4 result;
      void main(){ ${body} }`;
    const target = buffer(cols * w, rows * h);
    passes.push({ name, material: quad(name, shader, inputs), target, clear: { depth: false } });
    return target.texture;
  };
  const inputs = Object.fromEntries(names.map(k => [k, maps[k]]));
  const levels = { wave0: draw('wave0', 256, 256, inputs, `
    vec2 p = st * ${grid};
    int i = int(p.x) + int(p.y) * ${cols};
    ${names.map((k, i) => `if(i==${i}) {result=textureLod(${k},fract(p),0.);return;}`).join('\n')}
    result=vec4(0.);`) };
  for (let level = 1; level <= 7; level++) {
    const size = 256 >> level, name = 'wave' + level;
    levels[name] = draw(name, size, size, { src: levels['wave' + (level - 1)] }, 'result=texture(src,st);');
  }
  // Each 388x271 tile holds 256² on the left, 128² down to 1² on the right.
  // The last 1x1 average is the center bilinear sample of the 2x2 map.
  let y = 0;
  const regions = Object.keys(levels).map((name, i) => {
    const size = 256 >> i;
    const offset = i ? `vec2(258.,${y}.)` : 'vec2(0.)';
    if (i) y += size + 2;
    const inside = i ? `p.y<${y}.` : 'p.x<258.';
    return `if(${inside}){
      vec2 uv=fract((p-${offset}-1.)/${size}.);
      result=textureLod(${name},(tile+uv)/${grid},0.);return;
    }`;
  });
  values.waveMap = draw('waves', 388, 271, levels, `
    vec2 tile=floor(st*${grid});
    vec2 p=gl_FragCoord.xy-tile*vec2(388.,271.);
    ${regions.join('\n')}
    result=textureLod(wave7,(tile+.5)/${grid},0.);`);
  return `uniform highp sampler2D waveMap;
    vec4 ssMip(float index,vec2 uv,float level){
      vec2 tile=vec2(mod(index,${cols}.),floor(index/${cols}.));
      float w=exp2(8.-level);
      vec2 corner=level<.5?vec2(0.):vec2(258.,256.-2.*w+2.*(level-1.));
      vec2 p=tile*vec2(388.,271.)+corner+1.+fract(uv)*w;
      return textureLod(waveMap,p/vec2(${388 * cols}.,${271 * rows}.),0.);
    }
    vec4 ssWave(float index,vec2 uv,float lod){
      float l=clamp(lod,0.,8.);
      return mix(ssMip(index,uv,floor(l)),ssMip(index,uv,ceil(l)),fract(l));
    }
    ` + water.replace(/uniform highp sampler2D (slope|disp)[^;]*;/, '')
      .replace(/textureLod\((disp\d|slope\d),/g, (_, k) => 'ssWave(' + names.indexOf(k) + '.,');
}

// Defold render targets have no automatic mip chain. Build the lens levels
// explicitly, interpolating fractional LODs in the optical resolve.
function resolve(passes, plate, size) {
  const inputs = { source: plate.texture, size, iDebug: 0 };
  let prev = plate;
  for (let i = 1; i <= 6; i++) {
    const target = buffer(plate.width >> i, plate.height >> i);
    const name = 'lens' + i;
    const material = quad(name, `precision highp float;
      uniform sampler2D imageIn; in vec2 st; out vec4 result;
      void main(){result=texture(imageIn,st);}`, { imageIn: prev.texture });
    passes.push({ name, target, material, clear: { depth: false } });
    inputs[name] = target.texture;
    prev = target;
  }
  const shader = library.post
    .replace(/textureLod\(source,(.*?),scale\)/g, 'ssGlow($1,scale)')
    .replace('vec3 glow(', `uniform sampler2D lens1,lens3,lens4,lens5,lens6;
    vec4 ssGlow(vec2 uv,float level){
      if(level<2.)return texture(lens1,uv);
      if(level<4.)return mix(texture(lens3,uv),texture(lens4,uv),level-3.);
      return mix(texture(lens5,uv),texture(lens6,uv),level-5.);
    }
    vec3 glow(`);
  delete inputs.lens2;
  passes.push({ name: 'resolve', material: quad('resolve', shader, inputs), target: null, clear: { depth: false } });
}

export function backdrop({ film = 'frost', time = 0, live = true } = {}) {
  const entry = library.films.find(f => f.id === film);
  if (!entry) throw new Error('Unknown SilverScreen film ' + film);
  const passes = [], size = new T.Vector2(640, 360);
  const shot = Math.min(3, Math.floor(time / 7));
  const values = { iResolution: size, jitter: new T.Vector2(), weight: 1, iTime: time * .4,
    filmTime: time, shotIndex: shot, shotProgress: (time - shot * 7) / (shot === 3 ? 9 : 7),
    iSeed: 0, iDebug: 0, divider: 0, hazeGain: 1 };
  let water = entry.water ? library.water : '';
  // Some films use only normals. Omit their unused displacement maps from the atlas.
  if (!entry.source.includes('offsetSea(')) {
    water = water.replace('disp0,disp1,disp2,', '').replace(/vec3 offsetSea[^]*?(?=vec3 seaNormal)/, '');
  }
  // Ice reads the two short-wave cascades directly.
  if (film === 'ice') water = 'uniform highp sampler2D slope2,slope3;';
  const source = water ? waveAtlas(passes, ocean(passes, film, time), values, water + '\n' + entry.source) : entry.source;
  const shader = [library.header, source, library.lens].join('\n')
    .replaceAll('textureLod(airVolume,', 'ssAir(').replace('uniform highp sampler3D airVolume;', air);
  for (const name of ['geology', 'deciduous', 'evergreen', 'airVolume']) {
    if (shader.includes(name)) values[name] = texture(new URL('../.cache/silverscreen-port/' + name + '.png', import.meta.url),
      { colorSpace: 'linear', wrap: ['geology', 'airVolume'].includes(name) ? 'repeat' : 'clamp' });
  }
  const plate = buffer(size.x, size.y);
  const props = { live, start: time, film: 'film_pass' + passes.length, water: entry.water };
  passes.push({ name: 'film', material: quad('film', shader, values), target: plate, clear: { depth: false } });
  resolve(passes, plate, size);
  passes.push({ name: 'world', scene: 'main', target: null, clear: { color: null, depth: true } });
  return { passes, props };
}

export default function scene(options = {}) {
  const { props, passes } = backdrop(options);
  const b = builder();
  const metal = new T.MeshStandardMaterial({ color: 0x293338, roughness: .48 });
  const brass = new T.MeshStandardMaterial({ color: 0xd79745, metalness: .35 });
  const interaction = { type: 'button', prompt: 'Cue shot 2 / resume' };
  if (!options.pier) interaction.target = { type: 'box', size: [3, 2, .1], position: [0, 1.6, .5] };
  b.group('projector', { id: 'projector', interaction, script: './scripts/silverscreen.ts', props }, () => {
    if (!options.pier) return;
    b.box(metal, [.65, 1, .8], .32, .18, .24, { bevel: .02 });
    b.box(brass, [.65, 1, .925], .25, .13, .025, { bevel: .008 });
    b.rod(metal, [.65, 1, .935], [.65, 1, .975], .046);
  });
  const tours = {};
  if (options.pier) {
    const timber = [0x744934, 0x82583c, 0x65412f].map(color => new T.MeshStandardMaterial({ color }));
    b.solid([4, .16, 6], [0, -.08, 1]);
    for (let i = 0; i < 30; i++) b.box(timber[i % 3], [0, -.04, -1.9 + i * .2], 4, .08, .195, { bevel: .005 });
    b.rod(metal, [.65, 0, .8], [.65, .92, .8], .045);
    for (const x of [-1.95, 1.95]) {
      b.solid([.1, 1, 6], [x, .5, 1]);
      for (const z of [-1.95, .05, 2.05, 3.95]) {
        b.box(timber[0], [x, .51, z], .15, 1.02, .15, { bevel: .01 });
        b.box(brass, [x, 1.02, z], .16, .04, .16, { bevel: .007 });
      }
      for (const y of [.45, .92]) b.box(metal, [x, y, 1], .09, .065, 6);
    }
    for (const z of [-1.95, 3.95]) {
      b.solid([4, 1, .1], [0, .5, z]);
      for (const y of [.45, .92]) b.box(metal, [0, y, z], 4, .065, .09);
    }
    b.add(new T.HemisphereLight(0xfff7eb, 0x665555, 2));
    tours.deck = [
      { screenshot: 'start' },
      { look: { object: 'projector' } },
      { use: true, expect: { result: 'cued' } },
      { assert: { uniforms: { [props.film]: { shotIndex: 1, filmTime: 7 },
        ...(props.water ? { sea1_pass1: { uTime: 45.8 } } : {}) } } },
      { use: true, expect: { result: 'resumed' } },
      { wait: .1 },
      { assert: { objects: { projector: { advanced: true } } } },
      { walk: [0, 1] },
      { walk: [0, -3], expect: { reached: false } },
    ];
  }
  return { root: b.root, passes, tours };
}
