// A browser-ish environment for Swingverse's modules in Node (main thread and workers):
// a document whose canvases are Skia canvases, fetch for file: URLs, location under data/.
import fs from 'node:fs';
import { createRequire } from 'node:module';
const SV = process.env.SWINGVERSE;
const { createCanvas, Image, Path2D, ImageData, DOMMatrix } = createRequire(import.meta.url)('@napi-rs/canvas');
globalThis.document ??= { createElement: (tag) => { if (tag === 'canvas') return createCanvas(1, 1); throw new Error('document.createElement ' + tag); } };
globalThis.OffscreenCanvas ??= class { constructor(w, h) { return createCanvas(w, h); } };
globalThis.Image ??= Image; globalThis.Path2D ??= Path2D; globalThis.ImageData ??= ImageData; globalThis.DOMMatrix ??= DOMMatrix;
globalThis.location ??= { href: `file://${SV}/data/`, search: '' };
globalThis.__CAPTURE__ = false; globalThis.__EDGE__ = false;
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  const u = new URL(String(url), location.href);
  if (u.protocol !== 'file:') return realFetch(url, opts);
  try { return new Response(fs.readFileSync(u)); } catch { return new Response(null, { status: 404 }); }
};

import { Worker as NodeWorker, isMainThread } from 'node:worker_threads';
if (isMainThread) globalThis.Worker ??= class {
  constructor(url) {
    this.w = new NodeWorker(new URL('./worker-boot.mjs', import.meta.url), { workerData: { url: String(url) } });
    this.w.on('message', (data) => this.onmessage?.({ data }));
    this.w.on('error', (e) => { console.error('worker error', e); this.onerror?.(e); });
    this.w.unref();
  }
  postMessage(data, transfer) { this.w.postMessage(data, Array.isArray(transfer) ? transfer : transfer?.transfer); }
  terminate() { this.w.terminate(); }
  addEventListener(type, fn) { if (type === 'message') this.w.on('message', (data) => fn({ data })); }
};
globalThis.navigator ??= { hardwareConcurrency: 4, userAgent: 'node' };
