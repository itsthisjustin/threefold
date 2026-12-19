/** Sample a 3D curve once, then convert between distance and normalized
 * parameter without allocating per query. Include joints in the sample grid. */
export function arcLength(point: (this: void, t: number) => {x: number, y: number, z: number}, samples: number) {
  if (!Number.isFinite(samples) || samples < 1 || samples !== Math.floor(samples)) {
    throw new Error('Expected a positive integer sample count');
  }
  const distances = [0];
  let last = point(0), length = 0;
  for (let i = 1; i <= samples; i++) {
    const p = point(i / samples);
    const dx = p.x - last.x, dy = p.y - last.y, dz = p.z - last.z;
    length += Math.sqrt(dx*dx + dy*dy + dz*dz);
    distances.push(length);
    last = p;
  }
  if (!Number.isFinite(length)) throw new Error('Expected finite curve coordinates');
  function distanceAt(t: number) {
    if (t <= 0) return 0;
    if (t >= 1) return length;
    const index = t * samples, i = Math.floor(index);
    return distances[i] + (index-i) * (distances[i+1]-distances[i]);
  }
  function parameterAt(d: number) {
    if (d <= 0 || length === 0) return 0;
    if (d >= length) return 1;
    let lo = 0, hi = samples;
    while (hi-lo > 1) {
      const mid = Math.floor((lo+hi)/2);
      if (distances[mid] <= d) lo = mid;
      else hi = mid;
    }
    return (lo + (d-distances[lo])/(distances[hi]-distances[lo])) / samples;
  }
  return {length, distanceAt, parameterAt};
}

export interface RoutePoint { x: number; y: number; z: number }

/** Follow a sampled curve by metres. Positions interpolate on the segments,
 * directions blend the unit tangents on either side of a joint. Suitable
 * for a nonuniform chain of points, with the same math at build and run time. */
export function polyline(points: RoutePoint[]) {
  const last = points.length-1
  if (last < 1) throw new Error('Expected at least two route points')
  const distances = [0], tangents: RoutePoint[] = []
  let length = 0
  for (let i=0; i<last; i++) {
    const a = points[i], b = points[i+1]
    const x = b.x-a.x, y = b.y-a.y, z = b.z-a.z
    const d = Math.sqrt(x*x + y*y + z*z)
    if (!(d>0 && d<Infinity)) throw new Error('Expected distinct, finite adjacent route points')
    length += d
    distances.push(length)
    tangents.push({x:x/d,y:y/d,z:z/d})
  }
  function sample(metres: number) {
    const d = Math.max(0,Math.min(metres,length))
    let lo = 0, hi = last
    while (hi-lo>1) {
      const mid = Math.floor((lo+hi)/2)
      if (distances[mid]<=d) lo = mid
      else hi = mid
    }
    const a = points[lo], b = points[hi]
    const t = (d-distances[lo]) / (distances[hi]-distances[lo])
    const before = tangents[Math.max(0,lo-1)], here = tangents[lo], after = tangents[Math.min(last-1,hi)]
    const dx = before.x*(1-t)+here.x+after.x*t
    const dy = before.y*(1-t)+here.y+after.y*t
    const dz = before.z*(1-t)+here.z+after.z*t
    const m = Math.sqrt(dx*dx + dy*dy + dz*dz)
    return {x:a.x+(b.x-a.x)*t, y:a.y+(b.y-a.y)*t, z:a.z+(b.z-a.z)*t,
      dx:m>1e-9 ? dx/m : here.x, dy:m>1e-9 ? dy/m : here.y, dz:m>1e-9 ? dz/m : here.z}
  }
  return {length,distances,sample}
}
