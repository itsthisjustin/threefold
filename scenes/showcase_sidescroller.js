import { builder, rng } from 'threefold/authoring';
import { layer, pixelArt, artwork, gameHud } from './lib/showcase.js';

export const id = 'showcase_sidescroller';
export const stage = false;
export const description = 'Pixel Vale • An ambush on the flooded battlements.';
export const views = { hero: { eye: [0, 0, 12], target: [0, 0, 0], fov: 38 } };

export default function battlements({ playable = false } = {}) {
  const b = builder(),
    r = rng(73);
  const dark = '#100e24',
    ink = '#1f1634',
    steel = '#493355',
    ice = '#9cffff',
    fire = '#ff5223',
    gold = '#ffbb42';
  const lights = [];
  const plane = (z, draw) =>
    layer(
      b,
      views.hero,
      z,
      pixelArt(
        (g, p, poly, glow) => {
          draw(g, p, poly, z === 24 ? glow : (...args) => lights.push(args));
        },
        { cutout: z !== 24 },
      ),
    );
  plane(24, (g, p, poly, glow) => {
    const sky = g.createLinearGradient(0, 0, 0, 360);
    ['#111837', '#354485', '#18b5c2', '#82ffda', '#237093', '#161233'].forEach((c, i) =>
      sky.addColorStop(i / 5, c),
    );
    p(0, 0, 640, 360, sky);
    glow(305, 181, 173, '#4dffbf');
    for (let i = 0; i < 130; i++) p(r.int(0, 600), r.int(30, 260), r.int(12, 130), r.int(1, 4), '#8afcfd18');
    for (let j = 0; j < 2; j++) {
      const color = j ? '#20577d' : '#338ba0';
      for (let x = -20; x < 665; x += r.int(19, 61)) {
        const y = r.int(72, 197) + j * 57,
          w = r.int(10, 27);
        p(x - w, y, w * 2, 300, color);
        poly(color, x - w - 4, y, x, y - 2 * w, x + w + 4, y);
        p(x, y - w * 2 - 13, 1, 20, color);
        p(x - w - 3, y + 3, w * 2 + 6, 4, color);
        for (let k = -w + 4; k < w - 3; k += 7) p(x + k, y + 12, 2, r.int(5, 13), '#6ddcdb');
      }
      const haze = g.createLinearGradient(0, 123, 0, 290);
      haze.addColorStop(0, '#2fffc900');
      haze.addColorStop(1, '#52ffe9');
      p(0, 123, 640, 200, haze);
    }
    for (let i = 0; i < 14; i++) {
      const x = r.int(230, 397),
        y = r.int(66, 136);
      poly(ink, x - 6, y - 3, x, y, x + 4, y - 3, x, y + 2);
    }
  });
  plane(19, (g, p, poly, glow) => {
    // Broken aqueduct, hanging chains and torn pennants.
    for (const x of [-20, 157, 334, 511, 688]) {
      for (let i = 0; i < 177; i++) {
        const bottom = 174 - Math.sqrt(76 ** 2 - Math.min(76, Math.abs(i - 88)) ** 2);
        p(x + i, 81, 1, bottom - 81, '#293964');
      }
      p(x - 12, 154, 25, 179, '#293964');
      p(x - 17, 149, 35, 8, '#36547a');
      p(x - 11, 160, 4, 146, '#307790');
      for (let i = 0; i < 177; i += 13) p(x + i, 75, 9, 8, '#293964');
      for (let i = 0; i < 65; i++) p(x + r.int(0, 176), r.int(83, 94), r.int(2, 9), 2, '#3e517a');
      for (let i = 0; i < 32; i++) p(x + r.int(-18, 17), 151, 1, r.int(4, 46), '#143958');
    }
    for (let i = 0; i < 630; i += 5) {
      const y = 16 + 49 * Math.abs(Math.sin(i / 105));
      p(i, y, 6, 2, ink);
      p(i + 2, y - 1, 2, 4, ink);
    }
    for (const x of [111, 455, 535]) {
      const y = 16 + 49 * Math.abs(Math.sin(x / 105));
      poly(
        '#821542',
        x,
        y,
        x + 32,
        y + 5,
        x + 31,
        y + 107,
        x + 22,
        y + 86,
        x + 20,
        y + 121,
        x + 13,
        y + 99,
        x + 3,
        y + 111,
      );
      p(x + 4, y + 3, 4, 82, '#c52655');
      p(x + 22, y + 6, 3, 75, '#481641');
      poly('#ff7842', x + 10, y + 45, x + 17, y + 19, x + 22, y + 45, x + 17, y + 62);
    }
  });
  plane(15, (g, p, poly, glow) => {
    function masonry(x, y, w, h) {
      g.save();
      g.beginPath();
      g.rect(x, y, w, h);
      g.clip();
      p(x, y, w, h, dark);
      for (let j = 0; j < h - 11; j += 12)
        for (let i = j % 24 ? 0 : -9; i < w - 13; i += 25) {
          const c = r.pick([ink, '#332042', '#282042', '#32274a']);
          p(x + i, y + j, 24, 11, c);
          p(x + i, y + j, 22, 1, steel);
          for (let k = 0; k < 5; k++)
            p(x + i + r.int(0, 18), y + j + r.int(2, 9), r.int(1, 5), 2, '#160e294c');
        }
      g.restore();
    }
    for (const x of [6, 540]) {
      masonry(x, -10, 89, 360);
      for (let y = 4; y < 310; y += 87) {
        p(x - 11, y, 111, 15, dark);
        p(x - 9, y, 109, 5, steel);
        p(x - 5, y + 5, 100, 2, '#755265');
      }
    }
    for (let x = 0; x < 188; x++) {
      const h = 159 - Math.sqrt(188 ** 2 - (188 - x) ** 2);
      for (const u of [x, 639 - x]) {
        p(u, 0, 1, Math.max(h, 0), dark);
        if (h > 0) p(u, h, 1, 8, steel);
      }
    }
    for (const x of [100, 171, 379, 537]) {
      const y = x === 171 ? 95 : x === 379 ? 102 : 155;
      for (let i = 0; i < y; i += 6) {
        p(x, i, 4, 5, dark);
        p(x + 1, i + 1, 2, 3, steel);
        p(x + 1, i + 4, 2, 3, dark);
      }
      p(x - 10, y, 24, 4, dark);
      p(x - 10, y + 27, 24, 5, dark);
      for (let j = -9; j <= 12; j += 6) p(x + j, y, 2, 30, dark);
      if (x === 171 || x === 379) {
        p(x - 6, y + 6, 15, 20, fire);
        p(x - 3, y + 10, 9, 14, gold);
        glow(x, y + 16, 48, '#ff5619');
      }
    }
    // Ripples break up the reflections below the flooded bridge.
    const water = g.createLinearGradient(0, 285, 0, 360);
    water.addColorStop(0, '#1b7596');
    water.addColorStop(1, '#130e33');
    p(278, 285, 111, 75, water);
    const reflections = rng(81);
    for (let i = 0; i < 230; i++) {
      const u = reflections.int(278, 368),
        v = reflections.int(285, 359);
      p(u, v, reflections.int(1, 18), 1, reflections.pick(['#1c3f68', '#128cac', '#55ced0', '#23235c']));
    }
    for (const [x, y, w] of [
      [-5, 259, 303],
      [362, 235, 311],
    ]) {
      masonry(x, y, w, 150);
      for (let i = 0; i < w; i++) {
        const u = x + i,
          h = r.int(0, 6);
        p(u, y - h, 1, h + 6, '#236180');
        p(u, y - h, 1, h + 1, '#28b09a');
        if (r.chance(0.52)) p(u, y - h, 2, 1, ice);
        if (r.chance(0.18)) {
          const n = r.int(10, 67);
          p(u, y + 3, 1, n, '#0e504d');
          for (let j = 3; j < n; j += 3) p(u + r.int(-3, 1), y + j, 3, 2, j < 15 ? '#209889' : '#18566b');
        }
      }
      for (let i = 0; i < w - 21; i += 23) p(x + i, y + 2, 21, 2, '#558590');
    }
    for (const x of [82, 550]) {
      const y = x === 82 ? 205 : 182;
      p(x - 3, y, 6, 49, dark);
      p(x - 13, y, 26, 7, steel);
      for (let i = 0; i < 22; i++) {
        const a = x + r.int(-10, 10);
        poly(i < 13 ? fire : gold, a, y, a + r.int(-9, 3), y - r.int(8, i < 13 ? 42 : 21), a + 6, y);
      }
      glow(x, y - 10, 83, '#ff4c13');
      glow(x, y - 10, 24, '#ffcc44');
    }
  });
  plane(12, (g, p, poly, glow) => {
    // Each row is a brush line on the 640 x 360 pixel grid. The same
    // value ramp gives leather, plate and bone different reflected colours.
    const palette = {
      k: '#110e25',
      v: '#282043',
      b: '#3b3961',
      l: '#716287',
      s: '#acb6cc',
      w: '#fffbd5',
      t: '#29caca',
      i: '#acffff',
      d: '#681c44',
      r: '#c02245',
      f: '#ff4835',
      o: '#ff9652',
      y: '#ffd679',
      m: '#884655',
      a: '#51304a',
    };
    function sprite(x, y, rows, flip = false) {
      rows.forEach((line, j) => {
        for (let i = 0; i < line.length; i++) {
          const color = palette[line[i]];
          if (color) p(x + (flip ? -i : i), y + j, 1, 1, color);
        }
      });
    }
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
      '..kkvkdrfrdkvbbblsvk',
      '....drfrrdkvbbvvvbslk',
      '..drfrddkkvbvvkkvvblsk',
      '.drdddk.kbbvvk..kvbbllk',
      'dddk...kbbvvk....kkvbbsk',
      '......kbbvvk.......kbbsk',
      '.....kvvvvk........kvblk',
      '....kmomvk.........kvvlk',
      '...kvbbvk..........kmmmk',
      '..kvvlvk...........kbbsk',
      '.kvbbvk............kbbvk',
      'kvvvvk.............kvvvk',
      'kkvvk..............kvvbvk',
      'kbbvk..............kkbbblkk',
      'kkkkk..............kkkkkkkkk',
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
      '...kdddkvslvvkkkvvbblvddk',
      '...kdkvbsbvvkk..kvvbbvkdk',
      '....kblslvvk.....kvbbvlkk',
      '...klsllbvk.......kvvlblk',
      '...kbvvvkk.........kvvbslk',
      '...kvbbvk..........kvvbbvk',
      '...kvllvk..........kvvbblk',
      '...kvbbvk...........kvvbvk',
      '..kvlbvvk...........kvvvvk',
      '.klsbbvvk...........kvvbbvk',
      'kbbvvkkk............kkvbbblkk',
      'kkkkkkk.............kkkkkkkkk',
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
      '....k.....kblvk............kvvk',
      '.........kvvk...............kvk',
      '.......kllvk...............kbvk',
      '......kkkkk...............kkkkk',
    ];
    const wing = [
      '............mmooooy',
      '.........mmoyommd',
      '.......moyomdaak',
      '.....mofrddakkk',
      '....offrdaak..k',
      '...mfrdakk',
      '..mrddkvvk',
      '..rdkvblvk',
      '.ddkblkvk',
      '.aklvk.k...k',
      'kblk...k',
      'kvk',
    ];
    function bat(x, y, tilt) {
      sprite(x + 2, y - 10 + tilt, wing);
      sprite(x - 2, y - 10 - tilt, wing, true);
      sprite(x - 6, y - 6, [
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
      ]);
      if (!playable) glow(x, y + 1, 12, '#ff5511');
    }
    // Lift painted regions into separate game objects before adding particles.
    const unit = (24 * Math.tan((views.hero.fov * Math.PI) / 360)) / 360;
    function lift(id, x, y, w, h, props) {
      if (!playable) return;
      const map = artwork(
        w * 2,
        h * 2,
        (ctx) => {
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(g.canvas, x, y, w, h, 0, 0, w * 2, h * 2);
        },
        { cutout: true },
      );
      g.clearRect(x, y, w, h);
      b.moving(id, [(x + w / 2 - 320) * unit, (180 - y - h / 2) * unit, 0], props || {}, () => {
        const sprite = b.panel(map, [0, 0, 0], w * unit, h * unit, { shadow: false });
        // The ranger and blade turn around their Y axis. Give the back the same UVs
        // so the artwork mirrors when facing left, even with backface culling.
        if (id === 'ranger' || id === 'slash') {
          const indices = Array.from(sprite.geometry.index.array);
          sprite.geometry.setIndex(indices.concat(indices.slice().reverse()));
        }
      });
    }
    bat(211, 161, 2);
    bat(346, 146, -2);
    bat(498, 132, 1);
    sprite(160, 241, hound, true);
    sprite(438, 217, hound);
    sprite(378, 194, guard);
    sprite(502, 194, guard);
    for (const x of [378, 502]) {
      poly(dark, x - 22, 211, x + 29, 219, x + 29, 222, x - 22, 214);
      poly('#ff9b54', x - 33, 210, x - 15, 208, x - 20, 212, x - 16, 216);
      p(x + 3, 213, 5, 2, '#bc7866');
      if (!playable) glow(x + 10, 204, 10, '#ff3620');
    }
    lift('enemy0', 187, 145, 48, 28);
    lift('enemy1', 322, 130, 48, 28);
    lift('enemy2', 474, 116, 48, 28);
    lift('enemy3', 120, 239, 44, 20);
    lift('enemy4', 435, 214, 42, 22);
    lift('enemy5', 342, 190, 72, 46);
    lift('enemy6', 466, 190, 72, 46);
    // The hero's scarf and a broken cold edge on the slash.
    for (let i = 0; i < 63; i++) {
      const y = 230 - 9 * Math.sin(i / 15) + 2 * Math.sin(i / 5);
      p(264 - i, y, 1, 7 - i / 10, '#a20e39');
      p(264 - i, y, 1, 4 - i / 17, '#ff2434');
      if (i < 38) p(264 - i, y, 1, 1, '#ffac59');
    }
    sprite(246, 219, ranger);
    for (let i = 0; i < 63; i++) {
      const x = 274 + i,
        y = 236 - i * 0.45;
      p(x, y, 1, 4 - i / 17, '#26d3ec');
      p(x, y, 1, 2 - i / 40, '#faffec');
    }
    lift('ranger', 198, 215, 124, 44, { script: './scripts/sidescroller.ts', props: { unit } });
    for (let i = 0; i < 76; i++) {
      const x = 338 - (i - 40) ** 2 / 29,
        y = 170 + i;
      p(x, y, 1 + i / 15, 1, '#eaffff');
      if (i > 10) p(x - i / 7, y, 1 + i / 7, 1, '#44edff');
      if (i % 4 === 0) p(x - 9, y, 3, 1, ice);
    }
    if (!playable) glow(319, 215, 35, '#38dfff');
    for (let i = 0; i < 45; i++) p(r.int(285, 345), r.int(181, 248), r.int(1, 4), 1, ice);
    lift('slash', 272, 160, 84, 94);
    for (let i = 0; i < 260; i++) {
      const x = r.int(0, 639),
        y = r.int(0, 345);
      p(x, y, r.int(1, 3), 1, r.pick([gold, fire, ice]));
      if (i % 7 === 0) glow(x, y, 6, '#ff4e14');
    }
    for (let x = 0; x < 640; x++) {
      const y = 351 + 18 * Math.sin(x / 46) - r.int(0, 13);
      p(x, y, 1, 65, dark);
      if (r.chance(0.18)) poly(dark, x, y + 9, x - 8, y - r.int(0, 23), x + 8, y + 6);
    }
    if (playable) return;
    // Health and stamina.
    p(24, 23, 128, 16, dark);
    p(27, 26, 101, 6, '#ff2446');
    p(27, 34, 76, 2, '#46f6cf');
    poly(gold, 12, 30, 26, 16, 40, 30, 26, 44);
    poly(ink, 15, 30, 26, 19, 37, 30, 26, 41);
    poly(fire, 21, 30, 26, 22, 31, 30, 26, 38);
  });
  layer(
    b,
    views.hero,
    10,
    pixelArt(
      (g, p, poly, glow) => {
        g.globalAlpha = 0.42;
        for (const args of lights) glow(...args);
      },
      { transparent: true },
    ),
  );
  if (playable)
    gameHud(b, views.hero, 8, {
      title: 'FOES VANQUISHED', count: 7, clear: 'VALE CLEARED',
      accent: '#5affdf', ink: '#130e29',
      controls: [['A D', 'MOVE'], ['W', 'JUMP'], ['E', 'STRIKE'], ['F', 'RESTART']],
    });
  return b.root;
}
