// Compare both Defold representations with the same transformed UVs,
// vertex colors, cutout shadows, secondary light map and non-casting row.
import * as THREE from 'three';

export const id = 'instance_materials';
export const params = {
  mode: { type: 'string', values: ['auto', 'expanded'], default: 'auto', description: 'InstancedMesh representation.' },
};
export const views = {
  front: { eye: [1, 3.8, 6.8], target: [0, 0.8, 0], fov: 36 },
  back: { eye: [-2, 3, -7], target: [0, 0.7, 0], fov: 34 },
};

function texture(pixel) {
  const pixels = new Uint8Array(16 * 16 * 4);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) pixels.set(pixel(x, y), (16 * y + x) * 4);
  const t = new THREE.DataTexture(pixels, 16, 16);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.needsUpdate = true;
  return t;
}

export default function make({ mode = 'auto' } = {}) {
  const root = new THREE.Group();
  const geo = new THREE.PlaneGeometry(1.1, 1.5);
  geo.setAttribute('color', new THREE.Float32BufferAttribute([
    0.4, 1, 1, 1,    1, 0.75, 0.25, 1,    1, 0.4, 0.8, 1,    0.45, 0.5, 1, 1,
  ], 4));
  geo.setAttribute('uv1', new THREE.Float32BufferAttribute([1, 0, 0, 0, 1, 1, 0, 1], 2));
  const map = texture((x, y) => [y < 6 ? 48 : 242, x > 3 ? 238 : 44, 210,
    (x - 6) ** 2 + (y - 10) ** 2 < 13 ? 0 : 255]);
  map.colorSpace = THREE.SRGBColorSpace;
  map.offset.set(0.04, 0.09);
  map.repeat.set(0.9, 0.8);
  const lightMap = texture((x, y) => [x * 14, y * 10, 20, 255]);
  lightMap.channel = 1;
  const mat = new THREE.MeshStandardMaterial({ map, lightMap, lightMapIntensity: 1.25,
    vertexColors: true, side: THREE.DoubleSide, alphaTest: 0.5, roughness: 0.83 });
  const banners = new THREE.InstancedMesh(geo, mat, 4);
  banners.userData.threefold = { id: 'banners', instances: mode };
  banners.position.set(0, 0.95, -0.3);
  banners.rotation.y = -0.11;
  banners.scale.setScalar(1.08);
  const trim = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.12, 0.45),
    new THREE.MeshPhysicalMaterial({ color: 0x81bacc, metalness: 0.16, roughness: 0.4 }), 4);
  trim.userData.threefold = { id: 'trim', instances: mode, shadow: false };
  for (let i = 0; i < 4; i++) {
    const x = (i - 1.5) * 1.42;
    banners.setMatrixAt(i, new THREE.Matrix4().makeRotationY(0.1 + i * 0.16)
      .scale(new THREE.Vector3(1, 0.9 + i * 0.075, 1)).setPosition(x, 0, i % 2 ? 0.28 : -0.28));
    trim.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, 0.24, 1.25));
    const color = new THREE.Color([0xffbaa2, 0xafffff, 0xe2c3ff, 0xfff89e][i]);
    banners.setColorAt(i, color);
  }
  const floor = new THREE.Mesh(new THREE.BoxGeometry(7.8, 0.1, 5.6), new THREE.MeshStandardMaterial({ color: 0xbcc6d4 }));
  floor.position.y = -0.05;
  const sun = new THREE.DirectionalLight(0xfff8eb, 2.5);
  sun.position.set(3, 4, 4);
  const lamp = new THREE.PointLight(0xff9747, 4, 6);
  lamp.position.set(-1.7, 1.2, 1.4);
  const rail = new THREE.Group();
  rail.userData.threefold = { id: 'rail', motion: 'independent' };
  rail.rotation.y = 0.095;
  rail.position.set(0.04, 0.06, 0.12);
  rail.add(banners);
  root.add(sun, lamp, new THREE.AmbientLight(0xcbd3ff, 0.85), floor, rail, trim);
  return root;
}
