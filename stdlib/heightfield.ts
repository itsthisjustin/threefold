// A row-major grid of solid columns, open on the bottom. Coordinates and
// height are in cells. A face is emitted only where the neighbour is lower.
export type HeightVertex = (this: void, x: number, y: number, z: number,
  nx: number, ny: number, nz: number, index: number, layer: number) => void

/** Return the exact triangle-list vertex count, optionally writing vertices.
 * Run once to size a buffer, then again with the writer. Y points up. */
export function heightfieldVertices(heights: number[], columns: number, write?: HeightVertex) {
  if (!(columns > 0 && columns % 1 === 0 && heights.length % columns === 0))
    throw new Error('Expected complete rows and a positive integer column count')
  for (const h of heights)
    if (!(h >= 0 && h % 1 === 0)) throw new Error('Expected nonnegative integer heights')
  let count = 0
  for (let i=0; i<heights.length; i++) {
    const h = heights[i]
    if (h===0) continue
    const x = i%columns, z = Math.floor(i/columns)
    count += 6
    if (write) {
      write(x,h,z,0,1,0,i,h-1)
      write(x,h,z+1,0,1,0,i,h-1)
      write(x+1,h,z+1,0,1,0,i,h-1)
      write(x,h,z,0,1,0,i,h-1)
      write(x+1,h,z+1,0,1,0,i,h-1)
      write(x+1,h,z,0,1,0,i,h-1)
    }
    // Facing (nx,0,nz), the horizontal edge runs along (nz,0,-nx).
    for (let side=0; side<4; side++) {
      const nx = side===0 ? -1 : side===1 ? 1 : 0
      const nz = side===2 ? -1 : side===3 ? 1 : 0
      const j = i+nx+nz*columns
      const bottom = x+nx<0 || x+nx>=columns || j<0 || j>=heights.length ? 0 : heights[j]
      if (bottom>=h) continue
      count += 6*(h-bottom)
      if (!write) continue
      const a = x+(1+nx-nz)*.5, b = z+(1+nz+nx)*.5
      for (let y=bottom; y<h; y++) {
        write(a,y,b,nx,0,nz,i,y)
        write(a+nz,y,b-nx,nx,0,nz,i,y)
        write(a+nz,y+1,b-nx,nx,0,nz,i,y)
        write(a,y,b,nx,0,nz,i,y)
        write(a+nz,y+1,b-nx,nx,0,nz,i,y)
        write(a,y+1,b,nx,0,nz,i,y)
      }
    }
  }
  return count
}
