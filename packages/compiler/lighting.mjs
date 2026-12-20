// IR lights -> the forward renderer's lighting block (scene.lua `lighting`).
//
// Mapping (documented in docs/compatibility.md):
//   DirectionalLight  -> sun (first one; shadow map fitted to the scene)
//   AmbientLight      -> ambient (intensity / pi: Three.js ambient irradiance
//                        is multiplied by albedo/pi, ours by albedo)
//   HemisphereLight   -> ambient sky color (ground color is derived)
//   PointLight        -> point light, inverse-square falloff with the light's
//                        distance as range, like Three.js; any number (a light
//                        texture with a world-space grid, see lightgrid.mjs)
//   SpotLight         -> the same with Three.js's cone (angle, penumbra), unless it
//                        is the flashlight
//   flashlight        -> player.flashlight (one spot light following the camera)
//   LightProbe        -> spherical-harmonic irradiance on every lit surface (summed)
//   LightProbeGrid    -> a box of probes, trilinear (buildProbeData below)

import { playerLight } from '../../stdlib/flashlight.mjs';
import * as THREE from 'three';
import { buildLightGrid } from './lightgrid.mjs';

export const TONE_MAPPINGS = ['three', 'legacy'];

export function sceneBounds(compiled) {
  const box = new THREE.Box3();
  const m = new THREE.Matrix4();
  for (const b of compiled.batches) {
    if (b.pass !== undefined) continue;      // a declared pass's own scene (casters, a quad)
    const g = compiled.groups.get(b.group);
    m.fromArray(g.world);
    const bb = new THREE.Box3(new THREE.Vector3(...b.bounds.min), new THREE.Vector3(...b.bounds.max)).applyMatrix4(m);
    box.union(bb);
  }
  // Match Box3.setFromObject in the Three.js preview. Point sizes are
  // screen dependent. Sprites use the unit quad before billboard rotation.
  for (const n of compiled.ir.nodes) {
    if (!n.prim || n.pass !== undefined) continue;
    const bb = new THREE.Box3().setFromArray(n.prim.positions ?? [-.5, -.5, 0, .5, .5, 0]);
    box.union(bb.applyMatrix4(m.fromArray(n.world)));
  }
  return box;
}

// A wide skyline can waste most of the directional shadow map. Both
// renderers can frame the playable area without changing views or culling.
export function sunFrame(bounds, frame, diag = () => {}) {
  if (frame === false) return undefined;
  if (frame !== undefined) {
    const { center, radius } = frame ?? {};
    if (Array.isArray(center) && center.length === 3 && center.every(Number.isFinite) &&
        Number.isFinite(radius) && radius > 0) return { center, radius };
    diag('error', 'shadow-frame', 'lighting.shadows', 'Expected { center: [x, y, z], radius } in metres with a positive radius, or false');
    return undefined;
  }
  return {
    center: bounds.getCenter(new THREE.Vector3()).toArray(),
    radius: Math.max(.5, bounds.getSize(new THREE.Vector3()).length() / 2) * 1.15,
  };
}

export function deriveLighting(compiled, opts = {}, diag = () => {}) {
  const { ir } = compiled;
  // opts.frame: the bounds to fit to (a staged asset, without its ground)
  const bounds = opts.frame ? opts.frame.clone() : sceneBounds(compiled);
  const center = bounds.getCenter(new THREE.Vector3());
  const radius = Math.max(0.5, bounds.getSize(new THREE.Vector3()).length() / 2);
  const L = {
    background: [0.16, 0.17, 0.19],
    sun_dir: [-0.45, 0.78, 0.55], sun_intensity: 0, sun_color: [1, 1, 1],
    ambient_color: [0.55, 0.6, 0.7], ambient_intensity: 0,
    point_lights: [],
    fog_density: 0,
  };
  const suns = ir.lights.filter((l) => l.type === 'directional');
  const { shadows, toneMapping = TONE_MAPPINGS[0], ...overrides } = opts.lighting ?? {};
  if (!TONE_MAPPINGS.includes(toneMapping))
    diag('error', 'tone-mapping', 'lighting.toneMapping', 'Choose "three" for Three.js ACES filmic or "legacy" for the original ThreeFold look.');
  L.toneMapping = toneMapping;
  const frame = sunFrame(bounds, shadows, diag);
  if (suns.length) {
    const s = suns[0];
    L.sun_dir = s.direction; L.sun_intensity = s.intensity; L.sun_color = s.color;
    if (suns.length > 1) diag('warning', 'light-limit', s.id, `${suns.length} directional lights; only the first is used`);
    if (frame && opts.shadows !== false && s.cast_shadow !== false) L.shadows = frame;
  }
  let amb = 0;
  const ambColor = [0, 0, 0];
  for (const a of ir.lights.filter((l) => l.type === 'ambient' || l.type === 'hemisphere')) {
    const k = a.intensity / Math.PI;
    for (let i = 0; i < 3; i++) ambColor[i] += a.color[i] * k;
    amb += k;
  }
  if (amb > 0) {
    L.ambient_color = ambColor.map((c) => c / amb);
    L.ambient_intensity = amb;
  }
  // a light in an object that moves (animated, scripted, any motion group but the
  // world's) moves with it: its position and beam in that game object's space
  const byId = new Map(ir.nodes.map((n) => [n.id, n]));
  const rootGroup = ir.nodes[0]?.id;
  const points = ir.lights.filter((l) => (l.type === 'point' || l.type === 'spot' || l.type === 'rectarea') && !l.flashlight);
  points.sort((a, b) => b.intensity - a.intensity);
  for (const p of points) {
    if (p.type === 'rectarea') diag('warning', 'light-approximated', p.id, 'RectAreaLight is rendered as a point light at its centre');
    const pl = { id: p.id, type: p.type === 'spot' ? 'spot' : 'point', position: p.position, radius: p.range || 0, color: p.color, intensity: p.intensity, group: p.group };
    if (p.type === 'spot') {
      // IR direction points TO the light; the beam goes the other way
      pl.direction = p.direction.map((v) => -v);
      const a = THREE.MathUtils.degToRad(p.angle ?? 60);
      pl.cos_outer = Math.cos(a);
      pl.cos_inner = Math.cos(a * (1 - (p.penumbra ?? 0)));
    }
    const node = byId.get(p.node);
    if (node && node.group !== rootGroup && compiled.groups.get(node.group)) {
      const inv = new THREE.Matrix4().fromArray(compiled.groups.get(node.group).world).invert();
      const r6 = (v) => +v.toFixed(6);
      pl.moving = {
        group: node.group,
        offset: new THREE.Vector3(...p.position).applyMatrix4(inv).toArray().map(r6),
        direction: pl.direction ? new THREE.Vector3(...pl.direction).transformDirection(inv).toArray().map(r6) : undefined,
      };
    }
    L.point_lights.push(pl);
  }
  // every point/spot light, in a float texture with a world-space grid of the
  // lights reaching each cell (packages/compiler/lightgrid.mjs)
  L.light_grid = buildLightGrid(L.point_lights, sceneBounds(compiled), diag);
  const beam = playerLight(ir, opts.player, diag);
  if (beam) L.flashlight = beam;
  L.probes = buildProbeData(ir.lights, diag);
  Object.assign(L, overrides);
  return { lighting: L, bounds, center: center.toArray(), radius };
}

const STANDARD = ['three_quarter', 'front', 'back', 'left', 'right', 'top'];
export function autoViews(bounds, fov = 35) {
  const c = bounds.getCenter(new THREE.Vector3());
  const size = bounds.getSize(new THREE.Vector3());
  const r = Math.max(0.05, size.length() / 2);
  const d = r / Math.sin(THREE.MathUtils.degToRad(fov / 2)) * 1.05;
  const dirs = {
    three_quarter: [0.55, 0.45, 0.7], front: [0, 0.12, 1], back: [0, 0.12, -1], left: [-1, 0.12, 0], right: [1, 0.12, 0], top: [0, 1, 0.0001],
  };
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    dirs[`orbit_${i}`] = [Math.sin(a), 0.4, Math.cos(a)];
  }
  const out = {};
  for (const k of Object.keys(dirs)) {
    const v = new THREE.Vector3(...dirs[k]).normalize().multiplyScalar(d).add(c);
    out[k] = { eye: v.toArray(), target: c.toArray(), fov };
  }
  return out;
}

// Light probes as data, a float texture next to the light texture (its own
// sampler, probe_data), read with texelFetch by linear texel index:
//   texels 0..8              the LightProbes' summed coefficients c0..c8 (rgb)
//   texels 9 + 3g .. +2      grid g: (min, first data texel) (max, 0) (resolution, 0)
//   first data texel + 9p + k  grid g, probe p = ix + nx (iy + ny iz), coefficient k
// Grids are ordered by priority (then scene order); the shader uses the last
// one containing the fragment, as WebGLRenderer does.
export const PROBE_TEX_WIDTH = 256;
export const MAX_PROBE_GRIDS = 16;
export function buildProbeData(lights, diag = () => {}) {
  const globals = lights.filter((l) => l.type === 'probe');
  const grids = lights.filter((l) => l.type === 'probe_grid' && l.grid).map((l, i) => ({ ...l.grid, i, id: l.id }))
    .sort((a, b) => a.priority - b.priority || a.i - b.i);
  if (!globals.length && !grids.length) return null;
  if (grids.length > MAX_PROBE_GRIDS) {
    diag('warning', 'light-probe-grid', grids[0].id, `${grids.length} light probe grids; only the ${MAX_PROBE_GRIDS} with the highest priority are used`);
    grids.splice(0, grids.length - MAX_PROBE_GRIDS);
  }
  const sh = new Array(27).fill(0);
  for (const g of globals) g.sh.forEach((v, k) => { sh[k] += v; });
  const texels = [];
  for (let k = 0; k < 9; k++) texels.push([sh[k * 3], sh[k * 3 + 1], sh[k * 3 + 2], 0]);
  let base = 9 + grids.length * 3;
  const headers = [];
  for (const g of grids) {
    headers.push([...g.min, base], [...g.max, 0], [...g.resolution, 0]);
    base += g.probes.length / 3;
  }
  texels.push(...headers);
  for (const g of grids) for (let k = 0; k < g.probes.length; k += 3) texels.push([g.probes[k], g.probes[k + 1], g.probes[k + 2], 0]);
  const height = Math.ceil(texels.length / PROBE_TEX_WIDTH);
  if (height > 4096) diag('error', 'light-probe-grid', grids[0]?.id, `light probes need ${texels.length} texels, more than a ${PROBE_TEX_WIDTH}x4096 texture holds; use fewer probes`);
  const r = (v) => +(+v).toFixed(6);
  return { width: PROBE_TEX_WIDTH, height, layout: [grids.length, globals.length ? 1 : 0, PROBE_TEX_WIDTH, 0], data: texels.flat().map(r),
    stats: { global: globals.length, grids: grids.map((g) => ({ id: g.id, resolution: g.resolution, priority: g.priority })) } };
}
