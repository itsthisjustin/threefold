// Writes the glTF fixtures used by scenes/gltf.js (run: node scenes/models/make_gltf.mjs).
// Written by hand from the glTF 2.0 spec, so the fixture owes nothing to an
// exporter and its contents are known exactly:
//   crate.glb   binary glTF: a box body with an embedded PNG (bufferView), a
//               lid on a node hierarchy (hinge node -> lid mesh), metallic-
//               roughness factors, and an animation 'open' (hinge rotation,
//               LINEAR) plus 'wobble' (body translation, STEP)
//   sign.gltf   JSON glTF with an external sign.bin and an external JPEG
//               (sign.jpg), a REPEAT sampler and a node with TRS
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import jpeg from 'jpeg-js';
import { encodePNG } from '../../packages/scene/textures.mjs';

const DIR = path.dirname(fileURLToPath(import.meta.url));

/** A box's 24 vertices (positions, normals, uvs) and 36 indices. */
function box(w, h, d, cy = 0) {
  const P = [], N = [], U = [], I = [];
  const faces = [
    [[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
    [[0, 1, 0], [1, 0, 0], [0, 0, -1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
    [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]],
  ];
  const half = [w / 2, h / 2, d / 2];
  for (const [n, u, v] of faces) {
    const base = P.length / 3;
    for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      for (let k = 0; k < 3; k++) P.push((n[k] + u[k] * su + v[k] * sv) * half[k] + (k === 1 ? cy : 0));
      N.push(...n);
      U.push((su + 1) / 2, 1 - (sv + 1) / 2);   // glTF: v down from the top
    }
    I.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  return { P: new Float32Array(P), N: new Float32Array(N), U: new Float32Array(U), I: new Uint16Array(I) };
}

/** Packs typed arrays into one buffer with views and accessors. */
class Packer {
  constructor() { this.parts = []; this.length = 0; this.bufferViews = []; this.accessors = []; }
  view(bytes, target) {
    const pad = (4 - (this.length % 4)) % 4;
    if (pad) { this.parts.push(new Uint8Array(pad)); this.length += pad; }
    this.bufferViews.push({ buffer: 0, byteOffset: this.length, byteLength: bytes.byteLength, ...(target ? { target } : {}) });
    this.parts.push(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)); this.length += bytes.byteLength;
    return this.bufferViews.length - 1;
  }
  accessor(arr, type, target, minmax) {
    const bufferView = this.view(arr, target);
    const comp = arr instanceof Float32Array ? 5126 : 5123;
    const n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[type];
    const acc = { bufferView, componentType: comp, count: arr.length / n, type };
    if (minmax) {
      acc.min = []; acc.max = [];
      for (let k = 0; k < n; k++) { let lo = Infinity, hi = -Infinity; for (let i = k; i < arr.length; i += n) { lo = Math.min(lo, arr[i]); hi = Math.max(hi, arr[i]); } acc.min.push(lo); acc.max.push(hi); }
    }
    this.accessors.push(acc);
    return this.accessors.length - 1;
  }
  mesh(g) {
    return {
      POSITION: this.accessor(g.P, 'VEC3', 34962, true), NORMAL: this.accessor(g.N, 'VEC3', 34962), TEXCOORD_0: this.accessor(g.U, 'VEC2', 34962),
      indices: this.accessor(g.I, 'SCALAR', 34963),
    };
  }
  bytes() { const out = new Uint8Array(this.length); let o = 0; for (const p of this.parts) { out.set(p, o); o += p.byteLength; } return out; }
}

/** A 64x64 plank texture: warm stripes with a dark border (asymmetric, so flips show). */
function crateImage() {
  const W = 64, data = new Uint8Array(W * W * 4);
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4, border = x < 4 || y < 4 || x >= W - 4 || y >= W - 4, plank = Math.floor(y / 16) % 2;
    const mark = x > 40 && x < 52 && y > 8 && y < 20;   // a dark mark near the top right
    const c = border || mark ? [70, 45, 25] : plank ? [196, 150, 96] : [176, 128, 78];
    data.set([...c, 255], i);
  }
  return encodePNG({ width: W, height: W, data });
}

/** A 128x64 sign: light background, a dark bar on the left, a red disc on the right. */
function signImage() {
  const W = 128, H = 64, data = Buffer.alloc(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4;
    let c = [232, 226, 210];
    if (x > 10 && x < 50 && y > 26 && y < 38) c = [40, 40, 48];
    if ((x - 92) ** 2 + (y - 32) ** 2 < 18 ** 2) c = [200, 40, 36];
    data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; data[i + 3] = 255;
  }
  return jpeg.encode({ width: W, height: H, data }, 92).data;
}

function quatY(deg) { const a = deg * Math.PI / 360; return [0, Math.sin(a), 0, Math.cos(a)]; }
function quatX(deg) { const a = deg * Math.PI / 360; return [Math.sin(a), 0, 0, Math.cos(a)]; }

function writeCrate() {
  const pk = new Packer();
  const body = pk.mesh(box(0.6, 0.4, 0.4, 0.2));
  const lid = pk.mesh(box(0.62, 0.04, 0.42, 0));
  const png = crateImage();
  const imageView = pk.view(png);
  // 'open': the hinge turns -100° about X over 1 s (LINEAR); 'wobble': the body steps sideways (STEP)
  const tOpen = pk.accessor(new Float32Array([0, 0.5, 1]), 'SCALAR', undefined, true);
  const rOpen = pk.accessor(new Float32Array([...quatX(0), ...quatX(-50), ...quatX(-100)]), 'VEC4');
  const tWob = pk.accessor(new Float32Array([0, 0.25, 0.5, 0.75]), 'SCALAR', undefined, true);
  const pWob = pk.accessor(new Float32Array([0, 0, 0, 0.03, 0, 0, 0, 0, 0, -0.03, 0, 0]), 'VEC3');
  const json = {
    asset: { version: '2.0', generator: 'threefold scenes/models/make_gltf.mjs' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [
      { name: 'crate', children: [1, 2], translation: [0, 0, 0] },
      { name: 'crate_body', mesh: 0 },
      { name: 'crate_hinge', translation: [0, 0.4, -0.2], children: [3] },
      { name: 'crate_lid', mesh: 1, translation: [0, 0.02, 0.2] },
    ],
    meshes: [
      { name: 'body', primitives: [{ attributes: { POSITION: body.POSITION, NORMAL: body.NORMAL, TEXCOORD_0: body.TEXCOORD_0 }, indices: body.indices, material: 0 }] },
      { name: 'lid', primitives: [{ attributes: { POSITION: lid.POSITION, NORMAL: lid.NORMAL, TEXCOORD_0: lid.TEXCOORD_0 }, indices: lid.indices, material: 1 }] },
    ],
    materials: [
      { name: 'crate_wood', pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0, roughnessFactor: 0.8 } },
      { name: 'crate_lid_paint', pbrMetallicRoughness: { baseColorFactor: [0.18, 0.32, 0.55, 1], metallicFactor: 0, roughnessFactor: 0.5 } },
    ],
    textures: [{ source: 0, sampler: 0 }],
    samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }],
    images: [{ name: 'crate_planks', bufferView: imageView, mimeType: 'image/png' }],
    animations: [
      { name: 'open', channels: [{ sampler: 0, target: { node: 2, path: 'rotation' } }], samplers: [{ input: tOpen, output: rOpen, interpolation: 'LINEAR' }] },
      { name: 'wobble', channels: [{ sampler: 0, target: { node: 1, path: 'translation' } }], samplers: [{ input: tWob, output: pWob, interpolation: 'STEP' }] },
    ],
    buffers: [{ byteLength: 0 }],
    bufferViews: pk.bufferViews,
    accessors: pk.accessors,
  };
  const bin = pk.bytes();
  json.buffers[0].byteLength = bin.byteLength;
  let js = Buffer.from(JSON.stringify(json));
  js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 0x20)]);
  const binPad = Buffer.concat([Buffer.from(bin), Buffer.alloc((4 - (bin.length % 4)) % 4)]);
  const header = Buffer.alloc(12); header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4); header.writeUInt32LE(12 + 8 + js.length + 8 + binPad.length, 8);
  const ch = (len, type) => { const b = Buffer.alloc(8); b.writeUInt32LE(len, 0); b.writeUInt32LE(type, 4); return b; };
  fs.writeFileSync(path.join(DIR, 'crate.glb'), Buffer.concat([header, ch(js.length, 0x4e4f534a), js, ch(binPad.length, 0x004e4942), binPad]));
}

function writeSign() {
  const pk = new Packer();
  // a 0.8 x 0.4 panel facing +Z, plus a post
  const P = new Float32Array([-0.4, -0.2, 0, 0.4, -0.2, 0, 0.4, 0.2, 0, -0.4, 0.2, 0]);
  const N = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]);
  const U = new Float32Array([0, 1, 1, 1, 1, 0, 0, 0]);
  const I = new Uint16Array([0, 1, 2, 0, 2, 3]);
  const panel = pk.mesh({ P, N, U, I });
  const post = pk.mesh(box(0.05, 1.2, 0.05, 0.6));
  const json = {
    asset: { version: '2.0', generator: 'threefold scenes/models/make_gltf.mjs' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [
      { name: 'sign', children: [1, 2], translation: [0, 0, 0], rotation: quatY(-20) },
      { name: 'sign_post', mesh: 1 },
      { name: 'sign_panel', mesh: 0, translation: [0, 1.25, 0.03] },
    ],
    meshes: [
      { name: 'panel', primitives: [{ attributes: { POSITION: panel.POSITION, NORMAL: panel.NORMAL, TEXCOORD_0: panel.TEXCOORD_0 }, indices: panel.indices, material: 0 }] },
      { name: 'post', primitives: [{ attributes: { POSITION: post.POSITION, NORMAL: post.NORMAL, TEXCOORD_0: post.TEXCOORD_0 }, indices: post.indices, material: 1 }] },
    ],
    materials: [
      { name: 'sign_face', pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0, roughnessFactor: 0.6 } },
      { name: 'sign_post_metal', pbrMetallicRoughness: { baseColorFactor: [0.55, 0.56, 0.58, 1], metallicFactor: 1, roughnessFactor: 0.4 } },
    ],
    textures: [{ source: 0, sampler: 0 }],
    samplers: [{ wrapS: 10497, wrapT: 10497 }],
    images: [{ uri: 'sign.jpg' }],
    buffers: [{ uri: 'sign.bin', byteLength: 0 }],
    bufferViews: pk.bufferViews,
    accessors: pk.accessors,
  };
  const bin = pk.bytes();
  json.buffers[0].byteLength = bin.byteLength;
  fs.writeFileSync(path.join(DIR, 'sign.bin'), bin);
  fs.writeFileSync(path.join(DIR, 'sign.jpg'), signImage());
  fs.writeFileSync(path.join(DIR, 'sign.gltf'), JSON.stringify(json, null, 1));
}

writeCrate();
writeSign();
console.log('wrote crate.glb, sign.gltf, sign.bin, sign.jpg');
