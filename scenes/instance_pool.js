// Press E or click to fill the pool, release one bar, then reuse its slot.
import controls, { views } from './instance_controls.js';
export { views };

export const id = 'instance_pool';
const original = { position: [0, .5, 0], scale: [1, 1, 1], color: [74 / 255, 197 / 255, 144 / 255] };
const empty = {
  instances: { bars: { 0: { visible: false }, 2: { ...original, visible: false }, 4: { visible: false } } },
  objects: { bars: { phase: 0, capacity: 5 } },
};
export const tours = {
  reuse: [
    { view: 'bars' }, { assert: empty }, { screenshot: 'empty' },
    { interact: 'bars', expect: { result: 'full' } },
    { assert: { instances: { bars: {
      0: { visible: true }, 2: { position: [0, 1, 0], scale: [1, 2, 1], color: [1, .25, .65], visible: true }, 4: { visible: true },
    } } } }, { screenshot: 'full' },
    { interact: 'bars', expect: { result: 'released' } },
    { assert: { instances: { bars: { 1: { visible: true }, 2: { ...original, visible: false } } } } },
    { screenshot: 'released' },
    { interact: 'bars', expect: { result: 'reused' } },
    { assert: { instances: { bars: { 2: { ...original, visible: true } } } } },
    { screenshot: 'reused' },
    { reset: true }, { view: 'bars' }, { assert: empty },
    { interact: 'bars', expect: { result: 'full' } },
    { interact: 'bars', expect: { result: 'released' } },
    { interact: 'bars', expect: { result: 'reused' } },
    { interact: 'bars', expect: { result: 'empty' } }, { assert: empty },
  ],
};

export default function pool() {
  const root = controls();
  root.getObjectByName('bars').userData.threefold = { id: 'bars', instances: 'pool', script: './scripts/pool.ts' };
  return root;
}
