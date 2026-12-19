// A 2D canvas that works where the source runs: an HTMLCanvasElement in the
// browser preview, a Skia canvas (@napi-rs/canvas) in the compiler (Node has
// no DOM). Draw with the usual CanvasRenderingContext2D API and wrap it in a
// THREE.CanvasTexture; the texture exporter reads its pixels with getImageData.
//   const c = canvas(512, 256);
//   const g = c.getContext('2d'); g.fillStyle = '#222'; g.fillRect(0, 0, 512, 256);
//   g.font = 'bold 96px sans-serif'; g.fillStyle = '#fff'; g.fillText('EXIT', 120, 160);
//   const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace;
// Fonts: the generic families (sans-serif, serif, monospace) exist on both
// sides but are not the same typefaces; register a font file for identical text.
let createCanvas = null;

export function canvas(width, height) {
  if (typeof document !== 'undefined' && document.createElement) {
    const c = document.createElement('canvas');
    c.width = width; c.height = height;
    return c;
  }
  if (!createCanvas) {
    const { createRequire } = globalThis.process.getBuiltinModule('node:module');
    createCanvas = createRequire(import.meta.url)('@napi-rs/canvas').createCanvas;
  }
  return createCanvas(width, height);
}
