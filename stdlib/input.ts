/** Select prompts for a player's last deliberate input. Feed every action
 * for that player to push(), including MULTI, then read once per update.
 * Slot zero is a valid controller. Mouse motion and idle axes do not
 * displace a controller, and a touch wins over its synthetic click. */
export type InputMethod = 'keys' | 'touch' | 'controller';

// A touchscreen laptop can still have a mouse as its primary pointer.
// Ask once, before the first action. No user-agent matching or device ID.
function initialMethod(): InputMethod {
  if (typeof sys === 'undefined' || typeof sys.get_sys_info !== 'function') return 'keys';
  const platform = sys.get_sys_info({ ignore_secure: true }).system_name;
  if (platform === 'Android' || platform === 'iPhone OS' || platform === 'iOS' || platform === 'iPadOS') return 'touch';
  if (platform === 'HTML5' && typeof html5 !== 'undefined' && typeof html5.run === 'function') {
    const pointer = html5.run(
      "(window.matchMedia && window.matchMedia('(pointer: coarse)').matches) || " +
      "(navigator.maxTouchPoints > 0 && !(window.matchMedia && window.matchMedia('(pointer: fine)').matches)) " +
      "? 'touch' : 'keys'",
    );
    if (pointer === 'touch') return 'touch';
  }
  return 'keys';
}

export function inputMethod(deadZone = .16) {
  if (!(deadZone >= 0 && deadZone < 1)) throw new Error('Input dead zone must be in [0, 1)');
  let current: InputMethod | undefined;
  let pending: InputMethod | undefined;
  let initial: InputMethod | undefined;
  return {
    push(action: go.input_message) {
      if (action.touch) {
        if (action.touch.length > 0) pending = 'touch';
      } else if (pending !== 'touch') {
        if (action.gamepad !== undefined) {
          if (action.pressed || Math.abs(action.value ?? 0) > deadZone) pending = 'controller';
        } else if (action.pressed) pending = 'keys';
      }
    },
    read(fallback?: InputMethod): InputMethod {
      if (pending) current = pending;
      pending = undefined;
      if (current) return current;
      if (fallback) return fallback;
      initial ??= initialMethod();
      return initial;
    },
    reset() { pending = current = initial = undefined; },
  };
}
