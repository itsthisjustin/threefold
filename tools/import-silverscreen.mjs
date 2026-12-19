// Local import only. Keep upstream code and assets out of the published SDK.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { stageBuild } from './stage-build.mjs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { decodePNG, encodePNG } from '../packages/scene/textures.mjs';

const revision = '276bd9c2fb7b8c3c2cb52f57c4482f10ab22a9e6';
const repo = 'https://github.com/gokayfem/silverscreen';
const checkout = fileURLToPath(new URL('../.cache/silverscreen/', import.meta.url));
const dest = fileURLToPath(new URL('../.cache/silverscreen-port', import.meta.url));
const git = (...args) => execFileSync('git', ['-C', checkout, ...args], { maxBuffer: 32 << 20, stdio: 'pipe' });
if (!existsSync(checkout)) execFileSync('git', ['init', '-q', checkout]);
try { git('cat-file', '-e', revision + '^{commit}'); }
catch { git('fetch', '--depth=1', repo, revision); }
const read = file => git('show', revision + ':' + file);
const films = JSON.parse(read('src/films.json'));
await stageBuild(dest, dir => {
  const output = pathToFileURL(dir + '/');
  const write = (file, data) => writeFileSync(new URL(file, output), data);
  // Keep the browser build separate from the adapted Defold textures.
  for (const file of ['build/common.js', 'build/engine.js', 'src/films.json',
    'assets/geology.png', 'assets/deciduous.png', 'assets/evergreen.png', 'assets/mist.bin']) {
    mkdirSync(new URL('web/' + file.split('/')[0] + '/', output), { recursive: true });
    write('web/' + file, read(file));
  }
  const engine = String(read('src/engine.js'));
  const literal = (source, name) => source.split(name)[1].split('`')[1];
  const nova = engine.match(/const nova =\s*'([^']+)'/)[1].split(' ');
  const material = String(read('src/material.glsl'));
  const atmosphere = String(read('src/aerosol.glsl'));
  mkdirSync(new URL('web/films/', output), { recursive: true });
  for (const film of films) {
    const file = 'films/' + film.id + '.glsl';
    const source = read(file);
    write('web/' + file, source);
    film.source = String(source);
    if (film.id === 'eclipse') {
      // This film uses hazeGain for glare only. Its atmosphere is never sampled.
      film.source = film.source.replace(/uniform highp sampler3D airVolume;[^]*?(?=float n\()/, 'uniform float hazeGain;\n');
    }
    if (film.id === 'armada') {
      // Batch each uninterrupted run of hull tests. Keep the original
      // order around the engines because their flares read hit depth.
      const start = film.source.indexOf('void mainImage(');
      const main = film.source.slice(start).replace(/(?:^ +(?:if\(g>\.46\))?hull\(.+;\s*?[\r\n]+)+/gm, calls => {
        const count = calls.match(/hull\(/g).length;
        return `{
          ssPart parts[${count}];
          int count=0;
          ${calls.replaceAll('hull(', 'parts[count++] = ssPart(')}
          for(int m=0; m<count; m++){
            ssPart part=parts[m];
            hull(part.center,part.radius,part.paint,part.tilt);
          }
        }
        `;
      });
      film.source = film.source.slice(0, start) +
        'struct ssPart {vec3 center; vec3 radius; float paint; float tilt;};\n' + main;
    }
    if (film.id === 'crossing') {
      // Keep the box tests in a loop. Defold inlines panel() at each call
      // site, which overwhelms some software WebGL compilers. The pinned
      // tractor has 64 parts, including its repeated wheels and cargo.
      film.source = film.source
        .replaceAll('panel(o,inv,', 'ssQueue(')
        .replace('void tractor(', `struct ssPanel { vec3 center; vec3 size; vec3 paint; };
          ssPanel ssPanels[64];
          int ssCount;
          void ssQueue(vec3 c, vec3 s, vec3 p) { ssPanels[ssCount++] = ssPanel(c, s, p); }
          void tractor(`)
        .replace('vec3 tire=', 'ssCount=0; vec3 tire=')
        .replace(/}\s*void mainImage/, `
          for (int n=0; n<ssCount; n++) {
            ssPanel part=ssPanels[n];
            panel(o,inv,part.center,part.size,part.paint);
          }
        }
        void mainImage`);
    }
    if (nova.includes(film.id)) {
      // GLSL linkers drop unused samplers. Defold binds mesh textures by
      // position, so omit unused rock helpers before the mist sampler.
      const surface = /\b(grains|weatherRock|geology)\b/.test(film.source) ? material
        : material.replace('geology,', '').replace(/vec3 grains[^]*?(?=vec4 stand)/, '');
      film.source = [surface, atmosphere, film.source].join('\n');
    }
  }
  const data = {
    repo, revision, films, header: literal(engine, 'const header ='), lens: literal(engine, 'const lens ='),
    water: literal(String(read('src/water.js')), 'waterSource'),
    post: literal(String(read('src/optics.js')), 'fragmentShader:'),
  };
  write('sea.mjs', read('src/sea.js'));
  for (const file of git('ls-tree', '-r', '--name-only', revision, 'licenses').toString().trim().split('\n')) {
    write(file.slice('licenses/'.length), read(file));
  }
  write('geology.png', read('assets/geology.png'));
  for (const name of ['deciduous', 'evergreen']) {
    const png = decodePNG(read('assets/' + name + '.png'));
    for (let i = 0; i < png.data.length; i++) {
      if (i % 4 !== 3) png.data[i] = Math.round(png.data[i] * png.data[i | 3] / 255);
    }
    write(name + '.png', encodePNG(png));
  }
  // Each slice has two extra rows for linear filtering across the Y seam.
  // PNG scanlines run in the opposite direction to Data3DTexture rows.
  const mist = read('assets/mist.bin');
  const height = 66 * 64, pixels = Buffer.alloc(height * 64 * 4, 255);
  for (let row = 0; row < height; row++) {
    const src = Math.floor(row / 66) * 4096 + ((row % 66 + 63) % 64) * 64;
    for (let x = 0; x < 64; x++) pixels[((height - 1 - row) * 64 + x) * 4] = mist[src + x];
  }
  write('airVolume.png', encodePNG({ width: 64, height, data: pixels }));
  write('index.mjs', 'export default ' + JSON.stringify(data) + ';\n');
});
console.log('Imported', films.length, 'films by Gökay Aydoğan from', repo, revision);
