// Adapter for AstrobotanyJS's renderer-independent grow() and bakeLoop()
// results. The game owns the generator version and its seed/genome library.
import * as THREE from 'three';

function stream(name, array, size) {
  if (!ArrayBuffer.isView(array) || array.length !== size || !array.every(Number.isFinite))
    throw new TypeError('Expected ' + size + ' finite components in ' + name);
  return array;
}

function motions(geometry, id, count, baked) {
  const loop = baked.frames, growth = baked.grow?.frames ?? [];
  const n = loop.length + growth.length;
  if (!loop.length || n > 64) throw new RangeError('Use 1–64 plant frames including growth');
  if (baked.normals && baked.normals.length !== n) throw new RangeError('Expected normals for each pose');
  const attr = (array, i) => {
    const a = new THREE.BufferAttribute(stream('pose ' + i, array, count * 3), 3);
    a.name = (i < loop.length ? 'pose' : 'sprout') + (i < loop.length ? i : i - loop.length);
    return a;
  };
  geometry.morphAttributes.position = [...loop, ...growth].map(attr);
  if (baked.normals) geometry.morphAttributes.normal = baked.normals.map(attr);
  // The last key of each clip returns to frame zero. The one-shot
  // germination clip ends exactly where the repeating sway clip begins.
  function clip(suffix, seconds, offset, frames) {
    if (!Number.isFinite(seconds) || seconds <= 0) throw new RangeError('Expected positive clip duration');
    const times = [], weights = new Float32Array((frames + 1) * n);
    for (let j = 0; j <= frames; j++) {
      times.push(seconds * j / frames);
      weights[j * n + (j === frames ? 0 : offset + j)] = 1;
    }
    return new THREE.AnimationClip(id + suffix, seconds, [
      new THREE.NumberKeyframeTrack(id + '.morphTargetInfluences', times, weights),
    ]);
  }
  const clips = [clip('_sway', baked.seconds, 0, loop.length)];
  if (growth.length) clips.push(clip('_grow', baked.grow.seconds, loop.length, growth.length));
  return clips;
}

/**
 * Turn grow(genome, {detail}) into a regular Three.js mesh. For motion, pass
 * bakeLoop(data, {frames: 12}) as animation. Append mesh.animations to the
 * scene root for playback. No WebGPU or source library is needed at runtime.
 */
export function plantMesh(data, { id, height, glow = 1, lamp = false, animation } = {}) {
  if (typeof id !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(id)) throw new Error('Supply a stable plant id');
  const { count, index, solidCount, thinCount = 0, glassCount = 0 } = data;
  if (!Number.isSafeInteger(count) || count <= 0) throw new TypeError('Expected grow() mesh data');
  if (![solidCount, thinCount, glassCount].every(n => Number.isInteger(n) && n >= 0 && n % 3 === 0) ||
      !index?.length || solidCount + thinCount + glassCount !== index.length ||
      !index.every(i => Number.isInteger(i) && i >= 0 && i < count))
    throw new RangeError('Invalid plant triangle indices or material ranges');
  if (height !== undefined && !(height > 0 && data.height > 0 && Number.isFinite(height / data.height)))
    throw new RangeError('Plant height must be positive');
  if (!(glow >= 0 && Number.isFinite(glow))) throw new RangeError('Expected finite nonnegative glow');
  const geo = new THREE.BufferGeometry();
  for (const key of ['position', 'normal']) geo.setAttribute(key, new THREE.BufferAttribute(stream(key, data[key], count * 3), 3));
  const ink = stream('ink', data.ink, count * 4);
  const light = stream('glow', data.glow, count * 4);
  const skin = stream('skin', data.skin, count * 4);
  const rgb = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const occlusion = .45 + .55 * ink[4*i+3] / 255;
    for (let c = 0; c < 3; c++) rgb[i*3+c] = (ink[4*i+c] / 255) ** 2 * occlusion;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(rgb, 3));

  // Separate the luminous veins from dark surrounding tissue. Limit the
  // palette to three emission bands per surface instead of a material per face.
  const batches = new Map();
  for (let i = 0; i < index.length; i += 3) {
    const surface = i < solidCount ? 'stem' : i < solidCount + thinCount ? 'leaf' : 'glass';
    const power = (light[index[i]*4+3] + light[index[i+1]*4+3] + light[index[i+2]*4+3]) / 765;
    const band = !glow || power < .04 ? 0 : power < .42 ? 1 : 2;
    const name = surface + band;
    if (!batches.has(name)) batches.set(name, { surface, band, indices: [], gloss: 0, emission: [0,0,0] });
    const batch = batches.get(name);
    for (let k = 0; k < 3; k++) {
      const v = index[i+k], a = v*4;
      batch.indices.push(v);
      batch.gloss += skin[a+1]/255;
      if (band) for (let c = 0; c < 3; c++)
        batch.emission[c] += (light[a+c]/255) ** 2 * light[a+3]/255;
    }
  }
  const materials = [], sorted = new Uint32Array(index.length);
  let start = 0;
  for (const [name, batch] of batches) {
    const { indices, surface, gloss, emission } = batch;
    sorted.set(indices, start);
    geo.addGroup(start, indices.length, materials.length);
    start += indices.length;
    // Defold morph meshes are opaque. Keep animated glass glossy and
    // two-sided, and use the transparent pass only for still specimens.
    const glass = surface === 'glass', transparent = glass && !animation;
    materials.push(new THREE.MeshStandardMaterial({
      name, vertexColors: true, side: surface === 'stem' ? THREE.FrontSide : THREE.DoubleSide,
      roughness: glass ? .17 : .87 - .62 * gloss / indices.length,
      emissive: new THREE.Color(...emission).multiplyScalar(glow / indices.length),
      transparent, opacity: transparent ? .55 : 1, depthWrite: !transparent,
    }));
  }
  geo.setIndex(new THREE.BufferAttribute(sorted, 1));
  const clips = animation ? motions(geo, id, count, animation) : [];
  const mesh = new THREE.Mesh(geo, materials);
  mesh.animations = clips;
  mesh.name = id;
  mesh.userData.threefold = { id };
  if (height !== undefined) mesh.scale.setScalar(height / data.height);
  if (animation) mesh.morphTargetInfluences[0] = 1;
  if (lamp && data.lamp) {
    const { color, power, p, spread } = data.lamp;
    const scale = mesh.scale.x;
    const point = new THREE.PointLight(new THREE.Color(...color), glow * power * scale ** 2, spread * scale);
    point.position.fromArray(p);
    point.userData.threefold = { id: id + '_lamp' };
    mesh.add(point);
  }
  return mesh;
}
