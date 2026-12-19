import * as THREE from 'three';
import { canvas } from 'threefold/authoring';
import { atlasFrame } from 'threefold/stdlib/atlas';

// Paint an emissive material with identical color space and wrapping on both targets.
// Multiple rows form a vertical atlas. The callback paints in local tile
// coordinates and cannot spill into an adjacent frame.
export function artwork(width, height, draw, { cutout = false, transparent = false, rows = 1 } = {}) {
  if (!Number.isInteger(rows) || rows < 1) throw new Error('Artwork needs a positive integer row count');
  const surface = canvas(width, height * rows);
  const g = surface.getContext('2d');
  for (let row = 0; row < rows; row++) {
    g.save();
    g.translate(0, row * height);
    g.beginPath();
    g.rect(0, 0, width, height);
    g.clip();
    g.beginPath();
    draw(g, row);
    g.restore();
  }
  const map = new THREE.CanvasTexture(surface);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  return new THREE.MeshStandardMaterial({
    color: 0,
    metalness: 1,
    emissive: 0xffffff,
    emissiveMap: map,
    map: cutout || transparent ? map : null,
    alphaTest: cutout ? 0.5 : 0,
    transparent,
  });
}

// Face-button positions are independent of platform-specific button names.
// Use the same order as the standard browser gamepad (bottom, right, left, top).
export function faceButton(g, x, y, index, accent, muted) {
  [[0,12],[12,0],[-12,0],[0,-12]].forEach(([dx,dy], i) => {
    g.beginPath();
    g.arc(x+dx,y+dy,i===index ? 7 : 4.8,0,2*Math.PI);
    g.fillStyle = i===index ? accent : muted;
    g.fill();
  });
}

// Bake the initial tile into a new mesh once, then use setFrame at run time.
export function selectCell(panel, columns, rows, index = 0) {
  const tile = atlasFrame(columns, rows, index), uv = panel.geometry.attributes.uv;
  for (let i=0; i<uv.count; i++) uv.setXY(i, tile.u + uv.getX(i)*tile.scaleX, tile.v + uv.getY(i)*tile.scaleY);
  uv.needsUpdate = true;
  return panel;
}
