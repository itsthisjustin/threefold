import battlements from './showcase_sidescroller.js';
export { views } from './showcase_sidescroller.js';
export const stage = false;
export default function game() {
  return battlements({ playable: true });
}
export const tours = {
  jump: [
    { input: { hold: 'e', seconds: 0.15 } },
    { assert: { objects: { ranger: { defeated: 0 } } } },
    { input: { hold: 'w', seconds: 0.18 } },
    { input: { hold: 'e', seconds: 0.15 } },
    { assert: { objects: { ranger: { defeated: 1 } } } },
    { screenshot: 'strike' },
    { input: { hold: 'f', seconds: 0.16 } },
    { assert: { objects: { ranger: { defeated: 0, x: 260 } } } },
  ],
};
