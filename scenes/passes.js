// Declared passes (export const passes): a shadow map drawn once by a depth pass with its own
// orthographic camera, the world into a half-float target, and a full-screen pass that reads
// it (and the world's depth) to the screen. The floor and the block are ShaderMaterials that
// sample the shadow map through a sampler2DShadow, as hand-written Three.js shadows do.
//
//   bin/threefold compare scenes/passes.js --views shot
import * as THREE from 'three';

export const id = 'passes';
export const description = 'Declared render passes: a shadow map, an HDR target and a finish pass.';
export const views = { shot: { eye: [3.2, 2.6, 4.2], target: [0, 0.4, 0], fov: 45, near: 0.1, far: 40 } };

// the sun's camera: looking down from the upper left, framing the ground
const sun = new THREE.OrthographicCamera(-4, 4, 4, -4, 0.5, 20);
sun.position.set(-4, 7, 3); sun.lookAt(0, 0, 0); sun.updateMatrixWorld(); sun.updateProjectionMatrix();

const shadowMap = new THREE.WebGLRenderTarget(1024, 1024, { depthBuffer: true });
shadowMap.depthTexture = new THREE.DepthTexture(1024, 1024, THREE.UnsignedIntType);
shadowMap.depthTexture.compareFunction = THREE.LessEqualCompare;
shadowMap.depthTexture.minFilter = shadowMap.depthTexture.magFilter = THREE.LinearFilter;

const hdr = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: true });
hdr.texture.name = 'hdr';
hdr.depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
hdr.userData = { threefold: { size: { share: 1 } } };   // the window's size (as resize() would set it)

const shadowMatrix = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
  .multiply(sun.projectionMatrix).multiply(sun.matrixWorldInverse);

const lit = (color) => new THREE.ShaderMaterial({
  glslVersion: THREE.GLSL3,
  uniforms: { color: { value: new THREE.Color(color) }, sunShadow: { value: shadowMap.depthTexture }, shadowMatrix: { value: shadowMatrix }, sunDir: { value: sun.position.clone().normalize() } },
  vertexShader: /* glsl */ `
    uniform mat4 shadowMatrix;
    out vec3 vNormal; out vec4 vShadow;
    void main() {
      vec4 world = modelMatrix * vec4(position, 1.0);
      vNormal = normalize(mat3(modelMatrix) * normal);
      vShadow = shadowMatrix * world;
      gl_Position = projectionMatrix * viewMatrix * world;
    }`,
  fragmentShader: /* glsl */ `
    uniform vec3 color, sunDir;
    uniform highp sampler2DShadow sunShadow;
    in vec3 vNormal; in vec4 vShadow;
    out vec4 fragColor;
    float shade(highp sampler2DShadow map, vec3 p) {
      vec2 texel = 1.0 / vec2(textureSize(map, 0));
      float s = 0.0;
      for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) s += texture(map, p + vec3(vec2(x, y) * texel * 1.5, 0.0));
      return s / 9.0;
    }
    void main() {
      vec3 p = vShadow.xyz / vShadow.w;
      p.z -= 0.002;
      float lightAmount = max(dot(normalize(vNormal), sunDir), 0.0) * shade(sunShadow, p);
      fragColor = vec4(color * (0.12 + 2.4 * lightAmount), 1.0);
    }`,
});

const world = new THREE.Group();
const ground = new THREE.Mesh(new THREE.PlaneGeometry(7, 7), lit(0xb9b0a2));
ground.rotation.x = -Math.PI / 2;
world.add(ground);
const block = new THREE.Mesh(new THREE.BoxGeometry(0.8, 1.4, 0.8), lit(0x7aa0c8));
block.position.set(0.3, 0.7, -0.2);
world.add(block);
const post = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 1.2, 24), lit(0xc97a5a));
post.position.set(-1.1, 0.6, 0.6);
world.add(post);
world.add(new THREE.AmbientLight(0xffffff, 0.2));

// what the sun sees: the same shapes, depth only (as Three.js's own shadow pass draws them)
const depth = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide, colorWrite: false, polygonOffset: true, polygonOffsetFactor: 1.5, polygonOffsetUnits: 3 });
const casters = new THREE.Scene();
for (const m of [ground, block, post]) {
  const c = new THREE.Mesh(m.geometry, depth);
  c.position.copy(m.position); c.rotation.copy(m.rotation);
  casters.add(c);
}

// the finish: exposure, a little fog from the world's depth, a vignette
const finish = new THREE.ShaderMaterial({
  glslVersion: THREE.GLSL3,
  uniforms: { film: { value: hdr.texture }, depths: { value: hdr.depthTexture }, exposure: { value: 0.9 } },
  vertexShader: /* glsl */ `out vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D film, depths;
    uniform float exposure;
    in vec2 vUv; out vec4 fragColor;
    void main() {
      vec3 c = texture(film, vUv).rgb * exposure;
      float d = texture(depths, vUv).r;
      c = mix(c, vec3(0.55, 0.62, 0.72), smoothstep(0.985, 1.0, d) * 0.6);
      c = c / (1.0 + c);
      float v = smoothstep(1.2, 0.35, length(vUv - 0.5) * 1.6);
      fragColor = vec4(pow(c * v, vec3(1.0 / 2.2)), 1.0);
    }`,
});

export const passes = [
  { name: 'sun', scene: casters, camera: sun, target: shadowMap, clear: { depth: true }, once: true },
  { name: 'world', scene: 'main', target: hdr, clear: { color: [0.32, 0.4, 0.52, 1], depth: true } },
  { name: 'finish', material: finish, target: null, clear: { depth: false } },
];

export default function scene() {
  return world;
}
