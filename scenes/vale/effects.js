import { canvas, rng } from 'threefold/authoring';
import { actorPanel } from 'threefold/generators/sprites';
import { pixelGrid, pixelMaterial } from 'threefold/generators/paint';

const grid = pixelGrid(8, 12, 128, 128);
const { sin, cos, floor, round, PI } = Math;
const tau = 2 * PI;
const ice = '#adfff7',
  gold = '#ffd674',
  fire = '#ff6638',
  red = '#b1234c';
const clips = {
  flame: { first: 0, count: 12 },
  banner: { first: 12, count: 12 },
  water: { first: 24, count: 12 },
  drift: { first: 36, count: 12 },
  step: { first: 48, count: 8 },
  hit: { first: 56, count: 8 },
  burst: { first: 64, count: 8 },
  slip: { first: 72, count: 8 },
  lamp: { first: 80, count: 8 },
  gust: { first: 88, count: 8 },
};

// Every pixel of a moving prop is authored at the same resolution as the
// masonry. The loops wrap with the material's motion, e.g. a pennant is
// pinned to the suspension cable while the torn hem catches the wind.
function atlas(seed, gap) {
  const source = canvas(grid.columns * grid.width, grid.rows * grid.height);
  const g = source.getContext('2d');
  for (const [name, clip] of Object.entries(clips)) {
    for (let frame = 0; frame < clip.count; frame++) {
      const index = frame + clip.first;
      const t = frame / clip.count,
        u = frame / (clip.count - 1),
        a = t * tau;
      // Reuse the same flecks in each frame of a cycle.
      const r = rng(seed).child(name);
      g.save();
      g.translate((index % 8) * 128 + 64, floor(index / 8) * 128 + 64);
      g.beginPath();
      g.rect(-63, -63, 126, 126);
      g.clip();
      function box(x, y, w, h, c) {
        g.fillStyle = c;
        g.fillRect(round(x), round(y), w, h);
      }
      if (name === 'flame') {
        for (let j = 0; j < 6; j++) {
          const x = r.int(-10, 9),
            phi = r.float() * tau,
            w = r.int(3, 7);
          const height = r.int(18, 33) + sin(a + phi) * 5 + cos(2 * a - phi) * 4;
          for (let i = 0; i < height; i++) {
            const frac = i / height,
              dx = (sin(i * 0.26 - a + phi) * 3 - 5) * frac;
            const width = Math.ceil((1 - frac) * w);
            box(x + dx - width, -i - 1, width * 2, 1, frac > 0.68 ? fire : frac > 0.25 ? '#ffa12c' : gold);
            if (frac < 0.42) box(x + dx - 1, -i - 1, width, 1, '#fff69b');
          }
        }
        for (let j = 0; j < 14; j++) {
          const k = (t + r.float()) % 1;
          box(r.int(-8, 9) - k * 10 + sin(k * 9 + j) * 3, -14 - 46 * k, 1, 2, k < 0.5 ? gold : fire);
        }
      }
      if (name === 'banner') {
        for (let y = 0; y < 118; y++) {
          const k = y / 118,
            fold = sin(k * 7 - a) * k;
          const offset = k * 7 + fold * 5;
          for (let x = 0; x < 32; x++) {
            const tail = x < 13 ? 106 - x * 1.35 : x < 22 ? 120 - (x - 13) * 2.8 : 94 + (x - 22) * 1.3;
            if (y > tail + sin(a + x * 0.3) * 2 * k) continue;
            const light = cos(x * 0.31 + fold * 0.8);
            const trim = x === 2 || x === 29 || y === 6 || y === 8;
            let dye = light < -0.55 ? '#551544' : light < 0.12 ? '#7e1543' : light < 0.78 ? '#9c1748' : red;
            if (trim) dye = '#ec4c44';
            if (Math.abs(x - 16) * 3 + Math.abs(y - 45) < 21) dye = x < 16 ? '#ff8253' : '#ff4451';
            if (Math.abs(x - 16) * 3 + Math.abs(y - 45) < 9) dye = '#78153a';
            box(x - 16 + offset, y - 60, 1, 1, dye);
          }
        }
      }
      if (name === 'water') {
        for (let n = 0; n < 92; n++) {
          const x = r.int(-gap / 2 + 3, gap / 2 - 4),
            y = r.int(-32, 32);
          const wave = sin(a + y * 0.5);
          const w = r.int(3, 14);
          const c = r.pick(['#325383', '#268da0', '#54b7bd', '#10294e', '#268da0']);
          const start = x + round(2 * wave);
          box(start, y, Math.min(w, Math.floor(gap / 2 - start)), 1, c);
        }
      }
      if (name === 'drift') {
        for (let n = 0; n < 14; n++) {
          const k = (r.float() + t) % 1,
            x = r.int(-43, 46) - k * 16 + sin(a + n) * 4;
          if (k < 0.08 || k > 0.94) continue;
          box(x, 49 - k * 101, k < 0.64 ? 2 : 1, r.int(1, 2), n % 3 === 0 ? ice : k > 0.5 ? fire : gold);
        }
      }
      if (name === 'lamp') {
        const shift = round(sin(a) * 2);
        box(-10, 11, 21, 4, '#1e1634');
        const height = 14 + round(sin(a) * 3 + cos(3 * a));
        for (let y = 1; y < height; y++) {
          const w = round(7 * (1 - y / height));
          box(shift - w, 11 - y, w * 2, 1, y < 6 ? gold : fire);
        }
        box(-1 + shift, 2, 3, 8, '#fff4a2');
      }
      if (name === 'step' || name === 'gust') {
        const left = name === 'gust';
        for (let i = 0; i < 16; i++) {
          const spread = r.range(0.25, 1);
          const x = (left ? -1 : i % 2 === 0 ? 1 : -1) * (4 + u * spread * (left ? 56 : 32));
          const y = -r.range(3, 13) * sin(Math.PI * u) - r.range(1, left ? 23 : 3);
          box(x, y, Math.ceil((1 - t) * (left ? 14 : 6)), t < 0.6 ? 2 : 1, i % 4 === 0 ? ice : '#56b5bc');
        }
      }
      if (name === 'hit' || name === 'burst') {
        const burst = name === 'burst';
        for (let i = 0; i < 26; i++) {
          const theta = r.float() * tau,
            speed = r.range(0.26, 1);
          const len = (1 - (1 - t) ** 2) * (burst ? 57 : 35) * speed;
          const streak = burst ? 1 : round((1 - t) ** 2 * 13);
          const c = burst ? r.pick([gold, red, fire, '#361d40']) : i % 2 ? gold : ice;
          const w = Math.ceil((1 - t) * (burst ? 4 : 2));
          for (let j = 0; j <= streak; j++)
            box((len + j) * cos(theta), (len + j) * sin(theta) + (burst ? 48 * t * t - t * 24 : 0), w, w, c);
        }
        if (t < 0.45) {
          const x = round((0.45 - t) * 68);
          box(-x, -1, 2 * x, 3, '#fff7b9');
          box(-1, -x, 3, 2 * x, '#fff9e6');
        }
      }
      if (name === 'slip') {
        for (let i = 0; i < 42; i++) {
          const x = r.int(-34, 8) - t * 27;
          const y = r.int(-12, 12);
          const w = round((1 - t) * r.int(11, 39));
          box(x, y, w, 1, i % 4 === 0 ? '#ffffff' : i % 3 === 0 ? '#53cbd2' : ice);
        }
      }
      g.restore();
    }
  }
  return pixelMaterial(source);
}

// Coordinates in the scene's pixel grid. A pin at a given depth gets
// the same perspective and parallax as the layer on which it was painted.
export function addEffects(b, unit, plan, seed = 73) {
  const surface = atlas(seed, plan.far - plan.edge);
  const props = { columns: grid.columns, rows: grid.rows, cell: grid.cell, clips, ambient: [] };
  function sprite(id, frame, x = 320, y = 180, depth = 11.9) {
    const pixel = (unit * depth) / 12;
    const pos = [(x - 320) * pixel, (180 - y) * pixel, 12 - depth];
    const node = b.moving(id, pos, {}, () => actorPanel(b, surface, pixel, frame, grid));
    node.userData.previewHidden = frame === clips.hit.first;
  }
  function loop(name, x, y, depth, speed, phase = 0) {
    const id = 'wind' + props.ambient.length;
    const clip = clips[name],
      first = clip.first + floor(phase * clip.count);
    sprite(id, first, x, y, depth);
    props.ambient.push({ id, name, first, speed, phase });
  }
  loop('flame', 82, 205, 12.03, 1.65);
  loop('flame', 550, plan.floor - 51, 12.03, 1.82, 0.43);
  loop('lamp', 173, 112, 14.97, 1.29);
  loop('lamp', 381, 119, 14.97, 1.2, 0.42);
  loop('water', (plan.edge + plan.far) / 2, 322, 14.97, 0.53);
  for (const x of [111, 455, 535])
    loop('banner', x + 16, 16 + 49 * Math.abs(sin(x / 105)) + 60, 18.97, 0.68 + 0.12 * cos(x), x / 720);
  for (let i = 0; i < 6; i++)
    loop('drift', 58 + i * 103, 213 + 46 * sin(i * 2), 11.68, 0.34 + 0.042 * i, i * 0.15);
  for (let i = 0; i < 8; i++) sprite('puff' + i, clips.hit.first);
  return props;
}
