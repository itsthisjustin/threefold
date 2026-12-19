import * as THREE from 'three';
import { canvas } from 'threefold/authoring';

// Place painted layers in screen coordinates while keeping their depth in the scene.
export function artwork(width, height, draw, { cutout = false, transparent = false } = {}) {
  const surface = canvas(width, height);
  draw(surface.getContext('2d'));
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

export function layer(b, view, depth, material) {
  const height = 2 * depth * Math.tan(THREE.MathUtils.degToRad(view.fov / 2));
  const camera = new THREE.PerspectiveCamera(view.fov);
  camera.position.fromArray(view.eye);
  camera.lookAt(...view.target);
  const center = camera.localToWorld(new THREE.Vector3(0, 0, -depth));
  b.panel(material, center.toArray(), (height * 16) / 9, height, { shadow: false }).quaternion.copy(
    camera.quaternion,
  );
}

// Expand texels before upload so mip filtering preserves the pixel grid.
export function pixelArt(draw, { cutout = false, transparent = false } = {}) {
  const source = canvas(640, 360);
  const g = source.getContext('2d');
  function box(x, y, w, h, c) {
    g.fillStyle = c;
    g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  }
  function poly(c, ...points) {
    g.fillStyle = c;
    g.beginPath();
    for (let i = 0; i < points.length; i += 2) g.lineTo(points[i], points[i + 1]);
    g.closePath();
    g.fill();
  }
  function glow(x, y, r, c) {
    const light = g.createRadialGradient(x, y, 0, x, y, r);
    light.addColorStop(0, c);
    light.addColorStop(1, c + '00');
    g.save();
    g.globalCompositeOperation = 'lighter';
    box(x - r, y - r, r * 2, r * 2, light);
    g.restore();
  }
  draw(g, box, poly, glow);
  return artwork(
    1280,
    720,
    (ctx) => {
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(source, 0, 0, 1280, 720);
    },
    { cutout, transparent },
  );
}

// The playable starters share a camera-facing controls strip and end cards.
export function gameHud(b, view, depth, controls) {
  for (const [id, text, y] of [
    ['controls', controls, 335],
    ['won', 'CLEARED    /    F to restart', 164],
    ['lost', 'TRY AGAIN    /    F to restart', 164],
  ]) {
    b.moving(id, [0, 0, 0], {}, () =>
      layer(
        b,
        view,
        depth,
        artwork(
          1280,
          720,
          (g) => {
            g.scale(2, 2);
            g.font = 'bold 12px sans-serif';
            const width = g.measureText(text).width + 36;
            g.fillStyle = '#151325';
            g.beginPath();
            g.roundRect(320 - width / 2, y, width, 23, 10);
            g.fill();
            g.textAlign = 'center';
            g.fillStyle = '#fff5d5';
            g.fillText(text, 320, y + 16);
          },
          { cutout: true },
        ),
      ),
    );
  }
}
