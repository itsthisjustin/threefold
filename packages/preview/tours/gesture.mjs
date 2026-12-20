// Normalized canvas coordinates, measured from the upper left. A slot in
// each fingers frame is a contact ID. A missing slot or null lifts it.
export function checkPoint(p) {
  if (!Array.isArray(p) || p.length !== 2 || !p.every(v => Number.isFinite(v) && v >= 0 && v <= 1))
    throw new Error('Expected normalized canvas coordinates [u, v] between 0 and 1');
}

export function checkDuration(spec) {
  if (spec.until !== undefined && spec.seconds !== undefined)
    throw new Error('Use either seconds or until to hold input');
  if (spec.seconds !== undefined && !(Number.isFinite(spec.seconds) && spec.seconds >= 0))
    throw new Error('Expected a nonnegative input duration in seconds');
}

export function touchFrames(spec) {
  checkDuration(spec);
  if (spec.hold !== undefined || (spec.touch !== undefined && spec.fingers !== undefined))
    throw new Error('Use one of touch, fingers or hold per input step');
  if (spec.touch !== undefined && !Array.isArray(spec.touch))
    throw new Error('Expected a path of touch points');
  const frames = spec.touch?.map(p => [p]) ?? spec.fingers;
  if (!Array.isArray(frames) || !frames.length) throw new Error('Expected at least one touch point');
  return frames.map(frame => {
    if (!Array.isArray(frame)) throw new Error('Expected an array of finger positions');
    const contacts = [];
    for (const [id, xy] of frame.entries()) {
      if (xy === null && spec.fingers) continue;
      checkPoint(xy);
      contacts.push({id, x:xy[0], y:xy[1]});
    }
    if (!contacts.length) throw new Error('A gesture frame needs at least one active finger');
    return contacts;
  });
}

// The same transition sequence drives Chromium and the desktop action
// bridge. Release removed contacts before reusing a slot. An unchanged
// position still advances the simulation one tick.
export async function gesture(spec, send, wait) {
  const frames = touchFrames(spec);
  let active = [];
  async function change(type, next) {
    const previous = active;
    active = next;
    return send(type, previous, next);
  }
  try {
    let clock;
    for (const frame of frames) {
      const kept = active.filter(p => frame.some(q => q.id === p.id));
      if (kept.length < active.length) await change('touchEnd', kept);
      clock = await change(frame.length > kept.length ? 'touchStart' : 'touchMove', frame);
    }
    if (spec.seconds !== undefined || spec.until !== undefined) await wait(clock);
  } finally {
    if (active.length) await change('touchEnd', []);
  }
}

export async function browserGesture(page, canvas, spec, tick, wait) {
  const rect = await canvas.boundingBox();
  if (!rect) throw new Error('The game canvas is not visible');
  const cdp = await page.context().newCDPSession(page);
  try {
    await gesture(spec, async (type, previous, next) => {
      // Chromium ends just the supplied IDs, or all fingers for [].
      const points = type !== 'touchEnd' || !next.length ? next :
        previous.filter(p => !next.some(q => q.id === p.id));
      const touchPoints = points.map(({id,x,y}) => ({
        id, x:rect.x+x*rect.width, y:rect.y+y*rect.height,
      }));
      await cdp.send('Input.dispatchTouchEvent', {type,touchPoints});
      return tick();
    }, wait);
  } finally { await cdp.detach(); }
}

// Software WebGL can run well below 1/20 speed, especially in parallel CI.
// Until, wait and held input count game time. Wall time only detects a stall.
export function clockStalled() {
  let last = -Infinity, lastProgress = Date.now();
  return clock => {
    const now = Date.now();
    if (clock >= last + .01) {
      last = clock;
      lastProgress = now;
    }
    return now - lastProgress >= 60000;
  };
}

export async function waitForHold(s, spec, clock, waitForState) {
  if (spec.until !== undefined) return waitForState(s, spec.until, spec.timeout);
  const duration = spec.seconds ?? 1;
  const stalled = clockStalled();
  if (!Number.isFinite(clock)) throw new Error('Holding input requires a game clock');
  while (true) {
    const state = await s.run({cmd:'state'});
    if (!Number.isFinite(state.clock)) throw new Error('Holding input requires a game clock');
    if (state.clock - clock >= duration) return;
    if (stalled(state.clock)) throw new Error('Game clock stalled while holding input');
  }
}
