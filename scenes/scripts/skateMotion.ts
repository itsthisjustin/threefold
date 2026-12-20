// Coordinates and time are metres and seconds. This part has no engine
// dependencies, so we can test whole lines at several frame rates in Node.
export type Bank = { x: number; z: number; half: number; flat: number; run: number; height: number };
export type Rail = { x: number; from: number; to: number; y: number };
export type Park = {
  width: number;
  length: number;
  rim: number;
  lip: number;
  start: number;
  banks: Bank[];
  rails: Rail[];
};
export type Controls = { turn: number; push: number; grind: boolean; manual: boolean };
export const names = ['ollie', 'kickflip', 'heelflip', 'shove', 'tre'];
const points = [100, 300, 300, 240, 550];
const rotationTime = [0.32, 0.51, 0.51, 0.46, 0.64];
const gravity = 12.8;
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

export function ground(park: Park, x: number, z: number) {
  // The eight flat strips in the perimeter follow a quadratic transition.
  const edge = Math.max(Math.abs(x) - park.width, Math.abs(z) - park.length);
  if (edge > -park.rim) {
    const k = clamp(1 + edge / park.rim, 0, 1) * 8,
      i = Math.floor(k);
    return (park.lip * (i * i + (k - i) * (2 * i + 1))) / 64;
  }
  for (const b of park.banks) {
    const a = b.half + 1 - Math.abs(x - b.x);
    if (a <= 0) continue;
    const d = 1 + (b.flat - Math.abs(z - b.z)) / b.run;
    if (d > 0) return b.height * Math.min(a, d, 1);
  }
  return 0;
}

export function rider(park: Park) {
  return {
    x: 0,
    z: park.start,
    y: 0,
    yaw: 0,
    turn: 0,
    speed: 0,
    distance: 0,
    vy: 0,
    air: false,
    offGround: 0,
    grinding: false,
    rail: -1,
    lockout: 0,
    manual: false,
    balance: 0,
    canManual: true,
    reversed: false,
    takeoff: park.start,
    transfers: 0,
    trick: '',
    lastTrick: '',
    trickLands: 0,
    index: -1,
    rotation: 0,
    catchable: false,
    perfect: false,
    landed: false,
    pop: 0,
    shock: 0,
    bail: 0,
    carve: 0,
    grinds: 0,
    manuals: 0,
    launches: 0,
    lands: 0,
    bails: 0,
    points: 0,
    combo: 0,
    pending: 0,
    chain: 0,
    bestCombo: 0,
    last: 0,
    message: 0,
    showFor: 0,
    active: false,
    remaining: 90,
    done: false,
  };
}
export type Ride = ReturnType<typeof rider>;

function announce(s: Ride, message: number) {
  s.message = message;
  s.showFor = 1.05;
}
function link(s: Ride, value: number, message: number) {
  s.combo++;
  s.pending += value;
  s.chain = 0;
  announce(s, message);
}
function bank(s: Ride) {
  if (s.combo === 0) return;
  s.last = Math.floor(s.pending) * s.combo;
  s.points += s.last;
  s.bestCombo = Math.max(s.bestCombo, s.last);
  s.pending = s.combo = s.chain = 0;
  s.canManual = true;
  announce(s, 8);
}
function fall(s: Ride) {
  s.bails++;
  s.bail = 0.67;
  s.speed *= 0.27;
  s.combo = s.pending = s.chain = s.balance = 0;
  s.canManual = true;
  s.index = -1;
  s.air = s.grinding = false;
  s.vy = 0;
  s.rail = -1;
  s.manual = s.landed = s.catchable = s.perfect = false;
  announce(s, 9);
}

export function start(s: Ride) {
  if (!s.active && !s.done) {
    s.active = true;
    s.speed = 5.8;
  }
}

// A trick from the ground pops the deck. In the air it uses the airtime
// that's left. Start a second flip too late and you lose the unbanked line.
export function pop(park: Park, s: Ride, trick: number) {
  if (s.done || s.remaining <= 0 || s.bail > 0 || (s.air && s.index >= 0 && s.rotation < 1)) return false;
  const lip = s.air && s.index < 0 && s.offGround <= 0.115;
  if (s.air && trick === 0 && !lip) {
    if (s.catchable) {
      s.perfect = true;
      s.catchable = false;
      s.pending += 50;
      announce(s, 12);
    }
    return false;
  }
  start(s);
  if (s.air && s.index === 3) s.reversed = !s.reversed;
  if (!s.air || lip) {
    if (!lip) s.takeoff = s.z;
    s.vy = 5.36 + Math.max(0, s.vy) * 0.86;
    // Rise a little more when jumping directly onto a bank. A standalone
    // flip gets time to turn over, while a late second trick is still risky.
    const time = rotationTime[trick] + 0.08;
    const run = time * s.speed;
    const rise = ground(park, s.x + run * Math.sin(s.yaw), s.z - run * Math.cos(s.yaw)) - s.y;
    if (rise > 0) s.vy = Math.max(s.vy, 0.5 * gravity * time + (rise + 0.08) / time);
    s.offGround = 0;
    if (s.grinding) s.lockout = 0.25;
  }
  s.canManual = true;
  s.air = true;
  s.grinding = s.manual = s.landed = s.perfect = s.catchable = false;
  s.balance = 0;
  s.rail = -1;
  s.index = trick;
  s.trick = names[trick];
  s.rotation = 0;
  s.pop++;
  link(s, points[trick], trick + 1);
  return true;
}

// A smooth assisted turn at the coping keeps the course continuous on a
// phone. Elsewhere there is no prescribed route or automatic navigation.
function steer(park: Park, s: Ride, input: Controls, dt: number) {
  if (s.grinding) return;
  const dx = Math.sin(s.yaw),
    dz = -Math.cos(s.yaw);
  if (s.carve === 0 && s.speed > 0) {
    const nearX = Math.abs(s.x) > park.width - 3.35 && s.x * dx > 0;
    const nearZ = Math.abs(s.z) > park.length - 3.35 && s.z * dz > 0;
    if (nearX || nearZ) {
      const nx = nearX ? -Math.sign(s.x) : 0;
      const nz = nearZ ? -Math.sign(s.z) : 0;
      const dot = nx * dx + nz * dz;
      const cross = nx * -dz + nz * dx;
      const towardCenter = dz * s.x - dx * s.z;
      const bias = Math.abs(input.turn) > 0.18 ? input.turn : Math.abs(towardCenter) > 0.1 ? towardCenter : 1;
      s.carve = Math.abs(cross) < 0.3 && dot < 0 ? Math.sign(bias) * Math.PI : Math.atan2(cross, dot);
    }
  }
  const k = 1 - Math.exp(-11 * dt);
  s.turn += (input.turn - s.turn) * k;
  if (s.carve !== 0) {
    const rate = Math.max(2.25, s.speed / 2.65) * dt;
    const delta = clamp(s.carve, -rate, rate);
    s.yaw += delta;
    s.carve -= delta;
  } else s.yaw += s.turn * (s.air ? 1.19 : 2.08) * dt;
}

function nearestRail(park: Park, s: Ride) {
  if (s.lockout > 0 || s.speed < 1 || Math.abs(Math.sin(s.yaw)) > 0.58 || (s.air && s.vy > 0)) return -1;
  for (let i = 0; i < park.rails.length; i++) {
    const rail = park.rails[i];
    if (Math.abs(s.x - rail.x) > 0.52 || s.z < rail.from || s.z > rail.to) continue;
    if (s.y < rail.y + 0.09 && s.y >= rail.y - 0.22) return i;
  }
  return -1;
}

// A launch or a rail exit is a new flight. It cannot earn stamps for the
// preceding trick, even when the previous landing was a perfect catch.
function launch(s: Ride) {
  s.air = true;
  s.takeoff = s.z;
  s.trick = '';
  s.index = -1;
  s.rotation = 0;
  s.offGround = 0;
  s.perfect = s.manual = s.landed = s.catchable = false;
  s.canManual = true;
}

function land(park: Park, s: Ride) {
  s.air = false;
  s.shock = Math.min(1, Math.abs(s.vy) * 0.145);
  s.vy = 0;
  s.catchable = false;
  if (s.index >= 0 && s.rotation < 1) {
    fall(s);
    return;
  }
  if (s.index >= 0) {
    // Another physics substep can already have carried us off a lip
    // before the next rendered frame. Preserve the completed trick.
    s.lastTrick = s.trick;
    s.trickLands++;
    if (s.index === 3) s.reversed = !s.reversed;
  }
  // Extra credit only when a deliberate trick crosses an entire tabletop
  // from the uphill face to the far run-out.
  if (s.index >= 0)
    for (const bank of park.banks) {
      const a = s.takeoff - bank.z,
        b = s.z - bank.z;
      if (
        Math.abs(s.x - bank.x) <= bank.half &&
        Math.abs(a) > bank.flat &&
        Math.abs(a) <= bank.flat + bank.run &&
        a * b < 0 &&
        Math.abs(b) > bank.flat + bank.run
      ) {
        s.transfers++;
        link(s, 450, 11);
        break;
      }
    }
  s.landed = true;
  s.lands++;
  s.index = -1;
  s.chain = 0.46;
}

// An approach on the flat gets a small guided hop. Airborne tricks have
// to intersect the rail on the way down, so a high jump can overshoot.
function approach(park: Park, s: Ride, dt: number) {
  if (s.lockout > 0 || s.speed < 1 || Math.abs(Math.sin(s.yaw)) > 0.58 || s.grinding) return;
  for (const r of park.rails) {
    const dx = r.x - s.x;
    if (Math.abs(dx) > 0.57 || s.z < r.from - 1.7 || s.z > r.to + 1.7) continue;
    if (!s.air && r.y > s.y + 0.08 && r.y < s.y + 0.71) {
      const ahead = Math.cos(s.yaw) > 0 ? s.z - r.to : r.from - s.z;
      if (ahead > Math.min(1.65, s.speed * 0.24) || ahead < r.from - r.to) continue;
      launch(s);
      s.vy = Math.sqrt(2 * gravity * (r.y - s.y + 0.04));
    }
    if (s.air && s.vy < 1 && s.y < r.y + 0.64) {
      const pull = 1 - Math.exp(-10 * dt);
      s.x += dx * pull;
      s.yaw += (Math.round(s.yaw / Math.PI) * Math.PI - s.yaw) * pull;
    }
  }
}

export function advance(park: Park, s: Ride, input: Controls, dt: number) {
  if (!s.active || s.done) return;
  s.remaining = Math.max(0, s.remaining - dt);
  // Let the last trick play through to contact. No new tricks or links
  // after the buzzer. A bad landing can still lose the line.
  if (s.remaining === 0 && !s.air) {
    bank(s);
    s.done = true;
    return;
  }
  s.bail = Math.max(0, s.bail - dt);
  s.shock = Math.max(0, s.shock - dt * 4.1);
  s.showFor = Math.max(0, s.showFor - dt);
  s.lockout = Math.max(0, s.lockout - dt);
  if (s.air) {
    s.offGround += dt;
    if (s.index >= 0) {
      s.rotation = Math.min(1, s.rotation + dt / rotationTime[s.index]);
      s.catchable = s.rotation === 1 && !s.perfect;
    }
  }
  const target =
    s.bail > 0 ? 1.4 : s.grinding ? 6.9 : input.push < 0 ? 6.1 * (1 + input.push) : 6.1 + input.push * 3.55;
  const acceleration = s.air ? 1.5 : target > s.speed ? 6 : 10;
  s.speed += clamp(target - s.speed, -acceleration * dt, acceleration * dt);
  steer(park, s, input, dt);
  const travel = dt * s.speed;
  s.distance += travel;
  s.x = clamp(s.x + Math.sin(s.yaw) * travel, -park.width, park.width);
  s.z = clamp(s.z - Math.cos(s.yaw) * travel, -park.length, park.length);
  if (s.grinding) {
    const rail = park.rails[s.rail];
    // Catch the rail with one button. Keep both thumbs free for the exit.
    if (
      Math.abs(input.turn) < 0.45 &&
      input.push > -0.5 &&
      !input.manual &&
      s.z >= rail.from &&
      s.z <= rail.to
    ) {
      s.pending += travel * 64;
      return;
    }
    s.grinding = false;
    s.rail = -1;
    launch(s);
    s.vy = 1.31;
    s.lockout = 0.22;
  }
  const looking = input.grind && s.remaining > 0 && s.bail === 0;
  if (looking) approach(park, s, dt);
  const floor = ground(park, s.x, s.z);
  if (s.air) {
    s.y += dt * (s.vy - 0.5 * gravity * dt);
    s.vy -= gravity * dt;
  }
  const rail = looking ? nearestRail(park, s) : -1;
  if (rail >= 0) {
    if (s.air) land(park, s);
    if (s.bail === 0) {
      s.x = park.rails[rail].x;
      s.y = park.rails[rail].y;
      s.yaw = Math.round(s.yaw / Math.PI) * Math.PI;
      s.vy = s.turn = s.carve = 0;
      s.grinds++;
      s.grinding = true;
      s.manual = false;
      s.canManual = true;
      s.rail = rail;
      link(s, 250, 6);
      return;
    }
  }
  // Carry upward momentum over a bank lip, even without a button press.
  if (!s.air && s.vy > 1.1 && floor < s.y + dt * s.vy * 0.45 && s.bail === 0) {
    launch(s);
    s.launches++;
    if (s.combo > 0) link(s, 150, 10);
    s.y += Math.max(0.001, s.vy * dt);
  }
  if (s.air && s.y > floor) return;
  if (s.air) land(park, s);
  else s.vy = clamp((floor - s.y) / dt, -4, 4);
  s.y = floor;
  if (input.manual && s.remaining > 0 && s.bail === 0 && s.speed > 1.8 && (s.manual || s.canManual)) {
    if (!s.manual) {
      s.manual = true;
      s.canManual = false;
      s.manuals++;
      s.balance = 0;
      link(s, 110, 7);
    }
    s.balance += (dt * (1 - 0.6 * input.push)) / 2.65;
    s.pending += travel * 22;
    if (s.balance >= 1) fall(s);
    return;
  }
  if (s.manual) {
    s.manual = false;
    s.chain = 0.32;
  }
  s.balance = 0;
  s.chain = Math.max(0, s.chain - dt);
  if (s.chain === 0) bank(s);
}
