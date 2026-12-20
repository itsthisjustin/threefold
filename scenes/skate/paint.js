import * as THREE from 'three';
import { artwork } from 'threefold/generators/paint';

// Hand-painted lane details use ordinary lit materials. Holes in the paint
// show the concrete through them, and cast shadows cross both surfaces.
function stencil(r, w, h, draw) {
  const { map } = artwork(
    w,
    h,
    (g) => {
      draw(g, w, h);
      g.globalCompositeOperation = 'destination-out';
      g.fillStyle = 'black';
      for (let i = 0; i < (w * h) / 90; i++) {
        g.fillRect(r.int(0, w), r.int(0, h), r.int(1, 6), r.int(1, 3));
      }
      g.lineWidth = 2;
      g.strokeStyle = '#000';
      for (let i = 0; i < 22; i++) {
        const x = r.int(0, w),
          y = r.int(0, h);
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + 18, y - r.int(20, 140));
        g.stroke();
      }
    },
    { cutout: true }
  );
  return new THREE.MeshStandardMaterial({ map, alphaTest: 0.45, roughness: 0.65 });
}

const clay = '#e8552c',
  ink = '#2a3049',
  sky = '#37919d',
  paper = '#f7d4a2';

function roundel(g) {
  g.translate(512, 512);
  function circle(radius, size, color, from = 0, to = 2 * Math.PI) {
    g.beginPath();
    g.arc(0, 0, radius, from, to);
    g.strokeStyle = color;
    g.lineWidth = size;
    g.stroke();
  }
  circle(482, 8, paper);
  circle(455, 21, paper);
  circle(455, 23, clay, -0.64, 0.64);
  circle(455, 23, clay, Math.PI - 0.64, Math.PI + 0.64);
  circle(398, 6, paper);
  for (let i = 0; i < 36; i++) {
    g.fillStyle = i % 3 === 0 ? ink : paper;
    g.fillRect(-4, 409, 8, 24);
    g.rotate(Math.PI / 18);
  }
  for (const side of [-1, 1]) {
    g.save();
    g.scale(side, 1);
    for (let i = 0; i < 3; i++) {
      g.fillStyle = i === 0 ? sky : paper;
      const x = 335 - 76 * i,
        y = 165 - 86 * i;
      g.beginPath();
      g.moveTo(12, 26 + 85 * i);
      g.lineTo(x, -y);
      g.lineTo(x - 52, 72 - y);
      g.lineTo(12, 88 + 85 * i);
      g.fill();
    }
    g.restore();
  }
}

export function markings(b, r, course) {
  const place = (mat, x, z, w, d) =>
    b.panel(mat, [x, 0.004, z], w, d, { rotation: [-90, 0, 0], shadow: false });
  const start = stencil(r, 1024, 1024, roundel);
  place(start, 0, 19.3, 4.6, 4.6);
  place(start, 0, -24.1, 3.2, 3.2);

  const ticks = stencil(r, 128, 512, (g, w, h) => {
    g.fillStyle = paper;
    for (let i = 0; i < h; i += 64) {
      g.fillRect(0, i, i % 256 === 0 ? w : w * 0.46, 12);
    }
    g.fillRect(0, 0, 8, h);
  });
  const flag = stencil(r, 512, 256, (g) => {
    for (let i = 0; i < 8; i++)
      for (let j = 0; j < 4; j++) {
        g.fillStyle = (i + j) % 2 === 0 ? ink : paper;
        g.fillRect(i * 64, j * 64, 64, 64);
      }
  });
  for (const { x, from, to, y } of course.rails) {
    if (y > 1) continue;
    for (const side of [-1, 1]) {
      const z = side === 1 ? to : from;
      place(flag, x, z + side * 0.33, 0.88, 0.32);
      b.at([x + side * 0.61, 0, (from + to) / 2], side === 1 ? 0 : 180, () =>
        place(ticks, 0, 0, 0.3, to - from)
      );
    }
  }
  const dash = stencil(r, 512, 1024, (g) => {
    g.fillStyle = sky;
    g.fillRect(0, 0, 512, 1024);
    g.fillStyle = ink;
    g.fillRect(0, 0, 32, 1024);
    g.fillRect(480, 0, 32, 1024);
    for (let i = 0; i < 10; i++) {
      g.fillStyle = i % 5 === 0 ? clay : paper;
      g.beginPath();
      g.moveTo(97, 80 + i * 94);
      g.lineTo(256, 16 + i * 94);
      g.lineTo(415, 80 + i * 94);
      g.lineTo(415, 118 + i * 94);
      g.lineTo(256, 54 + i * 94);
      g.lineTo(97, 118 + i * 94);
      g.fill();
    }
  });
  for (const side of [-1, 1]) {
    for (const z of [-16, 0, 16]) {
      b.at([side * 4.63, 0, z], side === 1 ? 180 : 0, () => place(dash, 0, 0, 0.69, 4.6));
    }
  }
  const number = [1, 2, 3].map((i) =>
    stencil(r, 384, 256, (g) => {
      g.fillStyle = ink;
      g.fillRect(0, 0, 384, 256);
      g.fillStyle = clay;
      g.fillRect(0, 0, 24, 256);
      g.fillStyle = paper;
      g.font = 'italic 900 224px sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('0' + i, 198, 132, 276);
    })
  );
  for (const side of [-1, 1])
    for (let i = 0; i < 3; i++) {
      b.at([(i - 1) * 9, 0, side * 23], side === 1 ? 0 : 180, () => place(number[i], 0, 0, 2.4, 1.52));
    }
}
