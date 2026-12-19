// A relief panel separating into actual Voronoi solids. Its short slow-motion
// clip is baked once and can be played or scrubbed in a ThreeFold game.
import * as THREE from 'three';
import { canvas, rng } from 'threefold/authoring';
import { parseParameters } from '../authoring/params.mjs';
import { fractureMesh } from './fracture-mesh.mjs';
export { fractureMesh };
export const id = 'fracture';
export const stage = { sweep: true, fill: 1.8 };
export const description = 'Break a glazed landscape panel with Three Piñata.';
export const params = {
  finish: {
    type: 'string',
    values: ['coast', 'dusk', 'alpine'],
    default: 'coast',
    description: 'Glaze palette',
  },
  seed: { type: 'integer', min: 1, max: 999999, default: 2121, description: 'Fracture pattern' },
  pieces: { type: 'integer', min: 4, max: 48, default: 24, description: 'Target fragments' },
  impactX: { type: 'number', min: -1, max: 1, default: 0.14, description: 'Impact across the panel' },
  impactY: { type: 'number', min: -1, max: 1, default: 0.05, description: 'Impact height' },
  radius: { type: 'number', min: 0.15, max: 1.5, default: 0.52, description: 'Impact radius in metres' },
  progress: { type: 'number', min: 0, max: 1, default: 0.36, description: 'Time after impact' },
  force: { type: 'number', min: 0.3, max: 1.6, default: 1, description: 'Impulse' },
};

const palettes = {
  coast: ['#f4dda2', '#d94f25', '#e49b4e', '#598b83', '#174b55', '#102d3b'],
  dusk: ['#e9b194', '#fcdf87', '#cd6a56', '#8e4560', '#48325c', '#231c39'],
  alpine: ['#bddfdf', '#f7e1ad', '#709592', '#406876', '#244253', '#0d2837'],
};

// One continuous fired design. Only the outer faces carry it. Newly exposed
// cuts share a coarser, unglazed ceramic body.
function glaze(palette) {
  const [paper, sun, haze, mist, sea, ink] = palettes[palette],
    image = canvas(1024, 640),
    c = image.getContext('2d');
  const r = rng(7614);
  c.fillStyle = paper;
  c.fillRect(0, 0, 1024, 640);
  c.save();
  c.beginPath();
  c.rect(24, 24, 976, 592);
  c.clip();
  for (let i = 0; i < 48; i++) {
    const a = (i * Math.PI) / 24;
    c.fillStyle = haze + '56';
    c.beginPath();
    c.moveTo(641, 253);
    for (const t of [a, a + 0.043]) c.lineTo(641 + 1100 * Math.cos(t), 253 + 1100 * Math.sin(t));
    c.fill();
  }
  c.fillStyle = sun;
  c.beginPath();
  c.arc(641, 253, 157, 0, 2 * Math.PI);
  c.fill();
  for (let i = 0; i < 10; i++) {
    c.fillStyle = paper;
    c.fillRect(416, 249 + i * 10, 455, 1 + i * 0.8);
  }
  const band = (color, peaks, roughness) => {
    c.beginPath();
    c.moveTo(0, 640);
    for (let i = 1; i < peaks.length; i++) {
      const [x0, y0] = peaks[i - 1],
        [x1, y1] = peaks[i];
      for (let x = x0; x < x1; x += 3)
        c.lineTo(x, y0 + ((y1 - y0) * (x - x0)) / (x1 - x0) + r.range(-roughness, roughness));
    }
    c.lineTo(1024, 640);
    c.closePath();
    c.fillStyle = color;
    c.fill();
  };
  band(
    haze,
    [
      [0, 255],
      [160, 172],
      [228, 239],
      [327, 117],
      [411, 225],
      [447, 202],
      [571, 308],
      [698, 353],
      [1024, 193],
    ],
    5,
  );
  band(
    mist,
    [
      [0, 141],
      [174, 248],
      [282, 199],
      [387, 304],
      [450, 286],
      [630, 359],
      [777, 305],
      [825, 265],
      [903, 287],
      [1024, 157],
    ],
    4,
  );
  band(
    sea,
    [
      [0, 256],
      [171, 357],
      [262, 322],
      [415, 357],
      [520, 401],
      [720, 397],
      [894, 319],
      [1024, 280],
    ],
    3,
  );
  c.fillStyle = mist;
  c.fillRect(0, 404, 1024, 236);
  for (let i = 0; i < 290; i++) {
    c.fillStyle = i % 3 ? sea : haze;
    c.fillRect(r.range(0, 1024), r.range(407, 640), r.range(8, 150), r.range(0.6, 2.4));
  }
  for (let i = 0; i < 72; i++) {
    c.fillStyle = i % 3 ? paper : sun;
    c.fillRect(637 + r.range(-84, 65), r.range(408, 635), r.range(15, 70), r.range(1, 5));
  }
  band(
    ink,
    [
      [0, 354],
      [169, 433],
      [402, 486],
      [510, 534],
      [526, 604],
      [723, 659],
      [852, 502],
      [1024, 458],
    ],
    5,
  );
  for (const [x, y, h] of [
    [70, 420, 166],
    [154, 459, 267],
    [212, 472, 185],
    [305, 489, 121],
    [964, 517, 195],
    [902, 520, 121],
  ]) {
    c.fillStyle = ink;
    c.fillRect(x - 3, y - h, 6, h);
    for (let j = 1; j <= 19; j++) {
      const w = (j / 20) * h * 0.185;
      c.beginPath();
      c.moveTo(x, y - h + (j - 1) * h * 0.035);
      c.lineTo(x - w, y - h + j * h * 0.039);
      c.lineTo(x, y - h + j * h * 0.035);
      c.lineTo(x + w, y - h + j * h * 0.039);
      c.fill();
    }
  }
  c.restore();
  for (const [pad, w] of [
    [10, 6],
    [21, 3],
    [35, 1],
  ]) {
    c.lineWidth = w;
    c.strokeStyle = ink;
    c.strokeRect(pad, pad, 1024 - 2 * pad, 640 - 2 * pad);
  }
  for (let i = 0; i < 32000; i++) {
    c.fillStyle = i % 2 ? '#30150833' : '#fff1c629';
    c.fillRect(r.range(0, 1024), r.range(0, 640), r.range(0.6, 2.5), r.range(0.5, 1.75));
  }
  const map = new THREE.CanvasTexture(image);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({ name: 'Fired enamel', map, roughness: 0.34, metalness: 0.05 });
}

export default function sample(options = {}) {
  const p = parseParameters(params, options);
  const width = 2.4, height = 1.5, thickness = 0.115;
  const panel = new THREE.Mesh(new THREE.BoxGeometry(width, height, thickness), glaze(p.finish));
  panel.name = 'Relief';
  const inside = new THREE.MeshStandardMaterial({ name: 'Biscuit clay', color: 0xb27046, roughness: 0.94 });
  const impact = [1.12 * p.impactX, 0.69 * p.impactY, 0];
  const root = fractureMesh(panel, {
    mode: 'pane',
    seed: p.seed,
    pieces: p.pieces,
    impact,
    radius: p.radius,
    inside,
  });
  const tracks = [],
    center = new THREE.Vector3(...impact),
    random = rng(p.seed).child('impulse');
  const duration = 1.5,
    steps = 45,
    times = Array.from({ length: steps + 1 }, (_, i) => (duration * i) / steps);
  const y = 1.53;
  for (const piece of root.children) {
    const start = piece.position.clone(),
      radial = start.clone().sub(center);
    const gain = (p.force * random.range(0.76, 1.14)) / (0.62 + radial.length());
    const velocity = radial
      .clone()
      .normalize()
      .multiplyScalar(1.42 * gain);
    velocity.z = random.range(0.23, 2.63) * gain;
    velocity.y += 0.52 * gain;
    const axis = new THREE.Vector3(
      random.range(-1, 1),
      random.range(-1, 1),
      random.range(-0.4, 0.4),
    ).normalize();
    const spin = random.range(1.4, 6.2) * gain;
    const pos = [],
      rot = [];
    start.y += y;
    function pose(f) {
      const t = f * 0.365;
      piece.position.copy(start).addScaledVector(velocity, t);
      piece.position.y -= 4.905 * t * t;
      piece.quaternion.setFromAxisAngle(axis, spin * t);
      // Stop at first contact with the plinth. The clip ends during the burst.
      const bounds = piece.geometry.boundingBox
        .clone()
        .applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(piece.quaternion));
      piece.position.y = Math.max(piece.position.y, -bounds.min.y);
    }
    for (let i = 0; i <= steps; i++) {
      pose(i / steps);
      piece.position.toArray(pos, i * 3);
      piece.quaternion.toArray(rot, i * 4);
    }
    pose(p.progress);
    tracks.push(
      new THREE.VectorKeyframeTrack(piece.name + '.position', times, pos),
      new THREE.QuaternionKeyframeTrack(piece.name + '.quaternion', times, rot),
    );
  }
  root.animations = [new THREE.AnimationClip('impact', duration, tracks)];
  // Pick the intact slab, so the hole left after one hit is still a target.
  const slab = new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(0, y, 0),
    new THREE.Vector3(width, height, thickness));
  return {
    root,
    plan: { ...p, impact, fragments: root.children.length },
    previewClip: 'impact',
    pickHint: 'Tap the panel to set the impact point',
    previewPick(ray) {
      const hit = ray.intersectBox(slab, new THREE.Vector3());
      if (!hit) return;
      const unit = value => Number(THREE.MathUtils.clamp(value, -1, 1).toFixed(3));
      return { impactX: unit(hit.x / 1.12), impactY: unit((hit.y - y) / 0.69) };
    },
    tours: {
      impact: [
        { view: 'burst' },
        { animation: { clip: 'impact', time: 0 } },
        { screenshot: 'intact' },
        { animation: { clip: 'impact', time: 0.6 } },
        { screenshot: 'burst' },
        { animation: { clip: 'impact', time: 1.5 } },
        { screenshot: 'scattered' },
      ],
    },
    views: {
      burst: { eye: [1.95, 1.88, 4.12], target: [0, y, 0.09], fov: 29 },
      face: { eye: [0, y, 4.25], target: [0, y, 0], fov: 31 },
      edge: { eye: [3.7, 2.48, 1.61], target: [0, y, 0.27], fov: 34 },
    },
  };
}
