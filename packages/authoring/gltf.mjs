// glTF/GLB input (glTF is accepted as input, normalized into
// the IR like any other Three.js content). The loader is three's own
// GLTFLoader, in the compiler (Node) and in the browser preview alike, so the
// scene graph, materials, KHR extensions and animation clips are exactly what
// Three.js makes of the file.
//
// Node has no image decoder: a GLTFLoader plugin decodes PNG and JPEG images
// itself (packages/scene/textures.mjs, jpeg-js) into pixel textures the
// texture exporter reads. WebP/KTX2 images and Draco/meshopt geometry need
// decoders that are not available in Node and are reported as errors.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const inBrowser = typeof window !== 'undefined' && typeof document !== 'undefined';

/** Files read while building a source (textures, glTF): the compile cache key includes them. */
export function noteFile(file) {
  (globalThis.__threefold_files ||= new Set()).add(file);
}

function resolvePath(href) {
  if (/^file:/.test(href)) return decodeURIComponent(new URL(href).pathname);
  if (href.startsWith('/')) return href;
  return `${globalThis.process?.env?.THREEFOLD_ROOT || globalThis.process?.cwd?.() || '.'}/${href}`;
}

/** Decodes PNG/JPEG for GLTFLoader in Node: textures carry their pixels. */
class NodeImages {
  constructor(parser, decode) { this.parser = parser; this.name = 'threefold_node_images'; this.decode = decode; }
  async loadTexture(index) {
    const { json } = this.parser;
    const def = json.textures[index];
    if (def.source === undefined) return null;   // an extension texture (webp, ktx2): let GLTFLoader report it
    const src = json.images[def.source];
    let bytes, mime = src.mimeType;
    if (src.bufferView !== undefined) bytes = new Uint8Array(await this.parser.getDependency('bufferView', src.bufferView));
    else if (src.uri?.startsWith('data:')) {
      const m = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(src.uri);
      mime ||= m[1];
      bytes = m[2] ? Uint8Array.from(Buffer.from(m[3], 'base64')) : new TextEncoder().encode(decodeURIComponent(m[3]));
    } else {
      const fs = await import('node:fs');
      const file = decodeURIComponent(new URL(src.uri, this.parser.options.path || 'file:///').pathname);
      noteFile(file);
      bytes = new Uint8Array(fs.readFileSync(file));
      mime ||= /\.jpe?g$/i.test(file) ? 'image/jpeg' : /\.png$/i.test(file) ? 'image/png' : undefined;
    }
    const img = this.decode(bytes, mime, src.name || src.uri || `image ${def.source}`);
    const t = new THREE.Texture(img);
    t.flipY = false;   // glTF's UV origin is the top-left
    t.name = src.name || '';
    t.needsUpdate = true;
    const sampler = json.samplers?.[def.sampler] || {};
    const WRAP = { 33071: THREE.ClampToEdgeWrapping, 33648: THREE.MirroredRepeatWrapping, 10497: THREE.RepeatWrapping };
    t.wrapS = WRAP[sampler.wrapS] ?? THREE.RepeatWrapping;
    t.wrapT = WRAP[sampler.wrapT] ?? THREE.RepeatWrapping;
    // GLTFLoader's own path sets the colour space per map and caches by index
    return t;
  }
}

async function nodeDecoder() {
  const { decodePNG } = await import('../scene/textures.mjs');
  const jpeg = (await import('jpeg-js')).default;
  return (bytes, mime, what) => {
    const png = bytes[0] === 0x89 && bytes[1] === 0x50;
    const jpg = bytes[0] === 0xff && bytes[1] === 0xd8;
    if (png || mime === 'image/png') { const { width, height, data } = decodePNG(Buffer.from(bytes)); return { width, height, data: new Uint8Array(data) }; }
    if (jpg || mime === 'image/jpeg') { const { width, height, data } = jpeg.decode(bytes, { useTArray: true, formatAsRGBA: true, maxMemoryUsageInMB: 1024 }); return { width, height, data }; }
    throw new Error(`glTF image ${what}: ${mime || 'unknown format'} cannot be decoded in Node (PNG and JPEG only; convert WebP/KTX2)`);
  };
}

/**
 * Load a .glb or .gltf file with Three.js's GLTFLoader. Pass a URL relative to
 * your module, or a path relative to the project root:
 *   const gltf = await loadGLTF(new URL('./models/lamp.glb', import.meta.url));
 *   root.add(gltf.scene); root.animations.push(...gltf.animations);
 * Returns what GLTFLoader returns ({ scene, animations, cameras, ... }).
 */
export async function loadGLTF(src) {
  const href = src instanceof URL ? src.href : String(src);
  const loader = new GLTFLoader();
  if (inBrowser) {
    const url = /^(https?:|file:|\/)/.test(href) ? href : `/src/${href}`;
    return loader.loadAsync(url);
  }
  const fs = await import('node:fs');
  const path = await import('node:path');
  const file = resolvePath(href);
  if (!fs.existsSync(file)) throw new Error(`loadGLTF: ${file} not found`);
  noteFile(file);
  const decode = await nodeDecoder();
  loader.register((parser) => new NodeImages(parser, decode));
  const buf = fs.readFileSync(file);
  const data = /\.gltf$/i.test(file) ? gltfToGlb(buf, path.dirname(file), fs) : buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const dir = path.dirname(file) + '/';
  try {
    return await loader.parseAsync(data, `file://${dir}`);
  } catch (e) {
    throw new Error(`loadGLTF ${file}: ${e.message}`);
  }
}

/**
 * A .gltf with its buffers (external files or data URIs) as one GLB in memory:
 * GLTFLoader then reads no files itself (Node's fetch has no file: URLs).
 * Images stay as they are; NodeImages reads them.
 */
export function gltfToGlb(buf, dir, fs) {
  const json = JSON.parse(buf.toString('utf8'));
  const chunks = [], bases = [];
  let length = 0;
  for (const b of json.buffers || []) {
    let bytes;
    if (!b.uri) throw new Error('a .gltf buffer without a uri');
    if (b.uri.startsWith('data:')) bytes = Buffer.from(b.uri.slice(b.uri.indexOf(',') + 1), 'base64');
    else { const f = decodeURIComponent(new URL(b.uri, `file://${dir}/`).pathname); noteFile(f); bytes = fs.readFileSync(f); }
    bases.push(length);
    const pad = (4 - (bytes.length % 4)) % 4;
    chunks.push(bytes, Buffer.alloc(pad));
    length += bytes.length + pad;
  }
  for (const v of json.bufferViews || []) { v.byteOffset = (v.byteOffset || 0) + bases[v.buffer]; v.buffer = 0; }
  const bin = Buffer.concat(chunks);
  json.buffers = bin.length ? [{ byteLength: bin.length }] : [];
  let js = Buffer.from(JSON.stringify(json));
  js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 0x20)]);
  const ch = (len, type) => { const b = Buffer.alloc(8); b.writeUInt32LE(len, 0); b.writeUInt32LE(type, 4); return b; };
  const parts = [ch(js.length, 0x4e4f534a), js];
  if (bin.length) parts.push(ch(bin.length, 0x004e4942), bin);
  const body = Buffer.concat(parts);
  const header = Buffer.alloc(12); header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4); header.writeUInt32LE(12 + body.length, 8);
  const out = Buffer.concat([header, body]);
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
}
