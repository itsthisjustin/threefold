// W3C standard mapping, as read by Defold's builtins/input/default.gamepads.
// The tour uses +Y up. Only the browser's Y axes point down.
import { checkDuration, waitForHold } from './gesture.mjs';

const buttons = ['RPAD_DOWN', 'RPAD_RIGHT', 'RPAD_LEFT', 'RPAD_UP', 'LSHOULDER', 'RSHOULDER',
  'LTRIGGER', 'RTRIGGER', 'BACK', 'START', 'LSTICK_CLICK', 'RSTICK_CLICK',
  'LPAD_UP', 'LPAD_DOWN', 'LPAD_LEFT', 'LPAD_RIGHT', 'GUIDE'];

export function controllerInput(spec) {
  checkDuration(spec);
  if (Object.keys(spec).some(k => !['gamepad','seconds','until','timeout'].includes(k)))
    throw Error('Use gamepad in its own input step');
  const pad = spec.gamepad;
  if (!pad || typeof pad !== 'object' || Array.isArray(pad) ||
      Object.keys(pad).some(k => !['buttons','left','right','disconnect'].includes(k)))
    throw Error('Expected gamepad with buttons, left or right stick, and optional disconnect');
  const { buttons: down = [], left = [0,0], right = [0,0], disconnect = false } = pad;
  if (!Array.isArray(down) || typeof disconnect !== 'boolean') throw Error('Expected a button list and a boolean disconnect');
  const values = new Map();
  for (const name of down) {
    if (!buttons.includes(name)) throw Error('Unknown standard gamepad button ' + name);
    values.set(name, 1);
  }
  for (const [prefix, xy] of [['LSTICK_', left], ['RSTICK_', right]]) {
    if (!Array.isArray(xy) || xy.length !== 2 || !xy.every(n => Number.isFinite(n) && Math.abs(n) <= 1))
      throw Error('Expected gamepad stick [x, y] with both axes between -1 and 1');
    if (xy[0]) values.set(prefix + (xy[0] < 0 ? 'LEFT' : 'RIGHT'), Math.abs(xy[0]));
    if (xy[1]) values.set(prefix + (xy[1] < 0 ? 'DOWN' : 'UP'), Math.abs(xy[1]));
  }
  if (!values.size) throw Error('Press a button or move a stick');
  return { values, disconnect, snapshot: {
    axes: [left[0], -left[1], right[0], -right[1]],
    buttons: buttons.map(b => values.get(b) ?? 0),
  } };
}

// Serialized into the isolated tour page and the replay page. The published
// game itself always reads the platform's own Gamepad API.
export function setStandardPad(snapshot) {
  const previous = window.threefold_pad;
  const pad = snapshot && {
    id: 'ThreeFold test controller', index: 0, mapping: 'standard', connected: true, timestamp: performance.now(),
    axes: snapshot.axes,
    buttons: snapshot.buttons.map(value => ({value, pressed:value > .5, touched:value > 0})),
  };
  window.threefold_pad = pad;
  navigator.getGamepads = () => [window.threefold_pad, null, null, null];
  if (!!pad !== !!previous) {
    const event = new Event(pad ? 'gamepadconnected' : 'gamepaddisconnected');
    Object.defineProperty(event, 'gamepad', {value:pad || previous});
    window.dispatchEvent(event);
  }
}

const neutral = { axes: [0,0,0,0], buttons: buttons.map(() => 0) };

export async function browserGamepad(s, spec, waitForState) {
  const { snapshot, disconnect } = controllerInput(spec);
  const send = async pad => {
    await s.page.evaluate(setStandardPad, pad);
    return (await s.run({cmd:'state'})).clock;
  };
  if (!await s.page.evaluate(() => !!window.threefold_pad)) await send(neutral);
  try {
    const clock = await send(snapshot);
    if (spec.until !== undefined || spec.seconds !== undefined) await waitForHold(s, spec, clock, waitForState);
  } finally {
    await send(disconnect ? null : neutral);
  }
  return { via:'standard-gamepad' };
}
