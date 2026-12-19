import * as THREE from 'three';
import { canvas, meta, rng } from 'threefold/authoring';

// A periodic value field at several scales keeps the painted surfaces
// continuous across metre boundaries, including at oblique viewing angles.
function field(r, size) {
  const values = Array.from({ length: size * size }, () => r.range(-1, 1));
  function at(x, y) {
    return values[(y % size) * size + (x % size)];
  }
  function smooth(t) {
    return t * t * (3 - 2 * t);
  }
  return (u, v) => {
    const x = u * size,
      y = v * size,
      i = Math.floor(x),
      j = Math.floor(y);
    const a = smooth(x - i),
      b = smooth(y - j);
    return (
      (1 - b) * ((1 - a) * at(i, j) + a * at(i + 1, j)) + b * ((1 - a) * at(i, j + 1) + a * at(i + 1, j + 1))
    );
  };
}

export function finishes() {
  const r = rng(492),
    cloud = field(r, 5),
    mottling = field(r, 29),
    fine = field(r, 107);
  const materials = new Map();
  function paint(id, roughness, shade, uv = 'world') {
    const size = 512;
    const surface = canvas(size, size),
      ctx = surface.getContext('2d');
    const image = ctx.createImageData(size, size);
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const u = x / size,
          v = y / size;
        const value = shade(u, v, cloud(u, v), mottling(u, v), fine(u, v), r.range(-1, 1));
        const i = (y * size + x) * 4;
        image.data[i] = image.data[i + 1] = image.data[i + 2] = value;
        image.data[i + 3] = 255;
      }
    ctx.putImageData(image, 0, 0);
    const map = new THREE.CanvasTexture(surface);
    map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    const material = new THREE.MeshStandardMaterial({ map, color: id, roughness });
    meta(material, { uv });
    materials.set(id, material);
  }
  // Lime plaster, enamel, acoustic fibreboard and worn linoleum.
  paint(0xbfb3a1, 0.95, (u, v, a, b, c, n) => 240 + 7 * a + 4 * b + 3 * c + 4 * n);
  paint(0x536469, 0.55, (u, v, a, b, c, n) => 233 + 6 * a + 3 * b + 3 * n);
  paint(
    0xd3cabc,
    0.97,
    (u, v, a, b, c, n) => 235 + 5 * a + 4 * b + 7 * c + 7 * n - (n > 0.94 && c > 0 ? 55 : 0),
  );
  paint(0x998f82, 0.78, (u, v, a, b, c, n) => {
    const joint = Math.min(Math.abs(u - 0.5), Math.abs(v - 0.5), u, v, 1 - u, 1 - v);
    return 203 + 9 * a + 8 * b + 10 * c + 14 * n - (joint < 0.002 ? 50 : 0);
  });
  paint(0xb7ac97, 0.67, (u, v, a, b, c, n) => 226 + 4 * a + 4 * b + 7 * n);
  paint(0x967568, 0.69, (u, v, a, b, c, n) => {
    // The bench runs along world Z. Project across the full width so
    // adjacent boards do not repeat the same knot pattern.
    const grain = u + 0.015 * a + 0.002 * b;
    const ring = Math.sin(2 * Math.PI * grain * 26);
    const fibers = Math.sin(2 * Math.PI * grain * 83);
    return 218 + 12 * a + 7 * b + 6 * n + 6 * ring + 4 * fibers - 21 * Math.pow(ring, 12);
  });
  return materials;
}

export function interior(b, mat) {
  const iron = mat(0x303d42),
    trim = mat(0x697275),
    seam = mat(0x34383a);
  b.floor(mat(0x998f82), [-4, 7.9, 0.5, 14], 0, 0.12);
  // Local +Z faces into the room on each wall.
  for (const [x, z, length, yaw] of [
    [-4, 10.95, 6.1, 90],
    [0.5, 10.95, 6.1, -90],
    [-1.75, 7.9, 4.34, 0],
    [-1.75, 14, 4.34, 180],
  ]) {
    b.at([x, 0, z], yaw, () => {
      b.box(mat(0x536469), [0, 0.7, 0], length, 1.4, 0.16);
      if (yaw === 180) {
        // Leave the glass clear, with a real reveal and a view into the yard.
        b.box(mat(0xbfb3a1), [0,2.92,0],length,.56,.16);
        for (const side of [-1,1])
          b.box(mat(0xbfb3a1), [side*(length+3)/4,2.02,0],(length-3)/2,1.24,.16);
      } else b.box(mat(0xbfb3a1), [0, 2.3, 0], length, 1.8, 0.16);
      b.solid([length, 3.2, 0.16], [0, 1.6, 0]);
      const span = length - (Math.abs(yaw) === 90 ? 0.16 : 0);
      b.box(iron, [0, 0.063, 0.09], span, 0.126, 0.024, { bevel: 0.004 });
      b.box(iron, [0, 1.4, 0.081], span, 0.041, 0.014, { bevel: 0.003 });
      b.box(trim, [0, 1.416, 0.089], span, 0.006, 0.005);
      b.box(iron, [0, 3.105, 0.11], span, 0.103, 0.076);
      for (let i = 1; i < 6; i++) {
        const u = span * (i / 6 - 0.5);
        b.box(iron, [u, 0.75, 0.081], 0.009, 1.25, 0.004);
        for (const y of [0.18, 1.32]) b.rod(trim, [u, y, 0.083], [u, y, 0.086], 0.006, { segments: 8 });
      }
      for (const y of [2.81, 2.89]) b.rod(trim, [-span / 2, y, 0.114], [span / 2, y, 0.114], 0.018);
      for (let i = -2; i <= 2; i++)
        b.box(iron, [(i * span) / 5, 2.85, 0.108], 0.031, 0.165, 0.061, { bevel: 0.004 });
    });
  }
  // Recess two fluorescent fixtures and a return grille in a suspended grid.
  b.box(seam, [-1.75, 3.215, 10.95], 4.5, 0.07, 6.1);
  const dx = 4.34 / 7,
    dz = 5.94 / 10;
  const tube = new THREE.MeshStandardMaterial({ color: 0xfff0cb, emissive: 0xffe1a3, emissiveIntensity: 2 });
  for (let i = 0; i < 7; i++)
    for (let j = 0; j < 10; j++) {
      const x = -1.75 + (i - 3) * dx,
        z = 10.95 + (j - 4.5) * dz;
      if (i === 4 && (j === 2 || j === 6)) {
        b.box(iron, [x, 3.131, z], dx - 0.012, 0.048, dz - 0.012);
        b.box(mat(0xb3ad97), [x, 3.1, z], 0.52, 0.019, 0.51);
        for (const u of [-0.13, 0, 0.13]) {
          b.rod(tube, [x + u, 3.066, z - 0.226], [x + u, 3.066, z + 0.226], 0.021);
          for (const side of [-1, 1]) b.box(trim, [x + u, 3.071, z + side * 0.231], 0.06, 0.043, 0.03);
        }
        for (let k = -3; k <= 3; k++) b.box(trim, [x, 3.039, z + k * 0.063], 0.5, 0.015, 0.006);
        b.light([x, 2.96, z], 0xffebd1, 2.35, 4.8);
      } else if (i === 2 && j === 4) {
        b.box(iron, [x, 3.132, z], dx - 0.012, 0.06, dz - 0.012);
        for (let k = -10; k <= 10; k++)
          b.box(trim, [x, 3.094, z + k * 0.024], 0.52, 0.016, 0.01, { rotation: [-30, 0, 0] });
      } else {
        b.box(mat(0xd3cabc), [x, 3.142, z], dx - 0.01, 0.052, dz - 0.01, { bevel: 0.002 });
      }
    }
}
