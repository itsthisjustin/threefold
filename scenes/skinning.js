// The skinning fixture: a Three.js SkinnedMesh with a
// bone chain, bent by an AnimationClip, skinned on the GPU in the native game
// (main/shaders/threefold_skinned.vp, threefold.runtime.skin).
//
//   bin/threefold tour scenes/skinning.js --tour all                 # HTML5 build
//   bin/threefold tour scenes/skinning.js --tour all --target browser
//
// The tentacle is a tapered cylinder on four bones, placed away from the
// origin and turned (so the bind matrix matters). A marker hangs on the last
// bone: the tours compare its world position with Three.js's; the screenshots
// of both targets at the same clip times compare the skinned surface.
import * as THREE from 'three';
import { builder } from 'threefold/authoring';

// Materials: plain Three.js, one instance each so meshes that share one batch together.
const MAT = {
  concrete: new THREE.MeshStandardMaterial({ color: 0x8c8c87, roughness: 0.9, metalness: 0 }),
};

export const id = 'skinning_test';
export const description = 'SkinnedMesh with a four-bone chain bent by a clip; GPU skinning in Defold.';
export const autoplay = ['bend'];
export const params = {
  material: { type: 'string', values: ['standard', 'shader'], default: 'standard', description: 'The tentacle\'s material: MeshStandardMaterial, or a ShaderMaterial skinned through Three.js\'s skinning chunks (lit by its own uniforms; its shadow through the translated skinned depth material).' },
};
export const views = {
  side: { eye: [0.6, 1.0, 3.4], target: [0.6, 0.85, 0], fov: 45 },
  // tight on the tentacle: the skinned surface fills the frame (compare --tour pose)
  close: { eye: [0.6, 0.95, 2.3], target: [0.6, 0.85, 0], fov: 40 },
};

const H = 1.6, SEG = 4;
const deg = (d) => THREE.MathUtils.degToRad(d);
const qz = (d) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), deg(d)).toArray();

function tentacle(mat) {
  const geo = new THREE.CylinderGeometry(0.06, 0.16, H, 20, 32, false);
  geo.translate(0, H / 2, 0);
  const pos = geo.attributes.position, idx = [], w = [];
  const step = H / SEG;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const s = Math.max(0, Math.min(SEG - 1, Math.floor(y / step))), f = (y - s * step) / step;
    // blend each segment into the next bone over its upper half
    const t = Math.max(0, (f - 0.5) * 2);
    idx.push(s, Math.min(s + 1, SEG), 0, 0);
    w.push(1 - t, t, 0, 0);
  }
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(idx, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(w, 4));
  const bones = [];
  for (let i = 0; i <= SEG; i++) {
    const b = new THREE.Bone(); b.name = `bone_${i}`;
    b.position.y = i === 0 ? 0 : step;
    if (i) bones[i - 1].add(b);
    bones.push(b);
  }
  const mesh = new THREE.SkinnedMesh(geo, mat);
  mesh.name = 'tentacle';
  mesh.add(bones[0]);
  mesh.bind(new THREE.Skeleton(bones));
  return { mesh, bones };
}

function clips() {
  const t = [0, 1, 2, 3, 4];
  const track = (i, a) => new THREE.QuaternionKeyframeTrack(`bone_${i}.quaternion`, t, [...qz(0), ...qz(a), ...qz(0), ...qz(-a), ...qz(0)]);
  return [new THREE.AnimationClip('bend', 4, [track(1, 22), track(2, 26), track(3, 30)])];
}

// The same tentacle drawn by a ShaderMaterial: Three.js's skinning chunks around the author's
// code, a height gradient with rings in object space (so the rings must bend with the bones)
// and a Lambert term from a uniform light direction.
function shaderSkin() {
  return new THREE.ShaderMaterial({
    name: 'tentacle_shader',
    uniforms: { lightDir: { value: new THREE.Vector3(2, 6, 4).normalize() }, low: { value: new THREE.Color(0x1d5a8c) }, high: { value: new THREE.Color(0xf0b23c) } },
    vertexShader: /* glsl */ `
      #include <common>
      #include <skinning_pars_vertex>
      varying vec3 vNormal;
      varying float vHeight;
      void main() {
        #include <beginnormal_vertex>
        #include <skinbase_vertex>
        #include <skinnormal_vertex>
        #include <begin_vertex>
        vHeight = position.y;
        #include <skinning_vertex>
        vNormal = normalize(mat3(modelMatrix) * objectNormal);
        #include <project_vertex>
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 lightDir;
      uniform vec3 low, high;
      varying vec3 vNormal;
      varying float vHeight;
      void main() {
        vec3 c = mix(low, high, clamp(vHeight / ${H.toFixed(2)}, 0.0, 1.0));
        c *= 0.75 + 0.25 * step(0.5, fract(vHeight * 10.0));
        float lit = 0.35 + 0.65 * max(dot(normalize(vNormal), lightDir), 0.0);
        gl_FragColor = vec4(c * lit, 1.0);
      }`,
  });
}

export default function skinningTest({ material = 'standard' } = {}) {
  const b = builder();
  b.floor(MAT.concrete, [-1.5, -1.5, 2.5, 1.5], 0, 0.1);
  const skin = material === 'shader' ? shaderSkin() : new THREE.MeshStandardMaterial({ name: 'tentacle_skin', color: 0x3f8f6a, roughness: 0.55 });
  const { mesh, bones } = tentacle(skin);
  mesh.position.set(0.6, 0, 0);
  mesh.rotation.y = deg(15);
  b.add(mesh);
  const marker = new THREE.Mesh(new THREE.SphereGeometry(0.05, 16, 12), new THREE.MeshStandardMaterial({ name: 'marker_red', color: 0xc0392b, roughness: 0.4 }));
  marker.name = 'tip_marker';
  marker.position.y = 0.06;
  marker.userData.threefold = { id: 'tip_marker', motion: 'independent' };
  bones[SEG].add(marker);
  b.add(new THREE.HemisphereLight(0xdfe8f5, 0x6f6a62, 1.0));
  const sun = new THREE.DirectionalLight(0xfff2e0, 2.2);
  sun.position.set(2, 6, 4);
  b.add(sun);
  b.root.animations = clips();
  return b.root;
}

// --- the reference: Three.js's pose at time t ---
const r4 = (v) => Math.round(v * 1e4) / 1e4;
function poseAt(t) {
  const root = skinningTest();
  const mixer = new THREE.AnimationMixer(root);
  mixer.clipAction(root.animations[0]).play();
  mixer.setTime(t);
  root.updateMatrixWorld(true);
  return { tip_marker: { position: root.getObjectByName('tip_marker').getWorldPosition(new THREE.Vector3()).toArray().map(r4) } };
}

export const tours = {
  pose: [
    { view: 'close' },
    { animation: { clip: 'bend', time: 1 } },
    { assert: { objects: poseAt(1) } },
    { screenshot: 'bent_left' },
    { animation: { clip: 'bend', time: 3 } },
    { assert: { objects: poseAt(3) } },
    { screenshot: 'bent_right' },
    { animation: { clip: 'bend', time: 0 } },
    { screenshot: 'rest' },
  ],
};
