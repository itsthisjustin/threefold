// Points, Lines and Sprites as thin geometry.
//
// Three.js expresses points, lines and sprites with materials that have no
// Defold counterpart (PointsMaterial, LineBasicMaterial, SpriteMaterial), but
// their geometry is ordinary triangles once you give it width: a point becomes
// a screen-facing quad, a line a ribbon (or a tube for thick lines), a sprite
// a camera-facing quad. Those quads are real Meshes with a real material, so
// they batch, collide and light like any other geometry — no new renderer
// feature, no per-frame cost.
//
//   points(points, material, { size })     THREE.Points  -> quads of `size` metres
//   lines(points, material, { width })     THREE.Line/LineSegments/Loop -> ribbons
//   sprite(material, { size })             THREE.Sprite  -> quad (faces +Z at build time)
//
// Everything is baked at build time: a line does not re-face the camera at
// runtime (Three.js sprites do; here the sprite keeps the orientation you
// author, which is what a static scene needs). Colours come from the source
// material's `color` (and per-vertex colours when present).

import * as THREE from 'three';
import { meta } from './index.mjs';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

/** A material for the converted geometry: colour from the source, lit like
 *  ordinary geometry (MeshStandardMaterial; the compiler approximates the
 *  source's unlit material by its colour). */
function convertMaterial(src, opts = {}) {
  const color = src?.color ? new THREE.Color().copy(src.color) : new THREE.Color(opts.color ?? 0xffffff);
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.8, metalness: 0, side: THREE.DoubleSide });
  m.name = src?.name ? `${src.name}_converted` : 'thin_converted';
  if (src?.transparent || (src?.opacity !== undefined && src.opacity < 1)) { m.transparent = true; m.opacity = src.opacity ?? 1; }
  if (src?.map) { m.map = src.map; m.transparent = true; }
  return m;
}

/**
 * One quad per point, facing +Z (the scene's front); `size` in metres. By
 * default the size is the PointsMaterial's: with size attenuation a point is
 * `size` units of screen height at depth 1, i.e. size x tan(fov / 2) metres
 * tall wherever it is (`fov` defaults to Three.js's camera default, 50).
 */
export function pointsObject(points, srcMaterial, { size, fov = 50, color } = {}) {
  const pos = points.geometry?.attributes?.position;
  if (!pos) throw new Error('points: geometry has no position attribute');
  const mat = convertMaterial(srcMaterial, { color });
  if (size === undefined) size = (srcMaterial?.size ?? 1) * Math.tan(THREE.MathUtils.degToRad(fov) / 2);
  const half = size / 2;
  const positions = [], normals = [], uvs = [], indices = [];
  const col = points.geometry?.attributes?.color;
  const colors = [];
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const b = positions.length / 3;
    for (const [dx, dy] of [[-half, -half], [half, -half], [half, half], [-half, half]]) {
      positions.push(x + dx, y + dy, z);
      normals.push(0, 0, 1);
      uvs.push(dx > 0 ? 1 : 0, dy > 0 ? 1 : 0);
    }
    indices.push(b, b + 1, b + 2, b, b + 2, b + 3);
    if (col) { c.fromBufferAttribute(col, i); colors.push(c.r, c.g, c.b, c.r, c.g, c.b, c.r, c.g, c.b, c.r, c.g, c.b); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  if (col) g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.setIndex(indices);
  const mesh = new THREE.Mesh(g, mat);
  mesh.name = points.name || 'points';
  return mesh;
}

/**
 * A ribbon (flat, `width` metres, facing +Z) or a tube (`radius`) along a
 * polyline. `segments` closes the loop. LineSegments pairs consecutive
 * vertices; Line/LineLoop follow the order.
 */
export function linesObject(lines, srcMaterial, { width = 0.01, radius = 0, segments = false, color } = {}) {
  const pos = lines.geometry?.attributes?.position;
  if (!pos) throw new Error('lines: geometry has no position attribute');
  const mat = convertMaterial(srcMaterial, { color });
  const pts = [];
  const push = (i) => pts.push(V(pos.getX(i), pos.getY(i), pos.getZ(i)));
  if (segments) { for (let i = 0; i + 1 < pos.count; i += 2) { push(i); push(i + 1); } }
  else { for (let i = 0; i < pos.count; i++) push(i); }
  if (lines.isLineLoop && pts.length > 2) pts.push(pts[0].clone());

  // polyline -> triangle strip along a +Z-facing ribbon (or a tube)
  const positions = [], normals = [], uvs = [], indices = [];
  const radial = radius > 0 ? 8 : 0;
  const up = V(0, 0, 1);
  let dist = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const dir = b.clone().sub(a);
    const len = dir.length();
    if (len < 1e-9) continue;
    dir.normalize();
    let side = new THREE.Vector3().crossVectors(dir, up);
    if (side.lengthSq() < 1e-9) side = new THREE.Vector3().crossVectors(dir, V(0, 1, 0));
    side.normalize();
    const n = new THREE.Vector3().crossVectors(side, dir).normalize();
    const base = positions.length / 3;
    if (radial) {
      // tube: a ring of `radial` vertices around the segment
      for (const p of [a, b]) {
        for (let r = 0; r < radial; r++) {
          const t = (r / radial) * Math.PI * 2;
          const off = side.clone().multiplyScalar(Math.cos(t) * radius).add(n.clone().multiplyScalar(Math.sin(t) * radius));
          positions.push(p.x + off.x, p.y + off.y, p.z + off.z);
          normals.push(off.x / radius, off.y / radius, off.z / radius);
          uvs.push(r / radial, dist);
        }
      }
      for (let r = 0; r < radial; r++) {
        const r2 = (r + 1) % radial;
        indices.push(base + r, base + r2, base + radial + r2, base + r, base + radial + r2, base + radial + r);
      }
    } else {
      const h = width / 2;
      const s = side.clone().multiplyScalar(h);
      positions.push(a.x - s.x, a.y - s.y, a.z - s.z, a.x + s.x, a.y + s.y, a.z + s.z,
        b.x + s.x, b.y + s.y, b.z + s.z, b.x - s.x, b.y - s.y, b.z - s.z);
      for (let k = 0; k < 4; k++) { normals.push(n.x, n.y, n.z); uvs.push(k % 2, dist + (k < 2 ? 0 : len)); }
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    dist += len;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(indices);
  const mesh = new THREE.Mesh(g, mat);
  mesh.name = lines.name || 'lines';
  return mesh;
}

/**
 * A sprite becomes a quad facing +Z: Three.js's unit sprite quad (moved by
 * `sprite.center`, turned by the material's `rotation`), times `size`, with
 * the sprite's own position and scale, so its size is the sprite's scale as
 * in Three.js.
 */
export function spriteObject(sprite, { size = 1, color } = {}) {
  const mat = convertMaterial(sprite.material, { color });
  const cx = (sprite.center?.x ?? 0.5) - 0.5, cy = (sprite.center?.y ?? 0.5) - 0.5;
  const rot = sprite.material?.rotation || 0, c = Math.cos(rot), s = Math.sin(rot);
  const corner = (x, y) => { const ax = (x - cx) * size, ay = (y - cy) * size; return [c * ax - s * ay, s * ax + c * ay, 0]; };
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([...corner(-0.5, -0.5), ...corner(0.5, -0.5), ...corner(0.5, 0.5), ...corner(-0.5, 0.5)], 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const mesh = new THREE.Mesh(g, mat);
  mesh.name = sprite.name || 'sprite';
  mesh.position.copy(sprite.position);
  mesh.scale.copy(sprite.scale);
  if (sprite.material?.map) { mat.map = sprite.material.map; mat.transparent = true; }
  return mesh;
}

/**
 * Replace every Points/Line/LineSegments/LineLoop/Sprite in `root` with its
 * converted mesh, keeping names, transforms, metadata, children and the
 * position among its siblings. Returns the number of objects converted.
 * This is an explicit, static alternative: by default the compiler
 * translates these objects as Three.js draws them (camera-facing points and
 * sprites, 1-pixel lines, unlit).
 */
export function convertThin(root, { pointSize, lineWidth = 0.01, fov } = {}) {
  let n = 0;
  const swap = (obj, make) => {
    const parent = obj.parent;
    const mesh = make(obj);
    mesh.position.copy(obj.position);
    mesh.quaternion.copy(obj.quaternion);
    mesh.scale.copy(obj.scale);
    const raw = obj.userData?.threefold;
    if (raw) meta(mesh, raw);
    for (const ch of [...obj.children]) mesh.add(ch);   // children move to the replacement
    const i = parent.children.indexOf(obj);
    parent.remove(obj);
    parent.add(mesh);
    parent.children.splice(parent.children.indexOf(mesh), 1);
    parent.children.splice(i, 0, mesh);
    n++;
    return mesh;
  };
  const walk = (obj) => {
    for (let child of [...obj.children]) {
      if (child.isPoints) child = swap(child, (o) => pointsObject(o, o.material, { size: pointSize, fov }));
      else if (child.isLine || child.isLineSegments || child.isLineLoop) child = swap(child, (o) => linesObject(o, o.material, { width: lineWidth, segments: !!o.isLineSegments }));
      else if (child.isSprite) child = swap(child, (o) => spriteObject(o));
      walk(child);
    }
  };
  walk(root);
  return n;
}