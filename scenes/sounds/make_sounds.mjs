// Writes the sounds used by scenes/audio.js (run: node scenes/sounds/make_sounds.mjs).
// Synthesized here, so they owe nothing to anyone: 16-bit PCM mono WAV, 44.1 kHz.
//   hum.wav    1 s, loops seamlessly: 110 Hz + 220 Hz + 330 Hz (whole cycles)
//   chime.wav  0.8 s: 880 Hz and 1320 Hz with an exponential decay
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const RATE = 44100;

function wav(samples) {
  const data = Buffer.alloc(samples.length * 2);
  samples.forEach((v, i) => data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), i * 2));
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVE', 8);
  h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(RATE, 24); h.writeUInt32LE(RATE * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

const hum = Array.from({ length: RATE }, (_, i) => {
  const t = i / RATE;
  return 0.35 * Math.sin(2 * Math.PI * 110 * t) + 0.2 * Math.sin(2 * Math.PI * 220 * t) + 0.1 * Math.sin(2 * Math.PI * 330 * t);
});
const chime = Array.from({ length: Math.round(RATE * 0.8) }, (_, i) => {
  const t = i / RATE, env = Math.exp(-t * 5) * Math.min(1, t * 200);
  return env * (0.45 * Math.sin(2 * Math.PI * 880 * t) + 0.25 * Math.sin(2 * Math.PI * 1320 * t));
});
fs.writeFileSync(path.join(DIR, 'hum.wav'), wav(hum));
fs.writeFileSync(path.join(DIR, 'chime.wav'), wav(chime));
console.log('wrote hum.wav, chime.wav');
