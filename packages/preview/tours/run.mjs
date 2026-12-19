// Deterministic scene tours, for both targets.
//
// A tour is a list of steps (export const tours = { default: [...] }):
//   { screenshot: "name" }                     save <out>/<name>.png
//   { view: "entrance" }                       inspection camera at a named view
//   { camera: { position, lookAt, fov } }      inspection camera
//   { player: { position, yaw, pitch } }       teleport the player (setup only)
//   { walk: [x, z], tolerance?, timeout? }     walk there through collision (gameplay)
//   { look: { yaw, pitch } | { at: [x,y,z] } | { object: "id" } }
//   { use: true }                              "use" whatever the player looks at (raycast)
//   { input: { press: 'e' } }                  real keyboard input into the game (Defold's own
//   { input: { hold: 'w', seconds: 1.5 } }       input system: the same path as a player's keys);
//                                                hold lasts `seconds` of game time
//   { input: { hold: ['w', 'a'], seconds } }
//   { until: { objects: { gate: { open: true } } }, timeout: 4 } // in-game seconds
//   { input: { mouse: [dx, dy], steps: 10 } }  real mouse movement over the game (mouse look)
//   { reset: true }                            back to the initial state (objects, inventory,
//                                                events, player at spawn)
//   { interact: "id" } / { activate: "id" }    activate an object directly (inspection)
//   { settle: true }                           wait until moving parts stop
//   { flashlight: true|false }
//   { wait: seconds }                          game seconds (wall seconds without a game clock)
//   { assert: { inventory: {...}, objects: { id: { open: true } },
//               player: { near: [x,y,z], within: m, x_min, x_max, z_min, z_max },
//               events: [{ type, object }, ...],   // appear in this order (others may interleave)
//               no_events: [{ object: 'door' }],    // no event matches any of these
//               counts: { latched: 1, 'opening:door': 1 } } } // events by type[:object]
//   { fps: 30 }                                update rate (frames per second) from here on
//   { reload: true }                           leave and come back: reload the game, keeping
//                                                its saved state (persistent objects, inventory)
// Any step may carry expect: { field: value } checked against its result.
// Gameplay steps (walk, use, player, look) need a player: on the browser
// target they are reported as skipped. Teleporting does not prove a player can
// get somewhere; only walk does.

import path from 'node:path';
import { open } from '../automation/session.mjs';
import { openNative } from '../automation/native.mjs';

const GAMEPLAY = new Set(['walk', 'use', 'player', 'look', 'input']);
const sleep = (s) => new Promise((ok) => setTimeout(ok, s * 1000));
const keyName = (k) => /^[a-z]$/i.test(k) ? 'Key' + k.toUpperCase() : /^\d$/.test(k) ? 'Digit' + k : k;
const partial = (want, got) => Object.entries(want).every(([k, v]) => JSON.stringify(got?.[k]) === JSON.stringify(v));

async function input(s, spec) {
  const { page } = s;
  // Absolute pointing uses the same top-left, normalized space as touch.
  if (spec.click || spec.point) {
    const [u, v] = spec.click ?? spec.point;
    if (!(u >= 0 && u <= 1 && v >= 0 && v <= 1)) throw Error('Expected normalized canvas coordinates');
    const box = await page.locator('canvas').first().boundingBox();
    const x = box.x + u * box.width, y = box.y + v * box.height;
    await page.mouse.move(x, y);
    s.pointer = [x, y];
    if (spec.click) {
      await page.mouse.down();
      try { await s.run({ cmd: 'state' }); } finally { await page.mouse.up(); }
    }
  }
  // A path in normalized canvas coordinates. A single point is a tap.
  if (spec.touch) {
    const rect = await page.locator('canvas').first().boundingBox();
    const session = await page.context().newCDPSession(page);
    try {
      for (const [i, [x, y]] of spec.touch.entries()) {
        await session.send('Input.dispatchTouchEvent', {
          type: i ? 'touchMove' : 'touchStart',
          touchPoints: [{ x: rect.x + x * rect.width, y: rect.y + y * rect.height }],
        });
        await s.run({ cmd: 'state' });
      }
      await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } finally { await session.detach(); }
  }
  if (spec.press) {
    for (const k of [].concat(spec.press)) { await page.keyboard.down(keyName(k)); await sleep(0.1); await page.keyboard.up(keyName(k)); }
  }
  if (spec.mouse) {
    // continue from where the pointer is (the first time: enter at the centre)
    if (!s.pointer) { const box = await page.locator('canvas').first().boundingBox(); s.pointer = [box.x + box.width / 2, box.y + box.height / 2]; await page.mouse.move(...s.pointer); await sleep(0.05); }
    let [x, y] = s.pointer;
    const n = spec.steps || 10;
    for (let i = 0; i < n; i++) { x += spec.mouse[0] / n; y += spec.mouse[1] / n; await page.mouse.move(x, y); await sleep(0.02); }
    s.pointer = [x, y];
  }
  if (spec.hold) {
    const keys = [].concat(spec.hold).map(keyName);
    // held for `seconds` of game time (the game's clock: with a fixed step
    // the game may run slower or faster than the wall clock)
    const t0 = (await s.run({ cmd: 'state' })).clock;
    for (const k of keys) await page.keyboard.down(k);
    if (typeof t0 === 'number') { while (((await s.run({ cmd: 'state' })).clock ?? Infinity) - t0 < (spec.seconds ?? 1)) await sleep(0.02); }
    else await sleep(spec.seconds ?? 1);
    for (const k of keys) await page.keyboard.up(k);
  }
  await sleep(0.1);
  const st = await s.run({ cmd: 'state' });
  return { player: st.player };
}

function kindOf(step) {
  for (const k of ['screenshot', 'view', 'camera', 'player', 'walk', 'look', 'use', 'input', 'reset', 'fps', 'reload', 'interact', 'activate', 'settle', 'flashlight', 'wait', 'until', 'animation', 'assert', 'lighting']) if (k in step) return k;
  return null;
}

// uniform values (float32 in the engine): every number within 0.001, at any depth
function near(v, a) {
  if (typeof v === 'number') return typeof a === 'number' && Math.abs(v - a) <= 1e-3;
  if (Array.isArray(v)) return Array.isArray(a) && a.length === v.length && v.every((x, i) => near(x, a[i]));
  if (v && typeof v === 'object') return !!a && typeof a === 'object' && Object.entries(v).every(([k, x]) => near(x, a[k]));
  return JSON.stringify(v) === JSON.stringify(a);
}
function matchNear(expected, actual, where, out) {
  for (const [k, v] of Object.entries(expected)) {
    const a = actual?.[k];
    if (v && typeof v === 'object' && !Array.isArray(v)) matchNear(v, a, `${where}.${k}`, out);
    else if (!near(v, a)) out.push(`${where}.${k}: expected ${JSON.stringify(v)} (within 0.001), got ${JSON.stringify(a)}`);
  }
  return out;
}

function match(expected, actual, where, out) {
  for (const [k, v] of Object.entries(expected)) {
    const a = actual?.[k];
    if (v && typeof v === 'object' && !Array.isArray(v)) match(v, a, `${where}.${k}`, out);
    // number arrays (positions): equal within 1 mm, the two engines' float paths differ
    else if (Array.isArray(v) && v.length && v.every((x) => typeof x === 'number') && Array.isArray(a) && a.length === v.length) {
      if (v.some((x, i) => Math.abs(x - a[i]) > 1e-3)) out.push(`${where}.${k}: expected ${JSON.stringify(v)} (within 0.001), got ${JSON.stringify(a)}`);
    }
    else if (JSON.stringify(a) !== JSON.stringify(v)) out.push(`${where}.${k}: expected ${JSON.stringify(v)}, got ${JSON.stringify(a)}`);
  }
  return out;
}

// target 'native': url is the native game's binary (a desktop bundle)
export async function runTour(browser, url, steps, { target, outDir, fps, log = () => {}, beforeClose }) {
  // real keyboard/mouse input needs OS permission natively: such a tour is
  // not run at all (its assertions depend on that input), and says why
  if (target === 'native' && steps.some((st) => kindOf(st) === 'input')) {
    const why = 'real keyboard/mouse input on a native build needs Accessibility permission for this process; not available';
    log(`  unverified: ${why}`);
    return { ok: null, unverified: [why], target, timing: null, steps: [], failures: [], final_state: null, ms: 0 };
  }
  const s = target === 'native' ? await openNative(url) : await open(browser, url, { target });
  const results = [], failures = [], unverified = [];
  const t0 = Date.now();
  const engine = target === 'defold' || target === 'native';
  try {
    const hasPlayer = !!(await s.run({ cmd: 'state' })).player;
    let timing = null;
    if (fps && engine) timing = await s.run({ cmd: 'timing', fps });
    for (const [i, step] of steps.entries()) {
      const kind = kindOf(step);
      const started = Date.now();
      const r = { step: i, kind, ok: true };
      try {
        if (!kind) throw new Error(`unknown step ${JSON.stringify(step)}`);
        if (GAMEPLAY.has(kind) && !hasPlayer && !(kind === 'input' && engine)) { r.skipped = `gameplay step needs a player (target ${target})`; results.push(r); log(`  ${i} ${kind}: skipped (${r.skipped})`); continue; }
        let res;
        switch (kind) {
          case 'screenshot':
            try { r.file = await s.screenshot(path.join(outDir, `${step.screenshot}.png`)); } catch (e) {
              if (!e.unsupported) throw e;
              r.unverified = e.message; unverified.push(`screenshot ${step.screenshot}: ${e.message}`);
            }
            break;
          case 'view': res = await s.run({ cmd: 'view', name: step.view }); break;
          case 'camera': res = await s.run({ cmd: 'camera', ...step.camera }); break;
          case 'player': res = await s.run({ cmd: 'player', ...step.player }); break;
          case 'walk': res = await s.run({ cmd: 'walk', to: step.walk, tolerance: step.tolerance, timeout: step.timeout }, 120000); break;
          case 'look': res = await s.run({ cmd: 'look', ...step.look }); break;
          case 'use': res = await s.run({ cmd: 'use' }); break;
          case 'input': res = await input(s, step.input); break;
          case 'reset': res = await s.run({ cmd: 'reset' }); break;
          case 'fps': res = await s.run({ cmd: 'timing', fps: step.fps }); break;
          case 'reload': await s.reload(); res = { reloaded: true }; if (fps && engine) await s.run({ cmd: 'timing', fps }); break;
          case 'interact': case 'activate': res = await s.run({ cmd: 'activate', object: String(step[kind]).split('.').pop() }); break;
          case 'settle':
            // waits until everything has arrived; a part the player holds up
            // (blocked) fails the step unless expected: expect: { blocked: ['id'] }
            res = await s.run({ cmd: 'settle' });
            if (res.blocked && !step.expect?.blocked) throw new Error(`still blocked by the player: ${res.blocked.join(', ')} (move the player, or expect: { blocked: [...] })`);
            break;
          case 'flashlight': res = await s.run({ cmd: 'flashlight', on: !!step.flashlight }); break;
          case 'wait': {
            // game seconds, like an input hold: a slow frame (shader compiles, software
            // rendering) advances the game by less than the wall clock; wall time where
            // the target has no game clock (the browser preview)
            const clock = async () => { try { return (await s.run({ cmd: 'state' })).clock; } catch { return undefined; } };
            const t0 = await clock();
            if (typeof t0 !== 'number') { await new Promise((ok) => setTimeout(ok, step.wait * 1000)); break; }
            const deadline = Date.now() + Math.max(30, step.wait * 20) * 1000;
            let t = t0;
            while (t - t0 < step.wait) {
              if (Date.now() > deadline) throw new Error(`wait ${step.wait} s: the game clock advanced only ${(t - t0).toFixed(2)} s`);
              await new Promise((ok) => setTimeout(ok, 15));
              t = (await clock()) ?? Infinity;
            }
            res = { waited: +(t - t0).toFixed(3) };
            break;
          }
          case 'until': {
            if (!engine) throw new Error('until requires game state from a Defold target');
            const timeout = step.timeout ?? 5;
            if (!Number.isFinite(timeout) || timeout <= 0 || !step.until || !Object.keys(step.until).length)
              throw new Error('until requires a state pattern and a positive timeout in seconds');
            let start;
            while (true) {
              const st = await s.run({ cmd: 'state' });
              start ??= st.clock;
              const errors = match(step.until, st, 'state', []);
              if (!errors.length) { res = { waited: +(st.clock - start).toFixed(3) }; break; }
              if (!Number.isFinite(st.clock) || st.clock - start >= timeout || Date.now() - started > Math.max(60000, timeout * 10000))
                throw new Error('Timed out waiting for ' + errors.join(', '));
              await sleep(.012);
            }
            break;
          }
          case 'animation': res = await s.run({ cmd: 'animation', ...step.animation }); break;
          case 'lighting': throw new Error('lighting states are not implemented yet (P3)');
          case 'assert': {
            const st = await s.run({ cmd: 'state' });
            const errs = [];
            // an item the player has none of is simply absent: expecting 0 matches that
            if (step.assert.animations) match(step.assert.animations, st.animations, 'animations', errs);
            if (step.assert.sounds) match(step.assert.sounds, st.sounds, 'sounds', errs);
            if (step.assert.morphs) match(step.assert.morphs, st.morphs, 'morphs', errs);
            // point and spot lights by id: intensity, color, position (where a moving one is now), direction
            if (step.assert.lights) match(step.assert.lights, st.lights, 'lights', errs);
            // translated ShaderMaterials' uniforms, by object id or material id (Three.js form)
            if (step.assert.uniforms) {
              if (!engine) errs.push('uniforms: asserted only in the game (the browser preview runs no scripts)');
              else matchNear(step.assert.uniforms, st.uniforms, 'uniforms', errs);
            }
            // what the mixer produced: { level|left|right: [min, max] } (RMS over the last 0.1 s)
            if (step.assert.audio) {
              if (!st.audio || st.audio.error) errs.push(`audio: no mixer levels on this target${st.audio?.error ? ` (${st.audio.error})` : ''}`);
              else for (const [k, [lo, hi]] of Object.entries(step.assert.audio)) {
                const v = st.audio[k];
                if (typeof v !== 'number' || v < lo || v > hi) errs.push(`audio.${k}: expected ${lo}..${hi}, got ${v}`);
              }
            }
            if (step.assert.inventory) {
              const inv = { ...(st.inventory || {}) };
              for (const [k, v] of Object.entries(step.assert.inventory)) if (v === 0 && inv[k] === undefined) inv[k] = 0;
              match(step.assert.inventory, inv, 'inventory', errs);
            }
            if (step.assert.objects) match(step.assert.objects, st.objects, 'objects', errs);
            const P = step.assert.player;
            if (P) {
              const p = st.player?.position || [0, 0, 0];
              if (P.near) {
                const d = Math.hypot(p[0] - P.near[0], p[1] - P.near[1], p[2] - P.near[2]);
                if (d > (P.within ?? 0.3)) errs.push(`player is ${d.toFixed(2)} m from ${JSON.stringify(P.near)}`);
              }
              const at = `player at [${p.map((v) => v.toFixed(2)).join(', ')}]`;
              if (P.x_min !== undefined && p[0] < P.x_min) errs.push(`${at}: x < ${P.x_min}`);
              if (P.x_max !== undefined && p[0] > P.x_max) errs.push(`${at}: x > ${P.x_max}`);
              if (P.z_min !== undefined && p[2] < P.z_min) errs.push(`${at}: z < ${P.z_min}`);
              if (P.z_max !== undefined && p[2] > P.z_max) errs.push(`${at}: z > ${P.z_max}`);
            }
            const events = Array.isArray(st.events) ? st.events : Object.values(st.events || {});
            if (step.assert.events) {
              let i = 0;
              for (const want of step.assert.events) {
                while (i < events.length && !partial(want, events[i])) i++;
                if (i === events.length) { errs.push(`event ${JSON.stringify(want)} not found in order; events: ${JSON.stringify(events.map(({ type, object }) => ({ type, object })))}`); break; }
                i++;
              }
            }
            for (const [key, want] of Object.entries(step.assert.counts || {})) {
              const [type, object] = key.split(':');
              const n = events.filter((e) => e.type === type && (!object || e.object === object)).length;
              if (n !== want) errs.push(`${key}: ${n} events, expected ${want}`);
            }
            for (const no of step.assert.no_events || []) {
              const hit = events.find((e) => partial(no, e));
              if (hit) errs.push(`unexpected event ${JSON.stringify(hit)}`);
            }
            if (errs.length) throw new Error(errs.join('; '));
            res = { checked: true };
            break;
          }
        }
        r.result = res;
        if (res && res.ok === false) throw new Error(res.error || 'command failed');
        if (step.expect) { const errs = match(step.expect, res, kind, []); if (errs.length) throw new Error(errs.join('; ')); }
      } catch (e) {
        r.ok = false; r.error = e.message;
        failures.push({ step: i, kind, error: e.message });
      }
      r.ms = Date.now() - started;
      results.push(r);
      log(`  ${i} ${kind}${r.ok ? '' : ' FAILED'}: ${r.ok ? JSON.stringify(r.result ?? r.file ?? '').slice(0, 140) : r.error + (r.result ? '\n      result: ' + JSON.stringify(r.result).slice(0, 600) : '')}`);
    }
    const final = await s.run({ cmd: 'state' });
    return { ok: failures.length === 0, target, timing, steps: results, failures, unverified, final_state: final, ms: Date.now() - t0 };
  } finally {
    if (beforeClose) await beforeClose(s);
    await s.close();
  }
}
