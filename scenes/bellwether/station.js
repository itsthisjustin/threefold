import { contact, drape, textile } from './textiles.js';
import * as T from 'three';
import { canvas, rng } from 'threefold/authoring';

const black = 0x1b2325,
  iron = 0x303d42,
  chrome = 0xc9c5b7,
  olive = 0x646649,
  khaki = 0x9c8760,
  wood = 0x905d40,
  walnut = 0x694331,
  cream = 0xdac9a4,
  red = 0x964834,
  bulb = 0xffd882;
// Local X runs along the wall toward the street, Z projects into the bay.
export function furnish({ b, box, mat, detail }) {
  const { rod } = detail,
    r = rng(82446).float;
  const h = 0.89;
  function print(w, h, paint) {
    const sheet = canvas(w, h),
      c = sheet.getContext('2d');
    paint(c);
    const map = new T.CanvasTexture(sheet);
    map.wrapS = map.wrapT = T.RepeatWrapping;
    map.colorSpace = T.SRGBColorSpace;
    return new T.MeshStandardMaterial({ map, roughness: 0.91 });
  }
  const plan = print(768, 768, (c) => {
    c.fillStyle = '#decc9d';
    c.fillRect(0, 0, 768, 768);
    c.save();
    c.translate(311, 342);
    c.rotate(-0.41);
    for (let x = -640; x < 700; x += 62)
      for (let y = -700; y < 700; y += 42) {
        c.fillStyle = ['#cdb88e', '#c7af8b', '#c2b998', '#b5b38b', '#ccaa84'][Math.floor(r() * 5)];
        c.fillRect(x, y, 56, 36);
        c.fillStyle = '#8d796747';
        for (let k = 0; k < 5; k++) c.fillRect(x + 4 + k * 10, y + 4, 7, 27);
      }
    c.restore();
    function road(color, width, dy) {
      c.strokeStyle = color;
      c.lineWidth = width;
      c.beginPath();
      c.moveTo(685 + dy, -20);
      c.bezierCurveTo(389 + dy, 302, 984 + dy, 427, 335 + dy, 631);
      c.lineTo(214 + dy, 809);
      c.stroke();
    }
    road('#efe3bb', 77, 0);
    road('#759b9f', 55, 0);
    c.strokeStyle = '#b36338';
    c.lineWidth = 5;
    c.beginPath();
    c.moveTo(-1, 352);
    c.lineTo(311, 209);
    c.lineTo(460, 481);
    c.lineTo(800, 310);
    c.stroke();
    c.font = 'bold 19px serif';
    c.fillStyle = '#574932';
    c.fillText('W I L L O W', 157, 409);
    for (let j = 1; j < 4; j++) {
      c.fillStyle = '#3d261727';
      c.fillRect(0, j * 192, 768, 5);
      c.fillRect(j * 192, 0, 4, 768);
      c.fillStyle = '#fff4dd55';
      c.fillRect(0, j * 192 + 5, 768, 4);
      c.fillRect(j * 192 + 4, 0, 3, 768);
    }
  });
  const paper = print(256, 384, (c) => {
    c.fillStyle = '#ecdcb5';
    c.fillRect(0, 0, 256, 384);
    c.fillStyle = '#564935';
    c.font = 'bold 23px serif';
    c.fillText('WORK ORDER', 22, 48);
    c.fillRect(15, 59, 226, 3);
    for (let i = 0; i < 16; i++)
      for (let j = 0; j < 21; j++) if (r() > 0.22) c.fillRect(22 + 10 * j, 88 + i * 16, 9, 1 + r() * 3);
    c.strokeStyle = '#924d35';
    c.lineWidth = 4;
    c.strokeRect(137, 337, 85, 29);
  });
  const grille = print(192, 256, (c) => {
    c.fillStyle = '#5f604c';
    c.fillRect(0, 0, 192, 256);
    c.fillStyle = '#151918';
    for (let i = 0; i < 12; i++)
      for (let j = 0; j < 15; j++) {
        c.beginPath();
        c.ellipse(i * 16 + 5 + (j % 2) * 7, j * 17 + 5, 5, 8, 0.23, 0, Math.PI * 2);
        c.fill();
      }
  });
  const pad = print(512, 384, (c) => {
    c.fillStyle = '#425852';
    c.fillRect(0, 0, 512, 384);
    c.fillStyle = '#c7cf9877';
    for (let i = 0; i < 32; i++) {
      c.fillRect(i * 16, 0, 1, 384);
      c.fillRect(0, i * 16, 512, 1);
    }
    c.strokeStyle = '#ddd5a9';
    c.strokeRect(11, 11, 490, 362);
  });
  const metal = (a, b, d) => rod(chrome, a, b, d);
  const post = (color, x, y, z, r, height) => rod(color, [x, y, z], [x, y + height, z], r);
  function pull(x, y, z) {
    for (const s of [-1, 1]) metal([x + s * 0.092, y, z], [x + s * 0.092, y, z + 0.045], 0.011);
    metal([x - 0.097, y, z + 0.044], [x + 0.097, y, z + 0.044], 0.013);
  }
  function pedestal(x, w, color, parts=false) {
    box(black, x, 0.071, 0.48, w - 0.05, 0.14, 0.72);
    if (parts) {
      // The top drawer has a hollow bay. All dimensions below are local to it.
      box(color,x,.339,.48,w,.464,.799,.009);
      for (const sign of [-1,1]) box(color,x+sign*(w/2-.01),.69,.48,.019,.237,.799,.004);
      box(black,x,.69,.09,w-.04,.23,.022);
    } else box(color, x, 0.467, 0.48, w, 0.72, 0.799, 0.012);
    for (let i = 0; i < 3; i++) {
      const y = 0.234 + i * 0.228;
      if (parts && i===2) {
        b.moving('partsTray',[x,y,.891],{
          script:'./scripts/tray.ts', props:{axis:[0,0,1],distance:.392,duration:.41},
          container:{capacity:1},
        },()=>{
          box(color,0,0,0,w-.026,.218,.032,.005);
          box(iron,0,.058,.022,.173,.046,.009,.003);
          const label=print(512,128,c=>{
            c.fillStyle='#eeb961'; c.fillRect(0,0,512,128);
            c.fillStyle='#462214'; c.font='bold 93px monospace'; c.fillText('FUSES',100,95);
          });
          b.panel(label,[0,.058,.027],.159,.039);
          pull(0,-.013,.018);
          box(iron,0,-.088,-.27,w-.055,.018,.518,.003);
          for (const sign of [-1,1]) box(iron,sign*(w/2-.035),-.009,-.269,.012,.148,.502);
          box(iron,0,-.009,-.514,w-.065,.148,.012);
          box(khaki,0,-.074,-.187,.35,.011,.273,.003);
          b.moving('spareFuse',[0,-.033,-.161],{script:'./scripts/fuse.ts'},()=>{
            box(0xe23e29,0,0,0,.161,.059,.082,.008);
            for (const sign of [-1,1]) {
              box(chrome,.074*sign,0,0,.032,.065,.088,.004);
              box(0xcaa156,.095*sign,0,0,.03,.014,.05);
            }
            box(cream,0,.03,0,.076,.002,.048);
            box(red,0,.032,0,.056,.002,.008);
          });
        });
        continue;
      }
      box(color, x, y, 0.891, w - 0.026, 0.218, 0.032, 0.005);
      box(iron, x, y + 0.058, 0.913, 0.129, 0.042, 0.009, 0.003);
      box(cream, x, y + 0.058, 0.92, 0.116, 0.028, 0.005);
      pull(x, y - 0.013, 0.909);
      for (let j = 0; j < 8; j++)
        box(0xb3a98b, x + (r() - 0.5) * w * 0.9, y + 0.099, 0.908, 0.003 + r() * 0.019, 0.002, 0.002);
    }
  }
  function lamp(x, y, z, reach) {
    post(iron, x, y, z, 0.095, 0.022);
    const a = [x, y + 0.04, z],
      d = [x - reach * 0.46, y + 0.354, z + 0.024],
      e = [x + reach, y + 0.635, z + 0.13];
    for (const s of [-0.012, 0.012]) {
      const side = (v) => [v[0] + s, v[1], v[2]];
      rod(iron, side(a), side(d), 0.008);
      rod(iron, side(d), side(e), 0.008);
    }
    for (const q of [a, d, e]) rod(black, [q[0], q[1], q[2] - 0.021], [q[0], q[1], q[2] + 0.021], 0.025);
    b.at(e, [12, 0, reach * 41], () => {
      post(iron, 0, -0.076, 0, 0.048, 0.085);
      rod(iron, [0, -0.06, 0], [0, -0.165, 0], 0.065, { r2: 0.145 });
      post(black, 0, -0.177, 0, 0.148, 0.015);
      post(bulb, 0, -0.182, 0, 0.138, 0.005);
      b.oval(mat(bulb), [0, -0.182, 0], 0.082, 0.067, 0.082);
    });
  }
  function caseBox(x, y, z, w, d, c) {
    box(c, x, y + 0.139, z, w, 0.277, d, 0.028);
    box(black, x, y + 0.211, z, w + 0.004, 0.012, d + 0.01);
    box(c, x, y + 0.254, z, w + 0.012, 0.07, d + 0.012, 0.012);
    for (const s of [-1, 1]) {
      box(iron, x + s * w * 0.334, y + 0.21, z + d / 2, 0.044, 0.084, 0.022, 0.004);
      box(black, x + s * w * 0.322, y + 0.294, z, 0.041, 0.017, d);
    }
    pull(x, y + 0.163, z + d / 2);
  }
  function mug(x, z) {
    post(0xe0d3ba, x, h, z, 0.061, 0.124);
    post(black, x, h + 0.124, z, 0.062, 0.004);
    post(0x513c2a, x, h + 0.129, z, 0.053, 0.002);
    b.loop(mat(cream), [x + 0.063, h + 0.064, z], 0.037, 0.009);
  }
  b.at([-3.91, 0, 10], 90, () => {
    contact(b, -0.93, 0, 1.31, 1.1, 1.12);
    contact(b, -0.22, 0, 0.65, 1.99, 1.63);
    contact(b, 1.06, 0, 0.57, 1.81, 1.38);
    contact(b, -2.29, 0, 0.71, 3.45, 1.85);
    drape(b, textile('cloth'), -1.89, 0.911, 0.793, 0.28, 0.312, 0.391);
    contact(b, -0.313, h, 0.411, 1.09, 0.973);
    contact(b, -1.355, h, 0.36, 0.27, 0.247);
    contact(b, -2.175, h, 0.93, 0.5, 0.36);
    // Work surfaces and edge damage at the vise.
    // Keep the top at h. The substrate ends at the underside of the
    // planks so no exposed faces compete for the same depth.
    const plank = 0.032,
      base = 0.108 - plank;
    box(0x9d7652, -2.42, h - plank - base / 2, 0.55, 2.63, base, 1.094, 0.008);
    for (let j = 0; j < 6; j++)
      box(0x967568, -2.42, h - plank / 2, 0.092 + j * 0.182, 2.63, plank, 0.18, 0.003);
    for (let j = 0; j < 115; j++)
      box(
        r() > 0.45 ? khaki : walnut,
        -3.73 + r() * 2.61,
        h - 0.041 - r() * 0.057,
        1.097,
        0.006 + r() * 0.024,
        0.002 + r() * 0.007,
        0.002,
      );
    box(0xb7ac97, -0.28, h - 0.043, 0.49, 1.61, 0.086, 0.976, 0.012);
    pedestal(-1.49, 0.52, olive);
    pedestal(-3.37, 0.58, olive);
    pedestal(0.26, 0.46, 0x9f9788, true);
    box(iron, -0.99, 0.423, 0.488, 0.076, 0.836, 0.822);
    caseBox(-2.15, 0.03, 0.61, 0.66, 0.6, 0x625e50);
    caseBox(-2.8, 0.03, 0.655, 0.554, 0.57, iron);
    b.panel(pad, [-1.65, h + 0.004, 0.67], 0.85, 0.58, { rotation: [-90, 0, 0] });
    box(walnut, -1.52, h + 0.023, 0.712, 0.292, 0.036, 0.181, 0.004);
    box(cream, -1.52, h + 0.043, 0.712, 0.284, 0.008, 0.18);
    for (let i = 0; i < 14; i++)
      b.loop(mat(iron), [-1.65 + i * 0.02, h + 0.038, 0.622], 0.023, 0.002, { rotation: [0, 90, 0] });
    rod(black, [-1.56, h + 0.056, 0.673], [-1.44, h + 0.056, 0.77], 0.007);
    mug(-1.355, 0.36);
    mug(0.296, 0.684);
    // Fixed jaw, sliding jaw, lead screw and drop handle.
    const vx = -2.175;
    post(red, vx, h, 0.928, 0.14, 0.04);
    box(red, vx, 1.005, 0.983, 0.196, 0.152, 0.272, 0.026);
    for (const z of [0.824, 1.116]) {
      box(red, vx, 1.065, z, 0.276, 0.166, 0.095, 0.013);
      box(iron, vx, 1.144, z, 0.282, 0.036, 0.092, 0.006);
    }
    metal([vx, 1.014, 1.146], [vx, 1.014, 1.24], 0.033);
    post(chrome, vx, 0.763, 1.221, 0.009, 0.316);
    for (const y of [0.758, 1.081]) post(iron, vx, y, 1.221, 0.016, 0.017);
    lamp(-2.02, h, 0.204, 0.18);
    lamp(0.366, h, 0.216, -0.186);
    post(olive, -1.786, h, 0.205, 0.069, 0.144);
    for (let i = 0; i < 10; i++)
      rod(
        i % 3 ? wood : chrome,
        [-1.786, h + 0.06, 0.205],
        [-1.86 + r() * 0.147, h + 0.221 + r() * 0.102, 0.14 + r() * 0.117],
        0.006,
      );
    for (let j = 0; j < 3; j++) {
      box(iron, -0.87, h + 0.05 + j * 0.096, 0.186, 0.318, 0.09, 0.277, 0.007);
      box(khaki, -0.87, h + 0.05 + j * 0.096, 0.327, 0.116, 0.031, 0.006);
    }
    // Wall map, repair slips and pins.
    box(walnut, -1.02, 1.91, 0.047, 2.39, 1.174, 0.078, 0.009);
    box(0x94643f, -1.02, 1.91, 0.091, 2.309, 1.093, 0.021);
    b.panel(plan, [-1.104, 1.905, 0.108], 1.06, 1.018);
    for (let i = 0; i < 6; i++) {
      const x = i < 3 ? -1.91 : -0.271,
        y = 1.547 + (i % 3) * 0.353;
      if (i === 1 || i === 3) {
        box(cream, x, y, 0.117, 0.315, 0.249, 0.01);
        box(0x998872, x, y, 0.124, 0.292, 0.216, 0.006);
        for (let k = 0; k < 7; k++) {
          const h = 0.04 + r() * 0.12;
          box(k % 2 ? iron : walnut, x - 0.119 + k * 0.04, y - 0.094 + h / 2, 0.13, 0.037, h, 0.005);
        }
      } else
        b.panel(paper, [x, y, 0.112], i === 2 ? 0.199 : 0.269, i === 2 ? 0.216 : 0.328).rotation.z =
          r() * 0.156 - 0.078;
      rod(i % 2 ? red : black, [x, y + 0.134, 0.109], [x, y + 0.134, 0.128], 0.014);
    }
    for (const s of [-1, 1])
      for (const t of [-1, 1])
        rod(
          red,
          [-1.104 + s * 0.49, 1.905 + t * 0.471, 0.11],
          [-1.104 + s * 0.49, 1.905 + t * 0.471, 0.136],
          0.013,
        );
    // Riveted two-door steel cabinet and parts rack.
    box(olive, 1.07, 1.04, 0.4, 1.03, 2.04, 0.772, 0.016);
    for (const s of [-1, 1]) {
      const x = 1.07 + s * 0.252;
      box(black, x, 1.07, 0.785, 0.502, 1.932, 0.027);
      box(olive, x, 1.07, 0.802, 0.492, 1.921, 0.026, 0.009);
      for (const y of [0.332, 1.788]) b.panel(grille, [x, y, 0.817], 0.339, 0.282);
      for (const y of [0.195, 1.83]) box(iron, x + 0.217 * s, y, 0.829, 0.026, 0.143, 0.028);
      const k = 1.07 + s * 0.06;
      metal([k, 0.99, 0.868], [k, 1.14, 0.868], 0.013);
      for (const y of [0.99, 1.14]) metal([k, y, 0.815], [k, y, 0.868], 0.013);
      for (let i = 0; i < 48; i++)
        box(
          0xb7a880,
          x + (i % 2 ? 1 : -1) * (0.239 - r() * 0.014),
          0.14 + r() * 1.86,
          0.817,
          0.002 + r() * 0.005,
          0.007 + r() * 0.017,
          0.002,
        );
    }
    caseBox(0.82, 2.06, 0.357, 0.433, 0.49, iron);
    caseBox(1.332, 2.06, 0.357, 0.474, 0.418, khaki);
    for (const x of [1.61, 1.913]) for (const z of [0.08, 0.66]) box(iron, x, 0.91, z, 0.027, 1.82, 0.027);
    for (let i = 0; i < 5; i++) {
      box(iron, 1.76, 0.158 + i * 0.411, 0.366, 0.343, 0.033, 0.648);
      box(i % 2 ? red : 0x847157, 1.76, 0.282 + i * 0.411, 0.371, 0.254, 0.216, 0.504, 0.015);
      box(cream, 1.76, 0.279 + i * 0.411, 0.63, 0.112, 0.045, 0.009);
    }
    box(0x6f6243, 1.042, 2.193, 0.632, 0.61, 0.249, 0.311, 0.085);
    for (const x of [0.862, 1.22]) box(0x4a4532, x, 2.195, 0.634, 0.048, 0.257, 0.324, 0.02);
    b.loop(mat(walnut), [1.04, 2.286, 0.638], 0.127, 0.012);
    // Five-spoke shop chair.
    b.at([-0.93, 0, 1.31], -18, () => {
      post(chrome, 0, 0.079, 0, 0.043, 0.396);
      box(0x594836, 0, 0.474, 0, 0.463, 0.104, 0.424, 0.047);
      box(iron, 0, 0.62, 0.208, 0.062, 0.414, 0.038, 0.008);
      box(0x594836, 0, 0.828, 0.191, 0.436, 0.305, 0.089, 0.041).rotation.x = 0.11;
      for (let j = 0; j < 5; j++)
        b.at([0, 0, 0], 72 * j, () => {
          rod(iron, [0, 0.135, 0], [0.265, 0.076, 0], 0.026);
          rod(black, [0.265, 0.044, -0.021], [0.265, 0.044, 0.021], 0.043);
        });
    });
  });
}
