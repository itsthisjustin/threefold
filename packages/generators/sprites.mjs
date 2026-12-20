import { builder, canvas, rng } from 'threefold/authoring';
import { atlasFrame } from 'threefold/stdlib/atlas';
import { artwork, pixelGrid, pixelMaterial } from './paint.mjs';

export const id = 'sprites';
export const stage = false;
export const views = {
  cast: { eye: [0, 0, 10], target: [0, 0, 0], fov: (2 * Math.atan(0.45) * 180) / Math.PI },
};
const silks = {
  ember: ['#681c44', '#c02245', '#ff4835', '#ff9652', '#ffd679'],
  frost: ['#282864', '#2e64b8', '#219fe5', '#79e2ed', '#ecfcff'],
  wisteria: ['#571957', '#90228b', '#dc50d4', '#ff8ccb', '#ffdda5'],
  moss: ['#133738', '#116360', '#249472', '#6fdd98', '#ddffa8'],
};
const steel = {
  moon: ['#282043', '#3b3961', '#716287', '#acb6cc', '#fffbd5'],
  brass: ['#39253c', '#683842', '#aa684e', '#e5b875', '#fff2af'],
  cobalt: ['#242141', '#2c4779', '#3e89b6', '#72cef9', '#e3ffff'],
};
export const params = {
  seed: { type: 'integer', default: 73, min: 1, max: 999999, description: 'Crests and cloth' },
  scarf: { type: 'string', default: 'ember', values: Object.keys(silks), description: 'Silk dye' },
  armor: { type: 'string', default: 'moon', values: Object.keys(steel), description: 'Plate metal' },
  trail: { type: 'integer', default: 63, min: 24, max: 76, description: 'Scarf length' },
  blade: { type: 'integer', default: 49, min: 20, max: 58, description: 'Sword length' },
};

// The painted atlas and the game use the same named ranges. In play the
// ranger's boots occupy a second, much smaller sheet. A running strike
// changes the upper body without resetting the stride on either foot.
export const sheet = pixelGrid(12, 16, 160, 80);
export const boots = pixelGrid(10, 6, 48, 48);
const sequences = {
  ranger: { idle: 12, run: 16, rise: 8, fall: 8, land: 6, dash: 8, cut: 10, lift: 10, thrust: 10, hurt: 8 },
  bat: { flap: 12, dive: 8, batHit: 4 },
  hound: { gallop: 12, crouch: 8, pounce: 10, houndHit: 6 },
  guard: { march: 12, brace: 8, jab: 10, guardHit: 6 },
};
export const poses = {};
export const clips = {};
let frameCount = 0;
for (const [actor, moves] of Object.entries(sequences)) {
  poses[actor] = frameCount;
  for (const [name, count] of Object.entries(moves)) {
    clips[name] = { first: frameCount, count };
    frameCount += count;
  }
}
if (frameCount !== sheet.columns * sheet.rows) throw Error('Sprite atlas dimensions do not match the cast');

// The painted silhouettes are anchors for the articulated parts.
const ranger = [
  '......................ss',
  '....................swws..i',
  '.................bswwis..si',
  '................bswwssllsi',
  '...............lswssbsswi',
  '..............kbslbbbswws',
  '..............kbbvvkkiiii',
  '..............kvvkkkiwwi',
  '..............kavvkkkiti',
  '............drrfovvkkvs',
  '..........drfffooyorrdk',
  '.........dmrrrfrrrffrd',
  '........abblllsmdrrdvv',
  '.......ablswwslbvdvbls',
  '......kbbslbblbvvkbsswb',
  '......vvvbvvtvvbbkvbbsl...yy',
  '.....kvvkvkvtbbtlskvkkbs.byw',
  '....kbblkkkvvbbvsk.kvblssow',
  '...kvlsvk.kvkvvbl..kkbbslmo',
  '...kbbvk.kmmoyyyo...kvaamkv',
  '..kavvk.kdddmmyyok.....kv',
  '..kmmlkdrffddvvvbvk',
];
const guard = [
  '...............mmrrfffooo',
  '.............mooyyomrrfffoo',
  '............moyyommd..drrrffo',
  '...........kmmomdk.....ddrrffo',
  '..........kbssslsk.......ddrff',
  '.........kswysblbsk........drrf',
  '........ksyoslbbbblk........ddrf',
  '.......klymsllbvbbvk.........drf',
  '......koyyyoslllvvvk..........dr',
  '......kkkkkkvvbbvvkk..m',
  '.......ffyoookkvkkk.kmo',
  '.......kkrffkvkvdmmoyomk',
  '.......klmvkvvramysolbsk',
  '........kbbvddkoyslbvbbbk',
  '.........kkrdkomlblbvvkklk',
  '........klllkmlbvvvkkvamkd',
  '.......kssllvkkkkkkkvvbbkdd',
  '......kbbvkvblsllvkkvkvllkdr',
  '.....kvvvkkvbbvvkkkavkbbbkdr',
  '...kbllbkvkllsslllvakkvbbvkdr',
  '..klslvkkkvvbbvvkkvdkkvvlvkdr',
  '..kvvvkk.kvlsllbvvvdkkabblkdrr',
  '...kkk..kmmamoyyommdkklssvk.ddr',
  '.......kdddrdmmyomddkkbbvvk..ddr',
  '......kddrdkvvbbvvdrrkkvkk....dr',
  '.....kdrrdkvbbvvbvvdrdkk.......dr',
  '....kdrddkvlbvvkvbbvdddk........d',
];
const hound = [
  '.............r....d....d...........m',
  '....m........fr..dr...rd..........ro',
  '....or......dfordfr.drfd....d....roy',
  '....mor...drfoyfooyrffrdd..dr...dof',
  '.....mrfmrfyyomorrrffrddrrrffrddrf',
  '....klsyyomrmddavvvvammrrofomammd',
  '...ksyomllbvvvalbblvkvvvmmlbvvvk',
  '..klllvvkvvkkvblblbvkbbvkbbvvlbk',
  '.kvyyfkvvkk.kvlvbvvkvvvk.kvlbvvk',
  'klsbbvkvk...kvbbvkk.kkk..kvvbvk',
  'kkkkmook....kvvvk.......kvbbvk',
  '..kdwwk....kvllk.........kkvbvk',
];
const mask = [
  'k..........k',
  'vk........kv',
  'bvk..ll..kvb',
  'kbbklyylkbbk',
  '.kllmssmlvk',
  '.kvvkkkkvvk',
  '..koywwyok',
  '..kkfoofkk',
  '...kvrrvk',
  '....kllk',
  '.....kk',
];

const { sin, cos, PI, round, abs, min, max } = Math;
const tau = PI * 2;
const saturate = (x) => min(1, max(0, x));
const mix = (a, b, t) => a + (b - a) * t;

// Animator's keys, with a cubic ease between poses. Coordinates in the
// little painter below are pixels, positive y down, relative to the belt.
function tween(t, keys) {
  let i = 1;
  while (i < keys.length - 1 && keys[i][0] < t) i++;
  const a = keys[i - 1],
    b = keys[i];
  const k = saturate((t - a[0]) / (b[0] - a[0]));
  return a.slice(1).map((v, j) => mix(v, b[j + 1], k * k * (3 - 2 * k)));
}

function brush(g, palette) {
  function dot(x, y, key, w = 1, h = 1) {
    g.fillStyle = palette[key] ?? key;
    g.fillRect(round(x), round(y), w, h);
  }
  function stroke(x, y, u, v, key, width = 1, end = width) {
    const n = max(1, Math.ceil(max(abs(x - u), abs(y - v))));
    for (let i = 0; i <= n; i++) {
      const t = i / n,
        size = max(1, round(mix(width, end, t))),
        bias = Math.floor(size / 2);
      dot(mix(x, u, t) - bias, mix(y, v, t) - bias, key, size, size);
    }
  }
  function paint(rows, x, y, part = () => true, lean = 0) {
    rows.forEach((row, j) => {
      for (let i = 0; i < row.length; i++) {
        if (row[i] !== '.' && part(i, j)) dot(x + i + lean * (1 - j / 20), y + j, row[i]);
      }
    });
  }
  // Detail the lit edge of a plate separately from the shadowed leg.
  function plate(x, y, u, v, size, light) {
    const facing = light ? 1 : -1;
    stroke(x, y, u, v, 'k', size + 2, size);
    stroke(x, y, u, v, light ? 'b' : 'v', size, size - 2);
    stroke(x + facing, y - 1, mix(x, u, 0.65) + facing, mix(y, v, 0.65) - 1, light ? 'l' : 'b', 2, 1);
    if (light) dot(x + 1, y - 1, 's', 2);
  }
  return { dot, stroke, paint, plate };
}

// Two linked limbs meet at a bending knee. The heel target stays on
// the floor through the contact part of each step.
function leg(p, x, y, foot, light, sign = 1, heavy = false) {
  const [fx, fy, angle = 0] = foot;
  const dx = fx - x,
    dy = fy - 3 - y,
    d = max(0.01, Math.hypot(dx, dy));
  const bend = sign * min(6, Math.sqrt(max(1, (heavy ? 9 : 8) ** 2 - d * d * 0.25)));
  const kneeX = x + dx * 0.53 + (dy / d) * bend,
    kneeY = y + dy * 0.53 - (dx / d) * bend;
  p.plate(x, y, kneeX, kneeY, heavy ? 6 : 5, light);
  p.plate(kneeX, kneeY, fx, fy - 3, heavy ? 5 : 4, light);
  p.stroke(kneeX - 2, kneeY, kneeX + 2, kneeY - 1, light ? 'm' : 'b', 2);
  if (light) p.dot(kneeX + sign, kneeY - 2, 'o', 2);
  const toeX = fx + 4 * sign * cos(angle),
    toeY = fy + 4 * sin(angle);
  p.stroke(fx - sign, fy - 2, toeX, toeY - 1, 'k', 4, 3);
  p.stroke(fx - sign, fy - 2, toeX - sign, toeY - 2, light ? 'l' : 'v', 2, 1);
  p.dot(fx, fy - 3, light ? 's' : 'b', 2);
}
function step(t, reach, height) {
  if (t < 0.44) return [reach * (1 - (2 * t) / 0.44), height, 0];
  return tween(t, [
    [0.44, -reach, height, 0],
    [0.57, -reach - 3, height - 7, 0.8],
    [0.71, -3, height - 11, 1],
    [0.85, reach - 1, height - 7, 0.25],
    [0.94, reach + 2, height - 2, -0.28],
    [1, reach, height, 0],
  ]);
}

function stance(move, t, u) {
  const wave = sin(tau * t);
  let front = [8, 18, 0],
    back = [-10, 18, 0.03],
    lean = 0,
    low = 0,
    pitch = -0.28,
    handX = 11,
    handY = 1;
  if (move === 'idle') {
    low = wave * 0.88;
    lean = cos(tau * t) * 0.85;
    pitch += wave * 0.045;
    handY = wave * 0.7;
  } else if (move === 'run') {
    front = step(t, 10, 18);
    back = step((t + 0.5) % 1, 10, 18);
    low = sin(tau * t * 2 - 0.4) * 1.35;
    lean = 4 + wave;
    pitch = -0.14 + wave * 0.13;
    handX += wave * 3;
    handY = 1 + wave * 2;
  } else if (move === 'rise') {
    front = tween(u, [
      [0, 8, 18, 0],
      [0.4, 5, 9, 0.44],
      [1, 7, 12, 0.16],
    ]);
    back = tween(u, [
      [0, -10, 18, 0],
      [0.5, -14, 15, 0.88],
      [1, -13, 9, 0.72],
    ]);
    low = -1.1 * sin(u * PI);
    lean = mix(3, 0, u);
    handY = -3 * sin(u * PI);
    pitch = -0.5 + u * 0.35;
  } else if (move === 'fall') {
    front = tween(u, [
      [0, 7, 12, 0.16],
      [0.6, 11, 16, -0.24],
      [1, 8, 18, 0],
    ]);
    back = tween(u, [
      [0, -13, 9, 0.72],
      [0.58, -8, 14, 0.59],
      [1, -8, 18, 0],
    ]);
    lean = -2 * sin(u * PI);
    pitch = mix(-0.15, 0.24, u);
  } else if (move === 'land') {
    low = 5.5 * sin(PI * u ** 0.59);
    lean = low * 0.7;
    pitch = -0.24 + low * 0.047;
    back = [-10 - low * 0.4, 18, 0];
  } else if (move === 'dash') {
    const l = sin(PI * (0.08 + 0.87 * u));
    low = 7 * l;
    lean = 9 * l;
    pitch = -0.26 * l;
    handX = 12 + l * 4;
    front = [6 + l * 5, 18, 0];
    back = [-10 - l * 6, 18 - l * 5, 0.4 * l];
  } else if (move === 'hurt') {
    const hit = sin(u ** 0.5 * PI);
    lean = -6 * hit;
    low = 3 * hit;
    pitch = 0.23 * hit;
    front = [8 + hit * 3, 18 - 3 * hit, 0];
    back = [-10, 18, 0];
  } else {
    // Three swings have different silhouettes and arcs. The finish of
    // the downstroke is the starting guard for the return cut.
    const keys = {
      cut: [
        [0, 0, 0, 11, 0, -0.28],
        [0.22, -3, 2, 5, -6, -1.34],
        [0.48, 4, -1, 15, -2, -0.15],
        [0.73, 6, 3, 17, 4, 0.64],
        [1, 1, 1, 11, 3, 0.39],
      ],
      lift: [
        [0, 1, 1, 11, 3, 0.39],
        [0.2, 0, 4, 6, 5, 0.9],
        [0.5, 6, 1, 17, -1, -0.14],
        [0.75, 2, -2, 12, -7, -1.13],
        [1, 0, 0, 9, -3, -0.57],
      ],
      thrust: [
        [0, 0, 0, 9, -3, -0.57],
        [0.28, -5, 2, 2, -1, 0.03],
        [0.46, 7, 1, 19, -2, -0.07],
        [0.74, 6, 2, 18, -1, -0.06],
        [1, 0, 0, 11, 0, -0.28],
      ],
    };
    [lean, low, handX, handY, pitch] = tween(u, keys[move]);
    front = [10, 18, 0];
    back = [-11 - max(0, lean * 0.46), 18, 0];
  }
  return { front, back, lean, low, pitch, handX, handY };
}

function legs(p, pose) {
  leg(p, -3, pose.low + 3, pose.back, false);
  leg(p, 1, pose.low + 3, pose.front, true);
  p.stroke(-4, pose.low + 3, 2, pose.low + 3, 'v', 5);
}

function drawRanger(p, move, t, u, config, lowerOnly, upperOnly) {
  const body = stance(move, t, u);
  const { lean, low, front, handX, pitch } = body,
    handY = body.handY + low;
  const { trail, blade, tatter, plumage, wind, style } = config;
  const phase = t * tau,
    air = move === 'rise' || move === 'fall';
  const fast = move === 'run' || move === 'dash';
  const sweep = move === 'cut' || move === 'lift';
  const { dot, stroke, paint, plate } = p;
  if (lowerOnly) {
    legs(p, body);
    return;
  }
  // The collar pins the first few pixels of cloth. Each successive part
  // of the scarf lags behind it, with more lift when falling and dashing.
  const collar = -1 + lean * 0.51;
  const lift = move === 'fall' ? 5 + 11 * sin(PI * u) : move === 'rise' ? -9 + 14 * u : fast ? 5 : 0;
  const slack = move === 'idle' ? 9 : 0;
  for (let i = 0; i < trail; i++) {
    const a = i / trail,
      phaseLag = i / wind - phase;
    const wave = sin(phaseLag) * 6 + sin(i / 5 - phase) * 2 + cos(phase * 2 - i / 9) * 1.8;
    const top = -8 + low + (wave * min(1, 3 * a) - lift * a + slack * a * a);
    const x = collar - i * (fast ? 0.99 : 0.88);
    const size = 1 + Math.ceil((1 - a) * 4);
    dot(x, top - 1, 'd', 1, size + tatter[i] + 2);
    dot(x, top, 'r', 1, size);
    dot(x, top, 'f', 1, max(1, size - 2));
    if (i < trail * 0.83) dot(x, top, sin(phaseLag) > 0.12 ? 'o' : 'y');
    if (i > trail * 0.48 && a < 0.91) dot(x, top + size + 1 + sin(i / 7 - phase) * 2, 'r', 2);
  }
  if (!upperOnly) legs(p, body);
  // Elbow swings back as the leading hand extends.
  const sx = -4 + lean * 0.45,
    sy = -4 + low;
  const elbow = sx - 7 - max(0, lean * 0.6);
  const palm = fast ? elbow - 3 - 4 * sin(phase) : elbow - 2;
  plate(sx, sy, elbow, sy + 4, 4, false);
  plate(elbow, sy + 4, palm, sy + (fast ? 3 + 4 * cos(phase) : 7), 4, true);
  stroke(
    palm - 1,
    sy + (fast ? 3 + 4 * cos(phase) : 7),
    palm + 1,
    sy + (fast ? 3 + 4 * cos(phase) : 7),
    'k',
    3
  );
  // Short coat, tucked behind the belt. The two ends move independently.
  for (let i = 0; i < 2; i++) {
    const end = -13 - 4 * i + cos(phase + i) * 2;
    stroke(-3, low + 1, end, low + 7 - 4 * i + 2 * sin(phase + i), 'd', 5, 1);
    stroke(-4, low, end + 2, low + 5 - 4 * i + 2 * sin(phase + i), i ? 'f' : 'r', 2, 1);
  }
  for (let i = 0; i < plumage; i++) {
    const h = -11 - i - style + low + sin(phase - i * 0.35) * i * 0.18;
    dot(3 - i + lean, h, 'b', 3, 3);
    dot(3 - i + lean, h, 's', 3);
    if (style === 1) dot(1 - i + lean, h - 1, 'o', 2);
  }
  paint(
    ranger,
    -14,
    -18 + low,
    (x, y) => y < 13 || (y < 22 && x >= 8 && x <= 21 && (y < 16 || x < 19)),
    lean
  );
  // A near shoulder, elbow and wrist give the blade a real swing pivot.
  const shoulder = 4 + lean * 0.5,
    ex = mix(shoulder, handX, 0.56) - 1;
  const ey = low + 2.3 + min(0, handY * 0.35);
  plate(shoulder, sy, ex, ey, 4, false);
  plate(ex, ey, handX, handY, 4, true);
  dot(shoulder - 1, sy - 1, 's', 4);
  dot(shoulder, sy - 1, 'w', 2);
  const reach = min(blade, 77 - handX);
  const tx = (angle, length) => handX + cos(angle) * reach * length;
  const ty = (angle, length) => handY + sin(angle) * min(28, reach) * length;
  // Edge, fuller, point and trailing arc are all drawn from the same hilt.
  if (sweep && u > 0.22 && u < 0.88) {
    const dir = move === 'cut' ? 1 : -1;
    const amount = sin(((u - 0.22) / 0.66) * PI);
    for (let i = 0; i < 48 * amount; i++) {
      const theta = pitch - dir * i * 0.027;
      const outer = 1.025 - i * 0.002;
      const inner = outer - 0.17 * amount * (1 - i / 48);
      stroke(
        tx(theta, inner),
        ty(theta, inner),
        tx(theta, outer),
        ty(theta, outer),
        i < 11 ? 'i' : i < 23 ? 't' : '#218ea6',
        2,
        1
      );
      if (i % 4 < 2) dot(tx(theta, outer + 0.036), ty(theta, outer + 0.05), 'w');
    }
  }
  const tipX = tx(pitch, 1),
    tipY = ty(pitch, 1);
  stroke(handX, handY, tipX, tipY, 't', 4, 1);
  stroke(handX, handY - 1, tipX, tipY, 'w', 2, 1);
  if (move === 'thrust' && u > 0.28 && u < 0.77)
    for (const side of [-1, 1]) stroke(tipX - 28, tipY + side * 4, tipX - 2, tipY + side, 'i', 2, 1);
  stroke(handX - 2, handY, handX + 2, handY, 'v', 4);
  stroke(
    handX + sin(pitch) * 4,
    handY - cos(pitch) * 4,
    handX - sin(pitch) * 4,
    handY + cos(pitch) * 4,
    'o',
    2
  );
  dot(handX, handY - 2, 'y', 2);
}

function drawGuard(p, move, t, u, config) {
  const { paint, dot, stroke, plate } = p,
    phase = t * tau;
  const walk = move === 'march',
    parry = move === 'guardHit';
  const [lean, low, point, rake] =
    move === 'jab'
      ? tween(u, [
          [0, 0, 0, -46, -2],
          [0.26, 4, 3, -34, -6],
          [0.48, -7, 2, -62, 0],
          [0.66, -6, 1, -61, 1],
          [1, 0, 0, -46, -2],
        ])
      : parry
        ? tween(u, [
            [0, 0, 0, -46, -2],
            [0.3, 7, 3, -32, -13],
            [1, 0, 0, -46, -2],
          ])
        : [0, sin(phase * (walk ? 2 : 1)), -45 + cos(phase) * 2, -3 + sin(phase) * 2];
  const back = walk ? step((t + 0.5) % 1, 8, 19) : [10, 19];
  const front = walk ? step(t, 8, 19) : [-9, 19];
  leg(p, 3, low + 4, back, false, -1, true);
  leg(p, -2, low + 4, front, true, -1, true);
  for (let i = 0; i < 17; i++) {
    const y = -13 + low + sin(i / 5 - phase) * i * 0.2;
    dot(10 + i + lean, y, 'r', 1, 3 + config.crest[i]);
    dot(10 + i + lean, y, 'o');
  }
  paint(guard, -15, -19 + low, (x, y) => y < 26 || (y === 26 && x > 9), lean);
  const hand = max(-22, point + 34),
    grip = low + 3;
  plate(-6 + lean * 0.5, low - 3, hand, grip, 5, true);
  stroke(point + 8, rake + low, point + 67, grip + 3, 'k', 3);
  stroke(point + 9, rake + low - 1, point + 66, grip + 2, 'l', 1);
  for (let i = 0; i < 14; i++) {
    const h = 1 + Math.floor(i * 0.21);
    dot(point + i, rake + low - h, 'o', 1, 2 * h + 1);
    dot(point + i, rake + low - h, 'y');
    dot(point + i, rake + low + h, 'm');
  }
  stroke(hand - 2, grip, hand + 2, grip, 'b', 4);
  dot(hand - 2, grip - 2, 's', 5);
  if (move === 'jab' && u < 0.4) {
    const glow = sin((u / 0.4) * PI) * 5;
    stroke(point + 1, rake + low - glow, point + 1, rake + low + glow, 'w');
    stroke(point + 1 - glow, rake + low, point + 1 + glow, rake + low, 'y');
  }
}

function drawHound(p, move, t, u, config) {
  const { paint, stroke, dot } = p;
  const phase = t * tau;
  const [stretch, low, head] =
    move === 'gallop'
      ? [sin(phase), cos(phase * 2) * 1.5, sin(phase + 0.5)]
      : move === 'crouch'
        ? [-0.3, 2.6 + sin(phase) * 0.65, 1]
        : move === 'pounce'
          ? tween(u, [
              [0, -0.4, 2.5, 2],
              [0.37, 1, -2, -1],
              [0.67, 0.9, -1, 0],
              [0.85, -0.6, 2, 2],
              [1, 0, 0, 0],
            ])
          : [sin(u * PI), 2, -2];
  for (const far of [true, false]) {
    for (const dir of [-1, 1]) {
      const hip = dir * (9 + stretch * 2);
      const cycle = (t + (far ? 0.14 : 0) + (dir === 1 ? 0.52 : 0)) % 1;
      const [heel, rise] =
        move === 'gallop' ? step(cycle, 7, 7) : [-dir * stretch * 6, 7 - max(0, stretch) * 4];
      const knee = hip + dir * 2 - heel * 0.24;
      const mid = low + 4 - max(0, stretch) * 2;
      stroke(hip, low, knee, mid, 'k', far ? 4 : 5, 3);
      stroke(knee, mid, hip - heel, rise, 'k', 3, 2);
      stroke(hip, low, knee, mid, far ? 'v' : 'b', 3, 2);
      stroke(knee - 1, mid, hip - heel - 1, rise - 1, far ? 'b' : 'l', 1);
      dot(hip - heel - 3, rise - 1, 'k', 4, 2);
    }
  }
  for (let i = 0; i < config.crest.length; i++) {
    const h = config.crest[i] + round(2 + 2 * sin(i * 0.8 - phase));
    dot(i - 9, -7 + low - h, 'r', 2, h + 3);
    dot(i - 9, -7 + low - h, 'o');
  }
  for (let i = 0; i < 12; i++) {
    const y = low - 4 - i * 0.6 + sin(phase - i * 0.27) * i * 0.22;
    dot(11 + i + stretch * 2, y, 'r', 2, 3);
    dot(11 + i + stretch * 2, y, 'o');
  }
  paint(hound, -18, -8 + low, (x, y) => y < 9 && x >= 10);
  paint(hound, -19 - stretch * 2, -8 + low + head, (x, y) => x < 12);
  dot(-15 - stretch * 2, low + head, 'y', 2);
  if (move === 'pounce' && u > 0.23 && u < 0.68) {
    stroke(-18, low + head + 2, -11, low + head + 3, 'r', 3);
    dot(-18, low + head + 1, 'w', 2, 3);
    dot(-14, low + head + 2, 'y', 1, 3);
  }
}

function drawBat(p, move, t, u, config) {
  const { stroke, dot, paint } = p;
  const phase = t * tau;
  const tuck = move === 'dive' ? sin(u * PI) : move === 'batHit' ? 1 : 0;
  // The inner wing starts the downstroke. The claws trail it, stretching
  // three scallops of membrane between shoulder and tip.
  for (const sign of [-1, 1]) {
    const elbowX = 12 - 5 * tuck,
      elbowY = -5 + sin(phase) * 8 + tuck * 6;
    const wingX = 24 + cos(phase - 1) * 3 - 11 * tuck;
    const wingY = -7 + sin(phase - 0.79) * 16 + tuck * 9;
    for (let x = 2; x < wingX; x++) {
      const k = (x - 2) / (wingX - 2),
        fore = x < elbowX;
      const top = fore
        ? mix(0, elbowY, (x - 2) / (elbowX - 2))
        : mix(elbowY, wingY, (x - elbowX) / (wingX - elbowX));
      const bottom = top + max(2, (1 - k) * 10 + 2 - abs(sin(k * PI * 3)) * 4);
      stroke(sign * x, top, sign * x, bottom, 'k');
      stroke(sign * x, top, sign * x, bottom - 2, fore ? 'b' : 'v');
      dot(sign * x, top, 'r', 1, 3);
      dot(sign * x, top, fore ? 'o' : 'f');
      if (x % 5 === 0) dot(sign * x, top + 2, 'm', 1, 3);
    }
    stroke(sign * elbowX, elbowY, sign * wingX, wingY, 'o');
    stroke(sign * elbowX, elbowY, sign * (elbowX + 3), elbowY - 3, 'y', 2, 1);
    stroke(sign * wingX, wingY, sign * (wingX + config.plumage * 0.45), wingY - 2, 'f', 2, 1);
  }
  paint(mask, -6, -4 + tuck * 2);
  if (tuck > 0.5) dot(-2, 4, 'y', 4);
}

/** Transparent native-resolution sprite sheet. */
export function spriteSheet(
  { seed = 73, scarf = 'ember', armor = 'moon', trail = 63, blade = 49 } = {},
  layer = 'full'
) {
  if (
    !Object.hasOwn(silks, scarf) ||
    !Object.hasOwn(steel, armor) ||
    !Number.isInteger(trail) ||
    trail < 24 ||
    trail > 76 ||
    !Number.isInteger(blade) ||
    blade < 20 ||
    blade > 58
  )
    throw new RangeError('Invalid costume settings');
  const [v, b, l, s, w] = steel[armor],
    [d, r, f, o, y] = silks[scarf];
  const hero = {
    k: '#100d24',
    v,
    b,
    l,
    s,
    w,
    t: '#29caca',
    i: '#acffff',
    d,
    r,
    f,
    o,
    y,
    m: '#884655',
    a: '#51304a',
  };
  const foe = {
    ...hero,
    v: '#301938',
    b: '#4d2742',
    l: '#884254',
    s: '#c87960',
    d: '#671a3e',
    r: '#c1283c',
    f: '#ff5935',
    o: '#ffa14f',
    y: '#ffe07f',
  };
  const roll = rng(seed).child('regalia');
  const plumage = roll.int(4, 11),
    style = roll.int(0, 2),
    wind = roll.range(8, 16);
  const tatter = Array.from({ length: trail }, () => roll.int(0, 2));
  const crest = Array.from({ length: 17 }, () => roll.int(0, 3));

  const layout = layer === 'boots' ? boots : sheet;
  const surface = canvas(layout.columns * layout.width, layout.rows * layout.height);
  const g = surface.getContext('2d');
  const config = { trail, blade, wind, tatter, plumage, style, crest };
  for (const [kind, moves] of Object.entries(sequences)) {
    const p = brush(g, kind === 'ranger' ? hero : foe);
    for (const name of Object.keys(moves)) {
      const { first, count } = clips[name];
      for (let i = 0; i < count; i++) {
        const index = first + i;
        if (index >= layout.rows * layout.columns) return surface;
        g.save();
        g.translate(
          ((index % layout.columns) + 0.5) * layout.width,
          (Math.floor(index / layout.columns) + 0.5) * layout.height
        );
        const t = i / count,
          u = i / (count - 1);
        if (kind === 'ranger') drawRanger(p, name, t, u, config, layer === 'boots', layer === 'upper');
        if (kind === 'guard') drawGuard(p, name, t, u, config);
        if (kind === 'hound') drawHound(p, name, t, u, config);
        if (kind === 'bat') drawBat(p, name, t, u, config);
        g.restore();
      }
    }
  }
  return surface;
}

export function spriteMaterial(options, layer = 'full') {
  return pixelMaterial(spriteSheet(options, layer));
}

export function actorPanel(b, material, unit, frame, layout = sheet) {
  const { columns, rows, width, height } = layout;
  const panel = b.panel(material, [0, 0, 0], width * unit, height * unit, { shadow: false });
  const uv = panel.geometry.attributes.uv,
    rect = atlasFrame(columns, rows, frame, undefined, layout.cell);
  for (let i = 0; i < uv.count; i++)
    uv.setXY(i, uv.getX(i) * rect.scaleX + rect.u, uv.getY(i) * rect.scaleY + rect.v);
  const indices = Array.from(panel.geometry.index.array);
  panel.geometry.setIndex(indices.concat(indices.slice().reverse())); // turn around in play
  return panel;
}

// A small painted stage for checking silhouettes against light and shadow.
export default function specimen(options = {}) {
  const b = builder(),
    r = rng(options.seed ?? 73).child('moon');
  const sheetImage = spriteSheet(options);
  const art = artwork(1280, 720, (g) => {
    g.imageSmoothingEnabled = false;
    g.scale(4, 4);
    const box = (x, y, w, h, color) => {
      g.fillStyle = color;
      g.fillRect(Math.round(x), Math.round(y), w, h);
    };
    const sky = g.createLinearGradient(0, 0, 0, 141);
    sky.addColorStop(0, '#191939');
    sky.addColorStop(0.52, '#2d668e');
    sky.addColorStop(1, '#3bd5cc');
    box(0, 0, 320, 180, sky);
    const glow = g.createRadialGradient(114, 76, 6, 114, 76, 120);
    glow.addColorStop(0, '#9bffe0');
    glow.addColorStop(0.64, '#51dfd869');
    glow.addColorStop(1, '#14467400');
    box(0, 0, 320, 180, glow);
    for (let y = -48; y <= 48; y++) {
      const dx = Math.round(Math.sqrt(48 ** 2 - y * y));
      box(121 - dx, y + 81, dx * 2, 1, y < 0 ? '#beffe8' : '#9dffdb');
    }
    for (let i = 0; i < 54; i++) box(r.int(12, 275), r.int(26, 129), r.int(3, 58), r.int(1, 3), '#4cbdbc38');
    for (let i = 0; i < 22; i++) {
      const x = r.int(0, 316),
        y = r.int(76, 147);
      box(x, y, 13, 74, '#19507855');
      for (let j = 0; j < 8; j++) box(x + j, y - j * 3, 15 - j * 2, 4, '#1555756a');
      for (let j = y + 5; j < 133; j += 10) box(x + 5, j, 2, 4, '#ffeca15c');
    }
    const stone = ['#20152f', '#272043', '#302648', '#27213d', '#171634'];
    for (let i = 0; i < 26; i++) {
      const width = 21 + (i % 2) * 4 + Math.max(0, Math.round(69 - 18 * Math.sqrt(i)));
      for (const x of [0, 320 - width]) {
        box(x, 6 * i, width, 6, '#14122b');
        for (let j = 0; j < width - 9; j += 14) box(x + j, 6 * i + 1, 13, 5, r.pick(stone));
        box(x, 6 * i, width, 1, '#47365d');
      }
    }
    for (const x of [40, 278]) {
      const h = x === 40 ? 49 : 69;
      box(x, 0, 2, h, '#1b1334');
      for (let i = 0; i < h; i += 5) box(x, i, 1, 2, '#765072');
      box(x - 6, h - 1, 14, 17, '#331d35');
      box(x - 4, h + 2, 10, 11, '#ef6736');
      box(x - 2, h + 3, 6, 9, '#ffde82');
      box(x - 7, h + 15, 16, 3, '#1b1430');
      const fire = g.createRadialGradient(x, h + 8, 1, x, h + 8, 28);
      fire.addColorStop(0, '#ffaf4abf');
      fire.addColorStop(1, '#ff420900');
      box(x - 28, h - 20, 56, 56, fire);
    }
    box(0, 136, 320, 44, '#130e24');
    for (let y = 140; y < 180; y += 8)
      for (let x = y % 16 ? -8 : 0; x <= 320; x += 19) box(x, y, 18, 7, r.pick(stone));
    for (let i = 0; i < 320; i++) {
      const y = r.int(134, 137);
      box(i, y, 1, 4, '#267b8b');
      box(i, y, 1, 1, '#71f2cf');
      if (r.chance(0.21)) box(i, 140, 1, r.int(3, 18), '#13656c');
    }
    for (let i = 0; i < 83; i++)
      box(r.int(0, 320), r.int(0, 180), 1, 1, r.pick(['#ff9145', '#ffdd8e', '#affff5']));
    const { columns, width, height } = sheet;
    function draw(frame, x, y, k = 1) {
      g.drawImage(
        sheetImage,
        (frame % columns) * width,
        Math.floor(frame / columns) * height,
        width,
        height,
        x - width * k * 0.5,
        y - height * k * 0.5,
        width * k,
        height * k
      );
    }
    draw(poses.bat + 5, 218, 48, 1.6);
    draw(poses.guard, 245, 104, 1.58);
    draw(poses.hound + 1, 173, 123, 1.6);
    draw(poses.ranger, 105, 99, 2);
  });
  b.panel(art, [0, 0, 0], 16, 9, { shadow: false });
  return b.root;
}
