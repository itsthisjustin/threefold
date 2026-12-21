import { builder, rng } from 'threefold/authoring';
import { actorPanel, spriteMaterial, sheet, poses, boots, clips } from 'threefold/generators/sprites';
import { addEffects } from './vale/effects.js';
import { addSounds } from './lib/soundtrack.js';
import { layer, pixelArt, artwork, gameHud, touchPad } from './lib/showcase.js';

export const id = 'showcase_sidescroller';
export const stage = false;
export const description = 'Pixel Vale • An ambush on the flooded battlements.';
export const views = { hero: { eye: [0, 0, 12], target: [0, 0, 0], fov: 38, viewmodel: true } };
export const pad = touchPad(views.hero, 8, ['dash', 'jump', 'strike']);

// The same ledges place the bricks, the spawns and the landing tests.
export function encounter({ seed = 73, gap = 64, foes = 9 } = {}) {
  if (!Number.isInteger(foes) || foes < 7 || foes > 12 || !Number.isInteger(gap) || gap < 48 || gap > 92)
    throw new Error('Invalid encounter');
  const r = rng(seed).child('battlements');
  const edge = 298,
    far = edge + gap,
    rise = r.int(19, 30),
    floor = 256 - rise;
  const spawns = [
    ['bat', 212],
    ['bat', far + 30],
    ['bat', 516],
    ['hound', 144],
    ['hound', 461],
    ['guard', far + 17],
    ['guard', 551],
    ['guard', 63],
    ['bat', 109],
    ['hound', 202],
    ['bat', 581],
    ['guard', 508],
  ]
    .slice(0, foes)
    .map(([kind, cell], i) => {
      const left = cell < edge,
        x = cell + r.int(-6, 6);
      const foot = left ? 256 : floor;
      const y = foot - (kind === 'bat' ? r.int(81, 107) : kind === 'hound' ? 8 : 20);
      return {
        kind,
        left,
        x,
        y,
        first: poses[kind],
        phase: i * 1.4 + r.float(),
        speed: r.range(0.84, 1.12) * (kind === 'guard' ? 35 : kind === 'hound' ? 61 : 41),
      };
    });
  return { edge, far, floor, spawns };
}

export default function battlements({ playable = false, ...options } = {}) {
  const plan = encounter(options);

  const b = builder(),
    r = rng(options.seed ?? 73);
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
        { cutout: z !== 24 }
      )
    );
  plane(24, (g, p, poly, glow) => {
    const sky = g.createLinearGradient(0, 0, 0, 360);
    ['#111837', '#354485', '#18b5c2', '#82ffda', '#237093', '#161233'].forEach((c, i) =>
      sky.addColorStop(i / 5, c)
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
    if (!playable)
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
          y + 111
        );
        p(x + 4, y + 3, 4, 82, '#c52655');
        p(x + 22, y + 6, 3, 75, '#481641');
        poly('#ff7842', x + 10, y + 45, x + 17, y + 19, x + 22, y + 45, x + 17, y + 62);
      }
  });
  function masonry(g, p, x, y, w, h) {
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
        for (let k = 0; k < 5; k++) p(x + i + r.int(0, 18), y + j + r.int(2, 9), r.int(1, 5), 2, '#160e294c');
      }
    g.restore();
  }
  plane(15, (g, p, poly, glow) => {
    for (const x of [6, 540]) {
      masonry(g, p, x, -10, 89, 360);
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
    p(278, 285, plan.far - 256, 75, water);
    const reflections = rng(81);
    for (let i = 0; i < 230; i++) {
      const u = reflections.int(278, plan.far + 4),
        v = reflections.int(285, 359);
      p(u, v, reflections.int(1, 18), 1, reflections.pick(['#1c3f68', '#128cac', '#55ced0', '#23235c']));
    }
  });
  // The actor plane is at a distance of 12. Keeping the landing surface
  // beside it avoids sliding the ledge under a planted foot as we track.
  plane(12.045, (g, p, poly, glow) => {
    for (const [x, y, w] of [
      [-5, 259, plan.edge + 5],
      [plan.far, plan.floor + 3, 655 - plan.far],
    ]) {
      masonry(g, p, x, y, w, 150);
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
      const y = x === 82 ? 205 : plan.floor - 51;
      p(x - 3, y, 6, 49, dark);
      p(x - 13, y, 26, 7, steel);
      if (!playable)
        for (let i = 0; i < 22; i++) {
          const a = x + r.int(-10, 10);
          poly(i < 13 ? fire : gold, a, y, a + r.int(-9, 3), y - r.int(8, i < 13 ? 42 : 21), a + 6, y);
        }
      glow(x, y - 10, 83, '#ff4c13');
      glow(x, y - 10, 24, '#ffcc44');
    }
  });
  const unit = (24 * Math.tan((views.hero.fov * Math.PI) / 360)) / 360;
  function prop(id, x, y, depth, meta, build) {
    return b.moving(id, [(x - 320) * unit, (180 - y) * unit, depth], meta, build);
  }
  const cloth = spriteMaterial(options, playable ? 'upper' : 'full');
  const effects = playable ? addEffects(b, unit, plan, options.seed) : undefined;
  if (playable) {
    const footing = spriteMaterial(options, 'boots');
    prop('footwork', 260, 237, 0.027, {}, () => actorPanel(b, footing, unit, 0, boots));
    const shade = artwork(
      64,
      8,
      (g) => {
        g.fillStyle = dark;
        g.fillRect(0, 2, 64, 4);
        g.fillRect(9, 0, 44, 8);
      },
      { cutout: true }
    );
    const shadow = (id, x, floor) =>
      prop(id, x, floor + 1, -0.018, {}, () => {
        b.panel(shade, [0, 0, 0], 32 * unit, 4 * unit, { shadow: false });
      });
    shadow('footShadow', 260, 256);
    for (const [i, spawn] of plan.spawns.entries())
      if (spawn.kind !== 'bat') shadow('shade' + i, spawn.x, spawn.left ? 256 : plan.floor);
  }
  const { columns, rows } = sheet;
  for (const [i, foe] of plan.spawns.entries()) {
    const actor = prop('enemy' + i, foe.x, foe.y, 0.002 * i, {}, () => actorPanel(b, cloth, unit, foe.first));
    if (foe.left) actor.rotation.y = Math.PI;
  }
  const ranger = prop(
    'ranger',
    260,
    237,
    0.03,
    playable
      ? {
          script: './scripts/sidescroller.ts',
          props: {
            pad,
            unit,
            columns,
            rows,
            cell: sheet.cell,
            boots,
            clips,
            effects,
            ...plan,
            reach: (options.blade ?? 49) + 21,
          },
        }
      : {},
    () => actorPanel(b, cloth, unit, 0)
  );

  function effect(id, x, y, width, height, draw, depth = 0.05) {
    const map = artwork(
      width * 2,
      height * 2,
      (g) => {
        g.scale(2, 2);
        draw((u, v, w, h, c) => {
          g.fillStyle = c;
          g.fillRect(Math.round(u), Math.round(v), Math.round(w), Math.round(h));
        });
      },
      { cutout: true }
    );
    prop(id, x, y, depth, {}, () => {
      const panel = b.panel(map, [0, 0, 0], width * unit, height * unit, { shadow: false });
      const ix = Array.from(panel.geometry.index.array);
      panel.geometry.setIndex(ix.concat(ix.slice().reverse()));
    }).userData.previewHidden = playable;
  }
  if (playable) {
    effect('heartGem', 241, 228, 28, 34, (p) => {
      for (let i = 0; i < 14; i++) {
        const h = i < 4 ? 3 - i : i - 4;
        const w = 10 - Math.abs(i - 5);
        p(14 - w, 8 + i, w * 2, 1, '#fa3150');
        if (i < 4) p(14 - h, 8 + i, h * 2, 1, '#130e29');
        if (i < 7) p(14 - w, 8 + i, 2, 1, '#ffceb3');
      }
      p(12, 11, 3, 9, '#fff6d7');
      p(9, 14, 9, 3, '#fff6d7');
      p(4, 4, 2, 3, '#fff6d7');
      p(19, 24, 2, 4, gold);
    });
    effect(
      'sealGate',
      600,
      plan.floor - 31,
      52,
      62,
      (p) => {
        for (let i = 0; i < 26; i++) {
          const w = Math.floor((14 - Math.abs(i - 13)) * 0.67);
          for (const sign of [-1, 1]) {
            p(25 + sign * w, 18 + i, 2, 2, ice);
            p(25 + sign * 2 * w, 9 + i * 1.64, 2, 3, '#00c6d0');
          }
        }
        p(25, 21, 2, 20, '#fff9df');
        p(20, 29, 12, 2, '#fff9df');
      },
      -0.026
    );
    ranger.userData.threefold.props.sounds = addSounds(
      b.root,
      new URL('./sounds/sidescroller/', import.meta.url),
      {
        wind: { loop: true, volume: 0.34 },
        blade: 0.48,
        leap: 0.68,
        parry: 0.5,
        seal: 0.63,
      }
    );
  }
  plane(11.8, (g, p, poly, glow) => {
    for (let i = 0; i < (playable ? 52 : 260); i++) {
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
      { transparent: true }
    )
  );
  if (playable) {
    b.moving('rangerHud', [0, 0, 0], { viewmodel: { near: 0.01, fov: views.hero.fov } }, () => {
      const card = gameHud(b, { eye: [0, 0, 0], target: [0, 0, -1], fov: views.hero.fov }, 8, {
        title: 'FOES VANQUISHED',
        count: plan.spawns.length,
        clear: 'VALE CLEARED',
        pad,
        accent: '#5affdf',
        ink: '#130e29',
        controller: [
          ['LS', 'MOVE'],
          [0, 'JUMP'],
          [2, 'STRIKE'],
          [1, 'DASH'],
          [3, 'RESTART'],
          ['START', 'PAUSE'],
        ],
        controls: [
          ['A D', 'MOVE'],
          ['W', 'JUMP'],
          ['E', 'STRIKE'],
          ['SHIFT', 'DASH'],
          ['F', 'RESTART'],
        ],
      });
      card(null, 1137, 63, 238, 78, (g) => {
        g.fillStyle = '#130e29';
        g.fillRect(0, 0, 238, 78);
        g.font = 'bold 20px monospace';
        g.fillStyle = '#ffeec6';
        g.fillText('LIFE', 20, 34);
        g.fillText('DASH', 150, 34);
        g.fillStyle = '#513348';
        g.fillRect(20, 48, 110, 12);
        g.fillRect(150, 48, 66, 12);
      });
      for (let i = 0; i < 4; i++) {
        const dash = i === 3,
          w = dash ? 66 : 34;
        card(
          dash ? 'ready' : 'life' + i,
          dash ? 1199 : 1054 + 38 * i,
          78,
          w,
          12,
          (g) => {
            g.fillStyle = dash ? '#5affdf' : '#ff4766';
            g.fillRect(0, 0, w, 12);
          },
          0.006,
          true
        );
      }
      for (const [id, text] of [
        ['cross', 'JUMP THE GAP  >'],
        ['finish', 'REACH THE SEAL  >'],
        ['returnHint', '<  CLEAR THE LEFT BANK'],
      ])
        card(id, 640, 65, 300, 48, (g) => {
          g.fillStyle = '#130e29';
          g.fillRect(0, 0, 300, 48);
          g.font = 'bold 20px monospace';
          g.textAlign = 'center';
          g.fillStyle = ice;
          g.fillText(text, 150, 31);
        });
    });
  }
  return b.root;
}
