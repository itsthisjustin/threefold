/** Logical game coordinates (origin at the bottom left). Contact IDs stay
 * stable for one gesture. Use frame.touch to distinguish the mouse. */
export type Contact = {
  id: number; x: number; y: number; dx: number; dy: number;
  pressed: boolean; released: boolean;
};
export type PointerFrame = { touch: boolean; contacts: Contact[] };

/** Feed the bound mouse button and MULTI touch actions to push() in
 * onInput. Read once per update. Defold can also emit a mouse action for
 * the first finger, in either order. Prefer the real contacts, which
 * preserve taps even when both edges occur between two rendered frames. */
export function pointerInput() {
  let pending: PointerFrame | undefined;
  function clear() { pending = undefined; }
  return {
    push(action: go.input_message) {
      if (action.touch) {
        if (action.touch.length > 0) pending = { touch: true, contacts: action.touch };
      } else if (!pending?.touch && action.x !== undefined && action.y !== undefined) {
        pending = { touch: false, contacts: [{
          id: 0, x: action.x, y: action.y, dx: action.dx ?? 0, dy: action.dy ?? 0,
          pressed: action.pressed === true, released: action.released === true,
        }] };
      }
    },
    read(): PointerFrame | undefined {
      const frame = pending;
      clear();
      return frame;
    },
    clear,
  };
}

/** One owner per game window. Enable for mouse look and disable for menus,
 * touch, lost focus and final. Call accept() only on mouse input, passing
 * true for a fresh button press after resolving synthetic touch events.
 * The first browser click captures the pointer without also firing a shot. */
export function mouseCapture() {
  let enabled = false;
  let platform: string | undefined;
  return {
    set(active: boolean) {
      if (active === enabled) return;
      enabled = active;
      platform ??= sys.get_sys_info({ ignore_secure: true }).system_name;
      if (platform === 'HTML5') {
        if (!active) html5.run(
          "(function () {var c = document.getElementById('canvas');" +
          "if (c) {delete c.threefoldCapture;" +
          "if (document.pointerLockElement === c && document.exitPointerLock) document.exitPointerLock();}})()"
        );
      } else if (platform !== 'Android' && platform !== 'iPhone OS' && platform !== 'iOS' && platform !== 'iPadOS') {
        window.set_mouse_lock(active);
      }
    },
    accept(pressed = false): boolean {
      if (!enabled) return false;
      if (platform !== 'HTML5') return true;
      // Web pointer lock is asynchronous and Escape revokes it. Check the
      // browser on actual input, without a retry loop or a global listener.
      return html5.run(
        "(function () {var c = document.getElementById('canvas');" +
        "if (!c || !c.requestPointerLock || document.pointerLockElement === c) return 'ready';" +
        (pressed ?
          "if (!document.pointerLockElement && !c.threefoldCapture && (!navigator.userActivation || navigator.userActivation.isActive)) {" +
          // Opening a menu or losing focus can race a pending request. A
          // late grant must not capture the cursor over the menu.
          "var token = c.threefoldCapture = {};" +
          "function done() {if (c.threefoldCapture === token) delete c.threefoldCapture;}" +
          "try {var p = c.requestPointerLock(); if (p && p.then) p.then(function () {" +
          "if (!c.threefoldCapture && document.pointerLockElement === c && document.exitPointerLock) document.exitPointerLock();" +
          "done();}, done); else done();} catch (_) {done();}}" : "") +
        "return 'free';})()"
      ) === 'ready';
    },
  };
}
