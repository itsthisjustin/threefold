import * as T from 'three';
import { canvas, rng } from 'threefold/authoring';
import { parseParameters } from '../authoring/params.mjs';

export const id = 'landscape';
export const stage = false;
export const params = {
  seed: { type: 'integer', min: 1, max: 999999, default: 83, description: 'Landscape seed' },
  terrain: { type: 'string', values: ['fjord', 'canyon', 'islands'], default: 'fjord', description: 'Landform' },
  light: { type: 'string', values: ['sunrise', 'day', 'twilight'], default: 'sunrise', description: 'Light' },
  relief: { type: 'number', min: 0.5, max: 1.6, default: 1, description: 'Mountain height' },
  water: { type: 'number', min: -2, max: 3, default: 0, description: 'Water level (m)' },
  forest: { type: 'number', min: 0, max: 1, default: 0.68, description: 'Tree density' },
  cloud: { type: 'number', min: 0, max: 1, default: 0.48, description: 'Cloud cover' },
};
const smooth = (a, b, x) => T.MathUtils.smoothstep(x, a, b);
const mix = T.MathUtils.lerp;
const tau = Math.PI * 2;
const size = 160,
  divisions = 240;
const themes = {
  sunrise: { zenith: 0x345584, horizon: 0xffba84, haze: 0xd89386, sun: 0xffc082, elevation: 0.285 },
  day: { zenith: 0x145294, horizon: 0xbee8f4, haze: 0x94c2e0, sun: 0xfff1d8, elevation: 0.62 },
  twilight: { zenith: 0x101540, horizon: 0xce6683, haze: 0x756396, sun: 0xf0abdb, elevation: 0.09 },
};

// Smooth periodic value noise. Separate seeded streams keep edits to the
// cloud cover and forest from changing the drainage basin.
function noise(random) {
  const table = Float32Array.from({ length: 256 * 256 }, random.float);
  const at = (x, y) => table[(x & 255) + ((y & 255) << 8)];
  return (x, y) => {
    const i = Math.floor(x),
      j = Math.floor(y);
    const u = smooth(0, 1, x - i),
      v = smooth(0, 1, y - j);
    return mix(mix(at(i, j), at(i + 1, j), u), mix(at(i, j + 1), at(i + 1, j + 1), u), v);
  };
}

export function landscapePlan(options = {}) {
  const settings = parseParameters(params, options);
  const { seed, terrain, relief, water } = settings;
  const random = rng(seed),
    n = noise(random.child('rock'));
  const phase = random.range(0, tau);
  const channel = (z) => 8 * Math.sin((z - 49) * 0.065 + phase) * smooth(0, 35, Math.abs(z - 49));
  const heights = [];
  for (let j = 0; j <= divisions; j++)
    for (let i = 0; i <= divisions; i++) {
      const x = size * (i / divisions - 0.5),
        z = size * (j / divisions - 0.5);
      const u = x + 8 * n(x / 18, z / 18) - 4,
        v = z + 9 * n(z / 22, x / 22) - 4.5;
      let ridge = 0,
        weight = 0.53;
      for (let k = 0, f = 0.035; k < 6; k++, f *= 2.12, weight *= 0.51) {
        ridge += weight * (1 - Math.abs(2 * n(u * f + 13 * k, v * f) - 1));
      }
      const bank = Math.abs(u - channel(z)) - 8 - 10 * n(2, z / 18);
      const rim = smooth(38, 74, -z);
      const slope = smooth(-4, 35, bank);
      let h;
      if (terrain === 'islands') {
        const islands = n(u / 13, v / 11) + 0.35 * ridge;
        h = 12 * smooth(0.72, 1.1, islands) * (0.42 + ridge) + 4 * rim - 2.8;
      } else if (terrain === 'canyon') {
        const wall = smooth(-2, 5, bank + 11 * (ridge - 0.55));
        const mesa = wall * (6 + 15 * n(u / 24, v / 19)) + 9 * slope + 11 * rim;
        h = mesa + 0.45 * Math.sin(mesa * 1.7) + ridge * 2 - 3;
      } else {
        h = (slope * 20 + rim * 10) * (0.28 + ridge * ridge * 1.1) + 3 * ridge - 3;
      }
      // Leave the channel open at the water-level camera.
      heights.push(mix(-3, h * relief, smooth(6, 16, Math.hypot(x, z - 49))));
    }
  return { ...settings, size, divisions, heights };
}

function atmosphere(plan, sun) {
  const theme = themes[plan.light],
    n = noise(rng(plan.seed).child('sky'));
  const w = 1024,
    h = w / 2,
    sheet = canvas(w, h),
    ctx = sheet.getContext('2d');
  const pixels = ctx.createImageData(w, h);
  const sky = new T.Color(theme.zenith),
    horizon = new T.Color(theme.horizon);
  const clouds = new T.Color(plan.light === 'day' ? 0xffffff : 0xffceb2);
  const c = new T.Color(),
    glow = new T.Color(theme.sun);
  for (let j = 0; j < h; j++) {
    const lat = (0.5 - (j + 0.5) / h) * Math.PI,
      y = Math.sin(lat),
      radius = Math.cos(lat);
    for (let i = 0; i < w; i++) {
      const lon = ((i + 0.5) / w - 0.5) * tau,
        x = radius * Math.cos(lon),
        z = radius * Math.sin(lon);
      const d = Math.max(0, 1 - x * sun.x - y * sun.y - z * sun.z);
      c.copy(horizon).lerp(sky, 1 - Math.exp(-Math.max(0, y) * 3.7));
      if (y > 0 && plan.cloud) {
        const u = x / (0.09 + y),
          v = z / (0.09 + y);
        let vapor = 0;
        for (let f = 1; f <= 32; f *= 2) vapor += (n(u * f, v * f * 1.7) * 0.51) / f;
        c.lerp(
          clouds,
          smooth(0.68 - plan.cloud * 0.32, 0.88 - plan.cloud * 0.32, vapor) * smooth(0, 0.12, y) * 0.86,
        );
      }
      const halo = 0.85 * Math.exp(-d * 24) + 1.3 * Math.exp(-d * 240);
      c.r += glow.r * halo;
      c.g += glow.g * halo;
      c.b += glow.b * halo;
      const offset = (j * w + i) * 4;
      c.convertLinearToSRGB();
      pixels.data[offset] = c.r * 255;
      pixels.data[offset + 1] = c.g * 255;
      pixels.data[offset + 2] = c.b * 255;
      pixels.data[offset + 3] = 255;
    }
  }
  ctx.putImageData(pixels, 0, 0);
  const map = new T.CanvasTexture(sheet);
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.colorSpace = T.SRGBColorSpace;
  const dome = new T.SphereGeometry(143, 96, 48);
  // Match Three's equirectangular convention to the inward-facing dome.
  const uv = dome.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i));
  const skyMesh = new T.Mesh(
    dome,
    new T.MeshStandardMaterial({
      color: 0,
      emissive: 0xffffff,
      emissiveMap: map,
      side: T.DoubleSide,
    }),
  );
  skyMesh.name = 'Sky';
  skyMesh.userData.threefold = { shadow: false };
  const disc = new T.Mesh(
    new T.CircleGeometry(2.65, 48),
    new T.MeshStandardMaterial({ color: 0, emissive: theme.sun, emissiveIntensity: 6 }),
  );
  disc.position.copy(sun).multiplyScalar(140);
  disc.lookAt(0, 0, 0);
  skyMesh.add(disc);
  return skyMesh;
}

function lake(plan, sky, terrain) {
  // Trace the angular skyline from the lake. Each azimuth fills the
  // reflection panorama from the nearest bank to the highest ridge.
  const sheet = canvas(512, 256),
    ctx = sheet.getContext('2d');
  ctx.drawImage(sky.material.emissiveMap.image, 0, 0, 512, 256);
  const colors = terrain.attributes.color;
  const c = new T.Color();
  for (let i = 0; i < 512; i++) {
    const a = ((i + 0.5) / 512 - 0.5) * tau;
    let top = 256;
    for (let r = 1; r < 160; r += 0.5) {
      const x = Math.round((0.5 + (r * Math.cos(a)) / size) * divisions);
      const z = Math.round((0.5 + (38 + r * Math.sin(a)) / size) * divisions);
      if (x < 0 || z < 0 || x > divisions || z > divisions) break;
      const k = z * (divisions + 1) + x;
      const y = plan.heights[k] - plan.water;
      if (y <= 0) continue;
      const row = Math.floor(128 - (Math.atan2(y, r) * 256) / Math.PI);
      if (row >= top) continue;
      ctx.fillStyle = c.fromBufferAttribute(colors, k).multiplyScalar(0.62).getStyle();
      ctx.fillRect(i, row, 1, top - row);
      top = row;
    }
  }
  const envMap = new T.CanvasTexture(sheet);
  envMap.colorSpace = T.SRGBColorSpace;
  envMap.mapping = T.EquirectangularReflectionMapping;
  const n = noise(rng(plan.seed).child('ripples'));
  const ripples = canvas(256, 256),
    surface = ripples.getContext('2d');
  const pixels = surface.createImageData(256, 256),
    data = pixels.data;
  for (let y = 0; y < 256; y++)
    for (let x = 0; x < 256; x++) {
      const k = (y * 256 + x) * 4;
      data[k] = 128 + 9 * (n(x / 16, y / 4) - 0.5);
      data[k + 1] = 128 + 21 * (n(x / 16, y / 4) - 0.5) + 8 * (n(x / 5, y) - 0.5);
      data[k + 2] = data[k + 3] = 255;
    }
  surface.putImageData(pixels, 0, 0);
  const normalMap = new T.CanvasTexture(ripples);
  normalMap.wrapS = normalMap.wrapT = T.RepeatWrapping;
  normalMap.minFilter = T.LinearMipMapLinearFilter;
  normalMap.magFilter = T.LinearFilter;
  normalMap.generateMipmaps = true;
  normalMap.repeat.set(11, 11);

  const water = new T.Mesh(
    new T.PlaneGeometry(size, size),
    new T.MeshStandardMaterial({
      color: 0x153e46,
      roughness: 0.095,
      envMap,
      envMapIntensity: 1.3,
      normalMap,
    }),
  );
  water.name = 'Water';
  water.position.y = plan.water;
  water.rotation.x = -Math.PI / 2;
  water.userData.threefold = { shadow: false };
  return water;
}

export default function landscape(options = {}) {
  const plan = landscapePlan(options),
    theme = themes[plan.light];
  const root = new T.Group();
  const sun = new T.Vector3(0.16, theme.elevation, -1).normalize();
  const light = new T.DirectionalLight(theme.sun, plan.light === 'twilight' ? 1.2 : 3.7);
  light.position.copy(sun).multiplyScalar(70);
  light.lookAt(0, 0, 0); // GLB stores the sun direction as a rotation.
  const sky = atmosphere(plan, sun);
  root.add(sky, light, new T.AmbientLight(0xc7dafa, plan.light === 'twilight' ? 0.68 : 1.4));
  const land = new T.PlaneGeometry(size, size, divisions, divisions).rotateX(-Math.PI / 2);
  const pos = land.attributes.position;
  plan.heights.forEach((h, i) => pos.setY(i, h));
  land.computeVertexNormals();
  const rock = plan.terrain === 'canyon';
  const color = new T.Color(),
    haze = new T.Color(theme.haze);
  const moss = new T.Color(0x738445),
    snow = new T.Color(0xf4f7ff),
    sand = new T.Color(0xc7ac77);
  const colors = [],
    trees = [],
    needles = [];
  const random = rng(plan.seed).child('forest');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      z = pos.getZ(i),
      y = pos.getY(i),
      slope = land.attributes.normal.getY(i);
    const distance = Math.hypot(x, z - 49);
    const mist = smooth(14, 135, distance) * 0.84;
    const tint = random.float();
    color.set(rock ? 0xad5130 : 0x535260);
    if (rock) color.multiplyScalar(0.85 + 0.25 * Math.sin(y * 2.7) + 0.12 * Math.sin(y * 6));
    else {
      color.lerp(moss, smooth(0.55, 0.93, slope) * (1 - smooth(7, 17, y)));
      color.lerp(snow, smooth(11, 16, y + slope * 4 + tint * 2));
    }
    color.lerp(sand, 1 - smooth(0.15, 1, y - plan.water));
    color.multiplyScalar(0.79 + 0.32 * tint).lerp(haze, mist);
    colors.push(color.r, color.g, color.b);
    if (
      random.float() > plan.forest * (rock ? 0.025 : 0.19) ||
      y < plan.water + 0.32 ||
      slope < 0.63 ||
      y > 13 ||
      distance < 7
    )
      continue;
    const height = 0.65 + 2.6 * tint * tint;
    color
      .set(rock ? 0x656331 : 0x235049)
      .multiplyScalar(0.7 + tint)
      .lerp(haze, mist);
    for (let layer = 0; layer < 3; layer++) {
      const base = y + height * (layer * 0.245 - 0.06),
        width = height * (0.225 - layer * 0.046);
      for (let j = 0; j < 10; j++) {
        const a = (j * tau) / 10 + layer + i,
          b = a + tau / 10;
        const wa = width * (j % 2 ? 0.56 : 1),
          wb = width * (j % 2 ? 1 : 0.56);
        trees.push(
          x + wb * Math.cos(b),
          base + wa * 0.42,
          z + wb * Math.sin(b),
          x + wa * Math.cos(a),
          base + wb * 0.42,
          z + wa * Math.sin(a),
          x,
          base + height * 0.53,
          z,
        );
        for (let k = 0; k < 3; k++) needles.push(color.r, color.g, color.b);
      }
    }
  }
  land.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  const material = new T.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
  const mountains = new T.Mesh(land, material);
  mountains.name = 'Terrain';
  root.add(mountains, lake(plan, sky, land));
  if (trees.length) {
    const grove = new T.BufferGeometry();
    grove.setAttribute('position', new T.Float32BufferAttribute(trees, 3));
    grove.setAttribute('color', new T.Float32BufferAttribute(needles, 3));
    grove.computeVertexNormals();
    const forest = new T.Mesh(grove, material);
    forest.name = 'Forest';
    root.add(forest);
  }
  const views = {
    shoreline: { eye: [0, plan.water + 5, 49], target: [0, plan.water + 8, -18], fov: 45, far: 400 },
    overlook: { eye: [-9, 24, 52], target: [0, 2, -8], fov: 46, far: 400 },
    aerial: { eye: [0, 99, 7], target: [0, 0, 0], fov: 43, far: 400 },
  };
  return { root, views, plan };
}
