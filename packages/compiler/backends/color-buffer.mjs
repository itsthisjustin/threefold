// Bake a rigid, solid-colour Three.js prop into one Defold .buffer.
// Callers own the .mesh, material and project. No preview directory writes.
import { Color, Vector3, Matrix3 } from 'three'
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
