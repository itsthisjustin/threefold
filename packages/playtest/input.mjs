// Native input recording and replay.
//
// A page-side layer, installed before the game loads, counts animation frames
// from the moment the game is ready and either
//   records: every key, mouse and focus event a person makes on the page
//            (capture phase, before the game sees it), with its frame; or
//   replays: dispatches the same events at the same frames on the canvas, so
//            they reach the game's own input listeners (Defold's HTML5 platform
//            layer -> on_input) exactly as a person's input does. Nothing is
//            teleported, granted or forced.
// The game runs with a fixed simulation step (?fixed=60: every frame advances
// exactly 1/60 s), so a replay is frame-locked to its recording.
// The game keeps a state trace every TRACE_EVERY frames, so a replay that
// diverges names the first frame where it differs.

export const RECORDING_FORMAT = 'threefold.recording';
export const RECORDING_VERSION = 1;
export const TRACE_EVERY = 30;   // the game samples its trace every 30th frame

/** Injected into the game page before it loads. mode: 'record' | 'replay'.
 *
 * Frames are the game's own: in a frame-locked run the game publishes
 * window.threefold_frame (the last frame it simulated) every frame. An event a
 * person makes while that is N is processed by the game in frame N + 1; a
 * replay dispatches it from a requestAnimationFrame callback registered before
 * the game's own, so it also lands just before frame N + 1. The state trace is
 * kept by the game itself, at exact frames (preview/main/preview.script). */
export const INPUT_SHIM = (mode) => {
  if (window.threefold_input) return;
  const S = { mode, events: [], schedule: [], next: 0, done: false };
  window.threefold_input = S;
  const frame = () => (typeof window.threefold_frame === 'number' ? window.threefold_frame : -1);
  const canvas = () => document.getElementById('canvas') || document.querySelector('canvas');
  const rel = (e) => { const r = canvas().getBoundingClientRect(); return [Math.round((e.clientX - r.left) * 100) / 100, Math.round((e.clientY - r.top) * 100) / 100]; };
  const ask = (cmd) => (window.threefold && window.threefold.run ? window.threefold.run(cmd) : Promise.resolve(null));
  const finish = async () => {
    S.done = true;
    const [st, tr] = [await ask({ cmd: 'state' }), await ask({ cmd: 'trace' })];
    return { frames: st.frame, final_state: st, trace: (tr && tr.trace) || [] };
  };

  if (mode === 'record') {
    const live = () => window.threefold_ready !== undefined && !S.done && frame() >= 0;
    const push = (e, extra) => { if (live()) S.events.push({ f: frame(), type: e.type, ...extra }); };
    for (const type of ['keydown', 'keyup']) {
      window.addEventListener(type, (e) => {
        if (e.code === 'F9') { if (type === 'keydown') window.threefold_stop_recording(); return; }
        push(e, { code: e.code, key: e.key, keyCode: e.keyCode, repeat: e.repeat || undefined });
      }, true);
    }
    for (const type of ['mousemove', 'mousedown', 'mouseup']) {
      window.addEventListener(type, (e) => { if (e.target === canvas()) { const [x, y] = rel(e); push(e, { x, y, button: type === 'mousemove' ? undefined : e.button }); } }, true);
    }
    for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) {
      window.addEventListener(type, (e) => {
        if (e.target !== canvas()) return;
        const contacts = list => Array.from(list, t => [t.identifier, ...rel(t)]);
        push(e, { touches: contacts(e.touches), changed: contacts(e.changedTouches) });
      }, { capture: true, passive: true });
    }
    window.addEventListener('blur', (e) => push(e, {}), true);
    window.addEventListener('focus', (e) => push(e, {}), true);
    window.threefold_stop_recording = async () => {
      if (S.result) return S.result;
      const end = await finish();
      const c = canvas();
      S.result = { ...end, events: S.events, canvas: [c.width, c.height], viewport: [innerWidth, innerHeight], user_agent: navigator.userAgent };
      if (window.threefold_recording_sink) await window.threefold_recording_sink(S.result);
      return S.result;
    };
  }

  function dispatch(ev) {
    const c = canvas();
    if (ev.type === 'keydown' || ev.type === 'keyup') {
      c.dispatchEvent(new KeyboardEvent(ev.type, { code: ev.code, key: ev.key, keyCode: ev.keyCode, which: ev.keyCode, repeat: !!ev.repeat, bubbles: true, cancelable: true }));
    } else if (ev.type.startsWith('touch')) {
      const r = c.getBoundingClientRect();
      const contacts = list => list.map(([identifier, x, y]) => new Touch({
        identifier, target: c, clientX: r.left + x, clientY: r.top + y, pageX: r.left + x, pageY: r.top + y,
      }));
      const touches = contacts(ev.touches);
      c.dispatchEvent(new TouchEvent(ev.type, { touches, targetTouches: touches,
        changedTouches: contacts(ev.changed), bubbles: true, cancelable: true }));
    } else if (ev.type === 'blur' || ev.type === 'focus') {
      window.dispatchEvent(new FocusEvent(ev.type));
    } else {
      const r = c.getBoundingClientRect();
      c.dispatchEvent(new MouseEvent(ev.type, { clientX: r.left + ev.x, clientY: r.top + ev.y, button: ev.button || 0, buttons: ev.type === 'mouseup' ? 0 : 1, bubbles: true, cancelable: true }));
    }
  }
  if (mode === 'replay') {
    // presented-frame timing while replaying: [page time ms, game frame]
    S.times = [];
    const tick = (now) => {
      const f = frame();
      if (S.schedule.length && !S.done) S.times.push([now, f]);
      while (S.next < S.schedule.length && S.schedule[S.next].f <= f) dispatch(S.schedule[S.next++]);
      if (!S.done) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);   // registered before the game starts: runs before its frame
    window.threefold_replay = (events, until) => new Promise((resolve) => {
      S.schedule = events.slice().sort((a, b) => a.f - b.f);
      const late = S.schedule.filter((e) => e.f < frame()).length;
      const wait = () => (frame() >= until ? finish().then((end) => resolve({ ...end, dispatched: S.next, late, times: S.times })) : requestAnimationFrame(wait));
      wait();
    });
  }
};

/** Check a recording's shape; returns a list of problems. */
export function validateRecording(r) {
  const out = [];
  if (r?.format !== RECORDING_FORMAT) out.push(`format is ${r?.format}, expected ${RECORDING_FORMAT}`);
  if (r?.version !== RECORDING_VERSION) out.push(`version ${r?.version}; this ThreeFold reads version ${RECORDING_VERSION}`);
  for (const k of ['scene', 'source', 'frames', 'events', 'fixed_rate']) if (r?.[k] === undefined) out.push(`missing ${k}`);
  if (!Array.isArray(r?.events)) out.push('expected an array of events');
  else r.events.forEach((e, i) => {
    if (!Number.isInteger(e?.f) || e.f < 0 || typeof e.type !== 'string' || !e.type)
      out.push(`event ${i}: needs f (frame) and type`);
    else if (e.type.startsWith('touch')) {
      const valid = a => Array.isArray(a) && a.every(p => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite));
      if (!valid(e.touches) || !valid(e.changed)) out.push(`event ${i}: expected touch lists [id, x, y]`);
    }
  });
  return out;
}

/** First trace sample where two runs differ (player beyond tol, objects, inventory). */
// canonical JSON: object keys sorted (Lua tables have no key order)
const canon = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((key) => [key, x[key]])) : x));

export function firstDivergence(a, b, tol = 0.05) {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const x = a[i], y = b[i], why = [];
    if (!!x.player !== !!y.player) why.push('player presence changed');
    if (x.player && y.player) {
      const d = Math.hypot(...x.player.map((v, k) => v - y.player[k]));
      if (d > tol) why.push(`player ${d.toFixed(3)} m apart`);
    }
    for (const id of new Set([...Object.keys(x.objects || {}), ...Object.keys(y.objects || {})])) {
      const p = x.objects?.[id], q = y.objects?.[id];
      if (canon(p) !== canon(q)) why.push(`${id}: ${canon(p)} vs ${canon(q)}`);
    }
    if (canon(x.inventory || {}) !== canon(y.inventory || {})) why.push(`inventory ${JSON.stringify(x.inventory)} vs ${JSON.stringify(y.inventory)}`);
    if (why.length) return { sample: i, frame: x.f, differences: why };
  }
  if (a.length !== b.length) return { sample: n, frame: (a[n] || b[n]).f, differences: [`trace lengths differ: ${a.length} vs ${b.length}`] };
  return null;
}

/** Frame-time statistics from [page ms, game frame] samples (replay). */
export function frameTiming(times) {
  const gaps = [];
  for (let i = 1; i < times.length; i++) if (times[i][1] !== times[i - 1][1]) gaps.push({ ms: times[i][0] - times[i - 1][0], frame: times[i][1] });
  if (gaps.length < 10) return null;
  const ms = gaps.map((g) => g.ms).sort((a, b) => a - b);
  const q = (p) => ms[Math.min(ms.length - 1, Math.floor(p * ms.length))];
  const median = q(0.5), r = (v) => Math.round(v * 100) / 100;
  const hitches = gaps.filter((g) => g.ms > Math.max(50, 3 * median)).map((g) => ({ frame: g.frame, ms: r(g.ms) }));
  const hist = {}; for (const v of ms) { const b = v < 8 ? '<8' : v < 16.7 ? '8-16.7' : v < 33.3 ? '16.7-33.3' : v < 50 ? '33.3-50' : '>=50'; hist[b] = (hist[b] || 0) + 1; }
  return { frames: ms.length, median_ms: r(median), p95_ms: r(q(0.95)), p99_ms: r(q(0.99)), max_ms: r(ms[ms.length - 1]), average_fps: r(1000 * ms.length / ms.reduce((a, b) => a + b, 0)), distribution: hist, hitches: hitches.slice(0, 20) };
}
