// Calibration fixture for textures authored on Three.js materials: an image
// file (orientation: red top-left, green top-right, blue bottom-left, white
// bottom-right, arrow up), a linear DataTexture with an asymmetric marker, a
// material with separate roughness and metalness maps, and a repeated texture.
// Render in both targets (threefold compare) and check they agree.
import * as THREE from 'three';
import { texture } from 'threefold/authoring';

export const id = 'texture_export';
export const views = { front: { eye: [0, 0.6, 2.6], target: [0, 0.55, 0], fov: 50 } };

function dataTex() {
  // linear-space data: a red L in the bottom-left corner on grey (rows bottom-first)
  const w = 16, h = 16, d = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const L = (x >= 2 && x < 4 && y >= 2 && y < 12) || (y >= 2 && y < 4 && x >= 2 && x < 9);
    d.set(L ? [200, 20, 20, 255] : [55, 55, 55, 255], (y * w + x) * 4);
  }
  const t = new THREE.DataTexture(d, w, h, THREE.RGBAFormat);
  t.magFilter = THREE.LinearFilter; t.needsUpdate = true; t.name = 'marker';
  return t;
}

function stripes(channel) {
  const w = 8, h = 8, d = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = x < 4 ? 40 : 255; d.set([255, channel === 1 ? v : 255, channel === 2 ? v : 255, 255], (y * w + x) * 4); }
  const t = new THREE.DataTexture(d, w, h, THREE.RGBAFormat); t.needsUpdate = true; return t;
}

export default function () {
  const g = new THREE.Group();
  const plane = (mat, x, y) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.5), mat); m.position.set(x, y, 0); g.add(m); return m; };
  plane(new THREE.MeshStandardMaterial({ map: texture(new URL('./textures/orientation.png', import.meta.url)), roughness: 1 }), -0.55, 0.85);
  plane(new THREE.MeshStandardMaterial({ map: dataTex(), roughness: 1 }), 0, 0.85);
  const rep = texture(new URL('./textures/orientation.png', import.meta.url), { repeat: [2, 2] });
  plane(new THREE.MeshStandardMaterial({ map: rep, roughness: 1 }), 0.55, 0.85);
  // left half rough dielectric, right half smooth metal
  const sphere = new THREE.Mesh(new THREE.SphereGeometry(0.22, 48, 32), new THREE.MeshStandardMaterial({ color: 0xc8a060, roughness: 1, metalness: 1, roughnessMap: stripes(1), metalnessMap: stripes(2) }));
  sphere.position.set(0, 0.3, 0.1);
  g.add(sphere);
  const floor = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.02, 1.2), new THREE.MeshStandardMaterial({ color: 0x777777, roughness: 0.9 }));
  floor.position.y = -0.01; g.add(floor);
  const sun = new THREE.DirectionalLight(0xffffff, 2.2); sun.position.set(1, 3, 4); g.add(sun);
  g.add(new THREE.HemisphereLight(0xdde6f0, 0x555048, 1.2));
  return g;
}
