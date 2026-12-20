// Preserve the IR's instance nodes for collision and geometry checks. The
// batching stage alone decides whether to emit them as Models or bake them.
import * as THREE from 'three';
import { AO_DEFAULTS } from '../scene/ao.mjs';

const matrix = a => new THREE.Matrix4().fromArray(a);

// Defold game objects store a TRS, not a general affine matrix.
function transform(m) {
  const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  m.decompose(p, q, s);
  if (Math.min(s.x, s.y, s.z) < 1e-6) return null;
  q.normalize();
  const check = new THREE.Matrix4().compose(p, q, s);
  if (!m.elements.every((v, i) => Math.abs(v - check.elements[i]) <= 1e-5)) return null;
  return { position: p.toArray(), rotation: q.toArray(), scale: s.toArray() };
}

export function localMatrix(trs) {
  return new THREE.Matrix4().compose(new THREE.Vector3(...trs.position),
    new THREE.Quaternion(...trs.rotation), new THREE.Vector3(...trs.scale));
}

// The interior bake only sees static geometry inside a box or within ray
// range of it. Check copies separately, since a row can straddle a building
// without placing a single object inside. A conservative hit just expands it.
export function instancesAffectAO(batch, volumes, radius = AO_DEFAULTS.radius) {
  if (!volumes.length || volumes.some(v => !Array.isArray(v?.position) || !Array.isArray(v?.size))) return true;
  const boxes = volumes.map(v => new THREE.Box3().setFromCenterAndSize(
    new THREE.Vector3(...v.position), new THREE.Vector3(...v.size)).expandByScalar(radius + 1e-5));
  const shape = new THREE.Box3().setFromArray(batch.positions);
  const bounds = new THREE.Box3(), parent = localMatrix(batch.base);
  return batch.instances.some(pose => {
    bounds.copy(shape).applyMatrix4(parent.clone().multiply(localMatrix(pose)));
    return boxes.some(box => box.intersectsBox(bounds));
  });
}

function incompatible(n, copies, g, mat, bakedAO) {
  if (n.instanceMode === 'expanded') return 'explicit expansion';
  if (n.mesh) return 'translated shader uses per-vertex instance attributes';
  if (!n.instances) return 'empty InstancedMesh';
  if (n.instances === 1 && n.instanceMode !== 'dynamic') return 'single copy';
  if (!g || !mat || copies.length !== n.instances) return 'missing geometry or material';
  if (n.in_viewmodel || n.pass !== undefined) return 'custom render pass';
  if (bakedAO) return 'baked ambient occlusion varies per copy';
  if (copies[0].mesh.materials.length !== 1) return 'multiple material slots';
  if (mat.blend || mat.opacity < 1) return 'transparent material';
  if (mat.source !== 'MeshStandardMaterial' && mat.source !== 'MeshPhysicalMaterial') return 'unsupported material';
  if (n.instanceFallback) return n.instanceFallback;
  if (g.attributes.morph_position || g.attributes.skin_index) return 'deformed geometry';
  if (!g.attributes.normal) return 'missing normals';
  if (mat.vertex_colors && g.attributes.color?.array.some(c => c < 0 || c > 1))
    return 'vertex colors outside the glTF range [0, 1]';
  if (!g.vertexCount || g.vertexCount > 65535) return 'outside single 16-bit model range';
  if (!g.index.length || g.index.length % 3) return 'incomplete triangle list';
  if (g.index.some(i => i >= g.vertexCount)) return 'index outside shared geometry';
  let cursor = 0;
  for (const { start, count } of g.groups) {
    if (start !== cursor || count % 3) return 'non-contiguous geometry groups';
    cursor += count;
  }
  if (cursor !== g.index.length) return 'partial geometry groups';
  return null;
}

function modelBatch(ir, groups, n, copies, g, mat) {
  const group = groups.get(n.group);
  const base = transform(matrix(group.world).invert().multiply(matrix(n.world)));
  if (!base) return 'mesh transform has shear, reflection or zero scale';
  // In a hierarchy Defold composes rotation and scale separately. A rotated
  // child of a nonuniformly scaled parent can need shear.
  const parents = [base];
  for (let p = group; p; p = groups.get(p.parent)) parents.push(p);
  for (const { scale } of parents) {
    if (Math.min(...scale) <= 0 || Math.max(...scale) - Math.min(...scale) > 1e-5)
      return 'nonuniform or reflected parent scale';
  }
  const positions = g.attributes.position.array.slice();
  // Unreferenced vertices must not change the camera and sun framing.
  const used = new Set(g.index);
  const referenced = Uint16Array.from(used);
  const bounds = new THREE.Box3(), point = new THREE.Vector3();
  // glTF requires unit normals even for unused vertices. The lit shader
  // normalizes directions anyway. Keep degenerate triangles on the old path.
  const normals = g.attributes.normal.array.slice();
  for (let i = 0; i < g.vertexCount; i++) {
    point.fromArray(normals, 3 * i);
    if (point.lengthSq() === 0) {
      if (used.has(i)) return 'zero-length normal';
      point.set(0, 1, 0);
    }
    point.normalize().toArray(normals, 3 * i);
  }
  const instances = [];
  const parent = localMatrix(base);
  for (const copy of copies) {
    const pose = transform(matrix(copy.matrix));
    if (!pose) return 'instance transform has shear, reflection or zero scale';
    instances.push({ ...pose, color: copy.mesh.instance_color?.slice() });
    // Match the bounds used for view framing and the light grid even when
    // the geometry does not fill its local bounding box.
    const m = parent.clone().multiply(localMatrix(pose));
    for (const i of referenced)
      bounds.expandByPoint(point.fromArray(positions, 3 * i).applyMatrix4(m));
  }
  const count = g.vertexCount;
  const uv = g.attributes.uv?.array;
  const uvs = uv ? uv.slice() : new Float32Array(2 * count);
  if (ir.version >= 2 && mat.uv_transform) {
    const t = new THREE.Matrix3().fromArray(mat.uv_transform), v = new THREE.Vector2();
    for (let i = 0; i < uvs.length; i += 2) v.fromArray(uvs, i).applyMatrix3(t).toArray(uvs, i);
  }
  const colors = (mat.vertex_colors && g.attributes.color?.array.slice()) || new Float32Array(4 * count).fill(1);
  const uv1 = mat.light?.channel >= 1 ? g.attributes.uv1?.array.slice() : undefined;
  return {
    key: 'instance|' + n.id, group: n.group, zone: n.zone, material: mat.id, transparent: false,
    cast_shadow: n.cast_shadow !== false, sources: [n.id], triangles: n.instances * (g.index.length / 3),
    bounds: { min: bounds.min.toArray(), max: bounds.max.toArray() },
    positions, normals, colors, uvs, uv1, indices: Uint16Array.from(g.index),
    base, instances, dynamic: n.instanceMode === 'dynamic',
  };
}

export function planInstances(ir, groups, diag, { bakedAO = false } = {}) {
  const sets = new Map(), batches = [], report = [], selected = new Set();
  const interior = Array.isArray(bakedAO?.volumes);
  for (const n of ir.nodes) if (n.type === 'InstancedMesh.instance') {
    if (!sets.has(n.parent)) sets.set(n.parent, []);
    sets.get(n.parent).push(n);
  }
  for (const n of ir.nodes) {
    if (n.instances == null) continue;
    const copies = sets.get(n.id) ?? [];
    const first = copies[0]?.mesh;
    const g = ir.geometries[first?.geometry], mat = ir.materials[first?.materials[0]];
    let result = incompatible(n, copies, g, mat, bakedAO && !interior) || modelBatch(ir, groups, n, copies, g, mat);
    if (interior && typeof result !== 'string' && n.group === ir.nodes[0].id &&
        instancesAffectAO(result, bakedAO.volumes, bakedAO.radius))
      result = 'baked ambient occlusion varies per copy';
    const entry = { id: n.id, requested: n.instanceMode, count: n.instances, colors: n.instanceColors };
    if (typeof result === 'string') {
      if (n.instanceMode === 'dynamic') diag('error', 'instancing', n.id, 'Dynamic instances require a shared Model: ' + result);
      report.push({ ...entry, representation: n.mesh ? 'expanded-shader' : 'expanded-static', reason: result });
    } else {
      if (!g.attributes.uv && Object.keys(mat.maps ?? {}).length)
        diag('warning', 'uv-missing', n.id, `material ${mat.id} has textures but the geometry has no UVs`);
      result.id = 'inst_' + batches.length;
      batches.push(result);
      selected.add(n.id);
      report.push({ ...entry, representation: 'model', batch: result.id, dynamic: result.dynamic,
        sharedVertices: g.vertexCount, indices: g.index.length });
    }
  }
  return { batches, report, selected };
}
