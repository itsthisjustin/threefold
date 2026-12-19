import * as THREE from 'three';
import { builder, rng } from 'threefold/authoring';
import { artwork, layer, gameHud } from './lib/showcase.js';

export const id = 'showcase_wave_shooter';
export const stage = false;
export const description = 'Last Stop • A survivor cornered outside a roadside market.';
export const views = { hero: { eye: [32, 32, 32], target: [0, 0.65, 0], fov: 13 } };

export default function lastStop({ playable = false } = {}) {
  const b = builder(),
    r = rng(331);
  const mats = new Map();
  function mat(color, emissiveIntensity = 0) {
    const key = color + '_' + emissiveIntensity;
    if (!mats.has(key))
      mats.set(
        key,
        new THREE.MeshStandardMaterial({ color, roughness: 0.84, emissive: color, emissiveIntensity }),
      );
    return mats.get(key);
  }
  const black = mat('#1a1c20'),
    iron = mat('#434648'),
    glass = mat('#21383f'),
    cream = mat('#e3d5af'),
    red = mat('#9c2c21'),
    brass = mat('#e5a839'),
    wood = mat('#895b35'),
    lamp = mat('#ffb134', 3);
  const box = (m, x, y, z, w, h, d, rot = 0) => b.box(m, [x, y, z], w, h, d, { rotation: [0, rot, 0] });
  function sign(text, w, h, bg, fg) {
    return artwork(w, h, (g) => {
      g.fillStyle = bg;
      g.fillRect(0, 0, w, h);
      g.font = '900 ' + Math.floor(h * 0.76) + 'px sans-serif';
      g.fillStyle = fg;
      g.textAlign = 'center';
      g.fillText(text, w / 2, h * 0.76, w * 0.91);
    });
  }
  // Gravel, tar repairs and faded highway paint.
  const road = new THREE.MeshStandardMaterial({ roughness: 0.94 });
  road.map = artwork(1536, 1536, (g) => {
    g.fillStyle = '#595956';
    g.fillRect(0, 0, 1536, 1536);
    for (let i = 0; i < 88000; i++) {
      g.fillStyle = r.pick(['#2d252328', '#10172029', '#dacdb122']);
      g.fillRect(r.int(0, 1535), r.int(0, 1535), r.int(1, 6), r.int(1, 3));
    }
    for (let i = 0; i < 170; i++) {
      let x = r.int(0, 1536),
        y = r.int(0, 1536);
      g.strokeStyle = '#25222b80';
      g.beginPath();
      g.moveTo(x, y);
      for (let j = 0; j < 13; j++) g.lineTo((x += r.int(-9, 9)), (y += r.int(0, 9)));
      g.stroke();
    }
    for (const y of [761, 772])
      for (let x = 0; x < 1536; x += 2) {
        g.fillStyle = r.chance(0.15) ? '#ac8650' : '#edb84b';
        g.fillRect(x, y, 2, r.int(4, 6));
      }
    for (const y of [602, 934]) {
      g.fillStyle = '#c2b698';
      g.fillRect(0, y, 1536, 4);
    }
    for (let i = 0; i < 32; i++) {
      const x = r.int(400, 1136),
        y = r.int(600, 935);
      for (let j = 0; j < 42; j++) {
        const s = r.range(1, 9);
        g.fillStyle = '#551e1cc0';
        g.fillRect(x + r.range(-35, 35) / s, y + r.range(-60, 60) / s, s, s * 0.7);
      }
    }
  }).emissiveMap;
  b.panel(road, [0, 0, 0], 36, 36, { rotation: [-90, 0, 0] });
  const tufts = rng(778);
  const grass = new THREE.MeshStandardMaterial({
    map: artwork(1536, 576, (g) => {
      g.fillStyle = '#555c2c';
      g.fillRect(0, 0, 1536, 576);
      for (let i = 0; i < 5200; i++) {
        const x = tufts.int(0, 1536),
          y = tufts.int(0, 576);
        g.fillStyle = tufts.pick(['#292e17aa', '#a4a83ea0', '#ce94307a', '#7c853ca8']);
        for (let j = 0; j < 40; j++)
          g.fillRect(x + tufts.int(-15, 15), y + tufts.int(-14, 14), tufts.int(1, 4), tufts.int(1, 6));
      }
    }).emissiveMap,
  });
  for (const side of [-1, 1]) {
    b.panel(grass, [0, 0.045, side * 10.5], 32, 12, { rotation: [-90, 0, 0] });
    for (let i = -12; i <= 12; i++) {
      box(mat(r.pick(['#938c79', '#a89b8c', '#999281'])), i * 1.33, 0.09, side * 5.39, 1.31, 0.16, 2.23);
      box(cream, i * 1.33, 0.095, side * 4.18, 1.31, 0.19, 0.17);
    }
    for (let i = 0; i < 420; i++) {
      const x = r.range(-14, 14),
        z = side * r.range(3.5, 7.9);
      box(
        mat(r.pick(['#8e692c', '#715631', '#b79043', '#504530'])),
        x,
        Math.abs(z) < 4.1 ? 0.014 : Math.abs(z) > 6.51 ? 0.054 : 0.184,
        z,
        r.range(0.04, 0.19),
        0.012,
        0.067,
        r.range(0, 180),
      );
    }
  }
  // Patchy verge, split rails and trees framing the street.
  for (let i = 0; i < 1500; i++) {
    const x = r.range(-10, 11),
      z = r.range(6.5, 11);
    const leaf = mat(r.pick(['#4c5633', '#777944', '#a19646', '#425132', '#565827']));
    b.box(leaf, [x, 0.087, z], 0.026, r.range(0.09, 0.29), 0.023, {
      rotation: [r.int(-37, 37), 0, r.int(-30, 30)],
    });
  }
  for (let x = -10; x < 10; x += 1.8) {
    box(wood, x, 0.66, 7.38, 0.16, 1.27, 0.16);
    for (const y of [0.4, 1]) box(wood, x + 0.9, y, 7.35, 1.8, 0.16, 0.11);
  }
  // Split the crown into overlapping sprays. Cutouts let the sun reach the
  // lower boughs and cast individual leaf shadows on the pavement.
  const forest = rng(928);
  const leaves = ['#244137', '#456231', '#798332', '#a6a33e', '#d7b840', '#b3541c', '#e68a21', '#ffbd41'];
  const sprays = [0, 1, 2, 4, 5].map((first) => {
    const map = artwork(256, 256, (g) => {
      for (let i = 0; i < 42; i++) {
        const angle = forest.range(0, Math.PI * 2),
          d = forest.range(8, 100);
        const x = 128 + d * Math.cos(angle),
          y = 128 + d * Math.sin(angle);
        g.strokeStyle = '#423523';
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(128, 128);
        g.lineTo(x, y);
        g.stroke();
        for (let j = 0; j < 28; j++) {
          g.save();
          g.translate(x + forest.range(-20, 20), y + forest.range(-17, 17));
          g.rotate(forest.range(-1.6, 1.6));
          g.fillStyle = leaves[first + forest.int(0, 2)];
          g.beginPath();
          g.ellipse(0, 0, forest.range(6, 13), forest.range(3, 6), 0, 0, Math.PI * 2);
          g.fill();
          g.restore();
        }
      }
    }).emissiveMap;
    return new THREE.MeshStandardMaterial({ map, alphaTest: 0.34, side: THREE.DoubleSide, roughness: 1 });
  });
  const bark = mat('#503a2c');
  function tree(x, z, h, autumn) {
    const fork = [x - 0.1, h * 0.46, z + 0.12];
    b.rod(bark, [x, 0, z], fork, 0.16, { r2: 0.1 });
    for (let j = 0; j < 13; j++) {
      const a = j * 2.4,
        d = 1.13 * (1 - j / 17);
      const tip = [x + d * Math.cos(a), h * (0.61 + j * 0.039), z + d * Math.sin(a)];
      b.rod(bark, fork, tip, 0.068, { r2: 0.018, segments: 6 });
      for (let k = 0; k < 6; k++) {
        const phi = k * 2.4;
        const end = [
          tip[0] + 0.4 * Math.cos(phi),
          tip[1] + forest.range(0.12, 0.62),
          tip[2] + 0.4 * Math.sin(phi),
        ];
        b.rod(bark, tip, end, 0.025, { r2: 0.006, segments: 4 });
        const tone = autumn ? 3 + (j > 6 ? 1 : 0) : Math.min(2, Math.floor((j + k) / 6));
        b.panel(sprays[tone], end, 1.3, 1.2, {
          rotation: [forest.range(-85, -8), forest.range(-65, 65), k * 42],
        });
      }
    }
  }
  tree(-5, 7, 3.9, false);
  tree(-1.6, 9.2, 3.1, true);
  tree(2.5, 9.2, 2.8, false);
  tree(5, 9.6, 3.7, false);
  tree(9, -7, 4, true);
  tree(10, -5, 3, false);
  tree(-10, 6.9, 4, true);

  const shadow = artwork(
    128,
    128,
    (g) => {
      const grad = g.createRadialGradient(64, 64, 3, 64, 64, 64);
      grad.addColorStop(0, '#090a14dd');
      grad.addColorStop(0.5, '#090a1499');
      grad.addColorStop(1, '#090a1400');
      g.fillStyle = grad;
      g.fillRect(0, 0, 128, 128);
    },
    { transparent: true },
  );
  // Boarded storefront.
  box(mat('#804736'), -3, 2, -9.12, 15, 4, 5);
  for (let i = 0; i < 21; i++)
    for (let j = 0; j < 32; j++)
      box(
        mat(r.pick(['#974f37', '#9e5842', '#753f30', '#925039'])),
        -10.3 + j * 0.46 + (i % 2) * 0.23,
        0.21 + i * 0.18,
        -6.6,
        0.448,
        0.169,
        0.055,
      );
  for (const x of [-9, -6, -3, 0, 3]) {
    box(cream, x, 1.56, -6.55, 2.7, 2.42, 0.13);
    box(glass, x, 1.56, -6.44, 2.52, 2.22, 0.12);
    for (const u of [-0.64, 0, 0.64]) box(iron, x + u, 1.56, -6.35, 0.043, 2.25, 0.055);
    for (const y of [0.78, 1.23, 1.64])
      b.box(wood, [x, y, -6.29], 2.77, 0.21, 0.09, { rotation: [0, 0, r.int(-16, 16)] });
  }
  for (let i = 0; i < 48; i++)
    b.box(i % 2 ? red : cream, [-10.32 + i * 0.31, 2.99, -6], 0.31, 0.16, 1.43, { rotation: [17, 0, 0] });
  box(red, -3, 3.73, -6.45, 15, 0.96, 0.42);
  b.panel(sign('PINE   MART', 768, 100, '#982c21', '#ffe5a2'), [-0.5, 3.74, -6.22], 6.8, 0.88);
  box(iron, -3, 4.28, -9, 15.27, 0.19, 5.4);
  for (const x of [5.4, 7.35]) {
    box(mat('#365445'), x, 0.87, -5.66, 1.87, 1.42, 1.38);
    box(black, x, 1.61, -5.66, 1.96, 0.14, 1.44);
    for (const u of [-0.69, 0, 0.69]) box(iron, x + u, 0.84, -4.96, 0.065, 1.29, 0.08);
  }
  function car(x, z, turn, body) {
    b.at([x, 0, z], turn, () => {
      b.panel(shadow, [0, 0.026, 0], 6.7, 3.6, { rotation: [-90, 0, 0], shadow: false });
      box(black, 0, 0.45, 0, 4.43, 0.35, 1.83);
      b.box(body, [0, 0.78, 0], 4.55, 0.68, 1.93, { bevel: 0.13 });
      b.box(glass, [-0.18, 1.31, 0], 2.54, 0.75, 1.75, { bevel: 0.21 });
      b.box(body, [-0.18, 1.7, 0], 2.13, 0.11, 1.63, { bevel: 0.05 });
      for (const end of [-1, 1]) {
        b.box(glass, [-0.18 + end * 1.18, 1.366, 0], 0.09, 0.79, 1.65, { rotation: [0, 0, end * 34] });
        for (const side of [-1, 1]) {
          b.box(body, [-0.18 + end * 1.18, 1.366, side * 0.83], 0.086, 0.79, 0.08, {
            rotation: [0, 0, end * 34],
          });
          box(iron, end * 1.68 - 0.12, 1.125, side * 0.7, 0.77, 0.012, 0.016);
        }
      }
      if (body === cream) {
        box(black, 0, 1.81, 0, 0.32, 0.1, 1.4);
        for (const side of [-1, 1]) {
          const tint = side > 0 ? 0x008dff : 0xff2121;
          box(mat(tint, 2), 0, 1.93, side * 0.43, 0.29, 0.18, 0.55);
          b.light([0, 2.07, side * 0.51], tint, 4.5, 3);
          box(black, 0, 0.83, side * 0.972, 2.14, 0.25, 0.03);
        }
      }
      for (const s of [-1, 1]) {
        box(iron, s * 2.27, 0.56, 0, 0.15, 0.18, 1.91);
        box(black, s * 2.28, 0.84, 0, 0.06, 0.28, 0.81);
        for (let j = 0; j < 4; j++) box(iron, s * 2.32, 0.74 + 0.062 * j, 0, 0.02, 0.019, 0.77);
        box(cream, s * 2.36, 0.57, 0, 0.02, 0.12, 0.41);
        box(black, 0.88, 1.2, s * 1.03, 0.18, 0.12, 0.23);
        box(iron, -0.12, 0.85, s * 0.968, 0.019, 0.54, 0.01);
        for (const t of [-1, 1]) {
          box(s === 1 ? cream : red, s * 2.28, 0.88, t * 0.66, 0.07, 0.2, 0.4);
          b.rod(black, [s * 1.46, 0.41, t * 0.76], [s * 1.46, 0.41, t * 1.025], 0.415);
          b.rod(iron, [s * 1.46, 0.41, t * 1.02], [s * 1.46, 0.41, t * 1.04], 0.23);
          box(body, s * 0.72 - 0.22, 1.37, t * 0.87, 0.09, 0.58, 0.08);
          box(iron, s * 0.52 - 0.31, 1, t * 0.97, 0.19, 0.048, 0.03);
        }
        box(body, -0.17, 1.37, s * 0.87, 0.095, 0.65, 0.08);
        box(black, 0, 0.59, s * 0.97, 2.08, 0.065, 0.03);
      }
    });
  }
  car(-4.75, 2.65, -12, mat('#376d71'));
  car(4, -3.03, 184, mat('#ad6135'));
  car(7, 3, 7, cream);
  // Survivor and shambling crowd. Limbs follow the local forward (+Z) axis.
  let enemies = 0;
  function figure(x, z, yaw, player = false) {
    const skin = mat(player ? '#dca479' : r.pick(['#949377', '#b4a27f', '#899876']));
    const shirt = mat(player ? '#cb5b22' : r.pick(['#5e2631', '#394953', '#776f54', '#394434', '#8f9584']));
    const pants = mat(r.pick(['#273343', '#3c3837', '#383e47']));
    const stride = r.range(0.13, 0.39);
    const id = player ? 'survivor' : 'zombie' + enemies;
    // Draw the original artwork around joint pivots without changing its rest pose.
    function joint(name, y, draw) {
      if (!playable) return draw();
      b.moving(id + name, [0, y, 0], () => b.at([0, -y, 0], 0, draw));
    }
    const actor = b.at([x, Math.abs(z) > 4.15 ? 0.18 : 0, z], yaw, () => {
      b.panel(shadow, [0, 0.031, 0], 1.47, 1.28, { rotation: [-90, 0, 0], shadow: false });
      joint('Body', 0, () => {
        const limb = (m, a, c, radius) => b.rod(m, a, c, radius, { segments: 7 });
        for (const s of [-1, 1]) {
          const t = s * (playable ? 0.08 : stride);
          joint(s < 0 ? 'Left' : 'Right', 0.89, () => {
            b.oval(pants, [s * 0.15, 0.48, t * 0.52 + 0.11], 0.226, 0.236, 0.226);
            limb(pants, [s * 0.13, 0.89, 0], [s * 0.15, 0.48, t * 0.52 + 0.11], 0.122);
            limb(pants, [s * 0.15, 0.48, t * 0.52 + 0.11], [s * 0.18, 0.13, t], 0.102);
            box(black, s * 0.18, 0.09, t + 0.06, 0.21, 0.17, 0.36);
          });
          const hand = player
            ? [s * 0.06, 1.34, 0.59 + s * 0.16]
            : [s * forest.range(0.15, 0.38), forest.range(0.68, 1.58), forest.range(0.57, 0.91)];
          const elbow = [s * 0.31, player ? 1.06 : (hand[1] + 1.27) / 2 - 0.12, 0.38];
          joint(s < 0 ? 'ArmL' : 'ArmR', 1.36, () => {
            limb(shirt, [s * 0.22, 1.36, 0.14], elbow, 0.102);
            limb(player ? shirt : skin, elbow, hand, 0.076);
            b.oval(shirt, [s * 0.21, 1.345, 0.14], 0.225, 0.23, 0.224);
            b.oval(skin, hand, 0.17, 0.17, 0.19);
          });
        }
        b.oval(shirt, [0, 1.18, 0.096], 0.55, 0.69, 0.37, { rotation: [15, 0, 0] });
        b.oval(pants, [0, 0.86, 0], 0.47, 0.29, 0.324);
        b.rod(skin, [0, 1.33, 0.12], [0, 1.59, 0.22], 0.1);
        box(black, 0, 0.9, 0.02, 0.49, 0.09, 0.37);
        b.oval(skin, [0, 1.62, 0.23], 0.329, 0.416, 0.36);
        for (const u of [-0.068, 0.068])
          box(player ? black : mat(0xffb344, 1.8), u, 1.65, 0.394, 0.05, 0.031, 0.02);
        const hair = player ? red : r.pick([wood, black, iron]);
        b.oval(hair, [0, 1.775, 0.205], 0.39, 0.21, 0.41, { segments: 8, rings: 6 });
        box(hair, 0, 1.68, 0.08, 0.33, 0.19, 0.13);
        if (!player && r.chance(0.4)) box(hair, 0, 1.56, 0.09, 0.365, 0.38, 0.16);
        if (player) {
          box(red, 0, 1.76, 0.4, 0.35, 0.05, 0.26);
          b.box(mat('#4d5a31'), [0, 1.25, -0.2], 0.5, 0.59, 0.28, { bevel: 0.055 });
          for (const u of [-0.164, 0.164]) box(black, u, 1.25, -0.344, 0.045, 0.48, 0.024);
          box(wood, 0, 1.36, 0.68, 0.12, 0.125, 0.84);
          box(black, 0, 1.445, 0.94, 0.08, 0.09, 0.93);
          const flash = () => {
            for (let i = 0; i < 12; i++)
              limb(
                lamp,
                [0, 1.44, 1.41],
                [r.range(-0.19, 0.19), r.range(1.24, 1.63), r.range(1.58, 2.02)],
                0.035,
              );
            b.light([0, 1.47, 1.7], 0xff9b31, 18, 3.4, { id: 'muzzle', dynamic: true });
          };
          if (playable) b.moving('flash', [0, 0, 0], flash);
          else flash();
        } else {
          box(red, 0.08, 1.32, 0.295, 0.144, 0.19, 0.03);
          box(red, -0.1, 1.55, 0.401, 0.08, 0.1, 0.01);
        }
      });
    });
    if (playable)
      actor.userData.threefold = player
        ? { id: 'survivor', script: './scripts/wave_shooter.ts', props: { count: enemies } }
        : { id: 'zombie' + enemies++, motion: 'independent' };
    return actor;
  }
  const survivor = figure(-1.45, 1.08, 121, true);
  for (const [x, z] of [
    playable ? [0.43, 0.45] : [1.5, -0.72],
    [2.7, 0.37],
    [3.75, -1.13],
    [5.24, -0.15],
    [6.3, 1],
    [6.9, -1.45],
    [8, -0.05],
    [0.27, -3.31],
    [-0.6, -4.78],
    [-3.9, -2.97],
    [-5.38, -1.43],
    [-6.7, -2],
    [1.4, 3.63],
    [3.74, 4.94],
  ])
    figure(x, z, (Math.atan2(-1.45 - x, 1.08 - z) * 180) / Math.PI + r.range(-14, 14));
  for (const [x, z] of [
    [-7, 7.8],
    [4.65, -4.56],
    [8.9, 8.1],
  ]) {
    box(wood, x, 3, z, 0.18, 6, 0.18);
    box(wood, x, 5.47, z, 0.16, 0.15, 2.3);
    for (const u of [-0.9, 0, 0.9]) {
      box(iron, x, 5.62, z + u, 0.12, 0.28, 0.12);
      b.wire(
        black,
        [
          [x - 15, 5.7, z + u],
          [x - 7, 5.05, z + u],
          [x, 5.7, z + u],
          [x + 7, 5.05, z + u],
          [x + 15, 5.7, z + u],
        ],
        0.018,
      );
    }
  }
  const sun = new THREE.DirectionalLight(0xffcb89, 3.15);
  sun.position.set(-7, 5, 3);
  b.add(sun);
  b.add(new THREE.HemisphereLight(0xbddcff, 0x686d96, 1.42));
  layer(
    b,
    views.hero,
    25,
    artwork(
      1280,
      720,
      (g) => {
        const vignette = g.createRadialGradient(596, 343, 237, 596, 343, 760);
        vignette.addColorStop(0, '#17122900');
        vignette.addColorStop(1, '#110d24aa');
        g.fillStyle = vignette;
        g.fillRect(0, 0, 1280, 720);
        if (playable) return;
        g.fillStyle = '#121816dd';
        g.fillRect(28, 26, 227, 63);
        g.fillRect(1050, 630, 202, 62);
        g.fillStyle = '#ebead6';
        g.font = 'bold 20px monospace';
        g.fillText('DAY 04   18:42', 46, 54);
        g.fillText('12 GA   05 / 24', 1064, 668);
        for (let i = 0; i < 10; i++) {
          g.fillStyle = i < 7 ? '#dd5638' : '#51413b';
          g.fillRect(46 + i * 19, 65, 16, 8);
        }
      },
      { transparent: true },
    ),
  );
  if (playable) {
    survivor.userData.threefold.props.count = enemies;
    gameHud(b, views.hero, 20, {
      title: 'ZOMBIES DOWN', count: enemies, clear: 'WAVE CLEARED',
      accent: '#ffad53', ink: '#171b20',
      controls: [['WASD', 'MOVE'], ['E', 'FIRE'], ['F', 'RESTART']],
    });
  }
  return b.root;
}
