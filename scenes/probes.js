// Light probes: a closed room with a red and a green
// wall, lit only by a ceiling lamp, so everything but the lamp's direct light
// is bounce light carried by probes. A white ball slides from the red wall to
// the green one; with the probe grid it picks up each wall's colour as it
// passes, which a single LightProbe (one value for the whole room) cannot.
//
//   bin/threefold compare scenes/probes.js --max-changed 0.01                 # the grid
//   bin/threefold compare scenes/probes.js --set probes=global --max-changed 0.01
//   bin/threefold compare scenes/probes.js --tour slide --max-changed 0.001  # the moving ball
//   bin/threefold compare scenes/probes.js --set probes=pattern --tour slide --max-changed 0.001
//
// The probes are baked by bakeProbes() (threefold/authoring) in the source
// itself, so the browser preview (Three.js's own LightProbeGrid shader in
// WebGLRenderer) and the Defold game get the same coefficients; compare
// checks the translation of the grid lookup and the shading.
import * as THREE from 'three';
import { probeGrid, bakeProbes } from 'threefold/authoring';

export const id = 'probes';
export const stage = false;
export const description = 'Light probe reference: a red/green room lit by one lamp, a ball sliding between the walls.';
export const params = {
  toneMapping: { type: 'string', values: ['three', 'legacy'], default: 'three', description: 'Which Defold color transform to compare with Three.js.' },
  probes: { type: 'string', values: ['grid', 'global', 'none', 'pattern'], default: 'grid', description: 'Indirect light: a baked LightProbeGrid, one baked LightProbe, none, or `pattern`: two overlapping grids of synthetic, strongly varying probes and no lamp (checks the lookup itself: offset, filtering, probe order, grid priority).' },
  samples: { type: 'integer', default: 256, min: 16, max: 4096, description: 'Rays per probe.' },
  bounces: { type: 'integer', default: 2, min: 0, max: 8, description: 'Extra bounce passes.' },
};
export const views = {
  room: { eye: [2.1, 1.7, 2.3], target: [-0.4, 0.8, -0.6], fov: 60 },
  red: { eye: [0.4, 0.9, 1.6], target: [-1.6, 0.45, -0.3], fov: 50 },
  green: { eye: [-0.4, 0.9, 1.6], target: [1.6, 0.45, -0.3], fov: 50 },
};

const std = (color, roughness = 0.9) => new THREE.MeshStandardMaterial({ color, roughness });
const SLIDE = 4;   // seconds, red wall to green wall
export const BALL_X = [-1.9, 1.9];

export default function probes({ probes: mode = 'grid', samples = 256, bounces = 2, toneMapping = 'three' } = {}) {
  const root = new THREE.Group();
  const W = 5, H = 2.8, D = 5, T = 0.1;
  const box = (w, h, d, x, y, z, m) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); root.add(o); return o; };
  const white = std(0xd9d6d0);
  box(W, T, D, 0, -T / 2, 0, white);                       // floor
  box(W, T, D, 0, H + T / 2, 0, white);                    // ceiling
  box(T, H, D, -W / 2 - T / 2, H / 2, 0, std(0xc0281e));   // red wall
  box(T, H, D, W / 2 + T / 2, H / 2, 0, std(0x2a9a32));    // green wall
  box(W, H, T, 0, H / 2, -D / 2 - T / 2, white);           // back
  box(W, H, T, 0, H / 2, D / 2 + T / 2, white);            // front
  // static furniture: a tall white block by the red wall, a low one by the green
  box(0.5, 1.2, 0.5, -1.7, 0.6, -1.5, std(0xe6e3dc, 0.8));
  box(0.7, 0.4, 0.7, 1.5, 0.2, -1.4, std(0xe6e3dc, 0.8));

  // the lamp: a small bulb and a point light under the ceiling
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.07, 16, 12), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff0d8, emissiveIntensity: 2 }));
  bulb.position.set(0, H - 0.25, 0); root.add(bulb);
  const lamp = new THREE.PointLight(0xfff0d8, 9, 0, 2); lamp.name = 'lamp'; lamp.position.set(0, H - 0.4, 0);
  if (mode !== 'pattern') root.add(lamp);

  // the ball, moving: left out of the bake (probes are for what moves)
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.32, 40, 28), std(0xf2f2f2, 0.7));
  ball.name = 'ball'; ball.position.set(BALL_X[0], 0.32, 0.2);
  root.add(ball);
  root.animations = [new THREE.AnimationClip('slide', SLIDE, [
    new THREE.VectorKeyframeTrack('ball.position', [0, SLIDE / 2, SLIDE], [BALL_X[0], 0.32, 0.2, BALL_X[1], 0.32, 0.2, BALL_X[0], 0.32, 0.2])])];

  const exclude = (o) => o === ball;
  if (mode === 'grid') {
    const grid = probeGrid({ size: [W, H, D], position: [0, H / 2, 0], resolution: [7, 4, 7] });
    root.add(grid);
    bakeProbes(grid, root, { samples, bounces, exclude });
  } else if (mode === 'global') {
    const probe = new THREE.LightProbe();
    probe.position.set(0, 1.2, 0);
    root.add(probe);
    bakeProbes(probe, root, { samples: samples * 4, bounces, exclude });
  } else if (mode === 'pattern') {
    // every probe a different saturated colour with a directional part, so a
    // lookup that is off by half a cell, unfiltered or misordered shows
    const hue = (h, k) => new THREE.Color().setHSL(h % 1, 1, 0.5).multiplyScalar(k);
    const fill = (grid, seed) => {
      const r = grid.resolution;
      for (let iz = 0; iz < r.z; iz++) for (let iy = 0; iy < r.y; iy++) for (let ix = 0; ix < r.x; ix++) {
        const c0 = hue(seed + ix * 0.27 + iy * 0.13 + iz * 0.41, 1.2), c1 = hue(seed + 0.5 + ix * 0.19, 0.5), c3 = hue(seed + 0.25 + iz * 0.31, 0.6);
        const sh = new Array(27).fill(0);
        sh.splice(0, 3, c0.r, c0.g, c0.b); sh.splice(3, 3, c1.r, c1.g, c1.b); sh.splice(9, 3, c3.r, c3.g, c3.b);
        grid.setProbe(ix, iy, iz, sh);
      }
    };
    const big = probeGrid({ size: [W, H, D], position: [0, H / 2, 0], resolution: [5, 3, 5], name: 'room_probes' });
    const corner = probeGrid({ size: [1.6, 1.6, 1.6], position: [-1.5, 0.8, -1.4], resolution: [2, 2, 2], priority: 1, name: 'corner_probes' });
    fill(big, 0); fill(corner, 0.6);
    root.add(big, corner);
  }
  return { root, lighting: { toneMapping } };
}

export const tours = {
  slide: [
    { view: 'room' },
    { animation: { clip: 'slide', time: 0 } }, { screenshot: 'at_red' },
    { animation: { clip: 'slide', time: SLIDE / 4 } }, { screenshot: 'middle' },
    { animation: { clip: 'slide', time: SLIDE / 2 } }, { screenshot: 'at_green' },
  ],
};
