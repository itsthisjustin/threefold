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
    { input: { hold: 'f', seconds: 0.18 } },
    { assert: { objects: { survivor: { kills: 0, active: false } } } },
  ],
};
