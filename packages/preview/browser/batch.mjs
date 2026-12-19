import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Studio can show thousands of tiny static parts. Make draw-only copies
// outside the export root. The original hierarchy, transforms and visibility
// remain available for GLB export and for inspecting individual objects.
export function batchScenery(root, scene, clips = []) {
  if (root === scene) return;
  const animated = new Set();
  for (const clip of clips) for (const track of clip.tracks) {
    const binding = THREE.PropertyBinding.parseTrackName(track.name);
    animated.add(THREE.PropertyBinding.findNode(root, binding.nodeName));
  }
  root.updateWorldMatrix(true, true);
  const groups = new Map();
  function collect(node) {
    const tag = node.userData.threefold;
    if (animated.has(node) || !node.visible || node.renderOrder || tag?.viewmodel || tag?.motion || tag?.script ||
        tag?.interaction || tag?.collectible || tag?.inspectable || tag?.container) return;
    if (node.isMesh && !node.isSkinnedMesh && !node.isInstancedMesh && node.layers.mask === 1 &&
        !node.morphTargetInfluences && !node.customDepthMaterial && !node.customDistanceMaterial &&
        node.material.isMeshStandardMaterial && !node.material.transparent && node.matrixWorld.determinant() > 0) {
      const { attributes, index, drawRange } = node.geometry;
      const layout = Object.keys(attributes).sort().map(k => {
        const a = attributes[k];
        return [k, a.itemSize, a.normalized, a.array.constructor.name].join('.');
      });
      if (drawRange.start === 0 && drawRange.count === Infinity) {
        const key = [node.material.uuid, node.castShadow, node.receiveShadow, !!index, ...layout].join(':');
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(node);
      }
    }
    for (const child of node.children) collect(child);
  }
  collect(root);
  for (const nodes of groups.values()) {
    if (nodes.length < 4) continue;
    const parts = nodes.map(node => node.geometry.clone().applyMatrix4(node.matrixWorld));
    const geometry = mergeGeometries(parts);
    if (!geometry) continue;
    const first = nodes[0];
    const batch = new THREE.Mesh(geometry, first.material);
    batch.castShadow = first.castShadow;
    batch.receiveShadow = first.receiveShadow;
    for (const node of nodes) node.layers.disableAll();
    scene.add(batch);
  }
}
