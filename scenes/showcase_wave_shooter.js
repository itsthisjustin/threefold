import * as THREE from 'three';
import { builder, rng } from 'threefold/authoring';
import { street, streetPlan, streetLights } from 'threefold/generators/street';
import { separateCircle, segmentBox } from 'threefold/stdlib/clearance';
import { addSounds } from './lib/soundtrack.js';
import { artwork, layer, gameHud, touchPad } from './lib/showcase.js';

export const id = 'showcase_wave_shooter';
export const stage = false;
export const description = 'Last Stop • A survivor cornered outside a roadside market.';
export const views = { hero: { eye: [32, 32, 32], target: [0, 0.65, 0], fov: 13 } };
export const pad = touchPad(views.hero, 20, ['dodge','reload','fire'], true);

export const spawn = { x: -1.45, z: 1.08 };
const { x: playerX, z: playerZ } = spawn;
const cache = { x: .62, z: -.99 };

// The tour and the scene both use this placement. Keep a direct first shot
// and leave each attacker a clear approach through the parked vehicles.
export function encounter(plan, wave = 0, count = 14) {
  const r = rng(plan.seed).child('approach' + wave);
  const cx = wave ? cache.x : playerX, cz = wave ? cache.z : playerZ;
  const points = wave ? [] : [{ x: .56, z: .34 }];
  for (let i = 0; points.length < count && i < 2400; i++) {
    const x = r.range(-7.65, 7.7), z = r.range(-4.75, 4.63);
    if (x + z > 8.5 || x + z < -9.6 || Math.abs(x - z) > 11.6) continue;
    if (Math.hypot(x - cx, z - cz) < (wave ? 4 : 2.9)) continue;
    if (points.some(p => Math.hypot(x - p.x, z - p.z) < 1.26)) continue;
    if (plan.cover.some(c => separateCircle(c, x, z, .52) ||
      segmentBox(c, x, z, cx, cz, .21) !== undefined)) continue;
    points.push({ x, z });
  }
  if (points.length !== count) throw new RangeError('The street has no more open entry lanes');
  return points;
}

export default function lastStop({ playable = false, ...options } = {}) {
  const b = builder(),
    r = rng(options.seed ?? 331).child('crowd');
  const plan = streetPlan(options);
  b.add(street(plan, { extended: playable }));
  streetLights(b.root, plan);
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
    red = mat('#9c2c21'),
    wood = mat('#895b35'),
    lamp = mat('#ffb134', 3);
  const box = (m, x, y, z, w, h, d, rot = 0) => b.box(m, [x, y, z], w, h, d, { rotation: [0, rot, 0] });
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
            : [s * r.range(0.15, 0.38), r.range(0.68, 1.58), r.range(0.57, 0.91)];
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
            b.light([0, 1.47, 1.7], 0xff9b31, playable ? 0 : 18, 3.4, { id: 'muzzle', dynamic: true });
          };
          if (playable) b.moving('flash', [0, 0, 0], flash).userData.previewHidden = true;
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
  const survivor = figure(playerX, playerZ, 121, true);
  const count = options.crowd ?? 14;
  for (const { x, z } of encounter(plan, 0, count))
    figure(x, z, (Math.atan2(playerX - x, playerZ - z) * 180) / Math.PI + r.range(-14, 14));
  // Paint beyond the HUD so the vignette has no visible edge on wide phones.
  const scale = playable ? 1.5 : 1;
  layer(
    b,
    views.hero,
    25,
    artwork(
      1280,
      720,
      (g) => {
        g.translate(640, 360);
        g.scale(1 / scale, 1 / scale);
        g.translate(-640, -360);
        const vignette = g.createRadialGradient(596, 343, 237, 596, 343, 760);
        vignette.addColorStop(0, '#17122900');
        vignette.addColorStop(1, '#110d24aa');
        g.fillStyle = vignette;
        g.fillRect(640 * (1 - scale), 360 * (1 - scale), 1280 * scale, 720 * scale);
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
    scale,
  );
  if (playable) {
    const [ex, ey, ez] = views.hero.eye, [x, y, z] = views.hero.target;
    survivor.userData.threefold.props = {
      pad, count, cache, cover: plan.cover, second: encounter(plan, 1, count),
      camera: { eye: {x:ex, y:ey, z:ez}, target: {x, y, z}, fov: views.hero.fov * Math.PI / 180 },
    };
    survivor.userData.threefold.props.sounds = addSounds(b.root, new URL('./sounds/wave_shooter/', import.meta.url), {
      street: { loop: true, volume: .24 }, shot: .81, reload: .6, thud: .43, growl: .53,
    });
    const mint = mat('#64ffbb', 2.5);
    b.moving('resupply', [cache.x, .025, cache.z], () => {
      b.box(mat('#1e453b'), [0, .187, 0], .73, .37, .5, { bevel: .038 });
      box(black, 0, .32, 0, .755, .058, .522);
      box(mint, 0, .377, 0, .3, .011, .095);
      box(mint, 0, .378, 0, .092, .013, .3);
      for (let i = 0; i < 32; i++) b.at([0, 0, 0], i * 11.25, () =>
        box(mint, 0, .016, .8, .14, .018, .05));
    }).userData.previewHidden = true;
    b.light([cache.x, .62, cache.z], 0x6effa6, 0, 2.76, { id: 'beacon', dynamic: true });
    const card = gameHud(b, views.hero, 20, {
      title: 'ZOMBIES DOWN', count, clear: 'BLOCK CLEARED',
      pad, accent: '#ffad53', ink: '#171b20',
      controller: [['LS','MOVE'],['RS','AIM + FIRE'],[0,'AUTO FIRE'],[2,'RELOAD'],[1,'DODGE'],[3,'RESTART']],
      controls: [['WASD', 'MOVE'], ['E', 'AUTO FIRE'], ['CLICK', 'AIM'], ['R', 'RELOAD'], ['SHIFT', 'DODGE']],
    });
    card(null, 1093, 63, 320, 78, g => {
      g.fillStyle = '#171b20'; g.fillRect(0, 0, 320, 78);
      g.fillStyle = '#fff2d0'; g.font = 'bold 19px monospace';
      g.fillText('HEALTH', 22, 33); g.fillText('MAGAZINE', 145, 33);
      g.fillStyle = '#493e45'; g.fillRect(22, 46, 91, 12); g.fillRect(145, 44, 150, 17);
    });
    function meter(id, count, x, stride, w, h, color) {
      for (let i = 0; i < count; i++)
        card(id + i, x + i * stride, 76, w, h, g => {
          g.fillStyle = color; g.fillRect(0, 0, w, h);
        }, .02, true);
    }
    meter('heart', 3, 968, 32, 27, 12, '#ef6550');
    meter('round', 6, 1088, 26, 19, 17, '#ffbc67');
    for (const [name, text, x, y, w] of [
      ['first', 'WAVE  1 / 2', 385, 49, 155], ['second', 'WAVE  2 / 2', 385, 49, 155],
      ['loading', 'RELOADING', 1174, 126, 157], ['incoming', 'SECOND WAVE INBOUND', 640, 157, 305],
      ['supply', 'REACH THE GREEN KIT   /   WASD OR TAP', 640, 157, 510],
      ['hit', 'HIT', 988, 126, 109], ['dash', 'DODGE', 385, 101, 155],
    ]) card(name, x, y, w, 44, g => {
      g.fillStyle = name === 'hit' ? '#ec6149' : '#171b20'; g.fillRect(0, 0, w, 44);
      g.font = 'bold 20px monospace'; g.textAlign = 'center';
      g.fillStyle = name === 'hit' ? '#15191b' : '#ffbc67'; g.fillText(text, w / 2, 29);
    }, .04, name === 'first');
  }
  return b.root;
}
