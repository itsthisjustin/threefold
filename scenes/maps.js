// The material-maps fixture: CanvasTexture (drawn with
// canvas() from threefold/authoring, a real canvas in Node and the browser),
// emissiveMap, alphaMap with alphaTest (cutout), and map alpha on a
// transparent material.
//
//   bin/threefold compare scenes/maps.js
import * as THREE from 'three';
import { builder, canvas } from 'threefold/authoring';

// Materials: plain Three.js, one instance each so meshes that share one batch together.
const MAT = {
  concrete: new THREE.MeshStandardMaterial({ color: 0x8c8c87, roughness: 0.9, metalness: 0 }),
  paintBlue: new THREE.MeshStandardMaterial({ color: 0x597399, roughness: 0.6, metalness: 0 }),
  plasterWhite: new THREE.MeshStandardMaterial({ color: 0xdedbd4, roughness: 0.85, metalness: 0 }),
};

export const id = 'maps_test';
export const description = 'CanvasTexture, emissiveMap, alphaMap + alphaTest, transparent map alpha.';
export const views = {
  wall: { eye: [0, 1.3, 3.6], target: [0, 1.0, 0], fov: 45 },
  sign: { eye: [-0.9, 1.6, 1.6], target: [-0.9, 1.6, 0], fov: 40 },
};

function signTextures() {
  const W = 512, H = 192;
  const c = canvas(W, H), g = c.getContext('2d');
  g.fillStyle = '#1d5c2e'; g.fillRect(0, 0, W, H);
  g.strokeStyle = '#e8f0e0'; g.lineWidth = 10; g.strokeRect(12, 12, W - 24, H - 24);
  // the arrow and the letters, as blocks (no font: the same pixels on both sides)
  g.fillStyle = '#f4f8ee';
  g.beginPath(); g.moveTo(60, 96); g.lineTo(130, 40); g.lineTo(130, 72); g.lineTo(190, 72); g.lineTo(190, 120); g.lineTo(130, 120); g.lineTo(130, 152); g.closePath(); g.fill();
  const block = (x, y, w, h) => g.fillRect(x, y, w, h);
  // E
  block(220, 48, 18, 96); block(220, 48, 52, 16); block(220, 88, 44, 16); block(220, 128, 52, 16);
  // X
  g.save(); g.translate(318, 96); g.rotate(Math.PI / 5); block(-9, -56, 18, 112); g.rotate(-2 * Math.PI / 5); block(-9, -56, 18, 112); g.restore();
  // I
  block(362, 48, 18, 96);
  // T
  block(396, 48, 64, 16); block(419, 48, 18, 96);
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace;
  // emissive: only the light parts glow
  const e = canvas(W, H), ge = e.getContext('2d');
  ge.drawImage(c, 0, 0);
  const img = ge.getImageData(0, 0, W, H);
  for (let i = 0; i < img.data.length; i += 4) { const lit = img.data[i + 1] > 200; img.data[i] = img.data[i + 1] = img.data[i + 2] = lit ? 255 : 0; }
  ge.putImageData(img, 0, 0);
  const emissiveMap = new THREE.CanvasTexture(e); emissiveMap.colorSpace = THREE.SRGBColorSpace;
  return { map, emissiveMap };
}

function fenceAlpha() {
  // vertical slats with gaps, and a round hole: green channel = alpha (Three.js)
  const W = 128, H = 128, d = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const slat = (x % 32) < 22, hole = (x - 64) ** 2 + (y - 64) ** 2 < 24 ** 2;
    const a = slat && !hole ? 255 : 0;
    d.set([a, a, a, 255], (y * W + x) * 4);
  }
  const t = new THREE.DataTexture(d, W, H, THREE.RGBAFormat); t.needsUpdate = true;
  return t;
}

function glassTexture() {
  const c = canvas(128, 128), g = c.getContext('2d');
  g.fillStyle = 'rgba(120, 180, 230, 0.25)'; g.fillRect(0, 0, 128, 128);
  g.fillStyle = 'rgba(200, 60, 40, 0.9)'; g.fillRect(0, 0, 64, 64); g.fillRect(64, 64, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export default function mapsTest() {
  const b = builder();
  b.floor(MAT.concrete, [-2.5, -1.5, 2.5, 2.5], 0, 0.1);
  b.wall(MAT.plasterWhite, [-2.5, -0.6], [2.5, -0.6], 2.6, 0.12);
  const { map, emissiveMap } = signTextures();
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.45), new THREE.MeshStandardMaterial({ name: 'exit_sign', map, emissiveMap, emissive: 0xffffff, emissiveIntensity: 0.9, roughness: 0.5 }));
  sign.position.set(-0.9, 1.6, -0.53);
  b.add(sign);
  const fence = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.0), new THREE.MeshStandardMaterial({ name: 'fence_cutout', color: 0x8a5a32, alphaMap: fenceAlpha(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.8 }));
  fence.position.set(0.9, 0.6, 0.2);
  b.add(fence);
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.8), new THREE.MeshStandardMaterial({ name: 'stained_glass', map: glassTexture(), transparent: true, roughness: 0.1 }));
  glass.position.set(-0.9, 0.6, 0.6);
  b.add(glass);
  b.box(MAT.paintBlue, [-0.9, 0.3, 0.1], 0.3, 0.6, 0.3, { bevel: 0.01 });
  b.add(new THREE.HemisphereLight(0xdfe8f5, 0x6f6a62, 0.9));
  const sun = new THREE.DirectionalLight(0xfff2e0, 2.0);
  sun.position.set(2, 6, 5);
  b.add(sun);
  return b.root;
}
