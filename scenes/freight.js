// Click or press E to advance the shipment. The original stays on the loading dock.
// bin/threefold tour scenes/freight.js --tour delivery
import * as THREE from 'three';
import { builder } from 'threefold/authoring';

export const id = 'freight';
export const views = { siding: { eye: [3.2, 2.8, 5.5], target: [0, 0.55, 0], fov: 34 } };
const empty = { objects: { wagon: { phase: 0, copies: 0 }, parcel: { uses: 0 } } };
export const tours = {
  controls: [
    { view: 'siding' }, { input: { press: 'e' } },
    { until: { objects: { wagon: { phase: 1, copies: 2, picked: 'rear' } } } },
  ],
  delivery: [
    { view: 'siding' }, { assert: empty },
    { interact: 'wagon', expect: { result: 'loaded' } },
    { until: { objects: { wagon: { picked: 'rear', solid: true } } } },
    { assert: { objects: { front: { position: [-1.25, 0.42, 0], label: 'red' }, rear: { position: [-0.55, 0.42, 0], label: 'blue' } } } },
    { interact: 'front', expect: { result: 'inspected' } },
    { assert: { objects: { front: { uses: 1, meshes: 3 }, rear: { uses: 0 }, parcel: { uses: 0 } } } },
    { screenshot: 'loaded' },
    { interact: 'wagon', expect: { result: 'arrived' } },
    { until: { objects: { wagon: { picked: 'none', solid: false }, rear: { position: [1.25, 0.42, 0] } } } },
    { screenshot: 'arrived' },
    { interact: 'wagon', expect: { result: 'unloaded' } },
    { interact: 'wagon', expect: { result: 'returned' } },
    { assert: { objects: { front: { position: [-1.25, 0.42, 0] }, rear: { position: [1.25, 0.42, 0] } } } },
    { interact: 'wagon', expect: { result: 'stacked' } },
    { assert: { objects: { rear: { position: [-1.25, 1.02, 0] } } } },
    { interact: 'wagon', expect: { result: 'cleared' } }, { assert: empty },
    { interact: 'wagon', expect: { result: 'loaded' } },
    { assert: { objects: { front: { uses: 0 }, wagon: { copies: 2 } } } },
    { reset: true }, { view: 'siding' }, { assert: empty }, { screenshot: 'empty' },
  ],
};

export default function freight() {
  const b = builder();
  const paint = color => new THREE.MeshStandardMaterial({ color, roughness: .72 });
  const steel = paint(0x283846), track = paint(0x888b8a), timber = paint(0x86543d);
  const wood = paint(0xf4ac5b), cream = paint(0xfff4d2), body = paint(0x12847f);
  const box = (m, p, x, y, z) => b.box(m, p, x, y, z, { bevel: .012 });
  box(paint(0xb0c5ab), [0, -.1, 0], 6, .2, 3.5);
  box(timber, [-1.85, .21, -1], 1.8, .42, 1);
  for (let i = -7; i <= 7; ++i) box(timber, [i * .36, .03, 0], .16, .06, 1.12);
  for (const z of [-.39, .39]) box(track, [0, .08, z], 5.6, .06, .07);
  b.moving('wagon', [-.9, 0, 0], { script: './scripts/wagon.ts' }, () => {
    box(body, [0, .345, 0], 1.65, .15, .95);
    for (const x of [-.55, .55]) {
      b.rod(steel, [x, .235, -.47], [x, .235, .47], .13, { segments: 24 });
      b.rod(cream, [x, .235, .47], [x, .235, .49], .055, { segments: 16 });
    }
  });
  b.moving('parcel', [-1.85, .42, -1], {
    spawnable: { capacity: 2 }, script: './scripts/parcel.ts', props: { label: 'original' },
    collision: { type: 'bounds' },
  }, () => {
    box(wood, [0, .3, 0], .6, .58, .6);
    for (const x of [-.19, .19]) box(timber, [x, .3, 0], .07, .60, .62);
    box(cream, [0, .30, .31], .23, .14, .03);
  });
  const sun = new THREE.DirectionalLight(0xffedcf, 2.5);
  sun.position.set(-3, 6, 3);
  b.add(sun);
  b.add(new THREE.HemisphereLight(0xf2f9ff, 0xd9b78a, 1.9));
  return b.root;
}
