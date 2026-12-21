import * as T from 'three';
import { canvas, rng } from 'threefold/authoring';

export function textile() {
  const sheet = canvas(512, 512),
    c = sheet.getContext('2d'),
    r = rng(258).float;
  c.fillStyle = '#baa78f';
  c.fillRect(0, 0, 512, 512);
  for (const i of [24, 36, 472, 484]) {
    c.fillStyle = '#803429';
    c.fillRect(i, 0, 6, 512);
  }
  for (let j = 0; j < 512; j += 3) {
    c.fillStyle = '#241d131a';
    c.fillRect(0, j, 512, 1);
    c.fillStyle = '#fff7cb1c';
    c.fillRect(j, 0, 1, 512);
  }
  for (let j = 0; j < 45000; j++) {
    c.fillStyle = j % 2 ? '#38281b21' : '#fff6c91f';
    c.fillRect(r() * 512, r() * 512, 1 + r() * 3, 2);
  }
  const map = new T.CanvasTexture(sheet);
  map.colorSpace = T.SRGBColorSpace;
  map.wrapS = map.wrapT = T.RepeatWrapping;
  return new T.MeshStandardMaterial({ map, side: T.DoubleSide, roughness: 0.95 });
}
export function drape(b, material, x, y, z, w, run, drop) {
  const geo = new T.PlaneGeometry(w, 1, 36, 32),
    p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const f = p.getX(i) / w,
      t = 0.5 - p.getY(i),
      along = t * (run + drop),
      hang = Math.max(0, along - run);
    const fold = (Math.sin(f * 29 + t) * 0.021 + Math.cos(f * 47 - t * 2) * 0.012) * (1 + t);
    p.setXYZ(
      i,
      x + f * w + 0.019 * Math.sin(8 * t),
      y - hang + Math.abs(fold) * 0.5 + t * t * f * 0.17,
      z + Math.min(run, along) + (hang > 0 ? fold + 0.048 : 0),
    );
  }
  geo.computeVertexNormals();
  b.add(new T.Mesh(geo, material));
}
let soft;
export function contact(b, x, y, z, w, d) {
  if (!soft) {
    const tile = canvas(128, 128),
      c = tile.getContext('2d'),
      g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, '#100c09c2');
    g.addColorStop(0.51, '#100c0970');
    g.addColorStop(1, '#100c0900');
    c.fillStyle = g;
    c.fillRect(0, 0, 128, 128);
    const map = new T.CanvasTexture(tile);
    map.wrapS = map.wrapT = T.RepeatWrapping;
    map.colorSpace = T.SRGBColorSpace;
    soft = new T.MeshStandardMaterial({ map, transparent: true, depthWrite: false, roughness: 1 });
  }
  b.panel(soft, [x, y + 0.002, z], w, d, { rotation: [-90, 0, 0], shadow: false });
}
