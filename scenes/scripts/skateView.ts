import { object, setCamera, setEnabled } from 'threefold/runtime';
import { ground, Park } from './skateMotion';
import { Stats } from './skateHud';

const { sin, cos, atan2, min, max, exp, pi } = math;
const vec = vmath.vector3;
const pitch = vmath.quat_rotation_z,
  roll = vmath.quat_rotation_x,
  yaw = vmath.quat_rotation_y;
let bearing = 0,
  height = 0,
  focus = 0,
  chase = 0;
const ease = (n: number) => n * n * (3 - 2 * n);

export function follow(s: Stats, park: Park, aspect: number, dt: number) {
  if (dt === 0 && !s.active) {
    bearing = height = focus = chase = 0;
  }
  const track = 1 - exp(-8 * dt);
  chase += ((s.active ? 1 : 0) - chase) * (1 - exp(-3.5 * dt));
  bearing += (s.yaw - bearing) * track;
  const u = sin(bearing),
    v = -cos(bearing);
  const agl = ground(park, s.x, s.z);
  const clearance = max(0, s.y - agl);
  const rise = min(1, clearance);
  height += (s.y - 0.38 * rise - height) * (1 - exp(-11 * dt));
  focus += (s.y - 0.46 * rise - focus) * (1 - exp(-15 * dt));
  // Frame the whole deck and rooftop sign at rest on tall screens. Ease back
  // to the offset chase view as we roll so the deck never hides the next rail.
  const portrait = ease(max(0, min(1, (1 - aspect) / 0.3))) * (1 - chase);
  const speed = s.speed / 9.65;
  const distance = 1.22 + 0.54 * chase + 0.22 * speed + 0.1 * portrait;
  const side = 0.68 + 0.05 * chase - 0.17 * s.turn - 0.31 * portrait;
  const x = s.x - distance * u + side * v,
    z = s.z - distance * v - side * u;
  // Clear the lip between the rear axle and the lens on a steep descent.
  // Raising only the camera at its endpoint loses the wheels at a crest.
  let eye = height + 0.54 + 0.38 * chase + 0.1 * speed;
  for (let i = 1; i <= 6; i++) {
    const f = i / 6;
    const obstruction = ground(park, s.x + (x - s.x) * f, s.z + (z - s.z) * f);
    eye = max(eye, agl + (obstruction - agl) / f + 0.36 + 0.52 * chase);
  }
  const lead = 0.5 + 0.42 * chase - 0.43 * portrait;
  const vertical = ((43 + 7 * chase + speed * 5) * pi) / 180;
  const lens = math.tan(vertical * 0.5) * max(1, 0.81 / max(0.36, aspect));
  const fov = 2 * math.atan(lens);
  // Keep the deck in the lower third, with headroom for tricks. Track the
  // ramp strongly and the airborne board more loosely so a pop reads as one.
  const range = math.sqrt((distance + lead) ** 2 + side ** 2);
  const depth = (distance * (distance + lead) + side * side) / range;
  const pitch =
    atan2(eye - 0.09 - focus, depth) - math.atan(lens * (aspect < 1 ? 0.22 : 0.27 + 0.08 * chase));
  const targetY = eye - range * math.tan(pitch);
  setCamera({
    eye: vec(x, eye, z),
    target: vec(s.x + lead * u, targetY, s.z + lead * v),
    fov,
    near: 0.043,
    far: 180,
    viewmodel: !s.clean || s.paused || s.done,
  });
}

export function pose(id: hash, s: Stats, park: Park) {
  const x = s.x,
    z = s.z,
    dx = sin(s.yaw),
    dz = -cos(s.yaw);
  const axle = 0.245;
  const front = ground(park, x + axle * dx, z + axle * dz),
    rear = ground(park, x - axle * dx, z - axle * dz);
  const side = ground(park, x - 0.12 * dz, z + 0.12 * dx) - ground(park, x + 0.12 * dz, z - 0.12 * dx);
  const groundPitch = atan2(front - rear, axle * 2),
    groundRoll = -atan2(side, 0.24);
  const t = ease(s.rotation);
  const spin = (s.reversed ? pi : 0) + (s.index === 3 ? t * pi : s.index === 4 ? t * 2 * pi : 0);
  const twist = s.index === 2 ? t * 2 * pi : s.index === 1 || s.index === 4 ? -t * 2 * pi : 0;
  const air = s.air ? 0.26 * sin(min(1, s.offGround / 0.43) * pi) + 0.043 * s.vy : 0;
  const jump = s.air || s.grinding;
  const lift = s.manual ? 0.13 + 0.13 * s.balance : s.pinned ? 0.187 : s.shock * 0.055;
  const crash = s.bail / 0.67;
  const heading = yaw(pi * 0.5 - s.yaw);
  const board = heading
    .mul(pitch((jump ? air : groundPitch) + lift))
    .mul(yaw(spin + sin(crash * pi) * 1.5))
    .mul(roll(twist + s.turn * 0.092 + (jump ? 0 : groundRoll) + sin(crash * pi) * 2.59));
  const surface = max(s.y, (rear + front) / 2);
  const clearance = 0.086 + axle * sin(lift) + 0.18 * sin(crash * pi);
  go.set_position(vec(x, surface + clearance, z), id);
  go.set_rotation(board, id);
  const shadow = object('contact')!.go;
  const floor = ground(park, x, z);
  const airGap = max(0, s.y - floor);
  const contact = max(0, 1 - airGap * 2.25);
  if (!!object('contact')!.disabled === contact > 0) setEnabled(object('contact')!, contact > 0);
  go.set_position(vec(x, max(floor, (rear + front) * 0.5) + 0.009, z), shadow);
  go.set_scale(vec(0.77 + 0.23 * contact, 1, 0.5 + 0.5 * contact), shadow);
  go.set_rotation(heading.mul(pitch(groundPitch)).mul(roll(groundRoll)), shadow);
  for (let i = 0; i < 7; i++) {
    const mote = object('spark' + i)!;
    if (!!mote.disabled === s.grinding) setEnabled(mote, s.grinding);
    if (!s.grinding) continue;
    const k = (i / 7 + s.distance * (0.65 + 0.051 * i)) % 1;
    const a = (i % 2 === 0 ? 1 : -1) * (0.06 + k * (0.24 + i * 0.037));
    go.set_position(
      vec(
        x - dx * (0.21 + k * 0.85) - dz * a,
        s.y + 0.035 + (0.23 + i * 0.026) * sin(k * pi) - 0.28 * k,
        z - dz * (0.21 + k * 0.85) + dx * a
      ),
      mote.go
    );
    go.set_rotation(heading.mul(pitch(0.92 * k - 0.43)), mote.go);
    go.set_scale(0.9 * (1 - k) + 0.1, mote.go);
  }
}
