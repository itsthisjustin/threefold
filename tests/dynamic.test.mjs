import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildComponents } from 'threefold/components';
import { buildScripts } from '../packages/scripts/build.mjs';
import { coloredVertices, litVertices, copyVertices, createMesh, replaceMesh, rgba8, setBounds, setMeshBounds } from 'threefold/stdlib/dynamic';

test('dynamic streams, offsets, ownership, bounds and texture reuse', t => {
  const calls = [];
  const globals = {
    hash: s => s,
    graphics: {TEXTURE_TYPE_2D: 1, TEXTURE_FORMAT_RGBA: 2},
    buffer: {
      VALUE_TYPE_FLOAT32: 3, VALUE_TYPE_UINT8: 4,
      create(n, layout) {
        return Object.fromEntries(layout.map(s => [s.name,
          new (s.type===3 ? Float32Array : Uint8Array)(n*s.count)]));
      },
      get_stream: (data, name) => data[name],
      copy_buffer: (...args) => calls.push(['copy',...args]),
      set_metadata: (...args) => calls.push(['bounds',...args]),
    },
    go: { get: (mesh,property) => {assert.equal(property,'vertices');return mesh+'-vertices';} },
    resource: {
      get_buffer: name => name+'-data',
      create_buffer: (...args) => {calls.push(['create',...args]); return 7;},
      set_buffer: (...args) => calls.push(['replace',...args]),
      create_texture: (...args) => {calls.push(['texture',...args]); return 8;},
      set_texture: (...args) => calls.push(['update',...args]),
    },
  };
  for (const [key,value] of Object.entries(globals)) {
    const old = Object.getOwnPropertyDescriptor(globalThis,key);
    t.after(() => old ? Object.defineProperty(globalThis,key,old) : delete globalThis[key]);
    globalThis[key] = value;
  }
  for (const n of [-1,0,.5,NaN,Infinity]) assert.throws(()=>coloredVertices(n), /size/);
  const lit=litVertices(6);
  assert.deepEqual(Object.keys(lit.data), ['position','normal','texcoord0','color','ao','texcoord1']);
  assert.deepEqual([lit.position.length,lit.normal.length,lit.color.length],[18,18,24]);
  assert.deepEqual([...lit.ao], Array(6).fill(1));
  assert.deepEqual([...lit.uv,...lit.uv1], Array(24).fill(0));
  assert.throws(()=>litVertices(0));
  const src=coloredVertices(3), dst=coloredVertices(6);
  assert.deepEqual([src.position.length,src.normal.length,src.color.length],[9,9,12]);
  assert.equal(copyVertices(dst,2,src,1),4);
  assert.equal(copyVertices(dst,6,src,3),6);
  for (const args of [[4,0,3],[0,2,2],[0,0,-1],[-1,0,1],[0,.5,1]])
    assert.throws(()=>copyVertices(dst,args[0],src,args[1],args[2]),/range/);
  assert.deepEqual(calls,[['copy',dst.data,2,src.data,1,2]]);
  assert.throws(()=>setBounds(dst,[0,0,0,-1,0,0]), /bounds/);
  assert.throws(()=>setBounds(dst,[0,0,0,1,Infinity,0]), /bounds/);
  const bounds=[-1,-4,-1,1,13,1];
  const id=createMesh('/chunk.bufferc',dst,bounds);
  replaceMesh(id,src,bounds);
  assert.deepEqual(calls.slice(1),[
    ['bounds',dst.data,'AABB',bounds,3],
    ['create','/chunk.bufferc',{buffer:dst.data,transfer_ownership:false}],
    ['bounds',src.data,'AABB',bounds,3],['replace',7,src.data],
  ]);
  setMeshBounds('fence#posts',bounds,.25);
  assert.deepEqual(calls.at(-1),['bounds','fence#posts-vertices-data','AABB',[-1.25,-4.25,-1.25,1.25,13.25,1.25],3]);
  setMeshBounds('fence#posts',bounds);
  assert.deepEqual(calls.at(-1),['bounds','fence#posts-vertices-data','AABB',[-1,-4,-1,1,13,1],3]);
  for(const padding of [-1,Infinity,NaN]) assert.throws(()=>setMeshBounds('x',bounds,padding),/padding/);
  const tex=rgba8(2,3);
  assert.equal(tex.pixels.length,24);
  const texture=tex.create('/height.texturec');
  tex.pixels[23]=254;
  tex.upload(texture);
  assert.equal(calls.at(-1)[1],8);
  assert.deepEqual(calls.at(-1)[2],{type:1,format:2,width:2,height:3});
  assert.equal(calls.at(-1)[3],calls.at(-2)[3]);
  assert.equal(calls.at(-1)[3].rgba[23],254);
});

test('both compilers accept native stream declarations and lower indexed writes once', async t => {
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'threefold-dynamic-'));
  t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
  const source=path.join(tmp,'src'), project=path.join(tmp,'project');
  fs.mkdirSync(source);
  const file=path.join(source,'entry.ts');
  fs.writeFileSync(file,`
    import { rgba8, coloredVertices, replaceMesh, setMeshBounds } from 'threefold/stdlib/dynamic'
    export function init() {
      const buf=buffer.create(3,[{name:hash('weight'),type:buffer.VALUE_TYPE_FLOAT32,count:1}])
      const weights=buffer.get_stream(buf,'weight')
      weights[0]=42
      const mesh=coloredVertices(3)
      mesh.position[8]=weights[0]
      replaceMesh('/field.bufferc',mesh,[-1,-1,-1,1,1,1])
      setMeshBounds('#grass',[-1,-1,-1,1,1,1],.3)
      const map=rgba8(4,2)
      map.pixels[31]=255
      map.create('/layer.texturec')
    }
    export default {init}
  `);
  buildComponents({source,project,entries:{'game.script':'entry.ts'}});
  const bundle=path.join(tmp,'scripts.lua');
  const result=await buildScripts([{file,key:'entry'}],bundle,{cacheDir:path.join(tmp,'cache')});
  assert.ok(result.ok, JSON.stringify(result.diagnostics));
  for (const f of [path.join(project,'entry.lua'),bundle]) {
    const code=fs.readFileSync(f,'utf8');
    assert.match(code,/weights\[1\] = 42/);
    assert.match(code,/mesh.position\[9\] = weights\[1\]/);
    assert.match(code,/map.pixels\[32\] = 255/);
  }
});
