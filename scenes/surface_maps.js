// The material maps beyond albedo/normal/ORM:
//   - scene.environment: an HDR equirectangular environment (a warm sun spot, a
//     red wall to the east, sky and ground) lighting metal and plastic spheres
//     of increasing roughness (image-based lighting, as Three.js's PMREM)
//   - displacementMap: a plane raised into ripples
//   - bumpMap: a box with grooves, from a height map (Three.js's bump is per screen
//     pixel: bumpScale x the height's change per pixel, so the shader does the same)
//   - lightMap: two panels with baked light, on uv and on uv1
//
//   bin/threefold compare scenes/surface_maps.js
import * as THREE from 'three';

export const id = 'surface_maps';
export const views = {
  spheres: { eye: [0, 1.0, 3.0], target: [0, 0.55, 0], fov: 45 },
  ground: { eye: [0.0, 1.3, 0.2], target: [0.0, 0.1, -1.0], fov: 55 },
  profile: { eye: [2.4, 0.12, -1.0], target: [0.5, 0.1, -1.0], fov: 30 },
  bump: { eye: [-0.26, 0.45, -0.38], target: [-0.48, 0.25, -0.78], fov: 50 },
  panels: { eye: [-0.6, 0.65, -0.55], target: [-0.9, 0.6, -1.5], fov: 50 },
};

function environment() {
  const W = 128, H = 64, data = new Float32Array(W * H * 4);
  const sun = new THREE.Vector3(0.5, 0.55, -0.67).normalize(), d = new THREE.Vector3();
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    // DataTexture row 0 = v 0 = straight down; three.js's equirectUv
    const u = (i + 0.5) / W, v = (j + 0.5) / H;
    const phi = (u - 0.5) * Math.PI * 2, theta = (v - 0.5) * Math.PI;
    d.set(Math.cos(theta) * Math.cos(phi), Math.sin(theta), Math.cos(theta) * Math.sin(phi));
    let c = d.y > 0 ? new THREE.Color(0.35, 0.5, 0.85).lerp(new THREE.Color(0.9, 0.95, 1.0), 1 - d.y) : new THREE.Color(0.25, 0.2, 0.15);
    if (d.x > 0.75 && Math.abs(d.y) < 0.35) c = new THREE.Color(1.2, 0.08, 0.05);          // a red wall to the east
    const s = Math.max(0, d.dot(sun)); c.addScalar(0); const k = 18 * Math.pow(s, 400);          // the sun spot (HDR)
    data.set([c.r + k, c.g + k * 0.9, c.b + k * 0.7, 1], (j * W + i) * 4);
  }
  const t = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.FloatType);
  t.mapping = THREE.EquirectangularReflectionMapping; t.needsUpdate = true;
  return t;
}

function ripples() {
  const N = 128, data = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const r = Math.hypot(x / N - 0.5, y / N - 0.5);
    const h = 0.5 + 0.5 * Math.cos(r * 40) * Math.max(0, 1 - r * 2);
    data.set([h * 255, h * 255, h * 255, 255], (y * N + x) * 4);
  }
  const t = new THREE.DataTexture(data, N, N); t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}

function grooves() {
  const N = 128, data = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const h = (x % 32 < 6 || y % 32 < 6) ? 0 : 255;                    // a grid of grooves
    data.set([h, h, h, 255], (y * N + x) * 4);
  }
  const t = new THREE.DataTexture(data, N, N); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}

function bakedLight() {
  const N = 64, data = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const r = Math.hypot(x / N - 0.3, y / N - 0.7);
    const k = Math.max(0, 1 - r * 1.6);
    data.set([255 * Math.min(1, 0.1 + k * 1.1), 255 * Math.min(1, 0.08 + k * 0.8), 255 * (0.06 + k * 0.4), 255], (y * N + x) * 4);
  }
  const t = new THREE.DataTexture(data, N, N); t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}

export default function surfaceMaps() {
  const scene = new THREE.Scene();
  scene.environment = environment();
  const floor = new THREE.Mesh(new THREE.BoxGeometry(5, 0.02, 4), new THREE.MeshStandardMaterial({ color: 0x777777, roughness: 0.9 }));
  floor.position.y = -0.01; scene.add(floor);
  const sun = new THREE.DirectionalLight(0xfff4e0, 1.2); sun.position.set(2, 3, -2.5); scene.add(sun);

  // spheres: metal at roughness 0, 0.25, 0.5, 1; then a white plastic
  [[0, 1], [0.25, 1], [0.5, 1], [1, 1], [0.3, 0]].forEach(([rough, metal], i) => {
    const s = new THREE.Mesh(new THREE.SphereGeometry(0.22, 48, 32), new THREE.MeshStandardMaterial({ color: metal ? 0xe8e8e8 : 0xf0f0f0, roughness: rough, metalness: metal }));
    s.position.set(-1.0 + i * 0.5, 0.5, 0); s.name = `sphere_${i}`; scene.add(s);
  });

  // displacement: ripples on a finely divided plane
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 1.2, 96, 96).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0x5a9a8a, roughness: 0.5, displacementMap: ripples(), displacementScale: 0.12, displacementBias: -0.02 }));
  // no sun shadow from the ripples: self-shadowing depends on each renderer's shadow bias, not on displacement
  plane.position.set(0.5, 0.06, -1.0); plane.userData.threefold = { shadow: false }; scene.add(plane);

  // bump: a box with grooves
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), new THREE.MeshStandardMaterial({ color: 0xc8b090, roughness: 0.7, bumpMap: grooves(), bumpScale: 4 }));
  box.position.set(-0.6, 0.25, -1.0); box.rotation.y = 0.5; scene.add(box);

  // light maps: one on uv, one on uv1 (the uv1 panel's second UV set is turned half round, so they differ)
  const lit = bakedLight();
  const p0 = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.6), new THREE.MeshStandardMaterial({ color: 0xdddddd, roughness: 0.9, lightMap: lit, lightMapIntensity: 2 }));
  p0.position.set(-1.5, 0.6, -0.8); p0.rotation.y = 0.6; scene.add(p0);
  const g1 = new THREE.PlaneGeometry(0.6, 0.6);
  const uv = g1.attributes.uv, uv1 = new Float32Array(uv.count * 2);
  for (let i = 0; i < uv.count; i++) { uv1[i * 2] = 1 - uv.getX(i); uv1[i * 2 + 1] = 1 - uv.getY(i); }
  g1.setAttribute('uv1', new THREE.Float32BufferAttribute(uv1, 2));
  const lit1 = bakedLight(); lit1.channel = 1;
  const p1 = new THREE.Mesh(g1, new THREE.MeshStandardMaterial({ color: 0xdddddd, roughness: 0.9, lightMap: lit1, lightMapIntensity: 2 }));
  p1.position.set(-0.9, 0.6, -1.5); p1.rotation.y = 0.3; scene.add(p1);
  return scene;
}
