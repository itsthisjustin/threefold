import { object, meshes, setEnabled } from 'threefold/runtime';
import { InputMethod } from 'threefold/stdlib/input';
import { setFrame } from 'threefold/stdlib/atlas';
import { pickingFrame, screenPoint } from 'threefold/stdlib/picking';
import { Ride } from './skateMotion';

export type Panel = {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  rows: number;
  depth: number;
  anchor: string;
  initial: number;
};
export type Stats = Ride & {
  method: InputMethod;
  portrait: boolean;
  paused: boolean;
  best: number;
  stamps: boolean[];
  score: number;
  challenge: boolean;
  progress: number;
  bonus: boolean;
  pinned: boolean;
  breaks: number;
  clean: boolean;
};
export type Pad = { left: boolean; right: boolean; grind: boolean; manual: boolean };
type Cell = {
  x: number;
  y: number;
  w: number;
  h: number;
  rows: number;
  frame: number;
  initial: number;
  url: url;
  depth: number;
};
const cells: Record<string, Cell> = {};

export function initPanels(labels: Panel[]) {
  for (const l of labels) {
    cells[l.id] = {
      x: l.x,
      y: l.y,
      w: l.w,
      h: l.h,
      depth: l.depth,
      rows: l.rows,
      frame: l.initial,
      initial: l.initial,
      url: meshes(object(l.id)!)[0].url,
    };
  }
}

const camera = { eye: { x: 0, y: 0, z: 0 }, target: { x: 0, y: 0, z: -1 }, fov: math.pi / 3 };
let aspect = 16 / 9,
  scale = 1;
let frame = pickingFrame(camera, aspect);
function move(id: string, x: number, y: number) {
  const cell = cells[id];
  cell.x = x;
  cell.y = y;
  const pos = screenPoint(frame, x / 1280, 1 - y / 720, cell.depth);
  go.set_position(vmath.vector3(pos.x, pos.y, pos.z), object(id)!.go);
}

export function placePanels(labels: Panel[], ratio: number, touch: boolean) {
  aspect = ratio;
  frame = pickingFrame(camera, aspect);
  const narrow = ratio < 1.27;
  scale = math.min(1, (ratio * 720) / (narrow ? 668 : 1090));
  const width = 720 * aspect;
  for (const l of labels) {
    const c = cells[l.id];
    const action = l.y === 606 || l.y === 659;
    const key = l.id === 'keys';
    const k = key ? math.min(1, width / 1040) : scale;
    const x = l.anchor === 'left' ? l.x * k : l.anchor === 'right' ? width - l.x * k : width / 2 + l.x * k;
    let y = l.y >= 540 ? 720 - (720 - l.y) * k : l.y * k;
    if (l.id === 'overlay') y = 334;
    if (touch && action) y = (l.y - 387) * k;
    if (key && touch) y = 720 - 183 * scale;
    c.w = (l.w * k * 1280) / width;
    c.h = l.h * k;
    move(l.id, (x * 1280) / width, y);
    go.set_scale(k, object(l.id)!.go);
  }
}

export function inside(id: string, x: number, y: number) {
  const c = cells[id];
  return math.abs(x - c.x) <= c.w / 2 && math.abs(720 - y - c.y) <= c.h / 2;
}

function show(id: string, on: boolean, index = 0) {
  const o = object(id)!;
  if (!!o.disabled === on) setEnabled(o, on);
  if (!on) return;
  const cell = cells[id];
  if (cell.rows > 1 && index !== cell.frame) {
    setFrame(cell.url, 1, cell.rows, index, cell.initial);
    cell.frame = index;
  }
}
function digits(id: string, n: number, value: number, on = true) {
  let v = math.min(math.floor(value), 10 ** n - 1);
  for (let i = n - 1; i >= 0; i--) {
    show(id + i, on && (v > 0 || i === n - 1 || id === 'second'), v % 10);
    v = math.floor(v / 10);
  }
}

export function hud(s: Stats, line: number[], pad: Pad) {
  const time = math.ceil(s.remaining),
    touch = s.method === 'touch';
  const row = touch ? 1 : s.method === 'controller' ? 2 : 0;
  const message = s.showFor > 0 && s.message > 0 && !s.done && !s.paused;
  const pending = s.combo > 0 && !s.done && !s.paused;
  const credited = message && s.message === 8;
  const prompts = touch && !s.paused && !s.done;
  digits('points', 7, s.points);
  digits('best', 7, s.best);
  digits('minute', 1, math.floor(time / 60));
  digits('second', 2, time % 60);
  show('keys', !s.active && !s.paused, row);
  show('pause', !s.done);
  show('overlay', s.done || s.paused, row + (s.done ? 3 : 0));
  show('call', message, s.message);
  show('comboCard', pending || credited, credited ? 1 : 0);
  digits('credit', 7, s.last, credited);
  digits('scoreLine', 7, s.pending, pending);
  digits('factor', 2, s.combo, pending);
  show('railBtn', prompts, pad.grind ? 1 : 0);
  show('manualBtn', prompts, pad.manual ? 1 : 0);
  show('turnL', prompts, pad.left ? 1 : 0);
  show('turnR', prompts, pad.right ? 1 : 0);
  show('balance', s.manual && !s.paused);
  show('needle', s.manual && !s.paused);
  if (s.manual)
    move('needle', 640 + ((s.balance - 0.5) * 212 * scale * 1280) / (720 * aspect), cells.needle.y);
  for (let i = 0; i < 4; i++) show('stamp' + i, true, row * 2 + (s.stamps[i] ? 1 : 0));
  show('goal', s.score === 4, s.challenge ? (s.progress === 4 ? 7 : line[s.progress]) : 4 + row);
}
