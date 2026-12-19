import * as T from 'three';
import { canvas, rng } from 'threefold/authoring';

function texture(sheet, srgb = true) {
  const map = new T.CanvasTexture(sheet);
  map.wrapS = map.wrapT = T.RepeatWrapping;
  if (srgb) map.colorSpace = T.SRGBColorSpace;
  return map;
}
function surface(w, h, draw) {
  const sheet = canvas(w, h);
  draw(sheet.getContext('2d'));
  return texture(sheet);
}
const rgb = (n) => [n >> 16, (n >> 8) & 255, n & 255];

// Each chip changes both colour and roughness. Dirt follows the sill, wheel
// arches and rain channels in the same UV space as the stamped side panels.
function paint(p, full) {
  const w = full ? 1024 : 512,
    h = w / 2,
    sheet = canvas(w, h),
    gloss = canvas(w, h),
    a = sheet.getContext('2d'),
    b = gloss.getContext('2d'),
    albedo = a.createImageData(w, h),
    orm = b.createImageData(w, h);
  const r = rng(p.seed).child('paint'),
    { wear, radius, belt, height, length, axles } = p,
    color = rgb(p.color);
  const cloud = Array.from({ length: 128 * 64 }, r.float);
  const noise = (x, y) => {
    const u = x | 0,
      v = y | 0,
      s = x - u,
      t = y - v;
    const i = (v % 64) * 128,
      j = ((v + 1) % 64) * 128,
      l = u % 128,
      k = (u + 1) % 128;
    return (
      (cloud[i + l] * (1 - s) + cloud[i + k] * s) * (1 - t) + (cloud[j + l] * (1 - s) + cloud[j + k] * s) * t
    );
  };
  for (let x = 0; x < w; x++) {
    const u = x / w,
      z = (u - 0.5) * length,
      dz = Math.min(...axles.map((q) => Math.abs(z - q)));
    const run = r.float() ** 6,
      anchor = belt - r.range(0.04, 0.19),
      drop = r.range(0.08, 0.83);
    for (let y = 0; y < h; y++) {
      const v = 1 - y / h,
        Y = v * height,
        i = (y * w + x) * 4;
      const sand = r.float(),
        d = Math.hypot(dz, Math.max(Y - radius, 0)) - radius - 0.046;
      const clouds = 0.56 * noise(u * 23, v * 12) + 0.28 * noise(u * 106, v * 53) + 0.16 * sand;
      const spray = Math.max(0, 1 - Y / 0.85) ** 2 + Math.max(0, 1 - Math.abs(d) * 4) * 0.45;
      const streak = Y < anchor ? run * Math.max(0, 1 - (anchor - Y) / drop) : 0;
      const patina = wear * (0.1 + spray * 1.6 + 0.4 * streak) * (0.35 + clouds + (sand > 0.96 ? 0.58 : 0));
      const rust = Math.min(
        1,
        Math.max(
          0,
          (clouds + 0.22 * spray + 0.065 * streak + 0.1 * noise(u * 438, v * 187) + 0.26 * wear - 1.093) * 15,
        ) *
          wear *
          1.6,
      );
      const dirt = Math.min(0.87, patina * 0.82);
      const shade =
        0.969 + 0.052 * noise(u * 8, v * 4) + (sand - 0.5) * (0.025 + 0.105 * wear) - 0.13 * spray;
      for (let c = 0; c < 3; c++) {
        const base = color[c] * shade * (1 - dirt) + (89 - 14 * c) * dirt;
        albedo.data[i + c] = base * (1 - rust) + (124 - 46 * c) * (1.38 - sand * 0.77) * rust;
        orm.data[i + c] = 74 + 22 * sand + wear * 48 + 122 * dirt + 93 * rust;
      }
      albedo.data[i + 3] = orm.data[i + 3] = 255;
    }
  }
  a.putImageData(albedo, 0, 0);
  b.putImageData(orm, 0, 0);
  return { map: texture(sheet), roughnessMap: texture(gloss, false), roughness: 1, metalness: 0.17 };
}

function windowMap(broken) {
  return surface(512, 256, (g) => {
    const r = rng(528);
    const grad = g.createLinearGradient(0, 0, 0, 256);
    for (const [y, c] of [
      [0, '#101e28f2'],
      [0.14, '#365360cd'],
      [0.46, '#7a939dbc'],
      [0.48, '#64818db8'],
      [0.64, '#394a50b2'],
      [1, '#10191efa'],
    ])
      grad.addColorStop(y, c);
    g.fillStyle = grad;
    g.fillRect(0, 0, 512, 256);
    for (let i = 0; i < 330; i++) {
      g.fillStyle = i % 3 ? '#0e171914' : '#cec4a414';
      g.fillRect(r.float() * 512, 0, r.range(0.5, 2), r.float() ** 3 * 255);
    }
    for (let i = 0; i < 4400; i++) {
      g.fillStyle = i % 2 ? '#e7d4ae61' : '#38231647';
      g.fillRect(r.float() * 512, 256 - 270 * r.float() ** 3, r.range(0.3, 2.2), r.range(0.5, 2));
    }
    if (broken) {
      const xy = (a, t) => [326 + Math.cos(a) * t, 129 + Math.sin(a) * t];
      let last = -0.3;
      for (let i = 0; i < 29; i++) {
        const a = i * 0.217 + r.range(-0.06, 0.06);
        g.beginPath();
        g.moveTo(326, 129);
        for (let t = 4, end = r.range(39, 306); t < end; t += r.range(5, 17)) {
          g.lineTo(...xy(a + r.range(-0.053, 0.053), t));
          if (t < 81 && r.chance(0.6)) {
            g.lineTo(...xy(last, t * r.range(0.87, 1.12)));
            g.moveTo(...xy(a, t));
          }
        }
        g.strokeStyle = i % 4 ? '#e7efead0' : '#0e1014eb';
        g.lineWidth = r.range(0.7, 1.9);
        g.stroke();
        last = a;
      }
    }
  });
}

function graphics(p, light) {
  // One atlas for both registration plates, service marks, lamp optics and
  // the rear chevrons. The geometry samples inset rectangles to avoid bleed.
  return surface(1024, 512, (g) => {
    g.textAlign = 'center';
    const frost = '#f6f1de',
      teal = '#194545',
      amber = '#eea738',
      black = '#172122';
    g.fillStyle = teal;
    g.fillRect(0, 0, 1024, 512);
    g.fillStyle = light ? teal : frost;
    g.fillRect(0, 0, 1024, 230);
    g.strokeStyle = amber;
    g.lineWidth = 5;
    g.strokeRect(12, 12, 1000, 206);
    g.fillStyle = amber;
    g.beginPath();
    for (let i = 0; i < 16; i++) {
      const a = (i * Math.PI) / 8,
        r = i % 2 ? 39 : 77;
      g.lineTo(111 + Math.sin(a) * r, 115 + Math.cos(a) * r);
    }
    g.fill();
    g.fillStyle = light ? teal : frost;
    g.beginPath();
    g.arc(111, 115, 28, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = light ? frost : teal;
    g.fillRect(210, 44, 4, 142);
    g.font = 'bold 95px serif';
    g.fillText(p.lettering, 604, 122, 736);
    g.font = 'bold 43px sans-serif';
    g.fillText('F I E L D    S E R V I C E    /    ' + p.number, 604, 180, 730);
    for (const side of [0, 1]) {
      const x = 512 * side;
      g.fillStyle = side ? '#efb83e' : frost;
      g.fillRect(x, 230, 512, 134);
      g.fillStyle = black;
      g.font = 'bold 103px monospace';
      g.fillText(p.registration, x + 256, 332, 465);
      g.fillStyle = '#584833';
      for (const u of [16, 496]) g.fillRect(x + u - 3, 292, 6, 6);
    }
    g.fillStyle = '#d7a436';
    g.fillRect(0, 364, 1024, 148);
    for (let i = -2; i <= 10; i++) {
      g.fillStyle = '#963726';
      g.beginPath();
      g.moveTo(i * 102, 364);
      g.lineTo(i * 102 + 51, 364);
      g.lineTo(i * 102 + 164, 512);
      g.lineTo(i * 102 + 113, 512);
      g.fill();
    }
  });
}
// A shared cache keeps trim, optics and glass reusable across a street.
// Paint and printed plates only match when the complete recipe matches.
export function finish(p, cache, full) {
  const shared = (key, create) => {
    if (!cache.has(key)) cache.set(key, create());
    return cache.get(key);
  };
  const material = (name, options, variant = '') =>
    shared('vehicle/' + name + variant, () => {
      const m = new T.MeshStandardMaterial(typeof options === 'function' ? options() : options);
      m.name = name;
      return m;
    });
  const solid = (name, color, roughness = 0.72, metalness = 0) =>
    material(name, { color, roughness, metalness }, '/' + color);
  const light = ['parchment', 'powder', 'silver', 'ochre'].includes(p.paint);
  const lens = (name, color, gain) =>
    material(name, () => ({
      color,
      roughness: 0.19,
      metalness: 0.25,
      emissive: color,
      emissiveIntensity: gain,
      map: surface(128, 64, (g) => {
        const c = g.createLinearGradient(0, 0, 0, 64);
        for (const [x, v] of [
          [0, '#565659'],
          [0.25, '#feffff'],
          [0.42, '#969b99'],
          [0.66, '#edeedf'],
          [1, '#949496'],
        ])
          c.addColorStop(x, v);
        g.fillStyle = c;
        g.fillRect(0, 0, 128, 64);
        for (let x = 2; x < 128; x += 6) {
          g.fillStyle = '#22232977';
          g.fillRect(x, 0, 1, 64);
          g.fillStyle = '#ffffff91';
          g.fillRect(x + 2, 0, 1, 64);
        }
      }),
    }));
  const glazing = (broken) =>
    material(broken ? 'Cracked windscreen' : 'Laminated glass', () => ({
      map: windowMap(broken),
      color: 0xbdd6d9,
      transparent: true,
      roughness: broken ? 0.32 : 0.143,
      metalness: 0.25,
      envMapIntensity: 0.61,
    }));
  return {
    paint: material('Coach enamel', () => paint(p, full), [p.seed, p.paint, p.body, p.wear, full].join('/')),
    print: material(
      'Transfers',
      () => ({ map: graphics(p, light), roughness: 0.52 }),
      [light, p.seed, p.lettering].join('/'),
    ),
    glass: glazing(false),
    screen: glazing(p.condition === 'wrecked'),
    stripe: solid('Band', light ? 0x1b4e4e : 0xe8d8b4, 0.47),
    gold: solid('Ochre', 0xea9b30, 0.46, 0.18),
    rubber: solid('Vulcanised rubber', 0x202326, 0.89),
    seal: solid('Window seals', 0x141719, 0.63),
    dark: solid('Powder coat', 0x303638, 0.51, 0.22),
    metal: solid('Stainless', 0xadada5, 0.345, 0.62),
    steel: solid('Pewter', 0x636b6b, 0.48, 0.48),
    cloth: solid('Twill', 0x464849, 0.94),
    tan: solid('Saddle', 0x976047, 0.87),
    luggage: solid('Oilcloth', 0x586653, 0.87),
    lamp: lens('Headlamp', 0xfff4d9, 0.123),
    stop: lens('Tail lamp', 0xbf2e22, 0.051),
    amber: lens('Indicator', 0xf79c2a, 0.087),
  };
}
