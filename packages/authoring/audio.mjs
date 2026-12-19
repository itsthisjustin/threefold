// Sound emitters. THREE.Audio and THREE.PositionalAudio
// need WebAudio (an AudioListener owns an AudioContext), which Node, where
// the compiler runs, does not have. sound() is their Three.js-shaped
// counterpart: an Object3D carrying the same parameters, which the compiler
// turns into a Defold sound component and the runtime attenuates and pans from
// the camera with PositionalAudio's distance models; the browser preview
// plays it as a real THREE.PositionalAudio.
import * as THREE from 'three';
import { noteFile } from './gltf.mjs';

const inBrowser = typeof window !== 'undefined' && typeof document !== 'undefined';

/**
 * sound(new URL('./sounds/hum.wav', import.meta.url), { id: 'hum', loop: true, autoplay: true, refDistance: 1.5 })
 * Options (PositionalAudio's names): loop, volume (0..1), autoplay, positional (default true;
 * false = THREE.Audio), refDistance, rolloffFactor, maxDistance, distanceModel ('inverse' |
 * 'linear' | 'exponential'). Formats: .wav (16-bit PCM) and .ogg (Vorbis).
 */
export function sound(src, { id, name, loop = false, volume = 1, autoplay = false, positional = true, refDistance = 1, rolloffFactor = 1, maxDistance = 10000, distanceModel = 'inverse' } = {}) {
  const href = src instanceof URL ? src.href : String(src);
  let file = href;
  if (!inBrowser) {
    if (/^file:/.test(href)) file = decodeURIComponent(new URL(href).pathname);
    else if (!href.startsWith('/')) file = `${globalThis.process?.env?.THREEFOLD_ROOT || globalThis.process?.cwd?.() || '.'}/${href}`;
    noteFile(file);
  }
  const o = new THREE.Object3D();
  o.name = name || id || href.split('/').pop().replace(/\.[^.]+$/, '');
  o.userData.threefold = {
    ...(id ? { id } : {}),
    audio: { sound: file, loop, gain: volume, autoplay, positional, ref_distance: refDistance, rolloff: rolloffFactor, max_distance: maxDistance, distance_model: distanceModel },
  };
  return o;
}
