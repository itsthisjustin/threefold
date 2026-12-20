// Standalone benchmark. Both render paths live in the interactive build.
// Automated measurements build one at a time for separate memory readings.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const interactive = !process.env.TF_INSTANCE_MODE || process.env.TF_INSTANCE_MODE === 'compare';
if (interactive) {
  fs.mkdirSync('.build', { recursive: true });
  fs.writeFileSync('.build/benchmark.ttf',
    execFileSync('unzip', ['-p', '../bob.jar', 'builtins/fonts/vera_mo_bd.ttf']));
}
export default {
  title: 'ThreeFold Instances',
  bundleId: 'com.sofriendly.threefold.instancingbenchmark',
  scene: 'scene.js',
  hud: interactive ? { script: 'hud.ts', fonts: { metric: { file: '.build/benchmark.ttf', size: 32 } } } : undefined,
};
