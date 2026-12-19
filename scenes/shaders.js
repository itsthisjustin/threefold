// Translated ShaderMaterials (roadmap R1, path A): Three.js GLSL compiled to
// Defold as written. Every object here uses a ShaderMaterial or
// RawShaderMaterial; the floor is a MeshStandardMaterial for reference.
//
//   bin/threefold compare scenes/shaders.js --max-changed 0.01
//   bin/threefold tour scenes/shaders.js --tour recolor
//
// What each object exercises:
//   panel   world-space bands from modelMatrix, a fresnel rim from
//           cameraPosition, a vec4 uniform array, an int uniform, a Color
//           uniform; its script recolours it with setUniform
//           (and a helper whose parameter shadows a uniform)
//   ball    vertex displacement along the normal, also in its shadow
//           (customDepthMaterial), a custom attribute (heat),
//           an sRGB-tagged DataTexture decoded as Three.js decodes it
//   glass   RawShaderMaterial in GLSL ES 3.00 (glslVersion: GLSL3, which
//           writes the #version line; its own `out` colour),
//           transparent, double-sided
//   glow    additive blending, unlit
import * as THREE from 'three';
import { builder } from 'threefold/authoring';

export const id = 'shaders';
export const description = 'Translated ShaderMaterial / RawShaderMaterial: built-in matrices, uniforms, arrays, textures, attributes, blending.';

export const player = { spawn: { position: [0, 0.01, 2.6], yaw: 0 }, fov: 60 };
export const views = {
  front: { eye: [0, 1.3, 3.2], target: [0, 0.8, 0], fov: 50 },
  side: { eye: [2.6, 1.6, 2.2], target: [0, 0.7, 0], fov: 50 },
};

const bandsVertex = /* glsl */ `
  varying vec3 vWorld;
  varying vec3 vNormal;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vWorld = w.xyz;
    vNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;
const bandsFragment = /* glsl */ `
  uniform vec3 tint;
  uniform vec4 bands[3];
  uniform int bandCount;
  uniform float width;
  varying vec3 vWorld;
  varying vec3 vNormal;
  // a parameter named like a uniform shadows it, as GLSL scopes it
  vec3 tinted(vec3 band, vec3 tint) { return band * tint; }
  void main() {
    int k = int(mod(floor(vWorld.y / width), float(bandCount)));
    vec3 band = bands[0].rgb;
    for (int i = 1; i < 3; i++) if (i == k) band = bands[i].rgb;
    vec3 v = normalize(cameraPosition - vWorld);
    float rim = pow(1.0 - abs(dot(normalize(vNormal), v)), 3.0);
    gl_FragColor = vec4(mix(tinted(band, tint), vec3(1.0), rim * 0.6), 1.0);
  }`;

const ballVertex = /* glsl */ `
  attribute float heat;
  uniform float amplitude;
  varying vec2 vUv;
  varying float vHeat;
  varying vec3 vNormal;
  void main() {
    vec2 uv = uv;                 // a local named like the attribute it copies
    vUv = uv;
    vHeat = heat;
    vNormal = normalize(normalMatrix * normal);
    vec3 p = position + normal * amplitude * sin(position.y * 18.0);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }`;
const ballFragment = /* glsl */ `
  uniform sampler2D checker;
  varying vec2 vUv;
  varying float vHeat;
  varying vec3 vNormal;
  void main() {
    vec3 base = texture2D(checker, vUv * vec2(4.0, 2.0)).rgb;
    float light = 0.35 + 0.65 * max(dot(normalize(vNormal), normalize(vec3(0.3, 0.8, 0.5))), 0.0);
    vec3 c = mix(base, vec3(1.0, 0.25, 0.05), vHeat) * light;
    gl_FragColor = vec4(pow(c, vec3(1.0 / 2.2)), 1.0);
  }`;

const glassVertex = /* glsl */ `
  precision highp float;
  uniform mat4 modelMatrix;
  uniform mat4 viewMatrix;
  uniform mat4 projectionMatrix;
  in vec3 position;
  in vec2 uv;
  out vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
  }`;
const glassFragment = /* glsl */ `
  precision highp float;
  uniform vec4 color;
  in vec2 vUv;
  out vec4 outColor;
  void main() {
    float edge = max(abs(vUv.x - 0.5), abs(vUv.y - 0.5)) * 2.0;
    outColor = vec4(color.rgb, color.a + smoothstep(0.8, 1.0, edge) * 0.5);
  }`;

const glowFragment = /* glsl */ `
  uniform vec3 glowColor;
  varying vec2 vUv;
  void main() {
    float d = length(vUv - 0.5) * 2.0;
    gl_FragColor = vec4(glowColor * (1.0 - smoothstep(0.0, 1.0, d)), 1.0);
  }`;
const uvVertex = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

function checkerTexture() {
  const n = 8, data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const on = (x + y) % 2 === 0;
    data.set(on ? [230, 200, 120, 255] : [40, 70, 110, 255], (y * n + x) * 4);
  }
  const t = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.NearestFilter;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.needsUpdate = true;
  return t;
}

export default function shaders() {
  const b = builder();
  const root = b.root;
  root.add(new THREE.HemisphereLight(0xdfe8ff, 0x4a4036, 0.8));
  const sun = new THREE.DirectionalLight(0xffffff, 2.2);
  sun.position.set(2, 4, 3);
  root.add(sun);
  const floorMat = new THREE.MeshStandardMaterial({ color: 0x8f8a80, roughness: 0.9 });
  b.floor(floorMat, [-3, -3, 3, 3], 0, 0.1);

  const bands = new THREE.ShaderMaterial({
    name: 'bands',
    vertexShader: bandsVertex, fragmentShader: bandsFragment,
    uniforms: {
      tint: { value: new THREE.Color(0.1, 0.45, 0.95) },
      bands: { value: [new THREE.Vector4(1, 1, 1, 1), new THREE.Vector4(0.2, 0.9, 0.2, 1), new THREE.Vector4(0.9, 0.9, 0.2, 1)] },
      bandCount: { value: 3 },
      width: { value: 0.12 },
    },
  });
  b.moving('panel', [-1.1, 0, 0], { script: './scripts/recolor.ts' }, () => {
    b.box(bands, [0, 0.8, 0], 0.7, 1.6, 0.2);
  });

  const ballGeo = new THREE.SphereGeometry(0.45, 48, 24);
  const heat = new Float32Array(ballGeo.attributes.position.count);
  for (let i = 0; i < heat.length; i++) heat[i] = Math.max(0, ballGeo.attributes.position.getY(i) / 0.45);
  ballGeo.setAttribute('heat', new THREE.BufferAttribute(heat, 1));
  const ballUniforms = { amplitude: { value: 0.05 }, checker: { value: checkerTexture() } };
  const ballMat = new THREE.ShaderMaterial({ name: 'ball', vertexShader: ballVertex, fragmentShader: ballFragment, uniforms: ballUniforms });
  const ball = new THREE.Mesh(ballGeo, ballMat);
  ball.name = 'ball';
  // its shadow follows the displacement only through a customDepthMaterial, as in Three.js
  ball.customDepthMaterial = new THREE.ShaderMaterial({
    name: 'ball_depth', vertexShader: ballVertex, fragmentShader: 'void main() { gl_FragColor = vec4(1.0); }', uniforms: ballUniforms,
  });
  ball.position.set(0, 0.55, 0);
  root.add(ball);

  const glassMat = new THREE.RawShaderMaterial({
    name: 'glass', vertexShader: glassVertex, fragmentShader: glassFragment, glslVersion: THREE.GLSL3,
    uniforms: { color: { value: new THREE.Vector4(0.6, 0.85, 1.0, 0.25) } },
    transparent: true, side: THREE.DoubleSide, depthWrite: false,
  });
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 1.2), glassMat);
  glass.name = 'glass';
  glass.position.set(1.1, 0.8, 0.1);
  glass.rotation.y = -0.5;
  root.add(glass);

  const glowMat = new THREE.ShaderMaterial({
    name: 'glow', vertexShader: uvVertex, fragmentShader: glowFragment,
    uniforms: { glowColor: { value: new THREE.Color(1.0, 0.55, 0.15) } },
    blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
  });
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.8), glowMat);
  glow.name = 'glow';
  glow.position.set(0, 1.45, -0.3);
  root.add(glow);
  return root;
}

export const tours = {
  recolor: [
    { screenshot: 'before' },
    { walk: [-0.8, 1.3] },                         // within reach (2 m) of the panel
    { look: { object: 'panel' } },
    { use: true, expect: { object: 'panel', result: 'warm' } },
    { assert: { objects: { panel: { warm: true } }, events: [{ type: 'warm', object: 'panel' }],
      // what the shader now has: by the object, and by its material
      uniforms: { panel: { tint: [0.95, 0.35, 0.08], bandCount: 3, bands: [[1, 1, 1, 1], [1, 0.9, 0.2, 1], [0.9, 0.9, 0.2, 1]] },
        bands: { tint: [0.95, 0.35, 0.08] }, glass: { color: [0.6, 0.85, 1.0, 0.25] } } } },
    { screenshot: 'warm' },
    { use: true, expect: { result: 'cool' } },
    { assert: { objects: { panel: { warm: false } }, uniforms: { panel: { tint: [0.1, 0.45, 0.95], bands: [[1, 1, 1, 1], [0.2, 0.9, 0.2, 1], [0.9, 0.9, 0.2, 1]] } } } },
    { use: true, expect: { result: 'warm' } },
    // reset restores the authored values
    { reset: true },
    { assert: { objects: { panel: { warm: false } }, uniforms: { panel: { tint: [0.1, 0.45, 0.95], width: 0.12 } } } },
  ],
};
