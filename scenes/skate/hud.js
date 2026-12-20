// Flat viewmodel cards. Glyphs and changing prompts share texture sheets.
import { artwork, selectCell } from 'threefold/generators/paint';
const ink = '#141424',
  warm = '#ff713f',
  paper = '#fff6da',
  mint = '#80faeb';

export function scoreboard(b) {
  const labels = [];
  const letters = (g, txt, x, y, size, color = paper, align = 'left', max = 800) => {
    g.fillStyle = color;
    g.font = 'italic 1000 ' + size + 'px sans-serif';
    g.textAlign = align;
    g.textBaseline = 'middle';
    g.fillText(txt, x, y, max);
  };
  const plate = (g, w, h, color = ink) => {
    g.beginPath();
    g.moveTo(12, 0);
    g.lineTo(w, 0);
    g.lineTo(w - 12, h);
    g.lineTo(0, h);
    g.fillStyle = color;
    g.fill();
  };
  const digits = artwork(34, 48, (g, i) => letters(g, String(i), 17, 25, 42, paper, 'center', 32), {
    rows: 10,
    cutout: true,
  });
  const tile = (id, x, y, w, h, art, rows = 1, anchor = 'left', visible = true, depth = 1, initial = 0) => {
    const material =
      typeof art === 'function' ? artwork(w, h, (g, i) => art(g, i, w, h), { cutout: true, rows }) : art;
    const unit = (2 * depth * Math.tan(Math.PI / 6)) / 720;
    const u = anchor === 'left' ? x : anchor === 'right' ? 1280 - x : 640 + x;
    const panel = b.moving(id, [(u - 640) * unit, (360 - y) * unit, -depth], () => {
      const mesh = b.panel(material, [0, 0, 0], w * unit, h * unit, { shadow: false });
      if (rows > 1) selectCell(mesh, 1, rows, initial);
    });
    panel.userData.previewHidden = !visible;
    labels.push({ id, x, y, w, h, rows, anchor, depth, initial });
  };
  const number = (id, n, x, y, w, anchor, initial = '') => {
    for (let i = 0; i < n; i++)
      tile(
        id + i,
        x + (i - (n - 1) / 2) * w * (anchor === 'right' ? -1 : 1),
        y,
        w,
        (w * 48) / 34,
        digits,
        10,
        anchor,
        i >= n - initial.length,
        0.97,
        Number(initial.padStart(n, '0')[i])
      );
  };
  b.moving('scoreboard', [0, 0, 0], { viewmodel: { near: 0.01, fov: 60 } }, () => {
    tile('pointsCard', 170, 55, 302, 74, (g) => {
      plate(g, 302, 74);
      letters(g, 'SCORE', 22, 23, 20, warm);
      letters(g, 'BEST', 22, 52, 16, mint);
    });
    number('points', 7, 212, 42, 22, 'left', '0');
    number('best', 7, 238, 70, 14, 'left', '0');
    tile(
      'clockCard',
      99,
      55,
      159,
      74,
      (g) => {
        plate(g, 159, 74);
        letters(g, ':', 67, 38, 35, paper, 'center');
      },
      1,
      'right'
    );
    number('minute', 1, 134, 55, 28, 'right', '1');
    number('second', 2, 76, 55, 28, 'right', '30');
    tile(
      'pause',
      224,
      55,
      74,
      72,
      (g) => {
        plate(g, 74, 72);
        g.fillStyle = mint;
        g.fillRect(26, 20, 7, 32);
        g.fillRect(41, 20, 7, 32);
      },
      1,
      'right'
    );
    const acts = [
      '',
      'OLLIE',
      'KICKFLIP',
      'HEELFLIP',
      'SHOVE-IT',
      '360 FLIP',
      '50-50 GRIND',
      'MANUAL',
      'BANKED',
      'BAIL',
      'AIR',
      'TRANSFER',
      'CLEAN CATCH',
    ];
    tile(
      'call',
      144,
      606,
      250,
      54,
      (g, i, w, h) => {
        plate(g, w, h, i === 9 ? warm : i === 8 ? mint : paper);
        letters(g, acts[i], w / 2, h / 2 + 1, 27, ink, 'center', 212);
      },
      acts.length,
      'left',
      false
    );
    tile(
      'comboCard',
      135,
      659,
      232,
      48,
      (g, i, w, h) => {
        plate(g, w, h);
        letters(g, i ? '+' : '×', i ? 38 : 154, 26, 26, mint, 'center');
      },
      2,
      'left',
      false
    );
    number('scoreLine', 7, 102, 659, 17, 'left');
    number('factor', 2, 208, 659, 20, 'left');
    number('credit', 7, 152, 659, 18, 'left');
    const hints = [
      'WASD  RIDE     SPACE  OLLIE     J K L V  TRICKS     E  GRIND     SHIFT  MANUAL',
      'SWIPE FOR TRICKS     /     TAP TO OLLIE     /     HOLD GRIND NEAR A RAIL',
      'LS  RIDE     A  OLLIE     X B LB LT  TRICKS     Y  GRIND     RB  MANUAL',
    ];
    tile(
      'keys',
      0,
      661,
      995,
      54,
      (g, i, w, h) => {
        plate(g, w, h);
        letters(g, hints[i], w / 2, h / 2, 23, paper, 'center', w - 68);
      },
      3,
      'center'
    );
    for (let i = 0; i < 4; i++) {
      const glyphs = [
        ['SPC', 'J', 'K', 'L'],
        ['↑', '←', '→', '↓'],
        ['A', 'X', 'LT', 'B'],
      ];
      tile(
        'stamp' + i,
        51 + i * 60,
        115,
        65,
        34,
        (g, row, w, h) => {
          const complete = row % 2 === 1;
          plate(g, w, h, complete ? warm : ink);
          letters(
            g,
            glyphs[Math.floor(row / 2)][i],
            w / 2,
            h / 2 + 1,
            18,
            complete ? ink : paper,
            'center',
            42
          );
        },
        6
      );
    }
    const calls = ['OLLIE', 'KICKFLIP', 'HEELFLIP', 'SHOVE-IT'];
    tile(
      'goal',
      167,
      155,
      298,
      37,
      (g, i, w, h) => {
        plate(g, w, h, mint);
        const name =
          i < 4
            ? 'NEXT   /   ' + calls[i]
            : ['G   /   START LINE', 'TAP FOR LINE', 'LS CLICK   /   LINE', 'LINE COMPLETE'][i - 4];
        letters(g, name, w / 2, h / 2 + 1, 20, ink, 'center', w - 32);
      },
      8,
      'left',
      false
    );
    tile(
      'overlay',
      0,
      340,
      582,
      158,
      (g, i, w, h) => {
        plate(g, w, h);
        letters(g, i < 3 ? 'PAUSED' : 'TIME UP', w / 2, 54, 62, warm, 'center');
        letters(
          g,
          [
            'P   RESUME       F   RESTART',
            'TAP TO RESUME',
            'START   RESUME       BACK   RESTART',
            'F   NEW RUN',
            'TAP FOR A NEW RUN',
            'BACK   NEW RUN',
          ][i],
          w / 2,
          119,
          25,
          paper,
          'center',
          w - 60
        );
      },
      6,
      'center',
      false,
      0.9
    );
    for (const [id, x, text, anchor] of [
      ['turnL', 80, '◀', 'left'],
      ['turnR', 201, '▶', 'left'],
      ['railBtn', 87, 'GRIND', 'right'],
      ['manualBtn', 213, 'MANUAL', 'right'],
    ]) {
      tile(
        id,
        x,
        635,
        124,
        96,
        (g, row, w, h) => {
          plate(g, w, h, row ? mint : ink);
          letters(g, text, w / 2, h / 2, 27, row ? ink : paper, 'center', w - 30);
        },
        2,
        anchor,
        false
      );
    }
    tile(
      'balance',
      0,
      574,
      256,
      21,
      (g) => {
        plate(g, 256, 21);
        g.fillStyle = mint;
        g.fillRect(22, 7, 157, 7);
        g.fillStyle = warm;
        g.fillRect(179, 7, 55, 7);
      },
      1,
      'center',
      false
    );
    tile(
      'needle',
      0,
      574,
      9,
      31,
      (g) => {
        g.fillStyle = paper;
        g.fillRect(0, 0, 9, 31);
      },
      1,
      'center',
      false,
      0.93
    );
  });
  return labels;
}
