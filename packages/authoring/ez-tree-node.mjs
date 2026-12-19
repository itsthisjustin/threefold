// The published EZ Tree bundle by Daniel Greenheck loads every embedded image
// on import. Provide its UMD entry with a private Three.js namespace so Node
// needs neither a DOM nor a global patch. The selected materials below use
// the same files in the installed package, tracked by the compiler as inputs.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import { pathToFileURL } from 'node:url';
import * as THREE from 'three';
import { texture } from './index.mjs';

const name = '@dgreenheck/ez-tree';
const file = createRequire(import.meta.url).resolve(name);
const assets = new URL('../src/lib/assets/', pathToFileURL(file));
class TextureLoader {
  load() { return new THREE.Texture(); }
}
const context = { THREE: { ...THREE, TextureLoader }, structuredClone };
runInNewContext(readFileSync(file, 'utf8'), context, { filename: file });
export const { Tree, TreePreset } = context[name];

export function fileTexture(path, source) {
  return texture(new URL(path, assets), {
    colorSpace: source.colorSpace === THREE.SRGBColorSpace ? 'srgb' : 'linear',
    repeat: source.repeat.toArray(),
  });
}
