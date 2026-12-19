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
