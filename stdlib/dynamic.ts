/** CPU buffers used by dynamic Defold meshes. Offsets are vertex counts,
 * stream indices are zero-based component indices in TypeScript. */
export interface VertexBlock {
  data: unknown
  count: number
}
export type Bounds = [number, number, number, number, number, number]

function size(n: number) {
  if (!(n > 0 && n < Infinity && Math.floor(n) === n)) throw new Error('Expected a positive integer size')
  return n
}

/** Allocate the common position/normal/RGBA layout, without allocating per vertex. */
export function coloredVertices(count: number) {
  const data = buffer.create(size(count), [
    {name: hash('position'), type: buffer.VALUE_TYPE_FLOAT32, count: 3},
    {name: hash('normal'), type: buffer.VALUE_TYPE_FLOAT32, count: 3},
    {name: hash('color'), type: buffer.VALUE_TYPE_FLOAT32, count: 4},
  ])
  return {data, count, position: buffer.get_stream(data,'position'),
    normal: buffer.get_stream(data,'normal'), color: buffer.get_stream(data,'color')}
}

/** Copy complete native vertex ranges of a matching layout. */
export function copyVertices(target: VertexBlock, offset: number, source: VertexBlock, start = 0, count = source.count-start) {
  if (!(start >= 0 && offset >= 0 && count >= 0 && start+count <= source.count && offset+count <= target.count &&
      start%1 === 0 && offset%1 === 0 && count%1 === 0)) throw new Error('Invalid vertex copy range')
  if (count > 0) buffer.copy_buffer(target.data, offset, source.data, start, count)
  return offset+count
}

/** Supply local bounds including any shader displacement before uploading. */
export function setBounds(block: VertexBlock, bounds: Bounds) {
  applyBounds(block.data, bounds)
}

function applyBounds(data: unknown, bounds: Bounds) {
  for (let i=0; i<3; i++) {
    if (!(bounds[i] > -Infinity && bounds[i] <= bounds[i+3] && bounds[i+3] < Infinity))
      throw new Error('Invalid mesh bounds')
  }
  buffer.set_metadata(data, hash('AABB'), bounds, buffer.VALUE_TYPE_FLOAT32)
}

/** Enable frustum culling on an existing rigid mesh's shared vertex buffer.
 * Set once on startup and include any wind or shader travel in padding. */
export function setMeshBounds(mesh: string | url, bounds: Bounds, padding = 0) {
  if (!(padding >= 0 && padding < Infinity)) throw new Error('Invalid mesh padding')
  const vertices = go.get(mesh, 'vertices') as hash
  applyBounds(resource.get_buffer(vertices), padding === 0 ? bounds : [
    bounds[0]-padding, bounds[1]-padding, bounds[2]-padding,
    bounds[3]+padding, bounds[4]+padding, bounds[5]+padding,
  ])
}

/** Create a private mesh resource. When transferring ownership, discard
 * the block and its writable streams after this call. */
export function createMesh(path: string, block: VertexBlock, bounds: Bounds, transferOwnership = false) {
  setBounds(block, bounds)
  return resource.create_buffer(path, {buffer: block.data, transfer_ownership: transferOwnership})
}

/** Replace a compiled or private mesh buffer without rebinding the component. */
export function replaceMesh(path: string | hash, block: VertexBlock, bounds: Bounds) {
  setBounds(block, bounds)
  resource.set_buffer(path, block.data)
}

/** Writable RGBA8 data. Upload after a batch of edits. */
export function rgba8(width: number, height: number) {
  const params = {width: size(width), height: size(height), type: graphics.TEXTURE_TYPE_2D,
    format: graphics.TEXTURE_FORMAT_RGBA}
  const data = buffer.create(width*height, [{name: hash('rgba'), type: buffer.VALUE_TYPE_UINT8, count:4}])
  const pixels = buffer.get_stream(data, hash('rgba'))
  return {pixels, create: (path: string) => resource.create_texture(path, params, data),
    upload: (texture: hash) => resource.set_texture(texture, params, data)}
}

/** Vertex streams used by regular lit ThreeFold meshes. Normals, color
 * (sRGB with linear alpha) and positions are the caller's. UV sets start at zero,
 * ambient occlusion starts at one. Matches the native mesh buffer order. */
export function litVertices(count: number) {
  const data = buffer.create(size(count), [
    {name: hash('position'), type: buffer.VALUE_TYPE_FLOAT32, count: 3},
    {name: hash('normal'), type: buffer.VALUE_TYPE_FLOAT32, count: 3},
    {name: hash('texcoord0'), type: buffer.VALUE_TYPE_FLOAT32, count: 2},
    {name: hash('color'), type: buffer.VALUE_TYPE_FLOAT32, count: 4},
    {name: hash('ao'), type: buffer.VALUE_TYPE_FLOAT32, count: 1},
    {name: hash('texcoord1'), type: buffer.VALUE_TYPE_FLOAT32, count: 2},
  ])
  const ao = buffer.get_stream(data,'ao')
  const uv = buffer.get_stream(data,'texcoord0'), uv1 = buffer.get_stream(data,'texcoord1')
  for (let i=0; i<count; i++) {
    ao[i] = 1
    uv[2*i] = uv[2*i+1] = uv1[2*i] = uv1[2*i+1] = 0
  }
  return {data,count,ao,uv,uv1,position:buffer.get_stream(data,'position'),
    normal:buffer.get_stream(data,'normal'),color:buffer.get_stream(data,'color')}
}
