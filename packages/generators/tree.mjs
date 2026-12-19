// EZ Tree by Daniel Greenheck (MIT) https://github.com/dgreenheck/ez-tree
// The upstream growth model runs only while authoring. Both renderers receive
// ordinary indexed meshes and the same alpha-tested, physically based surfaces.
import * as THREE from 'three';
import { meta, rng } from 'threefold/authoring';
import { parseParameters } from '../authoring/params.mjs';
const ez = typeof document === 'undefined'
  ? await import('../authoring/ez-tree-node.mjs')
  : await import('@dgreenheck/ez-tree');

// The browser package embeds its own images. Each tree gets a private sampler
// transform because growing a different preset can change the shared repeat.
function image(source, path) {
  if (ez.fileTexture) return ez.fileTexture(path, source);
  const map = source.clone();
  map.name = path.split('/').pop();
  map.premultiplyAlpha = false;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  return map;
}

export const id = 'tree';
export const stage = { sweep: true, fill: 3.2 };
export const description = 'Grow an oak, ash, aspen, pine or shrub with EZ Tree.';
const choice = (description, ...values) => ({ type: 'string', description, values, default: values[0] });
export const params = {
  species: choice('Species', 'oak', 'ash', 'aspen', 'pine', 'bush'),
  form: choice('Growth habit', 'medium', 'small', 'large'),
  seed: { type: 'integer', min: 1, max: 999999, default: 35729, description: 'Branch pattern' },
  height: { type: 'number', min: 0.3, max: 35, default: 7, description: 'Height in metres' },
  spread: { type: 'number', min: 0.5, max: 1.65, default: 1, description: 'Crown width' },
  season: choice('Season', 'summer', 'autumn', 'winter', 'spring'),
  density: { type: 'number', min: 0.2, max: 1.5, default: 1, description: 'Leaf density' },
  detail: choice('Geometry detail', 'full', 'street'),
};
const title = (word) => word[0].toUpperCase() + word.slice(1);
export function treePlan(options = {}) {
  const p = parseParameters(params, options);
  const size = p.species === 'bush' ? { small: 1, medium: 2, large: 3 }[p.form] : title(p.form);
  const preset = title(p.species) + ' ' + size;
  return { ...p, preset, evergreen: p.species === 'pine' || preset === 'Bush 3' };
}

function grow(plan) {
  const options = structuredClone(ez.TreePreset[plan.preset]);
  const { branch, leaves } = options;
  options.seed = plan.seed;
  // One V repeat per two trunk sections gives fine bark detail at eye level.
  options.bark.textureScale.y = 2;
  if (plan.detail === 'street') {
    for (let i = 0; i <= branch.levels; i++) {
      branch.segments[i] = Math.min(branch.segments[i], i === 0 ? 7 : 3);
      branch.sections[i] = Math.min(branch.sections[i], i === 0 ? 7 : i === 1 ? 4 : 2);
      if (i < branch.levels)
        branch.children[i] = Math.min(branch.children[i], plan.species === 'pine' ? 39 : [5, 3, 2][i]);
    }
    leaves.billboard = 'single';
    leaves.count = Math.min(leaves.count, plan.species === 'pine' ? 14 : 9);
    leaves.size *= 1.48;
  }
  leaves.count = Math.max(1, Math.round(leaves.count * plan.density));
  const t = new ez.Tree();
  t.loadFromJson(options);
  for (const [mesh, data] of [[t.branchesMesh, t.branches], [t.leavesMesh, t.leaves]]) {
    // The npm build uses 16-bit indices. Let Three.js choose the index
    // width for any crown that grows past that limit.
    if (mesh.geometry.attributes.position.count > 65535) mesh.geometry.setIndex(data.indices);
  }
  return t;
}

// Use one tint per leaf card, plus darker inner branches and root collars.
// This keeps the grove batchable across different seeds and seasons.
function shade(geometry, plan, foliage) {
  const random = rng(plan.seed).child('canopy');
  const pos = geometry.attributes.position;
  const color = new THREE.Color(),
    rgb = new Float32Array(pos.count * 3);
  const autumn = plan.season === 'autumn' && !plan.evergreen;
  const gold = ['aspen', 'bush'].includes(plan.species) && plan.preset !== 'Bush 1';
  for (let i = 0; i < pos.count; i++) {
    const t = THREE.MathUtils.clamp(pos.getY(i) / plan.height, 0, 1);
    if (!foliage) {
      color.setScalar(0.45 + 0.48 * Math.min(t * 6, 1));
    } else if (i % 4 === 0) {
      const tone = autumn
        ? random.pick([0xff873d, 0xffbb48, 0xffd067, 0xf47851])
        : plan.evergreen
          ? 0xc0d5d6
          : gold
            ? 0x96dbaa
            : plan.season === 'spring'
              ? 0xf2ffae
              : 0xeaf4d8;
      color.setHex(tone).multiplyScalar((0.48 + t * 0.52) * random.range(0.72, 1));
    }
    color.toArray(rgb, i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
}

function assemble(plan, { materials = new Map(), collision = true } = {}) {
  const t = grow(plan),
    { branchesMesh, leavesMesh } = t;
  const root = new THREE.Group();
  root.name = plan.preset;
  root.userData.credit = 'EZ Tree © 2024 Daniel Greenheck (MIT) https://github.com/dgreenheck/ez-tree';
  const bare = plan.season === 'winter' && !plan.evergreen;
  const bounds = new THREE.Box3().setFromObject(bare ? branchesMesh : t, true);
  const scale = plan.height / bounds.max.y;
  for (const mesh of bare ? [branchesMesh] : [branchesMesh, leavesMesh]) {
    const leaf = mesh === leavesMesh,
      m = mesh.material,
      g = mesh.geometry;
    const kind = (leaf ? t.options.leaves : t.options.bark).type;
    const key = [
      'ez-tree',
      leaf ? 'leaves' : 'bark',
      kind,
      m.map.repeat.x,
      m.map.repeat.y,
      leaf ? m.alphaTest : m.color.getHex(),
    ].join('/');
    if (!materials.has(key)) {
      const bark = (source, channel) => image(source, `bark/${kind}_${channel}_1k.jpg`);
      const material = new THREE.MeshStandardMaterial({
        name: 'EZ Tree ' + kind + (leaf ? ' leaves' : ' bark'),
        vertexColors: true,
        color: leaf ? 0xffffff : m.color,
        map: leaf ? image(m.map, `leaves/${kind}_color.png`) : bark(m.map, 'color'),
        ...(leaf
          ? { side: THREE.DoubleSide, alphaTest: Math.min(0.45, m.alphaTest), roughness: 0.85 }
          : { aoMap: bark(m.aoMap, 'ao'), normalMap: bark(m.normalMap, 'normal'),
              roughnessMap: bark(m.roughnessMap, 'roughness'), roughness: 1 }),
      });
      meta(material, leaf ? { uv: 'keep', thinTransmission: 0.42, rainExposure: 0.65 } : { uv: 'keep' });
      materials.set(key, material);
    }
    mesh.material = materials.get(key);
    m.dispose();
    mesh.name = 'EZ Tree ' + (leaf ? 'foliage' : 'trunk') + ' / ' + plan.species;
    g.scale(scale * plan.spread, scale, scale * plan.spread);
    shade(g, plan, leaf);
    root.add(mesh);
  }
  if (collision && plan.species !== 'bush') {
    const d = 1.9 * t.options.branch.radius[0] * scale * plan.spread;
    const h = plan.height * 0.44;
    meta(root, { collision: { type: 'box', size: [d, h, d], position: [0, h / 2, 0] } });
  }
  return root;
}
export function tree(options = {}, settings) {
  return assemble(treePlan(options), settings);
}
export default function sample(options = {}) {
  const plan = treePlan(options),
    root = assemble(plan);
  const h = plan.height,
    size = new THREE.Box3().setFromObject(root, true).getSize(new THREE.Vector3());
  const d = Math.max(h, Math.max(size.x, size.z) * 0.8);
  return {
    root,
    plan,
    views: {
      canopy: { eye: [d * 0.76, h * 0.56, d * 1.68], target: [0, h * 0.5, 0], fov: 35 },
      bark: { eye: [0.104 * h, h * 0.19, h * 0.21], target: [0, 0.22 * h, 0], fov: 43 },
      crown: { eye: [-0.55 * d, 1.13 * h, d * 0.64], target: [0, h * 0.7, 0], fov: 41 },
    },
  };
}
