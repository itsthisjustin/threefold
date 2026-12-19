import { object, pauseSound, setEnabled, stopSound } from 'threefold/runtime';
import { pointerInput, Contact } from 'threefold/stdlib/pointer';
import { inputMethod, InputMethod } from 'threefold/stdlib/input';
import { radialGain } from 'threefold/stdlib/stick';

export type Pad = {
  pause: { x:number; y:number };
  buttons: {action:string; x:number; y:number}[];
  stick?: { x:number; y:number; radius:number; right:number[]; up:number[] };
};

export const pointer = pointerInput();
export const method = inputMethod(.08);
let device: InputMethod = 'keys';
let stickId: number | undefined;
function show(id: string, on: boolean) {
  const node = object(id)!;
  if (!!node.disabled === on) setEnabled(node,on);
}

function layout(pad: Pad, playing: boolean) {
  show('controls', playing && device === 'keys');
  show('controllerControls', playing && device === 'controller');
  show('touchControls', playing && device === 'touch');
  if (pad.stick) show('pad_stick', playing && device === 'touch');
}

export function selectDevice(pad: Pad, playing: boolean) {
  const next = method.read();
  if (device === next) return next;
  device = next;
  if (device !== 'touch') {
    stickId = undefined;
    for (const b of pad.buttons) show('pad_'+b.action,false);
  }
  layout(pad,playing);
  return next;
}

// Use the same hit target for the mouse and a finger. Ignore contacts
// already held when the window lost focus, including a held fire button.
export function pauseTap(pad: Pad, contacts: Contact[], paused: boolean) {
  for (const p of contacts) {
    if (!p.pressed) continue;
    if (paused) return math.abs(p.x - 640) <= 230 && math.abs(p.y - 360) <= 90;
    if (math.abs(p.x - pad.pause.x) <= 52 && math.abs(p.y - pad.pause.y) <= 54) return true;
  }
  return false;
}

export function interrupted(event: number) {
  return event === window.WINDOW_EVENT_FOCUS_LOST || event === window.WINDOW_EVENT_ICONIFIED;
}

export type Round = { pad: Pad; sounds: { loops: string[]; effects: string[] } };

export function outcome(result: 'start' | 'playing' | 'paused' | 'won' | 'lost', props: Round) {
  const { pad, sounds } = props;
  const playing = result === 'start' || result === 'playing';
  if (playing || result === 'paused') {
    for (const id of sounds.loops) pauseSound(id, !playing);
    for (const id of sounds.effects) {
      if (result === 'start') stopSound(id);
      else pauseSound(id, !playing);
    }
  }
  pointer.clear();
  stickId = undefined;
  layout(pad,playing);
  show('pauseButton', playing);
  show('paused', result === 'paused');
  for (const b of pad.buttons) show('pad_'+b.action,false);
  if (pad.stick) go.set_position(vmath.vector3(),object('pad_stick')!.go);
  setEnabled(object('won')!, result === 'won');
  setEnabled(object('lost')!, result === 'lost');
}

// Contacts on the playfield are aimed taps. Contacts over the controls
// belong to their buttons. Once grabbed, the stick keeps the same finger
// even outside the circle, until that finger lifts.
export function controls(pad: Pad, contacts: Contact[]) {
  const pressed:Record<string,boolean> = {}, held:Record<string,boolean> = {};
  const stick = pad.stick;
  let x = 0, y = 0, tap:Contact | undefined;
  for (const p of contacts) {
    if (p.released) {
      if (stickId === p.id) stickId = undefined;
      continue;
    }
    if (stick && stickId === undefined && p.pressed && p.x < 335 && p.y < 298) stickId = p.id;
    if (stick && stickId === p.id) {
      const dx = (p.x-stick.x)/stick.radius, dy = (p.y-stick.y)/stick.radius;
      const gain = radialGain(dx,dy,.16);
      x = dx*gain;
      y = dy*gain;
      continue;
    }
    let button = false;
    for (const b of pad.buttons) {
      if (math.abs(p.x-b.x) > 83 || math.abs(p.y-b.y) > 85) continue;
      held[b.action] = true;
      if (p.pressed) pressed[b.action] = true;
      button = true;
      break;
    }
    if (!button && p.pressed) tap = p;
  }
  if (stick) {
    const right=stick.right, up=stick.up;
    go.set_position(vmath.vector3(
      (right[0]*x+up[0]*y)*stick.radius, (right[1]*x+up[1]*y)*stick.radius,
      (right[2]*x+up[2]*y)*stick.radius), object('pad_stick')!.go);
  }
  for (const b of pad.buttons) show('pad_'+b.action, held[b.action] === true);
  return {pressed,held,x,y,tap};
}

export function progress(score: number, count: number) {
  for (let i = 0; i < count; i++) setEnabled(object('mark' + i)!, i < score);
}
