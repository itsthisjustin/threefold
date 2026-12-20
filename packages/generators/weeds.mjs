// WeedsJS by maxliebscher (MIT) https://github.com/maxliebscher/WeedsJS
// The CPU entry point bakes the same indexed geometry in Node and the browser.
import * as THREE from 'three';
import { createPlantGeometry, createStandGeometry, plantCatalog } from 'weedsjs/geometry';
import { meta, rng } from 'threefold/authoring';
import { parseParameters } from '../authoring/params.mjs';
import { mapPlantUVs, plantTextures } from './weeds-surface.mjs';
export { plantCatalog, plantTextures };
export { getHedgePlan } from 'weedsjs/geometry';

export const id = 'weeds';
export const description = 'Grow WeedsJS flowers, crops, grasses and woodland plants from seed.';
export const stage = { sweep: true, fill: 1.97, backdrop: 0x626e56, sunDirection: [-.91, .67, .18] };
const credit = 'WeedsJS © 2026 maxliebscher (MIT) https://github.com/maxliebscher/WeedsJS';

// Cycle through each mix before repeating a species. Changing the detail
// level, moisture or number of plants never advances the placement stream.
const mixes = {
  wildflowers: ['poppy', 'cornflower', 'oxeyeDaisy', 'poppy', 'chicory', 'chamomile', 'cornflower', 'yarrow', 'mullein', 'bugloss', 'poppy', 'oxeyeDaisy'],
  waterside: ['yellowIris', 'sedge', 'cattail', 'marshMarigold', 'rush', 'purpleLoosestrife'],
  fieldMargin: ['wheat', 'cornflower', 'wheat', 'poppy', 'wheat', 'chamomile'],
};
// Companion plants only grow under mixed patches. A one-root specimen and
// rows always have exactly the requested number of plants.
const understorey = {
  wildflowers: ['meadow', 'meadow', 'redClover', 'whiteClover', 'meadow', 'plantain', 'meadow', 'meadow', 'hay'],
  waterside: ['meadow', 'sedge', 'meadow'],
  fieldMargin: ['meadow', 'hay', 'meadow'],
};
const choice = (description, values) => ({ type: 'string', description, values, default: values[0] });
export const params = {
  species: choice('Plant or mix', [...Object.keys(mixes), ...Object.keys(plantCatalog).sort()]),
  seed: { type: 'integer', min: 1, max: 999999, default: 418, description: 'Planting seed' },
  layout: choice('Arrangement', ['patch', 'rows']),
  count: { type: 'integer', min: 1, max: 32, default: 22, description: 'Plants' },
  spacing: { type: 'number', min: 0.035, max: 2, default: 0.186, description: 'Spacing in metres' },
  detail: choice('Geometry detail', ['near', 'mid', 'far']),
  growth: { type: 'number', min: 0.25, max: 1, default: 1, description: 'Growth' },
  maturity: { type: 'number', min: 0, max: 1, default: 0.6, description: 'Maturity' },
  drought: { type: 'number', min: 0, max: 1, default: 0, description: 'Drying' },
};

function mesh(geometry, materials) {
  mapPlantUVs(geometry);
  const key = 'weedsjs:leaf';
  if (!materials.has(key)) {
    const material = new THREE.MeshStandardMaterial({
      ...plantTextures(), vertexColors: true, side: THREE.DoubleSide,
      normalScale: new THREE.Vector2(.74, .74), roughness: 1,
    });
    meta(material, { thinTransmission: 0.34, rainExposure: 0.7 });
    materials.set(key, material);
  }
  const object = new THREE.Mesh(geometry, materials.get(key));
  object.name = 'WeedsJS / ' + geometry.userData.species;
  object.userData.credit = credit;
  return object;
}

/** One plant at its natural root. Options go directly to WeedsJS. */
export function plant(species, options = {}, { materials = new Map() } = {}) {
  return mesh(createPlantGeometry(species, options), materials);
}

/** One indexed mesh for all roots of one species. Root yaw is in radians. */
export function stand(species, options, { materials = new Map() } = {}) {
  return mesh(createStandGeometry(species, options), materials);
}

export function weedsPlan(options = {}) {
  const p = parseParameters(params, options);
  const kinds = Object.hasOwn(mixes, p.species) ? mixes[p.species] : [p.species];
  const r = rng(p.seed);
  const roots = [];
  const across = Math.ceil(Math.sqrt(p.count));
  const rows = Math.ceil(p.count / across);
  for (let i = 0; i < p.count; i++) {
    const species = kinds[i % kinds.length];
    const row = Math.floor(i / across);
    const columns = Math.min(across, p.count - row * across);
    const a = i * Math.PI * (3 - Math.sqrt(5)) + r.range(-0.16, 0.16);
    const radius = p.spacing * Math.sqrt(i) * 0.59;
    const x = p.layout === 'patch' ? Math.cos(a) * radius * 1.28 : (i % across - (columns - 1) / 2) * p.spacing;
    const z = p.layout === 'patch' ? Math.sin(a) * radius * .89 : (row - (rows - 1) / 2) * p.spacing;
    const variant = r.int(0, plantCatalog[species].variants - 1);
    // Wall climbers and hedges share a face along the row.
    const aligned = ['climber', 'hedge'].includes(plantCatalog[species].group);
    const yaw = aligned ? 0 : r.range(-Math.PI, Math.PI);
    let scale = i ? r.range(0.76, 1.12) : 1;
    if (p.species === 'wildflowers') {
      if (species === 'mullein') scale *= .74;
      else if (species === 'cornflower') scale *= 1.17;
      else if (species === 'oxeyeDaisy') scale *= .86;
    }
    roots.push({ species, x, z, variant, yaw, scale });
  }
  const cover = [];
  if (kinds.length > 1 && roots.length > 1 && p.layout === 'patch') {
    const grass = rng(p.seed).child('understorey');
    for (const { x, z } of roots) {
      for (const species of understorey[p.species]) {
        if (species === 'redClover' && grass.chance(.68)) continue;
        const a = grass.range(0, Math.PI * 2);
        const radius = grass.range(0.01, Math.min(0.14, p.spacing));
        cover.push({
          species, x: x + Math.cos(a) * radius, z: z + Math.sin(a) * radius,
          yaw: a, scale: species === 'hay' ? grass.range(.38, .64) : grass.range(.51, 1.08),
        });
      }
    }
  }
  return { ...p, roots, cover };
}

function assemble(plan, { materials = new Map(), heightAt, surfaceAt } = {}) {
  const group = new THREE.Group();
  group.name = 'WeedsJS / ' + plan.species;
  group.userData.credit = credit;
  const bySpecies = new Map();
  for (const { species, ...root } of [...plan.roots, ...plan.cover]) {
    if (!bySpecies.has(species)) bySpecies.set(species, []);
    bySpecies.get(species).push(root);
  }
  for (const [species, roots] of bySpecies) {
    const { seed, detail: lod, maturity, growth, drought } = plan;
    group.add(stand(species, { roots, seed, lod, maturity, growth, drought, heightAt, surfaceAt }, { materials }));
  }
  return group;
}

export function weeds(options = {}, settings) {
  return assemble(weedsPlan(options), settings);
}

export default function sample(options = {}) {
  const plan = weedsPlan(options);
  const root = assemble(plan);
  const box = new THREE.Box3().setFromObject(root, true);
  const centre = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const d = Math.max(size.y, Math.hypot(size.x, size.z) * 0.69, 0.09);
  const view = (x, y, z) => ({
    eye: [centre.x + d * x, centre.y + d * y, centre.z + d * z], target: centre.toArray(), fov: 37,
  });
  // Fit the projected tips and roots at 4:3 or wider. The same formula
  // handles a low bed of lily pads, a tall stalk and a long crop row.
  const framed = (x, y, z) => {
    const axis = new THREE.Vector3(x, y, z).normalize();
    const right = new THREE.Vector3(axis.z, 0, -axis.x).normalize();
    const up = new THREE.Vector3().crossVectors(axis, right);
    const vertex = new THREE.Vector3();
    const slope = .91 * Math.tan(THREE.MathUtils.degToRad(37 * .5));
    let distance = .1;
    for (const mesh of root.children) {
      const pos = mesh.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        vertex.fromBufferAttribute(pos, i).sub(centre);
        const half = Math.max(Math.abs(vertex.dot(up)), Math.abs(vertex.dot(right)) * .75);
        distance = Math.max(distance, vertex.dot(axis) + half / slope);
      }
    }
    return { eye: axis.multiplyScalar(distance).add(centre).toArray(), target: centre.toArray(), fov: 37 };
  };
  const detail = view(.16, size.y * .42 / d, .765);
  detail.target[1] += size.y * .13;
  return { root, plan, views: {
    border: framed(.24, .44, 1.41), detail, overhead: framed(0, 2.04, .12),
  } };
}
