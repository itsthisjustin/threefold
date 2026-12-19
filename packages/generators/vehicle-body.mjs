import * as T from 'three';
import { meta } from 'threefold/authoring';

export const mix = (a, b, t) => a + (b - a) * t;
const clamp = (v) => Math.max(0, Math.min(1, v));
const steps = (n) => Array.from({ length: n + 1 }, (_, i) => i / n);
const sorted = (xs) => [...new Set(xs)].sort((a, b) => a - b);
export const transfer = (x, y, w, h) => (u, v) => [(x + u * w) / 1024, 1 - (y + (1 - v) * h) / 512];

// A ruled patch. Supplying stations instead of a subdivision count lets
// adjacent panels share their exact boundaries, including the wheel arches.
export function skin(b, name, material, columns, rows, point, flip = false, tex = (u, v) => [u, v]) {
  const us = Array.isArray(columns) ? columns : steps(columns),
    vs = Array.isArray(rows) ? rows : steps(rows);
  const positions = [],
    uv = [],
    indices = [],
    n = us.length;
  for (let j = 0; j < vs.length; j++)
    for (let i = 0; i < n; i++) {
      const u = us[i],
        v = vs[j],
        q = point(u, v);
      positions.push(...q);
      uv.push(...tex(u, v, q));
      if (i && j) {
        const d = j * n + i,
          c = d - 1,
          a = c - n,
          h = d - n;
        if (flip) indices.push(a, d, h, a, c, d);
        else indices.push(a, h, d, a, d, c);
      }
    }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const mesh = new T.Mesh(geometry, material);
  mesh.name = name;
  if (material.transparent) meta(mesh, { shadow: false });
  return b.add(mesh);
}

export function coachwork(b, p, m, full) {
  const { radius: r, axles, belt: B, height: H, base, top } = p,
    van = p.body === 'van',
    truck = p.body === 'pickup';
  const W = p.width / 2,
    end = p.length / 2 - 0.092,
    sill = r * 0.68,
    arch = r + 0.055;
  const UV = (_u, _v, [, y, z]) => [0.5 + z / p.length, clamp(y / H) * 0.992];
  const transverse = (_u, _v, [x, y]) => [0.5 + x / p.width, clamp(y / H) * 0.992];
  const crown = (u) => 1 - u ** 4;
  const width = (z) => {
    // Keep the cargo bay square all the way to its rear doors.
    if (van && z < 0) return W - 0.019 - 0.018 * (z / end) ** 2;
    return W - 0.019 - 0.019 * (z / end) ** 4 - 0.107 * clamp((Math.abs(z) - end + 0.263) / 0.263) ** 2.35;
  };
  const line = (z) =>
    B -
    (van ? 0.117 : 0.136) * clamp((z - base[1]) / (end - base[1])) ** 1.26 -
    0.036 * clamp((base[0] - z) / (base[0] + end)) ** 2;
  const side = (s, z, y, gap = 0) => {
    const v = clamp((y - sill) / (line(z) - sill));
    const dz = Math.min(...axles.map((a) => Math.abs(z - a)));
    const flare = clamp(1 - Math.abs(Math.hypot(dz, Math.max(0, y - r)) - arch) / 0.169);
    const recess = 0.06 * clamp(1 - v * 5) ** 1.5 + 0.049 * clamp((v - 0.811) / 0.189) ** 2 + 0.017 * (1 - v);
    return [s * (width(z) - recess + 0.017 * flare + gap), y, z];
  };
  const archSteps = full ? 20 : 13;
  const arc = steps(archSteps).map((t) => Math.PI * (1 - t));
  const cuts = sorted([
    ...steps(16).map((u) => mix(-end, end, u)),
    ...[-1, 1].flatMap((t) => [0.023, 0.06, 0.12, 0.18, 0.24].map((d) => t * (end - d))),
    ...base,
    ...axles.flatMap((a) => [a - arch - 0.024, ...arc.map((t) => a + Math.cos(t) * arch), a + arch + 0.024]),
  ]);
  const foot = (z) => {
    const dx = Math.min(...axles.map((a) => Math.abs(z - a)));
    return dx > arch + 0.00001 ? sill : r + Math.sqrt(Math.max(0, arch ** 2 - dx ** 2));
  };
  const rim = [0, 0.055, 0.17, 0.52, 0.73, 0.81, 0.9, 0.969, 1];
  for (const s of [-1, 1]) {
    skin(b, 'Pressed body', m.paint, cuts, rim, (z, t) => side(s, z, mix(foot(z), line(z), t)), s > 0, UV);
    for (const a of axles) {
      const curve = (t, d) => {
        const y = t < 0 || t > Math.PI ? sill : r + Math.sin(t) * (arch + d),
          z = a + Math.cos(clamp(t / Math.PI) * Math.PI) * (arch + d);
        return [z, y];
      };
      const angles = [Math.PI + 0.2, ...arc, -0.2];
      skin(
        b,
        'Arch lip',
        truck ? m.dark : m.paint,
        angles,
        [0, 0.28, 1],
        (t, u) => {
          const [z, y] = curve(t, u * (truck ? 0.043 : 0.027));
          return side(s, z, y, u === 1 ? 0.002 : 0.012);
        },
        s > 0,
        UV,
      );
      skin(
        b,
        'Wheel housing',
        m.rubber,
        angles,
        1,
        (t, u) => {
          const [z, y] = curve(t, 0);
          return side(s, z, y, 0.012 - u * 0.305);
        },
        s > 0,
      );
      skin(
        b,
        'Wheel well',
        m.seal,
        arc,
        1,
        (t, v) => [s * (W - 0.296), mix(sill, r + Math.sin(t) * arch, v), a + arch * Math.cos(t)],
        s > 0,
      );
    }
  }
  // Undertray, then close the ends with the same cross section as the bonnet.
  b.box(m.seal, [0, sill + 0.048, 0], p.width - 0.543, 0.133, 2 * end - 0.106);
  const cross = steps(full ? 16 : 10).map((u) => u * 2 - 1);
  const deck = (u, z) => [u * (width(z) - 0.049), line(z) + 0.035 * crown(u), z];
  for (const s of [-1, 1]) {
    const z = s * end;
    skin(
      b,
      'Valance',
      m.paint,
      cross,
      rim,
      (u, t) => {
        const y = mix(sill, line(z), t);
        return [side(u, z, y)[0], y + 0.035 * crown(u) * t, z];
      },
      s < 0,
      transverse,
    );
    const start = base[s < 0 ? 0 : 1];
    if (truck && s < 0) continue;
    const stations = sorted([start, z, ...cuts.filter((v) => v * s > start * s)]);
    skin(b, s > 0 ? 'Bonnet' : 'Boot', m.paint, cross, stations, deck, true, (_u, _v, [x, , z]) => [
      0.5 + x / p.width,
      0.53 + (z / p.length) * 0.73,
    ]);
  }
  if (truck) {
    const l = base[0] + end;
    b.box(m.dark, [0, B - 0.43, -end + l / 2], p.width - 0.095, 0.035, l);
    for (const s of [-1, 1]) {
      b.box(m.steel, [s * (W - 0.102), B - 0.226, -end + l / 2], 0.104, 0.464, l, { bevel: 0.016 });
      b.box(m.dark, [s * (W - 0.274), B - 0.326, axles[0]], 0.297, 0.289, 0.96, { bevel: 0.063 });
    }
    for (let i = -6; i <= 6; i++) b.box(m.steel, [0.111 * i, B - 0.408, -end + l / 2], 0.04, 0.015, l - 0.04);
    b.box(m.dark, [0, B - 0.217, -end + 0.03], p.width - 0.284, 0.436, 0.074);
    b.box(m.dark, [0, B - 0.203, base[0] - 0.02], p.width - 0.274, 0.443, 0.06);
  }

  // A single tapered cabin surface drives the glass, door pressings,
  // signwriting and seals. In particular the glass follows the corner posts.
  const roofY = H - 0.057;
  const cabinZ = (u, t) => mix(mix(base[0], base[1], u), mix(top[0], top[1], u), t);
  const cabinW = (u, t) =>
    mix(width(cabinZ(u, 0)) - 0.049, W - p.inset - 0.052, t) + 0.014 * Math.sin(Math.PI * t);
  const flank = (s, u, t, d = 0) => [s * (cabinW(u, t) + d), mix(B, roofY, t), cabinZ(u, t)];
  const ends = (s, u, t, d = 0) => {
    const i = s === 1 ? 1 : 0,
      a = 2 * u - 1;
    return [
      a * cabinW(i, t),
      mix(B + 0.035 * crown(a), roofY + 0.057 * crown(a), t),
      cabinZ(i, t) + s * (d + 0.035 * (1 - a * a) * Math.sin(Math.PI * t)),
    ];
  };
  const div = full ? 14 : 8;
  const bonnet = base[1],
    split = van ? 0.604 : truck ? 0 : p.body === 'estate' ? 0.583 : 0.5;
  const curve = [0, 0.025, 0.078, 0.21, 0.5, 0.79, 0.922, 0.975, 1];
  function patch(name, material, at, flip, u0, u1, v0, v1, d = 0, uv = undefined, cols = 3, rows = 2) {
    return skin(b, name, material, cols, rows, (u, v) => at(mix(u0, u1, u), mix(v0, v1, v), d), flip, uv);
  }
  function window(at, flip, u0, u1, v0, v1, trimU, trimV, glass) {
    // Seals and glass occupy distinct faces. There is no solid sheet behind them.
    const edge = (x, X, y, Y) => patch('Glazing rubber', m.seal, at, flip, x, X, y, Y, 0, undefined, 4, 3);
    edge(u0, u0 + trimU, v0, v1);
    edge(u1 - trimU, u1, v0, v1);
    edge(u0 + trimU, u1 - trimU, v0, v0 + trimV);
    edge(u0 + trimU, u1 - trimU, v1 - trimV, v1);
    patch(
      'Glazing',
      glass,
      at,
      flip,
      u0 + trimU,
      u1 - trimU,
      v0 + trimV,
      v1 - trimV,
      0,
      undefined,
      full ? 9 : 6,
      5,
    );
  }
  for (const s of [-1, 1]) {
    const at = (u, t, d) => flank(s, u, t, d),
      flip = s > 0;
    const outside = (a, c, d, e) =>
      patch('Cab pillars', m.paint, at, flip, a, c, d, e, 0, UV, Math.max(2, Math.ceil((c - a) * div)), 4);
    const bottom = van ? 0.07 : 0.084,
      upper = van ? 0.925 : 0.911;
    const panes = van
      ? [[split + 0.022, 0.972]]
      : truck
        ? [[0.076, 0.948]]
        : p.body === 'estate'
          ? [
              [0.055, 0.228],
              [0.24, split - 0.01],
              [split + 0.01, 0.961],
            ]
          : [
              [0.063, split - 0.012],
              [split + 0.012, 0.957],
            ];
    const stations = cuts
      .filter((z) => z >= base[0] && z <= base[1])
      .map((z) => (z - base[0]) / (base[1] - base[0]));
    patch('Cab pillars', m.paint, at, flip, 0, 1, 0, bottom, 0, UV, stations, 2);
    outside(0, 1, upper, 1);
    let last = 0;
    for (const [a, c] of panes) {
      outside(last, a, bottom, upper);
      window(at, flip, a, c, bottom, upper, 0.01, 0.041, m.glass);
      last = c;
    }
    outside(last, 1, bottom, upper);
    if (van) {
      for (const [a, c] of [[0.038, 0.564]]) {
        patch('Recess', m.steel, at, flip, a, c, 0.092, 0.926, 0.003, undefined, 10, 4);
        patch('Cargo panel', m.paint, at, flip, a + 0.006, c - 0.006, 0.11, 0.91, 0.008, UV, 10, 5);
      }
      if (p.livery === 'service')
        patch(
          'Service mark',
          m.print,
          at,
          flip,
          0.116,
          0.494,
          0.322,
          0.715,
          0.016,
          transfer(s > 0 ? 1020 : 4, 4, s > 0 ? -1016 : 1016, 222),
          10,
          5,
        );
    }
    // Front and tail screens.
    const face = (u, t, d) => ends(s, u, t, d),
      rear = s < 0;
    const rim = (a, c, d, e) =>
      patch(
        'Pillar',
        m.paint,
        face,
        rear,
        a,
        c,
        d,
        e,
        0,
        transverse,
        Math.max(1, Math.round(div * (c - a))),
        5,
      );
    const low = rear && van ? 0.135 : 0.038,
      high = 0.939;
    rim(0, 1, 0, low);
    rim(0, 1, high, 1);
    rim(0, 0.048, low, high);
    rim(0.952, 1, low, high);
    if (rear && van) {
      rim(0.477, 0.523, low, high);
      window(face, true, 0.048, 0.477, low, high, 0.022, 0.047, m.glass);
      window(face, true, 0.523, 0.952, low, high, 0.022, 0.047, m.glass);
      patch('Rear split', m.seal, face, true, 0.496, 0.504, 0, 1, 0.004);
    } else window(face, rear, 0.048, 0.952, low, high, 0.018, 0.041, rear ? m.glass : m.screen);
    if (s > 0)
      for (const i of [0.315, 0.733]) {
        b.rod(m.dark, face(i + 0.063, 0.069, 0.018), face(i - 0.123, 0.175, 0.027), 0.01, { segments: 6 });
        b.wire(
          m.seal,
          [-0.217, -0.136, -0.055, 0.032, 0.108].map((j) => face(i + j, 0.155 - 0.207 * j, 0.033)),
          0.013,
          { segments: 6, sides: 5 },
        );
      }
  }
  skin(
    b,
    'Roof',
    m.paint,
    cross,
    div,
    (x, u) => [x * cabinW(u, 1), roofY + 0.057 * crown(x), cabinZ(u, 1)],
    true,
    UV,
  );
  // Dark headliner, door cards and floor shield the cabin from light below the body.
  b.box(
    m.seal,
    [0, roofY - 0.013, (top[0] + top[1]) / 2],
    2 * cabinW(0, 1) - 0.04,
    0.022,
    top[1] - top[0] - 0.06,
  );
  b.box(m.dark, [0, B - 0.058, (base[0] + bonnet) * 0.5], 2 * W - 0.236, 0.106, bonnet - base[0] - 0.03);
  return { side, flank, ends, deck, line, UV, split, sill, end, W, patch };
}
