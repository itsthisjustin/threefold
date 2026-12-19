// A part that moves between closed (t = 0) and open (t = 1): along an axis
// (slider: drawers) or about an axis through a pivot (hinge: doors, lids).
// Shared by threefold:hinge and threefold:slider.
//
// It stops 2 cm short of the player and emits "blocked" (once), resuming
// when they move; a part the player has already walked into may move away
// from them, never deeper. Events: opening/closing when it starts, opened/
// closed when it arrives, latched when a hinge actually shuts.
import { Obj, emit, playerClearance, save } from 'threefold/runtime';
import { Lock, unlocked } from './lock';

type V3 = [number, number, number];
export interface MoveProps {
  axis: V3; angle?: number; distance?: number; pivot?: V3; duration?: number;
  initial?: string; latch?: boolean; latch_sound?: string; lock?: Lock;
}
export interface MoveState { open: boolean; t: number; unlocked?: boolean }
export type Mover = Obj<MoveProps, MoveState>;

const BLOCK_MARGIN = 0.02; // stop this far before touching the player (m)
const v3 = (a: V3) => vmath.vector3(a[0], a[1], a[2]);

/** Local pose (relative to the parent) at t. */
export function pose(self: Mover, kind: 'hinge' | 'slider', t: number): LuaMultiReturn<[vmath.vector3, vmath.quaternion]> {
  const p = self.props;
  if (kind === 'slider') {
    const dir = vmath.rotate(self.base_rot, vmath.normalize(v3(p.axis)));
    return $multi(self.base_pos.add(dir.mul((p.distance ?? 0) * t)), self.base_rot);
  }
  const q = vmath.quat_axis_angle(vmath.normalize(v3(p.axis)), math.rad(p.angle ?? 90) * t);
  const pivot = p.pivot ? v3(p.pivot) : vmath.vector3(0, 0, 0);
  const offset = pivot.sub(vmath.rotate(q, pivot));
  return $multi(self.base_pos.add(vmath.rotate(self.base_rot, offset)), self.base_rot.mul(q));
}

export function apply(self: Mover, kind: 'hinge' | 'slider') {
  const [pos, rot] = pose(self, kind, self.state.t);
  go.set_position(pos, self.go);
  go.set_rotation(rot, self.go);
}

function clearance(self: Mover, kind: 'hinge' | 'slider', t: number): number | undefined {
  const [pos, rot] = pose(self, kind, t);
  return playerClearance(self, pos, rot);
}

export function init(self: Mover, kind: 'hinge' | 'slider') {
  const open = self.props.initial === 'open' || self.props.initial === 'on';
  self.state.open = open;
  self.state.t = open ? 1 : 0;
  self.moving = false;
  self.blocked = false;
  apply(self, kind);
}

export function onLoad(self: Mover, kind: 'hinge' | 'slider') {
  self.state.t = self.state.open ? 1 : 0;
  apply(self, kind);
}

export function use(self: Mover) {
  if (!unlocked(self)) return 'locked';
  self.state.open = !self.state.open;
  self.moving = true;
  emit(self, self.state.open ? 'opening' : 'closing');
  save();
  return self.state.open ? 'opening' : 'closing';
}

export function update(self: Mover, kind: 'hinge' | 'slider', dt: number) {
  const s = self.state;
  const target = s.open ? 1 : 0;
  if (s.t === target) { self.moving = false; self.blocked = false; return; }
  self.moving = true;
  const step = dt / math.max(self.props.duration ?? 0.3, 1e-3);
  const nt = s.t < target ? math.min(target, s.t + step) : math.max(target, s.t - step);
  // sweep: test intermediate poses so a fast part cannot skip past the player
  const n = math.max(1, math.ceil(math.abs(nt - s.t) * math.abs(self.props.angle ?? 90) / 5));
  let blocked = false;
  const c0 = clearance(self, kind, s.t);
  if (c0 !== undefined && c0 < 0) {
    // already touching the player (they walked into its path): it may move away, never deeper
    for (let k = 1; k <= n; k++) {
      const c = clearance(self, kind, s.t + (nt - s.t) * k / n);
      if (c !== undefined && c < c0 - 1e-4) { blocked = true; break; }
    }
  } else {
    for (let k = 1; k <= n; k++) {
      const c = clearance(self, kind, s.t + (nt - s.t) * k / n);
      if (c !== undefined && c < BLOCK_MARGIN) { blocked = true; break; }
    }
  }
  if (blocked) {
    if (!self.blocked) { self.blocked = true; emit(self, 'blocked', { t_pos: s.t }); }
    return;
  }
  self.blocked = false;
  s.t = nt;
  apply(self, kind);
  if (s.t === target) {
    self.moving = false;
    emit(self, s.open ? 'opened' : 'closed');
    if (!s.open && kind === 'hinge' && self.props.latch !== false) emit(self, 'latched', { sound: self.props.latch_sound });
  }
}
