// threefold:player — the standard first-person player, an ordinary script on
// the object `player` (the compiler adds it when the scene exports `player`).
// Kinematic capsule (radius 0.24 m, 1.8 m tall, feet at the game object's
// origin), gravity, collision with the "world" group, WASD/arrows, mouse look,
// Shift to run, E or click to use what the crosshair points at (the use/look
// dispatcher), F for the flashlight. It holds the inventory (./inventory.ts).
//
// The verification bridge drives it with messages, through the same code as a
// player's keys: "pose" { position?, yaw?, pitch? } (teleport/aim, radians),
// "walk" { x, z, face } (a direction for this frame; {} stops), "use" (returns
// the use result). A game may replace it with its own script answering them.
import { InputAction, defineScript, publishPlayer, pick, rayHits, setFlashlight, flashlight, useObject } from 'threefold/runtime';

export interface PlayerProps {
  spawn?: { position?: [number, number, number]; yaw?: number; pitch?: number };
  eye_height?: number; speed?: number; reach?: number; radius?: number; height?: number;
}
export interface PlayerState { inventory?: { [item: string]: number } }

const GRAVITY = -9.81;
const WORLD = hash('world');
const CONTACT = hash('contact_point_response');
const FORWARD = hash('forward'), BACK = hash('back'), LEFT = hash('left'), RIGHT = hash('right');
const RUN = hash('run'), USE = hash('use'), FLASHLIGHT = hash('flashlight');

// one player per game: its working values live here (published state is only the inventory)
const P = {
  yaw: 0, pitch: 0, velocity: vmath.vector3(), correction: vmath.vector3(), grounded: false,
  forward: 0, right: 0, running: false, auto: undefined as vmath.vector3 | undefined, mouseSeen: false,
};

const eyeHeight = (self: { props: PlayerProps }) => self.props.eye_height ?? 1.62;
const viewDir = () => vmath.vector3(-math.sin(P.yaw) * math.cos(P.pitch), math.sin(P.pitch), -math.cos(P.yaw) * math.cos(P.pitch));

function publish(self: { go: hash; props: PlayerProps }) {
  publishPlayer({ position: go.get_position(self.go), yaw: P.yaw, pitch: P.pitch, eyeHeight: eyeHeight(self),
    radius: self.props.radius ?? 0.24, height: self.props.height ?? 1.8 });
}

/** Local analog axes for the next update. The controller limits the
 * combined vector to unit length before applying speed and collision. */
export function moveLocal(right: number, forward: number) {
  P.right = right;
  P.forward = forward;
}

/** Add yaw and pitch in radians, using the standard pitch limits. */
export function turn(yaw: number, pitch: number) {
  P.yaw += yaw;
  P.pitch = math.max(-1.45, math.min(1.45, P.pitch + pitch));
}

/** Cast from the player's eye with the standard reach and occlusion
 * rules. Supply a world-space direction to pick away from screen centre. */
export function use(self: { go: hash; props: PlayerProps }, direction?: vmath.vector3) {
  const reach = self.props.reach ?? 2.0;
  const eye = go.get_position(self.go).add(vmath.vector3(0, eyeHeight(self), 0));
  if (direction && !(vmath.length_sqr(direction) > 0)) return { ok:false, error:'Empty use direction' };
  const to = eye.add((direction ? vmath.normalize(direction) : viewDir()).mul(reach));
  const hit = pick(eye, to);
  if (!hit) {
    // report what the ray did hit, so a failed use is diagnosable
    const hits = rayHits(eye, to).map((h) => ({ id: h.id, group: h.group, distance: h.fraction * reach }));
    return { ok: true, result: 'nothing', eye: [eye.x, eye.y, eye.z], dir: [to.x - eye.x, to.y - eye.y, to.z - eye.z], hits };
  }
  const r = useObject(hit.id);
  r.distance = hit.fraction * reach;
  return r;
}

export default defineScript<PlayerProps, PlayerState>({
  persist: ['inventory'],
  init(self) {
    // reset puts the game object back at spawn (its base position); the view and motion reset here
    self.state.inventory = {};
    P.yaw = math.rad(self.props.spawn?.yaw ?? 0);
    P.pitch = math.rad(self.props.spawn?.pitch ?? 0);
    P.velocity = vmath.vector3(); P.correction = vmath.vector3();
    P.grounded = P.mouseSeen = P.running = false; moveLocal(0,0); P.auto = undefined;
    publish(self);
  },
  update(self, dt) {
    dt = math.min(dt, 1 / 20);
    P.correction = vmath.vector3();
    let move: vmath.vector3;
    if (P.auto) move = P.auto;
    else {
      const fwd = vmath.vector3(-math.sin(P.yaw), 0, -math.cos(P.yaw));
      const right = vmath.vector3(math.cos(P.yaw), 0, -math.sin(P.yaw));
      move = fwd.mul(P.forward).add(right.mul(P.right));
      if (vmath.length_sqr(move) > 1) move = vmath.normalize(move);
    }
    const speed = (self.props.speed ?? 1.6) * (P.running ? 2 : 1);
    P.velocity.x = move.x * speed;
    P.velocity.z = move.z * speed;
    P.velocity.y = P.grounded ? -0.5 : math.max(P.velocity.y + GRAVITY * dt, -20);
    go.set_position(go.get_position(self.go).add(P.velocity.mul(dt)), self.go);
    P.grounded = false;
    moveLocal(0,0);
    publish(self);
  },
  onDefoldMessage(self, messageId, message) {
    if (messageId !== CONTACT || message.other_group !== WORLD) return;
    // typed, so vector arithmetic compiles to Lua operators (message is any)
    const normal: vmath.vector3 = message.normal, distance: number = message.distance;
    // standard kinematic separation: push out along the contact normal,
    // without double-counting corrections from several contacts
    if (distance > 0) {
      const proj = vmath.project(P.correction, normal.mul(distance));
      if (proj < 1) {
        const comp = normal.mul(distance - distance * proj);
        go.set_position(go.get_position(self.go).add(comp), self.go);
        P.correction = P.correction.add(comp);
      }
    }
    if (normal.y > 0.7) {
      P.grounded = true;
      if (P.velocity.y < 0) P.velocity.y = 0;
    }
  },
  onInputFocus(self, active) {
    P.forward = P.right = 0;
    P.running = P.mouseSeen = false;
    if (!active) P.auto = undefined;
  },
  onInput(self, actionId, action: InputAction) {
    if (actionId === undefined) {
      // the first movement only sets the reference point (Defold measures from
      // 0,0 until the pointer has been seen), and a jump of more than 200 px in
      // one frame is the pointer entering the canvas, not a look
      if (action.dx === undefined) return;
      if (!P.mouseSeen) { P.mouseSeen = true; return; }
      const dx = action.dx, dy = action.dy ?? 0;
      if (math.abs(dx) > 200 || math.abs(dy) > 200) return;
      if (dx !== 0 || dy !== 0) {
        turn(-dx * 0.004, dy * 0.004);
      }
      return;
    }
    if (actionId === FORWARD) P.forward = 1;
    else if (actionId === BACK) P.forward = -1;
    else if (actionId === LEFT) P.right = -1;
    else if (actionId === RIGHT) P.right = 1;
    else if (actionId === RUN) P.running = !action.released;
    else if (actionId === USE && action.pressed) use(self);
    else if (actionId === FLASHLIGHT && action.pressed) setFlashlight(!flashlight());
  },
  onMessage(self, message, data) {
    if (message === 'pose') {
      if (data.position) { const p: vmath.vector3 = data.position; go.set_position(p, self.go); }
      if (data.yaw !== undefined) P.yaw = data.yaw;
      if (data.pitch !== undefined) P.pitch = data.pitch;
      P.velocity = vmath.vector3();
      publish(self);
      return { ok: true };
    }
    if (message === 'walk') {
      if (data.x === undefined) { P.auto = undefined; return { ok: true }; }
      P.auto = vmath.vector3(data.x, 0, data.z);
      if (data.face) P.yaw = math.atan2(-data.x, -data.z);
      return { ok: true };
    }
    if (message === 'use') return use(self);
  },
});
