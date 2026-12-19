import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { launch } from '../packages/preview/automation/session.mjs';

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
