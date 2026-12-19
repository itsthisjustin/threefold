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
