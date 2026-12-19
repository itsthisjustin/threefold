// Points, Lines and Sprites, two ways side by side: on the left as Three.js
// draws them (the default translation: camera-facing, unlit, 1-pixel lines),
// on the right converted explicitly with convertThin() into static lit
// geometry (quads facing +Z, ribbons). They are not meant to look the same:
// the comparison shows what convertThin gives up.
//
//   bin/threefold compare tests/fixtures/thin.js --views front
//
// The reference for the default translation is scenes/prims.js.
import * as THREE from 'three';
import { convertThin } from 'threefold/authoring';

export const id = 'thin_fixture';
export const views = { front: { eye: [0, 0.6, 1.6], target: [0, 0.35, 0], fov: 50 } };

function content(converted) {
  const g = new THREE.Group();
  // a point cloud: a arc of dust motes
  const n = 24, pos = [];
  for (let i = 0; i < n; i++) {
    const a = (i / (n - 1)) * Math.PI;
    pos.push(Math.cos(a) * 0.5, 0.25 + Math.sin(a) * 0.3, 0);
  }
  const pg = new THREE.BufferGeometry();
  pg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const points = new THREE.Points(pg, new THREE.PointsMaterial({ color: 0xd8b45a, size: 0.03 }));
  points.name = 'dust';
  // a cable: a polyline with a bend
  const lg = new THREE.BufferGeometry();
  lg.setAttribute('position', new THREE.Float32BufferAttribute([-0.6, 0.05, 0, -0.2, 0.05, 0.1, 0.2, 0.05, -0.1, 0.6, 0.05, 0], 3));
  const line = new THREE.Line(lg, new THREE.LineBasicMaterial({ color: 0x3a3f44 }));
  line.name = 'cable';
  // a sprite: a glow quad
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0x7fb2e5 }));
  sprite.name = 'glow';
  sprite.position.set(0, 0.45, 0.2);
  sprite.scale.set(0.25, 0.25, 1);
  g.add(points, line, sprite);
  if (converted) convertThin(g, { pointSize: 0.03, lineWidth: 0.012 });
  return g;
}

export default function () {
  const root = new THREE.Group();
  const a = content(false); a.position.x = -0.8; a.userData.threefold = { id: 'source' };
  const b = content(true); b.position.x = 0.8; b.userData.threefold = { id: 'converted' };
  root.add(a, b);
  const floor = new THREE.Mesh(new THREE.BoxGeometry(3, 0.02, 1.2), new THREE.MeshStandardMaterial({ color: 0x8a8a8a, roughness: 0.9 }));
  floor.position.y = -0.01; root.add(floor);
  const sun = new THREE.DirectionalLight(0xffffff, 2.2); sun.position.set(1, 3, 4); root.add(sun);
  root.add(new THREE.HemisphereLight(0xdde6f0, 0x555048, 1.2));
  return root;
}