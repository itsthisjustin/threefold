// Swingverse's figure shader ("Silk & ink", scenes/vendor/swingverse/) in a
// ThreeFold scene: the author's GLSL unchanged, translated for Defold.
//
// Swingverse's figure is a scanned model its JavaScript cuts into garments;
// this is a stylized figure built here at the same proportions, carrying the
// per-vertex data that shader reads: pigment (dye + part kind), brush (the
// part's marks: face coordinates in millimetres, seam distance, drift
// weights) and occlusion. Everything else is the shader: the painted face,
// the hair's flutter, the jacket's drift in the wind, the back print, the
// denim twill and seams, the rim light and the halftone second pass.
// It is skinned through Three.js's skinning chunks and casts its shadow
// through its customDepthMaterial (layers.js's depth()), as in Swingverse.
//
//   bin/threefold render scenes/silk_ink.js --views front,back,face
//   bin/threefold compare scenes/silk_ink.js --set live=false --tour pose
import * as THREE from 'three';
import { vertexShader, fragmentShader, depthFragmentShader } from './vendor/swingverse/silk_ink.js';

export const id = 'silk_ink';
export const description = "Swingverse's skinned figure shader (MIT), translated: a stylized figure carrying its vertex data.";
export const params = {
  live: { type: 'boolean', default: true, description: "A script advances the shader's time (wind, flutter, expression). false: the authored time, for comparing with Three.js." },
};
export const views = {
  front: { eye: [0.35, 1.25, 2.7], target: [0, 1.0, 0], fov: 40 },
  back: { eye: [-0.5, 1.35, -2.4], target: [0, 1.1, 0], fov: 40 },
  face: { eye: [0.12, 1.62, 0.62], target: [0, 1.6, 0], fov: 32 },
};
export const autoplay = ['sway'];

// Swingverse's part kinds (layers.js)
const K = { CLOTH: 0, INK: 1, METAL: 2, RIB: 3, COIL: 4, STROKE: 5, FACE: 6, HAND: 7, DENIM: 8, JACKET: 9, HOOD: 10, PRINT: 11, LEATHER: 12 };
const SKIN = [0.43, 0.25, 0.17], NAVY = [0.045, 0.06, 0.15], CRIMSON = [0.55, 0.035, 0.06], HAIR = [0.05, 0.025, 0.03];

// bones: name, parent, bind position (world, metres)
const BONES = [
  ['hips', null, [0, 0.95, 0]], ['spine', 'hips', [0, 1.12, 0]], ['chest', 'spine', [0, 1.32, 0]],
  ['neck', 'chest', [0, 1.47, 0]], ['head', 'neck', [0, 1.55, 0]],
  ...[1, -1].flatMap((s) => {
    const k = s > 0 ? 'l' : 'r';
    return [
      [`upperarm_${k}`, 'chest', [0.2 * s, 1.42, 0]], [`lowerarm_${k}`, `upperarm_${k}`, [0.215 * s, 1.15, 0]], [`hand_${k}`, `lowerarm_${k}`, [0.225 * s, 0.9, 0.01]],
      [`thigh_${k}`, 'hips', [0.095 * s, 0.92, 0]], [`shin_${k}`, `thigh_${k}`, [0.095 * s, 0.5, 0]], [`foot_${k}`, `shin_${k}`, [0.095 * s, 0.08, 0]],
    ];
  }),
];
const BONE = Object.fromEntries(BONES.map(([n], i) => [n, i]));

// One part: a primitive in bind pose, its kind and dye, its bones (one, or two
// blended along y between y0 and y1), and per-vertex brush/occlusion.
function part(geo, { kind, dye, bones, blend, brush = () => [0, 0, 0, 0], occlusion = () => 0 }) {
  geo.computeVertexNormals();                      // smooth, before the triangles are split
  geo = geo.index ? geo.toNonIndexed() : geo;
  const n = geo.attributes.position.count, P = geo.attributes.position;
  const pigment = [], br = [], occ = [], si = [], sw = [];
  const v = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    v.fromBufferAttribute(P, i);
    pigment.push(...dye, kind);
    br.push(...brush(v));
    occ.push(occlusion(v));
    if (blend) {
      const t = THREE.MathUtils.smoothstep(v.y, blend[0], blend[1]);   // 0 at y0 (first bone) .. 1 at y1 (second)
      si.push(BONE[bones[0]], BONE[bones[1]], 0, 0); sw.push(1 - t, t, 0, 0);
    } else { si.push(BONE[bones[0]], 0, 0, 0); sw.push(1, 0, 0, 0); }
  }
  geo.setAttribute('pigment', new THREE.Float32BufferAttribute(pigment, 4));
  geo.setAttribute('brush', new THREE.Float32BufferAttribute(br, 4));
  geo.setAttribute('occlusion', new THREE.Float32BufferAttribute(occ, 1));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n * 2), 2));
  return geo;
}

function merge(geos) {
  const names = ['position', 'normal', 'uv', 'pigment', 'brush', 'occlusion', 'skinIndex', 'skinWeight'];
  const out = new THREE.BufferGeometry();
  for (const name of names) {
    const first = geos[0].attributes[name];
    const data = new first.array.constructor(geos.reduce((s, g) => s + g.attributes[name].array.length, 0));
    let o = 0;
    for (const g of geos) { data.set(g.attributes[name].array, o); o += g.attributes[name].array.length; }
    out.setAttribute(name, new THREE.BufferAttribute(data, first.itemSize));
  }
  return out;
}

// a tapered tube between two points (y-up cylinder moved into place)
function tube(a, b, r0, r1, seg = 20, rows = 8, squash = 1) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
  const g = new THREE.CylinderGeometry(r1, r0, A.distanceTo(B), seg, rows, true);
  g.scale(1, 1, squash);
  g.translate(0, A.distanceTo(B) / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize()));
  g.translate(A.x, A.y, A.z);
  return g;
}
const ball = (c, r, s = [1, 1, 1], seg = 24) => new THREE.SphereGeometry(r, seg, Math.round(seg * 0.75)).scale(...s).translate(...c);

function figureGeometry() {
  const parts = [];
  const mm = (v) => [v.x * 1000, v.y * 1000];
  // head and neck: the face is painted in millimetre coordinates (brush.xy = mark)
  parts.push(part(ball([0, 1.6, 0.005], 0.1, [0.86, 1.12, 0.98], 40), { kind: K.FACE, dye: SKIN, bones: ['head'], brush: (v) => [...mm(v), 0, 0] }));
  parts.push(part(tube([0, 1.42, -0.005], [0, 1.53, 0], 0.052, 0.046), { kind: K.FACE, dye: SKIN, bones: ['neck'], brush: (v) => [...mm(v), 0, 0] }));
  // hair: a cap over the crown and back, and loose locks at the nape (they flutter)
  const cap = new THREE.SphereGeometry(0.108, 40, 24, 0, Math.PI * 2, 0, Math.PI * 0.56).scale(0.92, 1.1, 1.04).rotateX(-0.42).translate(0, 1.618, -0.012);
  parts.push(part(cap, { kind: K.COIL, dye: HAIR, bones: ['head'], brush: (v) => [0.25, THREE.MathUtils.clamp((v.y - 1.55) / 0.15, 0, 1), 0, 0] }));
  for (let i = 0; i < 7; i++) {
    const x = (i - 3) * 0.024, a = [x, 1.6, -0.085], b = [x * 1.3, 1.47 + 0.01 * (i % 2), -0.1 - 0.012 * (i % 3)];
    parts.push(part(tube(a, b, 0.016, 0.006, 8, 6), { kind: K.COIL, dye: HAIR, bones: ['head'], brush: (v) => [1.0 * THREE.MathUtils.clamp((1.6 - v.y) / 0.13, 0, 1), 0.3, 0, 0] }));
  }
  // jacket: body and sleeves; the hem drifts (brush.x, millimetres of drift)
  const hem = (v) => [25 * THREE.MathUtils.clamp((1.05 - v.y) / 0.15, 0, 1), v.x * 40, 0, 0];
  parts.push(part(tube([0, 0.86, 0], [0, 1.47, 0], 0.185, 0.205, 32, 16, 0.62), { kind: K.JACKET, dye: NAVY, bones: ['spine', 'chest'], blend: [1.1, 1.3], brush: hem }));
  parts.push(part(ball([0, 1.44, 0], 0.205, [1, 0.32, 0.62], 32), { kind: K.JACKET, dye: NAVY, bones: ['chest'] }));
  for (const s of [1, -1]) {
    const k = s > 0 ? 'l' : 'r';
    parts.push(part(ball([0.2 * s, 1.42, 0], 0.07), { kind: K.JACKET, dye: NAVY, bones: [`upperarm_${k}`] }));
    parts.push(part(tube([0.2 * s, 1.42, 0], [0.215 * s, 1.15, 0], 0.066, 0.058, 20, 8), { kind: K.JACKET, dye: NAVY, bones: [`upperarm_${k}`, `lowerarm_${k}`], blend: [1.2, 1.12] }));
    parts.push(part(tube([0.215 * s, 1.15, 0], [0.225 * s, 0.93, 0.01], 0.058, 0.052, 20, 8), { kind: K.JACKET, dye: NAVY, bones: [`lowerarm_${k}`] }));
    parts.push(part(ball([0.226 * s, 0.86, 0.012], 0.045, [0.8, 1.35, 0.6]), { kind: K.HAND, dye: SKIN, bones: [`hand_${k}`], brush: () => [9, 9, 0, 0] }));
  }
  // hood folded on the shoulders, and a zip
  parts.push(part(new THREE.TorusGeometry(0.115, 0.042, 14, 32, Math.PI * 1.25).rotateZ(-Math.PI * 0.125).rotateX(Math.PI / 2).scale(1.05, 1, 0.9).translate(0, 1.47, -0.035), { kind: K.HOOD, dye: CRIMSON, bones: ['chest'] }));
  parts.push(part(new THREE.BoxGeometry(0.012, 0.5, 0.012).translate(0, 1.18, 0.129), { kind: K.METAL, dye: [0.6, 0.52, 0.36], bones: ['spine', 'chest'], blend: [1.1, 1.3] }));
  // the back print (uv into `art`), facing -Z
  parts.push(part(new THREE.PlaneGeometry(0.26, 0.26).rotateY(Math.PI).translate(0, 1.27, -0.131), { kind: K.PRINT, dye: NAVY, bones: ['chest'] }));
  // denim: hips and legs; brush.x = distance from the inside of the leg (the outer seam shows past 26 mm)
  const seam = (s) => (v) => [Math.max(0, (v.x * s - 0.06) * 1000), 0, 0, 0];
  parts.push(part(tube([0, 0.8, 0], [0, 0.98, 0], 0.175, 0.18, 32, 4, 0.66), { kind: K.DENIM, dye: [0.1, 0.15, 0.35], bones: ['hips'] }));
  for (const s of [1, -1]) {
    const k = s > 0 ? 'l' : 'r';
    parts.push(part(tube([0.095 * s, 0.9, 0], [0.095 * s, 0.5, 0], 0.082, 0.065, 24, 10), { kind: K.DENIM, dye: [0.1, 0.15, 0.35], bones: [`thigh_${k}`, `shin_${k}`], blend: [0.56, 0.46], brush: seam(s) }));
    parts.push(part(tube([0.095 * s, 0.5, 0], [0.095 * s, 0.09, 0], 0.065, 0.055, 24, 10), { kind: K.DENIM, dye: [0.1, 0.15, 0.35], bones: [`shin_${k}`], brush: seam(s) }));
    parts.push(part(new THREE.BoxGeometry(0.1, 0.08, 0.25, 2, 2, 4).translate(0.095 * s, 0.04, 0.05), { kind: K.INK, dye: [0.02, 0.018, 0.03], bones: [`foot_${k}`] }));
  }
  return merge(parts);
}

// textures the shader samples: the back print (art), the denim's twill and the scan's shading
function dataTexture(n, fn, wrap = THREE.ClampToEdgeWrapping) {
  const d = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) d.set(fn(x / n, y / n).map((c) => Math.round(THREE.MathUtils.clamp(c, 0, 1) * 255)), (y * n + x) * 4);
  const t = new THREE.DataTexture(d, n, n, THREE.RGBAFormat);
  t.wrapS = t.wrapT = wrap; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
  t.colorSpace = THREE.NoColorSpace; t.needsUpdate = true;
  return t;
}
const art = () => dataTexture(256, (u, v) => {
  const x = u - 0.5, y = v - 0.5, r = Math.hypot(x, y), a = Math.atan2(y, x);
  const ring = Math.abs(r - 0.36) < 0.05;
  const star = r < 0.2 + 0.09 * Math.cos(5 * a);
  return ring ? [0.1, 0.75, 0.7, 1] : star ? [0.95, 0.45, 0.12, 1] : [0, 0, 0, 0];
});
const twill = () => dataTexture(128, (u, v) => {
  const d = ((u * 32 + v * 32) % 1) < 0.55 ? 1 : 0.7, w = 0.85 + 0.15 * Math.sin(v * 400);
  return [0.07 * d * w, 0.12 * d * w, 0.3 * d * w, 1];
}, THREE.RepeatWrapping);
const scan = () => dataTexture(64, (u, v) => { const g = 0.55 + 0.1 * Math.sin(u * 37 + v * 23) * Math.cos(v * 41); return [g, g, g, 1]; });

function clip() {
  const q = (x, y, z) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z)).toArray();
  const t = [0, 1, 2, 3, 4];
  const track = (bone, poses) => new THREE.QuaternionKeyframeTrack(`${bone}.quaternion`, t, poses.flat());
  const z = q(0, 0, 0);
  return new THREE.AnimationClip('sway', 4, [
    track('chest', [z, q(0.04, 0.12, 0.02), z, q(0.04, -0.12, -0.02), z]),
    track('head', [z, q(-0.05, -0.25, 0.03), z, q(0.06, 0.3, -0.04), z]),
    track('upperarm_l', [q(0, 0, 0.12), q(-0.35, 0, 0.3), q(0, 0, 0.12), q(0.25, 0, 0.18), q(0, 0, 0.12)]),
    track('lowerarm_l', [z, q(-0.6, 0, 0), z, q(-0.2, 0, 0), z]),
    track('upperarm_r', [q(0, 0, -0.12), q(0.25, 0, -0.18), q(0, 0, -0.12), q(-0.35, 0, -0.3), q(0, 0, -0.12)]),
    track('lowerarm_r', [z, q(-0.2, 0, 0), z, q(-0.6, 0, 0), z]),
  ]);
}

export default function silkInk({ live = true } = {}) {
  const root = new THREE.Group();
  root.name = 'silk_ink';

  const floor = new THREE.Mesh(new THREE.BoxGeometry(6, 0.1, 6), new THREE.MeshStandardMaterial({ name: 'floor', color: 0x6f6b74, roughness: 0.9 }));
  floor.position.y = -0.05;
  floor.userData.threefold = { collision: { type: 'bounds' } };
  root.add(floor);

  // Swingverse's figure uniforms (src/player/index.js), its low back sun included
  const sun = new THREE.Vector3(0.26, 0.225, -0.94).normalize();
  const uniforms = {
    sun: { value: sun }, paint: { value: 1 }, wind: { value: 0.65 }, night: { value: 0 }, lit: { value: 1 }, time: { value: 1.3 },
    look: { value: new THREE.Vector4(0, 0, 0, 0.3) }, motion: { value: new THREE.Vector4() }, recognition: { value: new THREE.Vector3(0.4, 0.6, 0) },
    flow: { value: new THREE.Vector3() }, curlLag: { value: new THREE.Vector3() }, damp: { value: new THREE.Vector2(-1e4, 0) },
    lightCount: { value: 0 }, lantern: { value: Array.from({ length: 6 }, () => new THREE.Vector4()) },
    flare: { value: Array.from({ length: 6 }, () => new THREE.Vector4()) }, panelCast: { value: Array.from({ length: 3 }, () => new THREE.Vector4()) },
    scan: { value: scan() }, art: { value: art() }, twill: { value: twill() },
  };
  const material = new THREE.ShaderMaterial({ name: 'silk_ink', uniforms, side: THREE.DoubleSide, vertexShader, fragmentShader });

  const bones = {};
  for (const [name, parent, p] of BONES) {
    const b = new THREE.Bone(); b.name = name;
    const pp = parent ? BONES.find(([n]) => n === parent)[2] : [0, 0, 0];
    b.position.set(p[0] - pp[0], p[1] - pp[1], p[2] - pp[2]);
    if (parent) bones[parent].add(b);
    bones[name] = b;
  }
  const figure = new THREE.SkinnedMesh(figureGeometry(), material);
  figure.name = 'figure';
  figure.add(bones.hips);
  figure.updateMatrixWorld(true);
  figure.bind(new THREE.Skeleton(BONES.map(([n]) => bones[n])));
  figure.customDepthMaterial = new THREE.ShaderMaterial({ name: 'silk_ink_depth', uniforms, side: THREE.DoubleSide, vertexShader, fragmentShader: depthFragmentShader });
  figure.frustumCulled = false;

  const holder = new THREE.Group();
  holder.name = 'figure_root';
  holder.userData.threefold = { id: 'figure', script: './scripts/silk_clock.ts', props: { live, start: 1.3 } };
  holder.add(figure);
  root.add(holder);

  // the scene's own light for the floor: the same low sun from behind, and a dusk sky
  const light = new THREE.DirectionalLight(0xffd9b0, 2.4);
  light.position.copy(sun).multiplyScalar(8);
  root.add(light);
  root.add(new THREE.HemisphereLight(0x8a94c8, 0x3a3340, 1.1));
  root.animations = [clip()];
  return root;
}

// tour: the clip held at exact times on both targets (compare --tour pose)
export const tours = {
  pose: [
    { view: 'front' }, { animation: { clip: 'sway', time: 1 } }, { screenshot: 'front_reach' },
    { view: 'back' }, { animation: { clip: 'sway', time: 3 } }, { screenshot: 'back_turn' },
    { view: 'face' }, { animation: { clip: 'sway', time: 0 } }, { screenshot: 'face' },
  ],
};
