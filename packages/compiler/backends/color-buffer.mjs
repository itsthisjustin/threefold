// Bake a rigid, solid-colour Three.js prop into one Defold .buffer.
// Callers own the .mesh, material and project. No preview directory writes.
import { Color, Vector3, Matrix3 } from 'three'
import { instanceGLB } from './defold_instances.mjs'
export function colorBuffer(root) {
  return bakeColorBuffer(root).streams
}

// Bounds match the exact position stream, including the draw range and
// precision of the emitted vertices. Padding for shader motion is game-specific.
// Pass a shared atlas to include a texcoord0 stream for a custom shader.
// Untextured pieces can share the mesh. They receive (0,0) and their
// existing category in color.a lets the shader skip the sampler.
export function bakeColorBuffer(root, {atlas} = {}) {
  const bounds=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity]
  const stream=(name,count)=>({name,type:'float32',count,data:[]})
  const p=stream('position',3), n=stream('normal',3), c=stream('color',4)
  const uv=atlas && stream('texcoord0',2)
  const v=new Vector3(), tint=new Color()
  const round=x=>Math.round(x*100000)/100000
  root.updateWorldMatrix(true,true)
  root.traverseVisible(obj=>{
    if(!obj.isMesh) return
    const g=obj.geometry, m=obj.material
    if(m.map && (m.map!==atlas || !g.attributes.uv))
      throw Error('Expected the shared atlas and UVs on textured mesh: '+obj.name)
    if(!m.color || obj.isSkinnedMesh || obj.isInstancedMesh || !g.attributes.normal || g.morphAttributes.position)
      throw Error('Expected a rigid mesh with normals and one solid colour material: '+obj.name)
    const {position,normal,color}=g.attributes
    const matrix=new Matrix3().getNormalMatrix(obj.matrixWorld)
    const flip=obj.matrixWorld.determinant()<0
    const end=Math.min(g.index?.count??position.count,g.drawRange.start+g.drawRange.count)
    for(let j=g.drawRange.start;j<end;j++){
      const k=flip ? j+[0,1,-1][(j-g.drawRange.start)%3] : j
      const i=g.index?g.index.getX(k):k
      v.fromBufferAttribute(position,i).applyMatrix4(obj.matrixWorld)
      const x=round(v.x), y=round(v.y), z=round(v.z)
      p.data.push(x,y,z)
      bounds[0]=Math.min(bounds[0],x)
      bounds[1]=Math.min(bounds[1],y)
      bounds[2]=Math.min(bounds[2],z)
      bounds[3]=Math.max(bounds[3],x)
      bounds[4]=Math.max(bounds[4],y)
      bounds[5]=Math.max(bounds[5],z)
      v.fromBufferAttribute(normal,i).applyNormalMatrix(matrix)
      n.data.push(round(v.x),round(v.y),round(v.z))
      if(uv){
        if(m.map) uv.data.push(round(g.attributes.uv.getX(i)),round(g.attributes.uv.getY(i)))
        else uv.data.push(0,0)
      }
      tint.copy(m.color)
      if(m.vertexColors && color) tint.multiply(new Color().fromBufferAttribute(color,i))
      c.data.push(round(tint.r),round(tint.g),round(tint.b),m.opacity)
    }
  })
  if(!p.data.length || p.data.length%9) throw Error('Expected non-empty triangle list')
  return {streams:uv?[p,n,c,uv]:[p,n,c],bounds}
}

// For custom Defold collections that already bake props with bakeColorBuffer.
// Index whole vertices so hard edges, paint discontinuities and UV seams survive.
// glTF colors are normalized. Custom shaders can multiply RGB back by rgbScale.
export function colorBufferGLB(streams, {rgbScale=1} = {}) {
  if (!Number.isFinite(rgbScale) || rgbScale<=0) throw Error('Expected a positive rgbScale')
  const widths = new Map([['position',3], ['normal',3], ['color',4], ['texcoord0',2]])
  const attributes = new Map()
  let count
  for (const {name,type,count:width,data} of streams) {
    if (!widths.has(name) || attributes.has(name) || width!==widths.get(name) || type!=='float32')
      throw Error('Invalid Model stream: '+name)
    count ??= data.length/width
    if (!count || count%3 || data.length!==count*width) throw Error('Expected matching triangle streams')
    const values = Float32Array.from(data)
    if (!values.every(Number.isFinite)) throw Error('Non-finite Model stream: '+name)
    attributes.set(name,values)
  }
  const p=attributes.get('position'), n=attributes.get('normal'), c=attributes.get('color'), uv=attributes.get('texcoord0')
  if (!p || !n || !c) throw Error('Expected position, normal and color streams')
  const positions=[], normals=[], colors=[], uvs=[], indices=new Uint16Array(count)
  const rows=new Map()
  for (let i=0;i<count;i++) {
    const pos=p.subarray(3*i,3*i+3), normal=n.subarray(3*i,3*i+3)
    const tint=c.subarray(4*i,4*i+4), coords=uv ? uv.subarray(2*i,2*i+2) : [0,0]
    const key=[...pos,...normal,...tint,...coords].join(',')
    let index=rows.get(key)
    if (index===undefined) {
      index=rows.size
      if (index>=65535) throw Error('Model exceeds 65,535 vertices')
      rows.set(key,index)
      const length=Math.hypot(...normal)
      if (!length) throw Error('Zero-length Model normal')
      const color=[tint[0]/rgbScale,tint[1]/rgbScale,tint[2]/rgbScale,tint[3]]
      if (color.some(x=>x<0 || x>1)) throw Error('Model colors must be in [0, 1] after RGB scaling')
      positions.push(...pos)
      normals.push(normal[0]/length,normal[1]/length,normal[2]/length)
      colors.push(...color)
      uvs.push(...coords)
    }
    indices[i]=index
  }
  return instanceGLB({positions:Float32Array.from(positions), normals:Float32Array.from(normals),
    colors:Float32Array.from(colors), uvs:Float32Array.from(uvs), indices})
}
