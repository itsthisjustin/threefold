import lastStop from './showcase_wave_shooter.js';
export { views } from './showcase_wave_shooter.js';
export const stage = false;
export default function game() {
  return lastStop({ playable: true });
}
export const tours = {
  survive: [
    { input: { hold: 'e', seconds: 0.18 } },
    { assert: { objects: { survivor: { kills: 1, active: true } } } },
    { screenshot: 'first_shot' },
    { input: { hold: 'd', seconds: 0.3 } },
    { wait: 0.4 },
    { assert: { objects: { survivor: { kills: 1, grounded: 1 } } } },
    { screenshot: 'knockdown' },
    ...Array.from({ length: 13 }, () => ({ input: { hold: 'e', seconds: 0.09 } })),
    { wait: 0.7 },
    { assert: { objects: { survivor: { done: true, kills: 14, grounded: 14 } } } },
    { screenshot: 'cleared' },
    { input: { hold: 'f', seconds: 0.18 } },
    { assert: { objects: { survivor: { kills: 0, grounded: 0, active: false } } } },
  ],
};
