// The audio fixture: sound emitters made with sound()
// (the counterpart of THREE.PositionalAudio, which needs WebAudio and cannot
// exist in Node), played by the native game and measured from its mixer.
//
//   bin/threefold tour scenes/audio.js --tour all
//
// - a speaker hums (looping, autoplay, inverse distance model, refDistance 1.5)
// - a bell button plays a chime once through a script (playSound)
// The tours walk the player (the listener) toward and away from the speaker
// and turn it, and assert what the mixer produced (sound.get_rms): louder
// near than far, louder in the ear facing the speaker.
// The sounds are synthesized by sounds/make_sounds.mjs.
import * as THREE from 'three';
import { builder, sound } from 'threefold/authoring';

// Materials: plain Three.js, one instance each so meshes that share one batch together.
const MAT = {
  concrete: new THREE.MeshStandardMaterial({ color: 0x8c8c87, roughness: 0.9, metalness: 0 }),
  fabricGray: new THREE.MeshStandardMaterial({ color: 0x737378, roughness: 0.95, metalness: 0 }),
  metalBrass: new THREE.MeshStandardMaterial({ color: 0xb59447, roughness: 0.3, metalness: 0.9 }),
  metalSteel: new THREE.MeshStandardMaterial({ color: 0x9ea1a6, roughness: 0.35, metalness: 0.9 }),
  woodWalnut: new THREE.MeshStandardMaterial({ color: 0x543824, roughness: 0.7, metalness: 0 }),
};

export const id = 'audio_test';
export const description = 'Sound emitters: positional hum with distance attenuation and pan; a chime played from a script.';
export const player = { spawn: { position: [0, 0.01, 2.0], yaw: 0 }, fov: 70 };
export const views = { overview: { eye: [3.5, 3, 5], target: [0, 0.6, 0], fov: 50 } };

export default function audioTest() {
  const b = builder();
  b.floor(MAT.concrete, [-4, -4, 4, 12], 0, 0.1);
  const cabinet = MAT.woodWalnut, cloth = MAT.fabricGray;
  // the speaker, with the hum emitter at its face
  b.group('speaker', { id: 'speaker', collision: { type: 'bounds' } }, () => {
    b.box(cabinet, [0, 0.5, 0], 0.5, 1.0, 0.4, { bevel: 0.01 });
    b.panel(cloth, [0, 0.55, 0.201], 0.4, 0.8);
  });
  const hum = sound(new URL('./sounds/hum.wav', import.meta.url), { id: 'hum', loop: true, autoplay: true, refDistance: 1.5, volume: 0.9 });
  hum.position.set(0, 0.6, 0.25);
  b.add(hum);
  // the bell: a button on a post
  b.rod(MAT.metalSteel, [-1.5, 0, 1], [-1.5, 1.0, 1], 0.03);
  b.moving('bell', [-1.5, 1.05, 1], { script: './scripts/bell.ts', props: { sound: 'chime' }, collision: { type: 'box', size: [0.16, 0.1, 0.16] } }, () => {
    b.box(MAT.metalBrass, [0, 0, 0], 0.14, 0.08, 0.14, { bevel: 0.01 });
  });
  const chime = sound(new URL('./sounds/chime.wav', import.meta.url), { id: 'chime', refDistance: 2 });
  chime.position.set(-1.5, 1.05, 1);
  b.add(chime);
  b.add(new THREE.HemisphereLight(0xdfe8f5, 0x6f6a62, 1.1));
  const sun = new THREE.DirectionalLight(0xfff2e0, 2.0);
  sun.position.set(2, 6, 4);
  b.add(sun);
  return b.root;
}

// Ranges from the measured mix (inverse model, refDistance 1.5, volume 0.9):
// about 0.14 RMS at 2 m, 0.036 at 8 m (the gain ratio, 3.8x); disjoint ranges
// make 'quieter far away' an assertion.
export const tours = {
  // walking away attenuates: the mixer output falls with distance
  distance: [
    { wait: 0.5 },
    { assert: { sounds: { hum: { playing: true } }, audio: { level: [0.09, 0.25] }, events: [{ type: 'sound_started', sound: 'hum' }] } },
    { walk: [0, 8] },
    { wait: 0.3 },
    { assert: { audio: { level: [0.01, 0.06] } } },
    { walk: [0, 2.2] },
    { wait: 0.3 },
    { assert: { audio: { level: [0.09, 0.25] } } },
  ],
  // the ear facing the speaker is louder (the player faces -Z at yaw 0)
  pan: [
    { player: { position: [2, 0.01, 0.3], yaw: 0 } },
    { wait: 0.3 },
    { assert: { audio: { left: [0.08, 0.4], right: [0, 0.05] } } },
    { player: { position: [-2, 0.01, 0.3], yaw: 0 } },
    { wait: 0.3 },
    { assert: { audio: { left: [0, 0.05], right: [0.08, 0.4] } } },
  ],
  // a script plays a one-shot sound; it finishes on its own
  chime: [
    { walk: [-1.1, 1.9] },
    { look: { object: 'bell' } },
    { use: true, expect: { object: 'bell', result: 'rang' } },
    { assert: { sounds: { chime: { playing: true } }, events: [{ type: 'sound_started', sound: 'chime' }, { type: 'rang', object: 'bell' }] } },
    { wait: 1.5 },
    { assert: { sounds: { chime: { playing: false } }, events: [{ type: 'sound_finished', sound: 'chime' }], counts: { sound_finished: 1 } } },
  ],
  // reset stops what plays and starts the autoplay sounds again
  reset: [
    { walk: [-1.1, 1.9] },
    { look: { object: 'bell' } },
    { use: true, expect: { result: 'rang' } },
    { reset: true },
    { wait: 0.4 },
    { assert: { sounds: { hum: { playing: true }, chime: { playing: false } }, events: [{ type: 'sound_started', sound: 'hum' }], no_events: [{ type: 'sound_started', sound: 'chime' }] } },
  ],
};
