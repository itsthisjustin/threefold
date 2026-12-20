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
import { browserGamepad, controllerInput, setStandardPad } from './gamepad.mjs';
import { scriptInput, actionBindings, wheelCode } from './actions.mjs';
import { browserGesture, checkPoint, checkDuration, touchFrames, waitForHold, clockStalled } from './gesture.mjs';
import { open } from '../automation/session.mjs';
import { openNative } from '../automation/native.mjs';

const GAMEPLAY = new Set(['walk', 'use', 'player', 'look', 'input']);
const sleep = (s) => new Promise((ok) => setTimeout(ok, s * 1000));
const keyName = (k) => /^[a-z]$/i.test(k) ? 'Key' + k.toUpperCase() : /^\d$/.test(k) ? 'Digit' + k : k;
const partial = (want, got) => Object.entries(want).every(([k, v]) => JSON.stringify(got?.[k]) === JSON.stringify(v));

// Wait on state from the game's own clock so an input can be released on
// a gameplay event, even when software rendering runs slower than real time.
export async function waitForState(s, expected, timeout = 5) {
  if (!Number.isFinite(timeout) || timeout <= 0 || !expected || typeof expected !== 'object' ||
      Array.isArray(expected) || !Object.keys(expected).length)
    throw new Error('until requires a state pattern and a positive timeout in seconds');
  const stalled = clockStalled();
  let start;
  while (true) {
    const st = await s.run({ cmd: 'state' });
    start ??= st.clock;
    const { player, ...rest } = expected;
    const errors = match(rest, st, 'state', []);
    if (player !== undefined) matchPlayer(player, st.player, errors);
    if (!Number.isFinite(st.clock)) throw new Error('until requires a game clock');
    if (!errors.length) return { waited: +(st.clock - start).toFixed(3) };
    if (stalled(st.clock)) throw new Error('Game clock stalled waiting for ' + errors.join(', '));
    if (st.clock - start >= timeout)
      throw new Error('Timed out waiting for ' + errors.join(', '));
    await sleep(.012);
  }
}

// Let the renderer present the held frame while Playwright or the native
// window capture runs. Older bundles and the browser preview lack this hook.
export async function captureTourFrame(s, file, hold) {
  if (!hold) return {file:await s.screenshot(file)};
  // The engine's default 30 s watchdog can expire inside Playwright's
  // 90 s screenshot window. Allow the capture and one bridge round trip,
  // keeping a finite escape hatch if the driver disconnects.
  const request = {cmd:'capture_frame', hold:true};
  if (Number.isFinite(s.screenshotTimeoutMs)) {
    request.timeout = Math.max(30, Math.min(180, Math.ceil(s.screenshotTimeoutMs / 1000) + 15));
  }
  const start = await s.run(request);
  if (!Number.isInteger(start.frame)) throw Error(start.error || 'Could not hold the game frame');
  let end, saved;
  try {
    saved = await s.screenshot(file);
  } finally {
    end = await s.run({cmd:'capture_frame', hold:false});
  }
  if (start.frame !== end.frame) throw Error('Game advanced during screenshot capture');
  return {file:saved, frame:start.frame, clock:start.clock};
}

async function input(s, spec) {
  const { page } = s;
  if (spec.gamepad !== undefined) return browserGamepad(s, spec, waitForState);
  // Absolute pointing uses the same top-left, normalized space as touch.
  if (spec.click || spec.point) {
    const [u, v] = spec.click ?? spec.point;
    checkPoint(spec.click ?? spec.point);
    const box = await page.locator('canvas').first().boundingBox();
    const x = box.x + u * box.width, y = box.y + v * box.height;
    await page.mouse.move(x, y);
    s.pointer = [x, y];
    if (spec.click) {
      await page.mouse.down();
      try { await s.run({ cmd: 'state' }); } finally { await page.mouse.up(); }
    }
  }
  if (spec.touch !== undefined || spec.fingers !== undefined) {
    await browserGesture(page, page.locator('canvas').first(), spec,
      async () => (await s.run({cmd:'state'})).clock,
      clock => waitForHold(s, spec, clock, waitForState));
  }
  if (spec.press) {
    for (const k of [].concat(spec.press)) {
      await page.keyboard.down(keyName(k));
      try { await s.run({ cmd: 'state' }); } finally { await page.keyboard.up(keyName(k)); }
    }
  }
  if (spec.mouse) {
    // continue from where the pointer is (the first time: enter at the centre)
    if (!s.pointer) { const box = await page.locator('canvas').first().boundingBox(); s.pointer = [box.x + box.width / 2, box.y + box.height / 2]; await page.mouse.move(...s.pointer); await sleep(0.05); }
    let [x, y] = s.pointer;
    const n = spec.steps || 10;
    for (let i = 0; i < n; i++) { x += spec.mouse[0] / n; y += spec.mouse[1] / n; await page.mouse.move(x, y); await sleep(0.02); }
    s.pointer = [x, y];
  }
  if (spec.wheel !== undefined) {
    const direction = wheelCode(spec.wheel);
    if (!s.pointer) {
      const box = await page.locator('canvas').first().boundingBox();
      s.pointer = [box.x + box.width / 2, box.y + box.height / 2];
      await page.mouse.move(...s.pointer);
    }
    await page.mouse.wheel(0, direction === 'WHEEL_UP' ? -120 : 120);
  }
  if (spec.hold) {
    checkDuration(spec);
    const held = [];
    const t0 = (await s.run({ cmd: 'state' })).clock;
    try {
      for (const key of [].concat(spec.hold).map(keyName)) { await page.keyboard.down(key); held.push(key); }
      await waitForHold(s, spec, t0, waitForState);
    } finally {
      for (const k of held.reverse()) await page.keyboard.up(k);
    }
  }
  await sleep(0.1);
  const st = await s.run({ cmd: 'state' });
  return { player: st.player };
}

// The runtime protects each TypeScript hook so a single exception does
// not crash the game. Its diagnostic is a normal Defold log message.
// Check the whole session because reset and reload clear the scene events.
export function scriptFailures(log, events) {
  const failures = new Set();
  for (const line of log ?? []) {
    const problem = line.match(/\bTHREEFOLD_SCRIPT_ERROR\s+([^\r\n]+)/);
    if (problem) failures.add(problem[1]);
  }
  if (!failures.size) for (const event of Object.values(events ?? {})) {
    if (event.type === 'script_error') failures.add([event.object, event.hook, event.message].filter(Boolean).join(' '));
  }
  return [...failures];
}

// Derive build evidence from the steps that actually ran. A scene may
// also contain unselected tours or an assertion after a failed step.
export function tourCoverage(definitions, runs) {
  let persistence = false, audio = false;
  for (const run of runs) {
    let reloaded = false;
    for (const step of run.steps) {
      if (!step.ok) continue;
      if (step.kind === 'reload') reloaded = true;
      if (step.kind === 'reset') reloaded = false;
      if (step.kind !== 'assert') continue;
      const assertion = definitions[run.tour]?.[step.step]?.assert;
      if (!assertion) continue;
      if (assertion.sounds || assertion.audio) audio = true;
      if (reloaded && Object.keys(assertion).length) persistence = true;
    }
  }
  return { persistence, audio };
}

const kinds = ['screenshot', 'view', 'camera', 'player', 'walk', 'look', 'use', 'input', 'reset', 'fps',
  'reload', 'interact', 'activate', 'settle', 'flashlight', 'wait', 'until', 'animation', 'assert', 'lighting'];
const assertions = ['inventory','objects','lights','player','inputFocus','flashlight','events','no_events',
  'counts','animations','instances','morphs','sounds','audio','uniforms'];
const devices = ['press','hold','mouse','wheel','point','click','touch','fingers','gamepad'];
const isRecord = value => value && typeof value === 'object' && !Array.isArray(value);
const kindOf = step => kinds.find(k => k in step);

// Catch no-op checks before building. Both the CLI and the release runner
// exercise generated tours, which can have a different shape for every seed.
export function validateTour(steps) {
  if (!Array.isArray(steps) || !steps.length) throw Error('Expected a nonempty list of steps');
  for (const [i, step] of steps.entries()) {
    try {
      if (!isRecord(step) || kinds.filter(k => k in step).length !== 1)
        throw Error('Expected one tour operation per step');
      if ('input' in step) {
        const spec = step.input;
        if (!isRecord(spec) || !devices.some(d => spec[d] !== undefined))
          throw Error('Expected a keyboard, pointer, touch or gamepad input');
        for (const key of Object.keys(spec))
          if (!devices.includes(key) && !['steps','seconds','until','timeout'].includes(key))
            throw Error('Unknown input.' + key);
        checkDuration(spec);
        if ((spec.until !== undefined || spec.seconds !== undefined) &&
            !['hold','touch','fingers','gamepad'].some(k => spec[k] !== undefined))
          throw Error('Use seconds or until with hold, touch, fingers or gamepad');
        if (spec.gamepad !== undefined) controllerInput(spec);
        if (spec.touch !== undefined || spec.fingers !== undefined) touchFrames(spec);
        if (spec.click !== undefined || spec.point !== undefined) checkPoint(spec.click ?? spec.point);
        if (spec.wheel !== undefined) wheelCode(spec.wheel);
      }
      if (!('assert' in step)) continue;
      if (!isRecord(step.assert) || !Object.keys(step.assert).length) throw Error('Expected at least one assertion');
      for (const [key, value] of Object.entries(step.assert)) {
        if (!assertions.includes(key)) throw Error('Unknown assert.' + key);
        const ok = key === 'inputFocus' ? value === false || typeof value === 'string' :
          key === 'flashlight' ? typeof value === 'boolean' :
          key === 'events' || key === 'no_events' ? Array.isArray(value) && value.every(isRecord) : isRecord(value);
        if (!ok) throw Error('Invalid assert.' + key);
      }
      if (step.assert.instances && !Object.keys(step.assert.instances).length) throw Error('Expected an instance set');
      for (const [id, rows] of Object.entries(step.assert.instances ?? {})) {
        if (!isRecord(rows) || !Object.keys(rows).length) throw Error('Expected instance indices for ' + id);
        for (const [i, v] of Object.entries(rows)) {
          const label = id + '[' + i + ']';
          if (!/^(0|[1-9]\d*)$/.test(i) || !Number.isSafeInteger(+i) || !isRecord(v) || !Object.keys(v).length)
            throw Error('Invalid instance assertion for ' + label);
          for (const [field, value] of Object.entries(v)) {
            const size = { position: 3, rotation: 4, scale: 3, color: 3 }[field];
            if (field === 'visible' ? typeof value !== 'boolean' :
                !size || !Array.isArray(value) || value.length !== size || !value.every(Number.isFinite))
              throw Error('Invalid instance assertion for ' + label + '.' + field);
          }
        }
      }
      for (const [key, range] of Object.entries(step.assert.audio ?? {}))
        if (!['level','left','right','output'].includes(key) || !Array.isArray(range) || range.length !== 2 ||
            !range.every(Number.isFinite) || range[0] > range[1])
          throw Error('Expected a valid [min, max] range for assert.audio.' + key);
    } catch (error) { throw Error('step ' + i + ' — ' + error.message); }
  }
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
      if (!near(v, a)) out.push(`${where}.${k}: expected ${JSON.stringify(v)} (within 0.001), got ${JSON.stringify(a)}`);
    }
    else if (JSON.stringify(a) !== JSON.stringify(v)) out.push(`${where}.${k}: expected ${JSON.stringify(v)}, got ${JSON.stringify(a)}`);
  }
  return out;
}

// A held movement can stop at the exact same boundary the following
// assertion checks. A missing player must never pass at the origin.
export function matchPlayer(expected, pose, errors = []) {
  if (!expected || typeof expected !== 'object' || Array.isArray(expected))
    throw new Error('Expected a player state pattern');
  const { near, within = .3, x_min, x_max, y_min, y_max, z_min, z_max,
    yaw_min, yaw_max, pitch_min, pitch_max, ...fields } = expected;
  if (expected.within !== undefined && near === undefined) throw new Error('player.within requires player.near');
  const p = pose?.position;
  if (!Array.isArray(p) || p.length !== 3 || !p.every(Number.isFinite)) {
    errors.push('Expected a player position');
    return errors;
  }
  if (near !== undefined) {
    if (!Array.isArray(near) || near.length !== 3 || !near.every(Number.isFinite) ||
        !Number.isFinite(within) || within < 0) throw new Error('Expected player.near [x, y, z] and a nonnegative tolerance');
    const d = Math.hypot(p[0]-near[0],p[1]-near[1],p[2]-near[2]);
    if (d > within) errors.push(`player is ${d.toFixed(2)} m from ${JSON.stringify(near)}`);
  }
  for (const [axis,value,min,max] of [
    ['x',p[0],x_min,x_max], ['y',p[1],y_min,y_max], ['z',p[2],z_min,z_max],
    ['yaw',pose.yaw,yaw_min,yaw_max], ['pitch',pose.pitch,pitch_min,pitch_max],
  ]) {
    if (min === undefined && max === undefined) continue;
    if (min !== undefined && !Number.isFinite(min) || max !== undefined && !Number.isFinite(max))
      throw new Error('Expected finite player bounds');
    if (min > max) throw new Error('Inverted player bounds on ' + axis);
    if (!Number.isFinite(value)) { errors.push('Expected a finite player.' + axis); continue; }
    if (min !== undefined && value < min) errors.push(`player.${axis} ${value.toFixed(3)} < ${min}`);
    if (max !== undefined && value > max) errors.push(`player.${axis} ${value.toFixed(3)} > ${max}`);
  }
  return match(fields,pose,'player',errors);
}

// target 'native': url is the native game's binary (a desktop bundle)
export async function runTour(browser, url, steps, { target, outDir, fps, log = () => {}, beforeClose, nativeBindings, viewport }) {
  validateTour(steps);
  // Without the optional action driver we skip native input tours entirely.
  // Their later assertions depend on input that was never sent.
  const nativeSteps = target === 'native' && steps.some(st => kindOf(st) === 'input');
  const actions = nativeSteps && nativeBindings !== undefined ? actionBindings(nativeBindings) : null;
  if (nativeSteps && !actions) {
    const why = 'native tours do not inject operating-system input. Use --native-input actions to test script logic separately';
    log(`  unverified: ${why}`);
    return { ok: null, unverified: [why], target, timing: null, steps: [], failures: [], final_state: null, ms: 0 };
  }
  const audioOutput = steps.some(step => step.assert?.audio?.output !== undefined);
  const controller = steps.some(step => step.input?.gamepad !== undefined) ? setStandardPad : undefined;
  const s = target === 'native'
    ? await openNative(url, { screenshots: steps.some(st => kindOf(st) === 'screenshot') })
    : await open(browser, url, { target, ...viewport, audioOutput, controller });
  const results = [], failures = [], unverified = [];
  if (actions) {
    unverified.push('Operating-system input and device mapping (using scripted actions)');
    log('  testing script actions only. OS input and device mapping remain unverified.');
  }
  const t0 = Date.now();
  const engine = target === 'defold' || target === 'native';
  try {
    const initial = await s.run({ cmd: 'state', capabilities: true });
    const hasPlayer = !!initial.player;
    const holdCapture = engine && initial.capabilities?.capture_frame === true;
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
            try {
              Object.assign(r, await captureTourFrame(s, path.join(outDir, `${step.screenshot}.png`), holdCapture));
            } catch (e) {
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
          case 'input':
            if (!engine && step.input.until !== undefined) throw new Error('until requires game state from a Defold target');
            res = actions ? await scriptInput(s, step.input, actions, waitForState) : await input(s, step.input);
            break;
          case 'reset':
            if (engine) res = await s.run({ cmd: 'reset' });
            else { await s.reload(); res = { reset:true }; }
            break;
          case 'fps': res = await s.run({ cmd: 'timing', fps: step.fps }); break;
          case 'reload': await s.reload(); s.gamepad = false; res = { reloaded: true }; if (fps && engine) await s.run({ cmd: 'timing', fps }); break;
          case 'interact': case 'activate': res = await s.run({ cmd: 'activate', object: String(step[kind]).split('.').pop() }); break;
          case 'settle':
            // waits until everything has arrived; a part the player holds up
            // (blocked) fails the step unless expected: expect: { blocked: ['id'] }
            res = await s.run({ cmd: 'settle' });
            if (res.blocked && !step.expect?.blocked) throw new Error(`still blocked by the player: ${res.blocked.join(', ')} (move the player, or expect: { blocked: [...] })`);
            break;
          case 'flashlight': res = await s.run({ cmd: 'flashlight', on: !!step.flashlight }); break;
          case 'wait': {
            // Slow frames advance the engine and preview by less than wall
            // time. Use the target clock when available, including clip tours.
            const clock = async () => { try { return (await s.run({ cmd: 'state' })).clock; } catch { return undefined; } };
            const t0 = await clock();
            if (typeof t0 !== 'number') { await new Promise((ok) => setTimeout(ok, step.wait * 1000)); break; }
            const stalled = clockStalled();
            let t = t0;
            while (t - t0 < step.wait) {
              if (stalled(t)) throw new Error(`wait ${step.wait} s: the game clock advanced only ${(t - t0).toFixed(2)} s`);
              await new Promise((ok) => setTimeout(ok, 15));
              t = (await s.run({ cmd: 'state' })).clock;
              if (!Number.isFinite(t)) throw new Error('Game clock disappeared during wait');
            }
            res = { waited: +(t - t0).toFixed(3) };
            break;
          }
          case 'until': {
            if (!engine) throw new Error('until requires game state from a Defold target');
            res = await waitForState(s, step.until, step.timeout);
            break;
          }
          case 'animation': res = await s.run({ cmd: 'animation', ...step.animation }); break;
          case 'lighting': throw new Error('lighting states are not implemented yet (P3)');
          case 'assert': {
            const instances = step.assert.instances && Object.fromEntries(
              Object.entries(step.assert.instances).map(([id, rows]) => [id, Object.keys(rows).map(Number)]));
            if (instances && !engine) throw Error('Instance assertions require a Defold target');
            const st = await s.run({ cmd: 'state', instances });
            const errs = [];
            if (instances) matchNear(step.assert.instances, st.instances, 'instances', errs);
            // an item the player has none of is simply absent: expecting 0 matches that
            for (const key of ['inputFocus', 'flashlight']) {
              if (key in step.assert && step.assert[key] !== st[key])
                errs.push(key + ' expected ' + step.assert[key] + ', got ' + st[key]);
            }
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
                if (k === 'output') {
                  r.output = target === 'defold' ? await s.page.evaluate(() => window.threefoldAudioOutput())
                    : { source:'Defold master', level:st.audio.level };
                }
                const v = k === 'output' ? r.output.level : st.audio[k];
                if (!Number.isFinite(v) || v < lo || v > hi) errs.push(`audio.${k}: expected ${lo}..${hi}, got ${v}`);
              }
            }
            if (step.assert.inventory) {
              const inv = { ...(st.inventory || {}) };
              for (const [k, v] of Object.entries(step.assert.inventory)) if (v === 0 && inv[k] === undefined) inv[k] = 0;
              match(step.assert.inventory, inv, 'inventory', errs);
            }
            if (step.assert.objects) match(step.assert.objects, st.objects, 'objects', errs);
            if (step.assert.player) matchPlayer(step.assert.player, st.player, errs);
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
    for (const error of scriptFailures(s.log, final.events)) {
      failures.push({kind:'script', error});
      log('  script FAILED: ' + error);
    }
    return { ok: failures.length === 0, target, inputMode: actions ? 'actions' : undefined, timing, steps: results, failures, unverified, final_state: final, ms: Date.now() - t0 };
  } finally {
    if (beforeClose) await beforeClose(s);
    await s.close();
  }
}
