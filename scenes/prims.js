// Points, Lines and Sprites, translated as Three.js draws them:
// camera-facing points (size-attenuated and fixed-pixel, vertex colours,
// a round textured dot with alphaTest), 1-pixel lines (Line,
// LineLoop, LineSegments with vertex colours), sprites (a canvas glow with
// rotation and center, a fixed-screen-size marker, one on a spinning arm).
//
//   bin/threefold compare scenes/prims.js
//
// The views look from the front, the side and above: points and sprites
// must face the camera in every one of them, as in Three.js.
import * as THREE from 'three';
import { canvas } from 'threefold/authoring';

export const id = 'prims';
export const views = {
  facing: { eye: [0, 1.2, 3.2], target: [0, 0.8, 0], fov: 50 },
  side: { eye: [3.2, 1.2, 0.1], target: [0, 0.8, 0], fov: 50 },
  above: { eye: [0.4, 3.6, 1.2], target: [0, 0.6, 0], fov: 50 },
};

function dotTexture() {
  const c = canvas(64, 64), g = c.getContext('2d');
  g.clearRect(0, 0, 64, 64);
  g.fillStyle = '#ffffff';
  g.beginPath(); g.arc(32, 32, 28, 0, Math.PI * 2); g.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function glowTexture() {
  const c = canvas(64, 64), g = c.getContext('2d');
  const r = g.createRadialGradient(32, 32, 2, 32, 32, 31);
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.4, 'rgba(255,220,150,0.7)'); r.addColorStop(1, 'rgba(255,160,60,0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  // an arrow at the top edge, so rotation shows
  g.fillStyle = '#3060ff'; g.fillRect(28, 0, 8, 14);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export default function prims() {
  const root = new THREE.Group();
  const floor = new THREE.Mesh(new THREE.BoxGeometry(4, 0.02, 3), new THREE.MeshStandardMaterial({ color: 0x6b6f75, roughness: 0.9 }));
  floor.position.y = -0.01; root.add(floor);
  const sun = new THREE.DirectionalLight(0xffffff, 2.0); sun.position.set(2, 4, 3); root.add(sun);
  root.add(new THREE.HemisphereLight(0xdde6f0, 0x504a44, 1.0));

  // a helix of size-attenuated points with vertex colours (linear, as Three.js reads them)
  const n = 120, pos = [], col = [];
  const c = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1), a = t * Math.PI * 6;
    pos.push(-1.1 + Math.cos(a) * 0.35, 0.15 + t * 1.4, Math.sin(a) * 0.35);
    c.setHSL(t, 0.8, 0.5); col.push(c.r, c.g, c.b);
  }
  const hg = new THREE.BufferGeometry();
  hg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  hg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const helix = new THREE.Points(hg, new THREE.PointsMaterial({ size: 0.06, vertexColors: true }));
  helix.name = 'helix'; root.add(helix);

  // fixed-pixel points (sizeAttenuation false): a row of 6-pixel squares
  const row = [];
  for (let i = 0; i < 9; i++) row.push(-0.8 + i * 0.2, 0.08, 0.9);
  const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.Float32BufferAttribute(row, 3));
  const pixels = new THREE.Points(rg, new THREE.PointsMaterial({ size: 6, sizeAttenuation: false, color: 0xffee55 }));
  pixels.name = 'pixels'; root.add(pixels);

  // round dots: a textured PointsMaterial cut out with alphaTest
  const dots = [];
  for (let i = 0; i < 5; i++) for (let j = 0; j < 3; j++) dots.push(0.6 + i * 0.15, 0.3 + j * 0.15, -0.6);
  const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.Float32BufferAttribute(dots, 3));
  const round = new THREE.Points(dg, new THREE.PointsMaterial({ size: 0.12, map: dotTexture(), alphaTest: 0.5, color: 0x66ddaa }));
  round.name = 'dots'; root.add(round);

  // a sine-wave Line, a square LineLoop, and an axis gizmo of LineSegments with vertex colours
  const wave = [];
  for (let i = 0; i <= 60; i++) { const x = -0.6 + (i / 60) * 1.4; wave.push(x, 1.5 + Math.sin(i / 6) * 0.12, 0); }
  const line = new THREE.Line(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(wave, 3)), new THREE.LineBasicMaterial({ color: 0xff5050 }));
  line.name = 'wave'; root.add(line);
  const sq = [0, 0, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0.5, 0];
  const loop = new THREE.LineLoop(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(sq, 3)), new THREE.LineBasicMaterial({ color: 0xffffff }));
  loop.name = 'frame'; loop.position.set(-0.25, 0.3, 0.3); loop.rotation.y = 0.6; root.add(loop);
  const axes = new THREE.LineSegments(
    new THREE.BufferGeometry()
      .setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0.5, 0, 0, 0, 0, 0, 0, 0.5, 0, 0, 0, 0, 0, 0, 0.5], 3))
      .setAttribute('color', new THREE.Float32BufferAttribute([1, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1], 3)),
    new THREE.LineBasicMaterial({ vertexColors: true }));
  axes.name = 'axes'; axes.position.set(1.2, 0.01, 0.6); root.add(axes);

  // sprites: a rotated glow anchored at its bottom (center 0.5, 0), and a
  // fixed-size marker (sizeAttenuation false: a fraction of the view height)
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), rotation: 0.5 }));
  glow.name = 'glow'; glow.position.set(0.2, 0.9, 0); glow.scale.set(0.5, 0.5, 1); glow.center.set(0.5, 0); root.add(glow);
  const marker = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0x40c0ff, sizeAttenuation: false }));
  marker.name = 'marker'; marker.position.set(1.2, 1.3, 0.6); marker.scale.set(0.15, 0.15, 1); root.add(marker);

  // a sprite and a point cloud on a spinning arm: they move with their game object
  const arm = new THREE.Group(); arm.name = 'arm'; arm.position.set(0, 0.05, -0.9);
  arm.userData.threefold = { id: 'arm' };
  const post = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.04, 0.04), new THREE.MeshStandardMaterial({ color: 0x999999 }));
  post.position.y = 0.4; arm.add(post);
  const tip = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0xff40c0 }));
  tip.name = 'tip'; tip.position.set(0.3, 0.4, 0); tip.scale.set(0.15, 0.15, 1); arm.add(tip);
  root.add(arm);
  const spin = new THREE.AnimationClip('spin', 4, [new THREE.QuaternionKeyframeTrack('arm.quaternion', [0, 1, 2, 3, 4],
    [0, 1, 2, 3, 4].flatMap((k) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), (k * Math.PI) / 2).toArray()))]);
  root.animations = [spin];
  return root;
}

// tours hold the arm at fixed angles on both targets, for compare --tour
export const tours = {
  arm: [
    { animation: { clip: 'spin', time: 0.5 } }, { view: 'facing' }, { screenshot: 'arm_facing' },
    { animation: { clip: 'spin', time: 1.5 } }, { view: 'side' }, { screenshot: 'arm_side' },
  ],
};
