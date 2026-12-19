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

// Keep the HUD on the camera plane. Only the small progress marks change during play.
export function gameHud(b, view, depth, { title, count, controls, accent, ink, clear }) {
  const camera = new THREE.PerspectiveCamera(view.fov);
  camera.position.fromArray(view.eye);
  camera.lookAt(...view.target);
  const unit = (2 * depth * Math.tan(THREE.MathUtils.degToRad(view.fov / 2))) / 720;
  function card(id, x, y, w, h, paint, lift = 0) {
    const mat = artwork(w, h, paint, { cutout: true });
    const center = camera.localToWorld(new THREE.Vector3((x - 640) * unit, (360 - y) * unit, -depth + lift));
    const draw = () => b.panel(mat, center.toArray(), w * unit, h * unit, { shadow: false })
      .quaternion.copy(camera.quaternion);
    if (id) b.moving(id, [0, 0, 0], {}, draw);
    else draw();
  }
  function frame(g, w, h) {
    g.fillStyle = ink;
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(w, 0);
    g.lineTo(w, h - 12);
    g.lineTo(w - 12, h);
    g.lineTo(0, h);
    g.fill();
    g.fillStyle = accent;
    g.fillRect(0, 0, 5, h);
  }
  const spacing = 224 / count;
  card(null, 158, 63, 268, 78, g => {
    frame(g, 268, 78);
    g.font = 'bold 21px monospace';
    g.fillStyle = '#fff2d0';
    g.fillText(title, 22, 35);
    g.fillStyle = '#514856';
    for (let i = 0; i < count; i++) g.fillRect(22 + i * spacing, 50, spacing - 4, 10);
  });
  for (let i = 0; i < count; i++) {
    card('mark' + i, 44 + (i + 0.5) * spacing, 79, spacing - 4, 10, g => {
      g.fillStyle = accent;
      g.fillRect(0, 0, spacing - 4, 10);
    }, 0.005);
  }
  const width = controls.length * 178 + 18;
  card('controls', 640, 666, width, 54, g => {
    frame(g, width, 54);
    controls.forEach(([key, label], i) => {
      const x = 22 + i * 178;
      g.font = 'bold 17px monospace';
      const w = Math.ceil(g.measureText(key).width) + 18;
      g.fillStyle = accent;
      g.fillRect(x, 12, w, 30);
      g.fillStyle = ink;
      g.fillText(key, x + 9, 33);
      g.fillStyle = '#fff2d0';
      g.fillText(label, x + w + 12, 33);
    });
  });
  for (const id of ['won', 'lost']) {
    card(id, 640, 360, 408, 112, g => {
      frame(g, 408, 112);
      g.textAlign = 'center';
      g.fillStyle = accent;
      g.font = 'bold 32px monospace';
      g.fillText(id === 'won' ? clear : 'TRY AGAIN', 204, 49);
      g.fillStyle = '#fff2d0';
      g.font = 'bold 17px monospace';
      g.fillText('[ F ]  PLAY AGAIN', 204, 85);
    });
  }
}
