/** Select prompts for a player's last deliberate input. Feed every action
 * for that player to push(), including MULTI, then read once per update.
 * Slot zero is a valid controller. Mouse motion and idle axes do not
 * displace a controller, and a touch wins over its synthetic click. */
export type InputMethod = 'keys' | 'touch' | 'controller';

export function inputMethod(deadZone = .16) {
  if (!(deadZone >= 0 && deadZone < 1)) throw new Error('Input dead zone must be in [0, 1)');
  let current: InputMethod | undefined;
  let pending: InputMethod | undefined;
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
    read(fallback: InputMethod = 'keys'): InputMethod {
      if (pending) current = pending;
      pending = undefined;
      return current ?? fallback;
    },
    reset() { pending = current = undefined; },
  };
}
