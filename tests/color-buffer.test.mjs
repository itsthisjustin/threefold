import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { colorBuffer } from '../packages/compiler/backends/color-buffer.mjs'
test('flatten transformed indexed parts without modifying source',()=>{
  const root=new T.Group(), part=new T.Mesh(new T.PlaneGeometry(2,2),new T.MeshBasicMaterial({color:0xff0000}))
  root.add(part)
  root.position.x=2
  part.rotation.x=-Math.PI/2
  const [p,n,c]=colorBuffer(root)
  assert.equal(p.data.length,18)
  assert.equal(Math.min(...p.data.filter((_,i)=>i%3===0)),1)
  assert.equal(n.data[1],1)
  assert.deepEqual(c.data.slice(0,4),[1,0,0,1])
  assert.equal(part.geometry.index.count,6)
})

test('bounds use only exported triangles, with winding, range and visibility applied',async()=>{
  const {bakeColorBuffer}=await import('../packages/compiler/backends/color-buffer.mjs')
  const root=new T.Group()
  const visible=new T.Mesh(new T.BoxGeometry(2,2,2))
  visible.scale.x=-2
  visible.position.set(4,0,0)
  const hidden=new T.Mesh(new T.BoxGeometry(2,2,2))
  hidden.position.x=60
  hidden.visible=false
  root.add(visible,hidden)
  assert.equal(new T.Box3().setFromObject(root,true).max.x,61)
  const {streams,bounds}=bakeColorBuffer(root)
  assert.deepEqual(bounds,[2,-1,-1,6,1,1])
  assert.deepEqual(streams,colorBuffer(root))
  visible.geometry.setDrawRange(0,6)
  assert.deepEqual(bakeColorBuffer(root).bounds,[2,-1,-1,2,1,1])
})
