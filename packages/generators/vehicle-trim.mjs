import { skin, transfer, mix } from './vehicle-body.mjs';
import * as THREE from 'three';
import { rng } from 'threefold/authoring';
import { fractureMesh } from './fracture-mesh.mjs';

function wheels(b, p, m, full, { W }) {
  const r = p.radius,
    w = p.body === 'pickup' ? 0.246 : 0.206;
  const steps = full ? 32 : 20;
  const tyre = [
    [-w, 0.69],
    [-w, 0.848],
    [-w + 0.035, 0.981],
    [-w + 0.053, 1],
    [-0.043, 1],
    [-0.019, 0.984],
    [0.002, 0.873],
    [0.006, 0.773],
    [0, 0.657],
  ];
  for (const [i, z] of p.axles.entries())
    for (const s of [-1, 1]) {
      const puncture = i * 2 + Number(s > 0) === p.flat,
        h = puncture ? r * 0.78 : r,
        x = W - 0.024;
      b.group(puncture ? 'Flat tyre' : 'Wheel', () => {
        const ring = (name, mat, profile) => {
          skin(
            b,
            name,
            mat,
            steps,
            profile.map((_, i) => i),
            (t, row) => {
              const [u, k] = profile[row];
              const angle = t * Math.PI * 2,
                sin = Math.sin(angle),
                cos = Math.cos(angle);
              const y = h + r * k * cos,
                bulge = puncture ? Math.max(0, 0.075 - y) * 0.33 * Math.sign(u + w / 2) : 0;
              return [s * (x + u + bulge), Math.max(0, y), z + r * k * sin];
            },
            s < 0,
            (t, row) => [t, row / (profile.length - 1)],
          );
        };
        ring('Tyre', m.rubber, tyre);
        ring('Rolled rim', m.metal, [
          [0, 0.686],
          [0.012, 0.674],
          [0.012, 0.62],
          [-0.021, 0.58],
          [-0.028, 0.498],
          [-0.002, 0.411],
          [0.006, 0.27],
        ]);
        const axle = (mat, a, h1, z1, depth, radius, segments = 8) =>
          b.rod(mat, [s * (x + a), h1, z1], [s * (x + a + depth), h1, z1], radius, { segments });
        axle(m.dark, -w + 0.033, h, z, w - 0.073, r * 0.678, steps);
        axle(m.steel, -0.043, h, z, 0.056, r * 0.291, steps);
        axle(m.dark, 0.013, h, z, 0.008, r * 0.174, 14);
        if (full) {
          ring('Rim protector', m.seal, [
            [0.004, 0.736],
            [0.009, 0.724],
            [0.005, 0.709],
          ]);
          for (const u of [-0.068, -0.113, -0.154])
            ring('Tread', m.seal, [
              [u - 0.005, 1.002],
              [u + 0.005, 1.002],
            ]);
        }
        for (let k = 0; k < p.rimHoles; k++) {
          const a = (k * 2 * Math.PI) / p.rimHoles,
            dx = r * Math.cos(a),
            dy = r * Math.sin(a);
          axle(m.seal, -0.029, h + 0.485 * dy, z + 0.485 * dx, 0.026, r * 0.068, full ? 10 : 6);
          if (full && !(k % 2)) axle(m.metal, 0.013, h + 0.227 * dy, z + 0.227 * dx, 0.01, r * 0.039, 6);
        }
      });
    }
}

function cab(b, p, m, full, { W, flank, split }) {
  const { height: H, belt: B, base } = p;
  const van = p.body === 'van',
    truck = p.body === 'pickup';
  const a = mix(base[0], base[1], split),
    seat = truck ? -0.083 : a + 0.172;
  const box = (material, x, y, z, w, h, d, bevel = 0) =>
    b.box(material, [x, y, z], w, h, d, { bevel: full ? bevel : 0 });
  box(m.seal, 0, B + 0.061, base[1] - 0.285, 2 * W - 0.226, 0.157, 0.321, 0.04);
  box(m.dark, 0, B + 0.114, base[1] - 0.313, 2 * W - 0.252, 0.083, 0.316, 0.032);
  if (van) box(m.dark, 0, (H + B) / 2 - 0.029, a - 0.071, p.width - 0.298, H - B - 0.09, 0.046);
  if (!van && !truck) box(m.cloth, 0, B + 0.059, base[0] + 0.386, W * 1.47, 0.218, 0.228, 0.052);
  for (const s of [-1, 1]) {
    const x = W * 0.496 * s;
    box(m.cloth, x, B + 0.029, seat, 0.455, 0.319, 0.139, 0.048).rotation.x = -0.155;
    const head = B + (H - B) * 0.42;
    box(m.dark, x, head, seat - 0.045, 0.29, 0.178, 0.158, 0.049);
    if (full)
      for (const d of [-0.067, 0.067])
        box(m.metal, x + d, (head + B) / 2, seat - 0.03, 0.012, head - B, 0.011);
    const y = B + (H - B) * 0.211,
      z = base[1] - 0.283,
      wing = W + 0.122;
    b.rod(m.dark, flank(s, 0.916, 0.087), [s * wing, y - 0.048, z], 0.022, { segments: 8 });
    box(m.dark, wing * s, y, z, 0.184, van ? 0.235 : 0.14, 0.126, 0.037);
    box(m.steel, wing * s, y, z - 0.065, 0.159, van ? 0.199 : 0.114, 0.012, 0.005);
  }
  const x = -W * 0.5,
    z = base[1] - 0.549;
  b.loop(m.seal, [x, B + 0.138, z], 0.173, 0.019, { rotation: [-21, 0, 0], sides: 6, segments: 20 });
  box(m.dark, x, B + 0.139, z, 0.305, 0.043, 0.034);
  b.rod(m.seal, [x, B + 0.124, z], [x, B + 0.044, z + 0.156], 0.044);
  box(m.seal, 0, H - 0.182, p.top[1] - 0.095, 0.277, 0.081, 0.038, 0.012);
  box(m.seal, 0, H - 0.113, p.top[1] - 0.084, 0.027, 0.088, 0.031);
}

function doors(b, p, m, full, { W, end, split, UV, line, side, flank, patch, sill }) {
  const { belt: B, base } = p,
    van = p.body === 'van',
    truck = p.body === 'pickup';
  const cut = mix(...base, split);
  for (const s of [-1, 1]) {
    const flip = s > 0;
    const at = (z, y, d) => side(s, z, y, d);
    const panel = (name, mat, x, X, y, Y, d, tex, cols) =>
      patch(name, mat, at, flip, x, X, y, Y, d, tex, cols ?? (full ? 22 : 15), 3);
    if (p.livery !== 'plain') {
      panel('Belt stripe', m.stripe, -end + 0.122, end - 0.098, B - 0.21, B - 0.118, 0.012, undefined, 48);
      panel('Coach line', m.gold, -end + 0.135, end - 0.104, B - 0.247, B - 0.226, 0.012, undefined, 48);
    }
    const left = van ? -0.018 : truck ? -0.04 : -0.067,
      right = 0.068;
    const a = p.axles[0] + p.radius + 0.107,
      c = p.axles[1] - p.radius - 0.107;
    panel('Sill', m.dark, a, c, sill + 0.035, sill + 0.101, 0.006, undefined, 15);
    for (const [z, Z] of [
      [-end + 0.113, a - p.radius * 2 - 0.204],
      [a, c],
      [c + p.radius * 2 + 0.204, end - 0.119],
    ]) {
      if (Z <= z) continue;
      panel('Impact strip', m.dark, z, Z, sill + 0.138, sill + 0.211, 0.009, undefined, 10);
      panel('Insert', m.steel, z, Z, sill + 0.186, sill + 0.199, 0.015, undefined, 10);
    }
    // Door reveals follow the curved skin down to the sill.
    for (const u of van ? [0.072, split - 0.022, split] : truck ? [0.036] : [split]) {
      const z = mix(...base, u),
        low = z < a ? p.radius * 2 + 0.102 : sill + 0.199;
      panel('Door seam', m.seal, z - 0.005, z + 0.005, low, B, 0.016, undefined, 1);
      patch(
        'Door seam',
        m.seal,
        (v, y, d) => flank(s, v, y, d),
        flip,
        u - 0.0019,
        u + 0.0019,
        0,
        1,
        0.018,
        undefined,
        1,
        10,
      );
    }
    const bottom = (z, tail) => {
      skin(
        b,
        'Door seam',
        m.seal,
        12,
        1,
        (u, v) => {
          const y = tail ? sill + 0.21 + u * (B - sill - 0.21) : B - u * (B - 2 * p.radius - 0.093);
          return at(z - (tail ? 0.27 * (1 - (1 - u) ** 2) : 0.013 * u) + v * 0.011, y, 0.015);
        },
        tail ? flip : !flip,
      );
    };
    bottom(base[1] - 0.072, false);
    if (!van && !truck) bottom(a + 0.059, true);
    const puts = van
      ? [cut - 0.214, cut + 0.144]
      : truck
        ? [cut + 0.179]
        : [cut + 0.142, Math.max(base[0] + 0.403, a - 0.192)];
    for (const z of puts) {
      const y = B - 0.061,
        [x] = at(z, y, 0.012);
      b.box(m.seal, [x, y, z], 0.036, 0.058, 0.184, { bevel: full ? 0.016 : 0 });
      b.box(m.steel, [x + s * 0.018, y + 0.009, z], 0.021, 0.018, 0.137, { bevel: 0.004 });
    }
    if (p.livery === 'service' && !van) {
      const start = cut + 0.068,
        stop = Math.min(c - 0.009, cut + 0.898);
      panel(
        'Service mark',
        m.print,
        start,
        stop,
        B - 0.467,
        B - 0.278,
        0.015,
        transfer(flip ? 1020 : 4, 4, flip ? -1016 : 1016, 222),
        7,
      );
    }
    if (full) {
      b.box(m.amber, at(c - 0.127, B - 0.232, 0.017), 0.036, 0.046, 0.092, { bevel: 0.011 });
      if (!van)
        panel('Fuel door', m.steel, -end + 0.287, -end + 0.425, B - 0.185, B - 0.046, 0.004, undefined, 5);
    }
  }
}

function crackedLens(b, p, m, x, y, z, width, full) {
  const random = rng(p.seed).child('headlight');
  const glass = new THREE.Mesh(new THREE.BoxGeometry(width, 0.169, 0.009), m.lamp);
  glass.name = 'Broken headlamp';
  const damage = fractureMesh(glass, {
    mode: 'pane',
    seed: p.seed,
    pieces: full ? 14 : 9,
    impact: [0, 0, 0],
    radius: width * 0.36,
  });
  // Leave the outer sections caught in the rubber seal. The rest of the
  // lens scatters onto the road beyond the bumper, with cut faces exposed.
  const byDistance = [...damage.children].sort((a, b) => a.position.lengthSq() - b.position.lengthSq());
  for (const [i, part] of byDistance.entries()) {
    part.scale.setScalar(0.92);
    if (i < Math.ceil(byDistance.length * 0.44)) {
      part.name = 'Fallen lens fragment';
      part.position.set(x + random.range(-0.234, 0.234), 0.006, z + 0.11 + 0.086 * i);
      part.rotation.set(-Math.PI / 2, 0, random.range(-Math.PI, Math.PI));
    } else {
      part.name = 'Headlamp rim fragment';
      part.position.add(new THREE.Vector3(x, y, z));
      part.rotation.y = random.range(-0.09, 0.09);
    }
  }
  b.add(damage);
}

function ends(b, p, m, full, { W, end, line, sill, UV }) {
  const van = p.body === 'van',
    truck = p.body === 'pickup',
    H = line(end),
    y = H - 0.146;
  const box = (mat, x, h, z, w, dy, d, bevel = 0) => b.box(mat, [x, h, z], w, dy, d, { bevel });
  function label(s, h, w, height, uv, gap) {
    skin(
      b,
      'Registration',
      m.print,
      1,
      1,
      (u, v) => [s * w * (u - 0.5), h + (v - 0.5) * height, s * (end + gap)],
      false,
      uv,
    );
  }
  for (const s of [-1, 1]) {
    const h = sill + 0.116;
    box(m.dark, 0, h, s * (end + 0.002), p.width - 0.055, 0.195, 0.18, 0.052);
    box(m.seal, 0, h + 0.051, s * (end + 0.013), p.width - 0.091, 0.065, 0.162, 0.031);
    box(m.steel, 0, h - 0.053, s * (end + 0.082), p.width - 0.211, 0.021, 0.017);
    for (const d of [-1, 1]) {
      box(m.dark, d * (W - 0.067), h, s * (end - 0.164), 0.124, 0.169, 0.399, 0.045);
      box(m.seal, d * 0.388, h, s * (end + 0.062), 0.104, 0.183, 0.062, 0.016);
    }
    const regY = s < 0 ? p.belt - 0.298 : h;
    box(m.seal, 0, regY, s * (end + (s < 0 ? 0.017 : 0.094)), 0.503, 0.144, 0.014, 0.006);
    label(s, regY, 0.482, 0.124, transfer(4 + (s < 0 ? 512 : 0), 234, 504, 126), s < 0 ? 0.026 : 0.103);
    if (s > 0) continue;
    box(m.dark, 0, regY + 0.113, -end - 0.027, 0.228, 0.059, 0.052, 0.011);
    if (van) {
      box(m.seal, 0, (h + p.belt) / 2, -end - 0.006, 0.012, p.belt - h, 0.01);
      for (const x of [-0.58, 0.58])
        for (const y of [0.593, 1.095, 1.834]) {
          box(m.dark, x, y, -end - 0.017, 0.077, 0.09, 0.03, 0.007);
          b.rod(m.steel, [x, y - 0.057, -end - 0.035], [x, y + 0.057, -end - 0.035], 0.017);
        }
    }
    if (p.livery === 'service') {
      for (const t of [-1, 1])
        skin(
          b,
          'Chevron',
          m.print,
          1,
          1,
          (u, v) => [t * (0.018 + u * 0.677), h + 0.129 + v * 0.099, -end - 0.011],
          t > 0,
          transfer(6, 368, 1012, 140),
        );
    }
  }
  const mouth = (W - 0.16) * (truck ? 0.58 : p.body === 'hatch' ? 0.49 : 0.547),
    lamp = (W - 0.106 - mouth) / 2;
  box(m.dark, 0, y, end + 0.006, 2 * mouth + 0.023, 0.27, 0.041, 0.017);
  box(m.seal, 0, y, end + 0.029, 2 * mouth - 0.024, 0.237, 0.026, 0.013);
  if (truck || p.body === 'estate') {
    for (let i = -8; i <= 8; i++)
      box(truck ? m.steel : m.metal, i * mouth * 0.11, y, end + 0.047, truck ? 0.026 : 0.012, 0.215, 0.024);
  } else {
    const count = p.body === 'hatch' ? 1 : 2;
    for (let i = -count; i <= count; i++)
      box(
        i === 0 ? m.metal : m.steel,
        0,
        y + (i * 0.087) / count,
        end + 0.047,
        2 * mouth - 0.031,
        0.013,
        0.024,
      );
  }
  const air = (y - 0.135 + sill + 0.221) / 2;
  box(
    m.rubber,
    0,
    air,
    end + 0.008,
    1.121,
    Math.min(0.128, Math.max(0.035, y - 0.16 - sill - 0.24)),
    0.027,
    0.01,
  );
  for (const [radius, d, mat] of [
    [0.071, 0.059, m.metal],
    [0.057, 0.064, m.dark],
    [0.031, 0.067, m.gold],
  ])
    b.rod(mat, [0, y, end + d - 0.007], [0, y, end + d], radius, { segments: full ? 20 : 10 });
  for (const s of [-1, 1]) {
    const x = s * (mouth + lamp);
    box(m.seal, x, y, end - 0.007, 2 * lamp, 0.235, 0.098, 0.029);
    if (s !== p.brokenLight) {
      if (p.lamps === 'round') {
        for (const k of [-1, 1]) {
          const X = x + k * lamp * 0.474 - s * 0.016;
          for (const [offset, color, r] of [
            [0.055, m.metal, 0.081],
            [0.061, m.lamp, 0.068],
          ]) {
            b.rod(color, [X, y, end + 0.038], [X, y, end + offset], r, { segments: full ? 20 : 12 });
          }
        }
      } else {
        box(m.steel, x - 0.031 * s, y, end + 0.039, 2 * lamp - 0.066, 0.203, 0.032, 0.012);
        box(m.lamp, x - 0.031 * s, y, end + 0.058, 2 * lamp - 0.087, 0.169, 0.02, 0.009);
      }
      box(m.amber, x + s * (lamp - 0.043), y, end + 0.026, 0.061, 0.189, 0.058, 0.012);
    } else {
      box(m.rubber, x, y, end + 0.045, 2 * lamp - 0.044, 0.184, 0.012);
      crackedLens(b, p, m, x, y, end + 0.076, 2 * lamp - 0.06, full);
      b.rod(m.steel, [x, y, end + 0.05], [x, y, end + 0.072], 0.039, { segments: 8 });
      b.wire(
        m.seal,
        [
          [x, y, end + 0.063],
          [x + 0.061, y - 0.062, end + 0.078],
          [x + 0.08, y - 0.235, end + 0.048],
        ],
        0.006,
        { sides: 5, segments: 5 },
      );
    }
    const a = s * (W - 0.229),
      bY = p.belt - 0.179;
    box(m.seal, a, bY, -end - 0.012, 0.169, 0.364, 0.067, 0.024);
    box(m.stop, a, bY - 0.06, -end - 0.052, 0.139, 0.19, 0.028, 0.008);
    box(m.amber, a, bY + 0.111, -end - 0.052, 0.139, 0.064, 0.028, 0.008);
    box(m.lamp, a, bY + 0.059, -end - 0.052, 0.139, 0.029, 0.028);
    if (full) {
      box(m.lamp, s * 0.613, sill + 0.118, end + 0.094, 0.181, 0.063, 0.013, 0.005);
      box(m.stop, s * 0.613, sill + 0.118, -end - 0.094, 0.181, 0.051, 0.013, 0.005);
    }
  }
}

function load(b, p, m, full, { W }) {
  const truck = p.body === 'pickup',
    van = p.body === 'van',
    ladder = p.cargo === 'ladder';
  if (p.cargo === 'empty') return;
  const a = truck ? -1.944 : p.top[0] + 0.169,
    c = truck ? 0.506 : p.top[1] - 0.191;
  const z = (a + c) / 2,
    w = W - 0.21,
    y = truck && !ladder ? p.belt - 0.39 : p.height + 0.114;
  const box = (mat, x, h, Z, width, height, depth, bevel = 0) =>
    b.box(mat, [x, h, Z], width, height, depth, { bevel: full ? bevel : 0 });
  if (!truck || ladder)
    for (const position of [a, c]) {
      for (const s of [-1, 1]) {
        const foot = truck && position < 0 ? p.belt : p.height - 0.062;
        box(m.dark, s * w, (foot + y) / 2, position, 0.073, y - foot, 0.113, 0.012);
        box(m.seal, s * w, foot + 0.076, position, 0.11, 0.069, 0.176, 0.01);
      }
      box(m.steel, 0, y - 0.026, position, w * 2 + 0.148, 0.052, 0.072, 0.011);
    }
  if (ladder) {
    const length = van ? 3.26 : truck ? 3.23 : Math.min(p.length * 0.75, 2.82);
    b.group('Extension ladder', () => {
      for (const s of [-1, 1])
        for (const j of [0, 1]) {
          box(
            m.gold,
            s * (0.327 - j * 0.039),
            y + 0.045 + j * 0.078,
            z - 0.077 + j * 0.24,
            0.037,
            0.078,
            length,
            0.008,
          );
          for (const t of [-1, 1])
            box(
              m.dark,
              s * (0.327 - j * 0.039),
              y + 0.045 + j * 0.078,
              z - 0.077 + j * 0.24 + (t * length) / 2,
              0.043,
              0.086,
              0.051,
            );
        }
      const count = Math.round(length / 0.273);
      for (let j = 0; j <= count; j++)
        box(
          m.metal,
          0,
          y + 0.088,
          z + mix(-length * 0.5 + 0.167, length * 0.5 - 0.072, j / count),
          0.652,
          0.034,
          0.045,
        );
      for (const position of [a, c]) {
        box(m.seal, 0, y + 0.176, position, 0.749, 0.021, 0.063);
        for (const s of [-1, 1]) box(m.seal, s * 0.366, y + 0.09, position, 0.025, 0.206, 0.063);
        box(m.metal, 0.172, y + 0.194, position, 0.074, 0.025, 0.083);
      }
    });
  } else {
    const center = truck ? -1.522 : z;
    if (!truck) {
      box(m.dark, 0, y, center, 1.285, 0.025, c - a + 0.381);
      for (const s of [-1, 1]) box(m.metal, s * 0.596, y + 0.059, center, 0.036, 0.101, c - a + 0.381, 0.008);
    }
    for (const s of [-1, 1]) {
      const x = s * 0.267,
        h = s < 0 ? 0.319 : 0.442,
        d = truck ? 1.24 : Math.min(c - a + 0.261, 1.257);
      box(s > 0 ? m.luggage : m.tan, x, y + 0.018 + h / 2, center, 0.506, h, d, 0.047);
      for (const k of [-1, 1])
        box(m.dark, x, y + 0.025 + h / 2, center + k * d * 0.322, 0.517, h + 0.019, 0.047, 0.017);
      box(m.seal, x, y + h * 0.56, center + d / 2, 0.171, 0.046, 0.047, 0.013);
    }
  }
}
export function fitOut(b, p, m, full, body) {
  for (const part of [wheels, cab, doors, ends, load]) part(b, p, m, full, body);
}
