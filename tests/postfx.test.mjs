import { spawnSync } from 'node:child_process';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { launch } from '../packages/preview/automation/session.mjs';

test('lamp glow fades continuously along both axes, respects depth and follows power', async () => {
  const sky = readFileSync(new URL('../stdlib/postfx/sky.glsl', import.meta.url), 'utf8');
  const source = sky.slice(sky.indexOf('float shaft('), sky.indexOf('vec3 mist('));
  const browser = await launch({ offline: true });
  try {
    const page = await browser.newPage();
    const rows = await page.evaluate(source => {
      const canvas = document.createElement('canvas');
      canvas.width = 260;
      canvas.height = 5;
      const gl = canvas.getContext('webgl2');
      const program = gl.createProgram();
      function attach(type, code) {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, '#version 300 es\nprecision highp float;\n' + code);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
        gl.attachShader(program, shader);
      }
      attach(gl.VERTEX_SHADER, 'void main(){gl_Position=vec4(gl_VertexID==1?3.:-1., gl_VertexID==2?3.:-1.,0.,1.);}');
      attach(gl.FRAGMENT_SHADER, `
        #define THREEFOLD_LINKED_SHAFTS
        vec4 viewer;
        out vec4 frag;
        ${source}
        void main(){
          int row=int(gl_FragCoord.y);
          vec3 ray=row==1?vec3(0.,0.,1.):vec3(1.,0.,0.);
          viewer=vec4(vec3(0.,5.,0.)-ray*gl_FragCoord.x*.25,1.);
          int light=row==2?1:row==3?2:0;
          vec3 glow=linkedShaft(ray,row==4?4.:100.,ivec2(0,light),vec3(0.,.25,0.),.4);
          frag=vec4(glow*4.,1.);
        }`);
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
      gl.useProgram(program);
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      const lamps = [16, 8, 0].flatMap(power => [0, 4.75, 0, 7, 1, .7, .3, power]);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 2, 3, 0, gl.RGBA, gl.FLOAT, new Float32Array(lamps));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      const pixels = new Uint8Array(canvas.width * canvas.height * 4);
      gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      return Array.from({length: 5}, (_, y) => Array.from({length: canvas.width}, (_, x) =>
        pixels[(y * canvas.width + x) * 4]));
    }, source);
    const [east, north, dim, off, blocked] = rows;
    assert.deepEqual(east, north);
    assert.ok(east[128] > 60 && east[200] > 0 && east.at(-1) === 0);
    // The near-plane fade ends 30 cm from the lens.
    assert.ok(east[0] < east[1]);
    for (let i = 2; i < east.length; i++) {
      assert.ok(east[i] <= east[i-1] && east[i-1] - east[i] <= 2, 'visible jump at ' + i/4 + ' m');
      assert.ok(Math.abs(2 * dim[i] - east[i]) <= 1);
    }
    assert.ok(off.every(value => value === 0));
    assert.ok(blocked.slice(20).every(value => value === 0));
  } finally { await browser.close(); }
});

// A one-pixel white stroke against a black wall at the same depth. All
// pixels are far outside the focal plane. Only the tagged stroke is sharp.
test('lens alpha mask preserves tagged details without disabling scene blur', async () => {
  const finish = readFileSync(new URL('../stdlib/postfx/finish.fp', import.meta.url), 'utf8');
  const lens = finish.slice(finish.indexOf('vec3 lensColor'), finish.indexOf('void main()'));
  const browser = await launch({ offline:true });
  try {
    const page = await browser.newPage();
    const values = await page.evaluate(source => {
      const gl = document.createElement('canvas').getContext('webgl2');
      function shader(type, text) {
        const s = gl.createShader(type);
        gl.shaderSource(s, '#version 300 es\nprecision highp float;\n' + text);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
        return s;
      }
      const vs = shader(gl.VERTEX_SHADER, `
        void main(){gl_Position=vec4(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.,0.,1.);}`);
      const texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      function render(mask, alpha) {
        const data = new Uint8Array(17*17*4);
        for(let i=0;i<17*17;i++) data[i*4+3]=255;
        data.set([255,255,255,alpha],144*4);
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,17,17,0,gl.RGBA,gl.UNSIGNED_BYTE,data);
        const fs = shader(gl.FRAGMENT_SHADER, (mask?'#define THREEFOLD_LENS_ALPHA\n':'')+`
          const vec4 lens=vec4(0.,0.,1.,6.),frame=vec4(1./17.);
          const vec2 uv=vec2(.5);
          uniform sampler2D scene_tex;
          float depthAt(vec2 p){return 12.;}
          out vec4 frag;
          ${source}
          void main(){frag=vec4(lensColor(12.),1.);}`);
        const p = gl.createProgram();
        gl.attachShader(p,vs); gl.attachShader(p,fs); gl.linkProgram(p);
        if (!gl.getProgramParameter(p,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p));
        gl.useProgram(p);
        gl.drawArrays(gl.TRIANGLES,0,3);
        const pixel = new Uint8Array(4);
        gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
        return pixel[0];
      }
      return [render(false,0),render(true,255),render(true,0)];
    },lens);
    assert.ok(values[0]>0 && values[0]<60);
    assert.equal(values[1],values[0]);
    assert.equal(values[2],255);
  } finally { await browser.close(); }
});

test('supersample limit budgets extra pixels and preserves native windows', t => {
  const lua = ['luajit','lua5.1','lua'].find(cmd => spawnSync(cmd,['-v']).status === 0);
  if (!lua) return t.skip('Lua unavailable');
  const run = spawnSync(lua, ['-'], { input: `
    graphics = { BUFFER_TYPE_COLOR0_BIT=1, BUFFER_TYPE_DEPTH_BIT=2 }
    render = setmetatable({}, {__index=function() return function() end end})
    local fx = dofile('stdlib/postfx/pipeline.lua')
    local f = fx.new({scale=2, supersampleLimit=3686400, ambient_scale=.5})
    for _,v in ipairs({{960,540,1920,1080}, {1280,720,2560,1440}, {1920,1080,2560,1440},
                       {2560,1440,2560,1440}, {3840,2160,3840,2160}, {720,1280,1440,2560}}) do
      fx.begin(f,v[1],v[2])
      assert(f.x == v[3] and f.y == v[4] and f.ax == v[3]/2 and f.ay == v[4]/2)
    end
    f.options.scale = .75
    fx.begin(f,1920,1080)
    assert(f.x == 1440 and f.y == 810)
  `, encoding:'utf8' });
  assert.equal(run.status,0,run.stderr);
});

// A narrow bright feature is one source texel wide. At different subpixel
// positions it should retain its area, including when it crosses the sky.
test('perspective resolve keeps linear energy and fractional sky coverage', async () => {
  const resolve = readFileSync(new URL('../stdlib/postfx/resolve.glsl', import.meta.url), 'utf8');
  const browser = await launch({ offline:true });
  try {
    const page = await browser.newPage();
    const rows = await page.evaluate(source => {
      const canvas = document.createElement('canvas');
      canvas.width = 4; canvas.height = 2;
      const gl = canvas.getContext('webgl2', { alpha:false });
      const program = gl.createProgram();
      function shader(type, text) {
        const s = gl.createShader(type);
        gl.shaderSource(s, '#version 300 es\nprecision highp float;\n' + text);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
        gl.attachShader(program, s);
      }
      shader(gl.VERTEX_SHADER, `void main(){
        gl_Position=vec4(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.,0.,1.);
      }`);
      shader(gl.FRAGMENT_SHADER, `
        #define THREEFOLD_RESOLVE_SKY
        uniform sampler2D scene_tex;
        uniform highp sampler2D depth_tex;
        uniform vec2 sampling;
        const vec4 lens = vec4(.05,130.,0.,0.);
        out vec4 frag;
        ${source}
        void main(){
          vec2 uv = (gl_FragCoord.xy * sampling.x + vec2(sampling.y,0.))/vec2(8.,4.);
          float z = lens.x*lens.y/(lens.y-(lens.y-lens.x)*texture(depth_tex,uv).r), sky;
          vec4 s = resolveScene(uv,z,sky);
          frag = vec4(s.r*s.r*(1.-sky),sky,z<lens.y*.99 ? 1. : 0.,1.);
        }`);
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
      gl.useProgram(program);
      for (const [unit,name] of ['scene_tex','depth_tex'].entries()) {
        gl.activeTexture(gl.TEXTURE0+unit);
        gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
        const pixels = new Uint8Array(8*4*4);
        // White wire at x=1, clear sky at x>=3. Simulate a bright clear
        // colour too so a leak into the foreground shows up in red.
        for (let i=0;i<32;i++) {
          const x=i%8;
          pixels[i*4] = (x>=3 || (!unit && x===1)) ? 255 : 0;
        }
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 8, 4, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.uniform1i(gl.getUniformLocation(program,name), unit);
      }
      const draw = (scale,offset,y=0) => {
        gl.uniform2f(gl.getUniformLocation(program,'sampling'),scale,offset);
        gl.drawArrays(gl.TRIANGLES,0,3);
        const pixels = new Uint8Array(4*4);
        gl.readPixels(0,y,4,1,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
        if (gl.getError() !== gl.NO_ERROR) throw Error('WebGL error');
        return [...pixels].filter((_,i)=>i%4 !== 3);
      };
      const rows = [[2,0],[1.5,0],[1.5,.25],[1,0]].map(args => draw(...args));
      // A hard diagonal printed on a surface should stay crisp. At the
      // same boundary against sky, the two sides share partial coverage.
      for (const sky of [false,true]) {
        for (const unit of [0,1]) {
          gl.activeTexture(gl.TEXTURE0+unit);
          const pixels = new Uint8Array(8*4*4);
          for (let i=0;i<32;i++) {
            const inside = i%8 <= Math.floor(i/8);
            pixels[i*4] = (unit ? sky && !inside : inside) ? 255 : 0;
          }
          gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,8,4,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
        }
        rows.push(draw(1,0,1));
      }
      return rows;
    }, resolve);
    const expected = [
      [128,0,255, 0,128,255, 0,255,0, 0,255,0],
      [85,0,255, 85,0,255, 0,255,0, 0,255,0],
      [128,0,255, 43,43,255, 0,255,0, 0,255,0],
      [0,0,255, 255,0,255, 0,0,255, 0,255,0],
      [255,0,255, 255,0,255, 0,0,255, 0,0,255],
      [255,0,255, 173,82,255, 82,173,255, 0,255,0],
    ];
    rows.forEach((row,i) => assert.ok(row.every((v,j)=>Math.abs(v-expected[i][j])<=1), row.join(',')));
  } finally {
    await browser.close();
  }
});
